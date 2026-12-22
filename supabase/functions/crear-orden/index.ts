// ============================================================
// IKIGAI CLOTHES - crear-orden
// Crear una orden calculando TODOS los importes en el servidor.
//
// Por qué existe: antes el navegador insertaba la orden directo en PostgREST
// con `monto_total` calculado en el cliente. Eso permitía mandar
// monto_total: 1 y comprar cualquier prenda por transferencia.
//
// Reglas de oro acá:
//   * `precio_unitario` del cliente se IGNORA. Se relee de `productos`.
//   * `costo_envio` del cliente NO se cobra directo: se recalcula el envío
//     gratis contra `config_tienda` y se usa el valor cotizado.
//   * El descuento por transferencia sale de `config_tienda`, no del body.
//   * El cupón se revalida contra el subtotal real.
//   * El total se arma acá. El cliente no envía `monto_total` ni `descuento`.
//
// Usa service_role a propósito: las políticas de `ordenes` no permiten
// inserciones públicas (ver 019_security_fixes.sql), así que esta función es
// la única vía para crear una orden.
// ============================================================

import { corsHeadersFor, json } from '../_shared/cors.ts'
import { calcularCuponPorBases, validarCupon, type Cupon } from '../_shared/cupones.ts'
import { precioUnitarioReal, round2, type ProductoPrecio } from '../_shared/precios.ts'
import {
  calcularDescuentoOutfit,
  DESCUENTO_OUTFIT_PCT,
  type OutfitComposicion,
} from '../_shared/outfits.ts'
import { calcularPromociones } from '../_shared/promociones.ts'
import { cargarPromocionesActivas } from '../_shared/promocionesDb.ts'
import {
  generarTokenInvitado,
  getSupabaseAdmin,
  getUsuario,
  hashToken,
} from '../_shared/auth.ts'
import {
  hashCarrito,
  normalizarCp,
  ORIGEN_CP,
  verificarCotizacion,
  type QuotePayload,
} from '../_shared/envio.ts'
import { calcularPaqueteEnvio, type PaqueteEnvio } from '../_shared/paqueteEnvio.ts'
import {
  cargarOrdenParaEmail,
  enviarAlertaNuevoPedido,
  resendConfigurado,
} from '../_shared/resend.ts'

interface ItemInput {
  producto_id: string
  talle?: string
  cantidad: number
  /** Viene del cliente pero NO se usa: se recalcula desde `productos`. */
  precio_unitario?: number
}

interface ProductoConTalles extends ProductoPrecio {
  categoria?: string | null
  peso_gramos?: number | null
  largo_cm?: number | null
  ancho_cm?: number | null
  alto_cm?: number | null
  variaciones_stock: { talle: string; stock_disponible: number }[]
}

const LARGO_MAX = {
  nombre: 120,
  email: 254,
  telefono: 32,
  dni: 16,
  direccion: 250,
  cp: 12,
}

function texto(valor: unknown, max: number): string {
  return String(valor ?? '').trim().slice(0, max)
}

/** Email con forma razonable. No es un validador RFC, solo descarta basura. */
function emailValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
}

/** Solo dígitos, para armar el teléfono de Mercado Pago /AFIP. */
function soloDigitos(v: string): string {
  return v.replace(/\D/g, '')
}

const TOKEN_INVITADO_DIAS = 30

function detalleEnvio(
  quote: QuotePayload | null,
  costo: number,
  cp: string,
  retiro: boolean,
  paquete: PaqueteEnvio,
): Record<string, unknown> {
  if (retiro) return { metodo: 'retiro' }

  return {
    metodo: 'envio',
    carrier: quote?.carrier ?? null,
    carrier_id: quote?.carrier_id ?? null,
    servicio: quote?.servicio ?? null,
    service_type: quote?.service_type ?? null,
    logistic_type: quote?.logistic_type ?? null,
    tiempo: quote?.tiempo ?? null,
    codigo_postal: normalizarCp(cp),
    origen_cp: ORIGEN_CP,
    costo,
    quote_mock: quote?.mock ?? null,
    peso_gramos: paquete.weight,
    empaque: paquete.empaque,
    dimensiones: {
      weight: paquete.weight,
      height: paquete.height,
      width: paquete.width,
      length: paquete.length,
    },
    requiere_cotizacion_manual: paquete.requiereCotizacionManual,
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeadersFor(req) })
  }

  const responder = (data: unknown, init?: ResponseInit) => json(data, init, req)

  if (req.method !== 'POST') {
    return responder({ error: 'Método no permitido. Usá POST.' }, { status: 405 })
  }

  try {
    let body: Record<string, any>
    try {
      body = await req.json()
    } catch {
      return responder({ error: 'El cuerpo de la solicitud no es un JSON válido.' }, { status: 400 })
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return responder({ error: 'El cuerpo de la solicitud debe ser un objeto JSON.' }, { status: 400 })
    }

    const {
      items,
      cliente_nombre,
      cliente_email,
      cliente_telefono,
      cliente_dni,
      direccion,
      codigo_postal,
      metodo_pago,
      cupon_codigo,
      envio,
    } = body

    const supabase = getSupabaseAdmin()
    const usuario = await getUsuario(req, supabase)

    // ---------------------------------------------------------------
    // PASO 0: validación de entrada y de método de pago.
    // ---------------------------------------------------------------
    if (metodo_pago !== 'mercadopago' && metodo_pago !== 'transferencia') {
      return responder({ error: 'Método de pago inválido.' }, { status: 400 })
    }

    if (!Array.isArray(items) || items.length === 0) {
      return responder({ error: 'El carrito está vacío.' }, { status: 400 })
    }

    if (items.length > 50) {
      return responder({ error: 'Demasiados ítems en el carrito.' }, { status: 400 })
    }

    const nombre = texto(cliente_nombre, LARGO_MAX.nombre)
    const email = texto(cliente_email, LARGO_MAX.email).toLowerCase()
    const telefono = texto(cliente_telefono, LARGO_MAX.telefono)
    const dni = soloDigitos(texto(cliente_dni, LARGO_MAX.dni))
    const dir = texto(direccion, LARGO_MAX.direccion)
    const cp = texto(codigo_postal, LARGO_MAX.cp)

    if (!nombre || !email || !telefono || !dni || !dir) {
      return responder({ error: 'Completá nombre, email, teléfono, DNI y dirección.' }, { status: 400 })
    }

    if (!emailValido(email)) {
      return responder({ error: 'El email no tiene un formato válido.' }, { status: 400 })
    }

    // Mismo criterio que el frontend (src/lib/validacion.ts): si se aprieta acá,
    // el cliente no debería ver un error que la pantalla ya le dejó pasar.
    // El 54 es código de país, no un dígito del número: hay que sacarlo antes
    // de contar, o un celular con prefijo internacional se rechaza.
    const digitosTel = soloDigitos(telefono).replace(/^54/, '')
    if (digitosTel.length < 10 || digitosTel.length > 11) {
      return responder(
        { error: 'El teléfono debe tener 10 u 11 dígitos, por ejemplo 1155551234.' },
        { status: 400 },
      )
    }

    // DNI (7 u 8 dígitos) o CUIT (11). El formulario lo presenta como
    // "DNI / CUIT" y Mercado Pago acepta los dos como identification.number.
    const esDni = dni.length >= 7 && dni.length <= 8
    const esCuit = dni.length === 11
    if (!esDni && !esCuit) {
      return responder(
        {
          error:
            'Ingresá el DNI (7 u 8 dígitos) o el CUIT (11 dígitos), sin puntos ni letras.',
        },
        { status: 400 },
      )
    }

    const esRetiro = envio?.metodo === 'retiro'

    if (!esRetiro) {
      if (!cp) {
        return responder({ error: 'Falta el código postal.' }, { status: 400 })
      }
      if (soloDigitos(cp).length < 4) {
        return responder(
          { error: 'El código postal debe tener 4 dígitos (ej. 3360) o ser un CPA completo.' },
          { status: 400 },
        )
      }

      // Dirección de entrega: mismo criterio que el frontend
      // (src/lib/validacion.ts). Se exige calle y número (o "S/N" para zonas
      // sin numeración), si no el carrier no puede despachar.
      const tieneLetra = /[a-záéíóúüñ]/i.test(dir)
      const tieneNumero = /\d/.test(dir)
      const sinNumero = /\bs\s*\/?\s*n\b/i.test(dir)
      const palabrasDir = dir.trim().split(/\s+/).filter(Boolean).length
      if (!tieneLetra || palabrasDir < 2 || (!tieneNumero && !sinNumero)) {
        return responder(
          { error: 'Indicá la calle y el número (ej. Av. San Martín 1234) para poder enviar el pedido.' },
          { status: 400 },
        )
      }
    }

    // ---------------------------------------------------------------
    // PASO 1: config de la tienda. El descuento por transferencia y el
    // umbral de envío gratis salen de acá, nunca del body.
    // ---------------------------------------------------------------
    const { data: filasConfig, error: errorConfig } = await supabase
      .from('config_tienda')
      .select('clave, valor')
      .in('clave', ['descuento_transferencia', 'umbral_envio_gratis', 'envio_gratis_activo'])

    if (errorConfig) {
      console.error('Error leyendo config_tienda:', errorConfig)
      return responder({ error: 'No pudimos leer la configuración de la tienda.' }, { status: 500 })
    }

    const cfg = new Map((filasConfig ?? []).map((c) => [c.clave, c.valor]))

    // `descuento_transferencia` se guarda como porcentaje ('20' = 20%).
    const pctTransferencia = Math.min(
      1,
      Math.max(0, (Number(cfg.get('descuento_transferencia')) || 0) / 100),
    )
    const envioGratisActivo = cfg.get('envio_gratis_activo') === 'true'
    const umbralEnvioGratis = Number(cfg.get('umbral_envio_gratis')) || 0

    // ---------------------------------------------------------------
    // PASO 1.5: liberar reservas vencidas y órdenes abandonadas antes de
    // verificar stock. Best-effort: si las migraciones todavía no se
    // aplicaron, no se bloquea la compra.
    // ---------------------------------------------------------------
    const { error: errReservasVencidas } = await supabase.rpc('liberar_reservas_vencidas')
    if (errReservasVencidas) {
      console.warn('No se pudieron liberar reservas vencidas:', errReservasVencidas.message)
    }

    const { error: errVencidas } = await supabase.rpc('liberar_ordenes_vencidas', {
      p_minutos: 40,
    })
    if (errVencidas) {
      console.warn('No se pudieron liberar órdenes vencidas:', errVencidas.message)
    }

    // ---------------------------------------------------------------
    // PASO 2: releer los precios REALES desde `productos`.
    // ---------------------------------------------------------------
    const itemsInput = items as ItemInput[]
    const ids = itemsInput.map((i) => String(i.producto_id ?? '').trim())

    if (ids.some((id) => !id)) {
      return responder({ error: 'Hay ítems sin producto_id.' }, { status: 400 })
    }

    // Dos líneas del mismo producto+talle se sumarían en el carrito del
    // navegador, pero acá se validarían contra el stock por separado: mandar
    // 2×"M" con stock 1 pasaría dos veces. Se rechaza el duplicado y que el
    // front agrupe antes de crear la orden.
    const claves = itemsInput.map((i) => `${String(i.producto_id).trim()}:${String(i.talle ?? '').trim()}`)
    if (new Set(claves).size !== claves.length) {
      return responder(
        { error: 'El carrito tiene ítems duplicados. Actualizá la página y volvé a intentar.' },
        { status: 400 },
      )
    }

    const idsUnicos = [...new Set(ids)]

    const { data: productos, error: errorProductos } = await supabase
      .from('productos')
      .select('id, nombre, categoria, peso_gramos, largo_cm, ancho_cm, alto_cm, precio, discount_percent, activo, variaciones_stock(talle, stock_disponible)')
      .in('id', idsUnicos)

    if (errorProductos) {
      console.error('Error leyendo productos:', errorProductos)
      return responder({ error: 'No se pudieron verificar los productos.' }, { status: 500 })
    }

    const catalogo = new Map<string, ProductoConTalles>(
      ((productos ?? []) as ProductoConTalles[]).map((p) => [String(p.id), p]),
    )

    const faltantes = idsUnicos.filter((id) => !catalogo.has(id))
    const inactivos = idsUnicos.filter((id) => catalogo.get(id)?.activo === false)

    if (faltantes.length > 0 || inactivos.length > 0) {
      const detalles = [
        ...faltantes.map((id) => ({ producto_id: id, motivo: 'inexistente' as const })),
        ...inactivos.map((id) => ({
          producto_id: id,
          motivo: 'inactivo' as const,
          nombre: catalogo.get(id)?.nombre ?? null,
        })),
      ]
      const nombres = inactivos
        .map((id) => catalogo.get(id)?.nombre)
        .filter((n): n is string => Boolean(n))
      const error =
        faltantes.length > 0 && inactivos.length === 0
          ? 'Algunos productos de tu carrito ya no están disponibles.'
          : inactivos.length > 0 && faltantes.length === 0
            ? nombres.length > 0
              ? `Estos productos ya no están disponibles: ${nombres.join(', ')}.`
              : 'Algunos productos de tu carrito ya no están disponibles.'
            : 'Algunos productos de tu carrito ya no están disponibles.'

      return responder(
        {
          error,
          code: 'PRODUCTOS_NO_DISPONIBLES',
          productos_invalidos: detalles,
        },
        { status: 409 },
      )
    }

    // ---------------------------------------------------------------
    // PASO 3: reconstruir cada ítem con el precio del catálogo.
    // ---------------------------------------------------------------
    type ItemResuelto = {
      producto_id: string
      talle: string
      cantidad: number
      precio_unitario: number
    }

    const itemsResueltos: ItemResuelto[] = []

    for (const item of itemsInput) {
      const producto = catalogo.get(String(item.producto_id ?? '').trim())!

      const cantidad = Math.floor(Number(item.cantidad))
      if (!Number.isFinite(cantidad) || cantidad < 1 || cantidad > 99) {
        return responder({ error: 'Cantidad inválida en el carrito.' }, { status: 400 })
      }

      const talle = String(item.talle ?? '').trim()
      if (!talle) {
        return responder({ error: `Falta elegir el talle de "${producto.nombre}".` }, { status: 400 })
      }

      const variacionesTalle = (producto.variaciones_stock ?? []).filter(
        (v) => String(v.talle).trim() === talle,
      )

      if (variacionesTalle.length === 0) {
        return responder(
          { error: `El talle ${talle} no existe para "${producto.nombre}".` },
          { status: 409 },
        )
      }

      const stockDisponible = variacionesTalle.reduce(
        (total, v) => total + (Number(v.stock_disponible) || 0),
        0,
      )

      if (stockDisponible < cantidad) {
        return responder(
          {
            error: `Stock insuficiente para "${producto.nombre}" talle ${talle}. Quedan ${Math.max(0, stockDisponible)}.`,
            code: 'STOCK_INSUFICIENTE',
            producto_id: String(producto.id),
            talle,
            stock_disponible: Math.max(0, stockDisponible),
          },
          { status: 409 },
        )
      }

      itemsResueltos.push({
        producto_id: String(producto.id),
        talle,
        cantidad,
        precio_unitario: precioUnitarioReal(producto),
      })
    }

    const subtotalReal = round2(
      itemsResueltos.reduce((n, i) => n + i.precio_unitario * i.cantidad, 0),
    )
    const paqueteEnvio = calcularPaqueteEnvio(
      itemsResueltos.map((i) => {
        const p = catalogo.get(i.producto_id)
        return {
          cantidad: i.cantidad,
          categoria: p?.categoria ?? null,
          peso_gramos: p?.peso_gramos ?? null,
          largo_cm: p?.largo_cm ?? null,
          ancho_cm: p?.ancho_cm ?? null,
          alto_cm: p?.alto_cm ?? null,
        }
      }),
    )

    // ---------------------------------------------------------------
    // PASO 3.5: promociones automáticas (packs/combos). Se recalculan enteras
    // acá; el cliente solo muestra el resultado.
    // ---------------------------------------------------------------
    const { promociones, error: errorPromociones } = await cargarPromocionesActivas(supabase)
    if (errorPromociones) {
      console.error('Error leyendo promociones:', errorPromociones)
      return responder(
        { error: 'No pudimos verificar las promociones vigentes. Intentá de nuevo.' },
        { status: 500 },
      )
    }

    const esTransferencia = metodo_pago === 'transferencia'
    const resultadoPromociones = calcularPromociones(itemsResueltos, promociones, new Date(), {
      esTransferencia,
      descuentoTransferencia: pctTransferencia,
    })
    const descuentoPromociones = resultadoPromociones.descuento
    const subtotalPostPromociones = Math.max(0, round2(subtotalReal - descuentoPromociones))

    // ---------------------------------------------------------------
    // PASO 3.6: descuento por outfit completo. Se leen los outfits activos
    // desde la base y se verifica que TODAS sus prendas estén en el carrito.
    // Solo se descuentan las unidades que no consumió una promo.
    // ---------------------------------------------------------------
    const { data: filasOutfits, error: errorOutfits } = await supabase
      .from('outfits')
      .select('outfit_items(producto_id)')
      .eq('activo', true)

    if (errorOutfits) {
      // No se cancela la compra por no poder calcular un descuento: se cobra
      // sin el 5%. `create-preference` recalcula y valida contra lo guardado,
      // así que un fallo persistente se ve como error al pagar, no como cobro
      // de menos.
      console.error('Error leyendo outfits:', errorOutfits)
    }

    const outfits: OutfitComposicion[] = (filasOutfits ?? []).map((o) => ({
      producto_ids: (o.outfit_items ?? []).map(
        (i: { producto_id: string }) => String(i.producto_id),
      ),
    }))

    const descuentoOutfit = calcularDescuentoOutfit(
      itemsResueltos,
      outfits,
      DESCUENTO_OUTFIT_PCT,
      resultadoPromociones.unidadesConsumidas,
    )

    // ---------------------------------------------------------------
    // PASO 4: base por transferencia y cupón proporcional.
    // El cupón se valida (activo, vigencia, usos, mínimo de compra) sobre el
    // subtotal de lista con promociones, pero su descuento se calcula sobre la
    // base del método elegido (`subtotalLista` o `subtotalTransferencia`).
    // ---------------------------------------------------------------
    const cuponBasesSinCupon = calcularCuponPorBases(
      null,
      subtotalPostPromociones,
      pctTransferencia,
      resultadoPromociones.montoPrecioFijoTransferencia,
    )
    const descuentoTransferencia = esTransferencia
      ? cuponBasesSinCupon.descuentoMetodoTransferencia
      : 0

    let descuentoCupon = 0
    const codigoCupon = String(cupon_codigo ?? '').trim().toUpperCase()

    if (codigoCupon) {
      const { data: cupon } = await supabase
        .from('cupones')
        .select('*')
        .eq('codigo', codigoCupon)
        .maybeSingle()

      const resultado = validarCupon((cupon ?? null) as Cupon | null, subtotalPostPromociones)
      if (!resultado.ok) {
        return responder({ error: resultado.motivo ?? 'El cupón no es válido.' }, { status: 409 })
      }

      const cuponBases = calcularCuponPorBases(
        cupon as Cupon,
        subtotalPostPromociones,
        pctTransferencia,
        resultadoPromociones.montoPrecioFijoTransferencia,
      )
      descuentoCupon = esTransferencia
        ? cuponBases.descuentoTransferencia
        : cuponBases.descuentoLista
    }

    // ---------------------------------------------------------------
    // PASO 6: envío. Se recalcula el envío gratis contra la config.
    // ---------------------------------------------------------------
    const subtotalConDescuento = Math.max(
      0,
      round2(
        subtotalPostPromociones -
          descuentoTransferencia -
          descuentoCupon -
          descuentoOutfit,
      ),
    )

    // Override de envío gratis local para Oberá (CP 3360). Es un beneficio del
    // showroom y no está sujeto al mínimo de compra.
    const codigoPostalDigits = normalizarCp(cp)
    const esOberaGratis = !esRetiro && codigoPostalDigits === ORIGEN_CP

    // Fuera de Oberá, el envío gratis depende del subtotal ya descontado
    // (transferencia + cupón + outfit) contra el umbral configurado.
    const correspondeEnvioGratis =
      esOberaGratis ||
      (envioGratisActivo &&
        umbralEnvioGratis > 0 &&
        subtotalConDescuento >= umbralEnvioGratis)

    // La cotización ya no se confía: `cotizar-envio` firmó CP + carrito +
    // carrier + costo, y acá se verifica todo antes de guardar el pedido.
    const quoteSecret = Deno.env.get('SHIPPING_QUOTE_SECRET') ?? ''
    const quoteToken = (envio as { quote_token?: unknown } | null)?.quote_token
    let quote: QuotePayload | null = null

    if (!esRetiro && quoteToken) {
      quote = await verificarCotizacion(quoteToken, quoteSecret)
      if (!quote) {
        return responder(
          { error: 'La cotización de envío venció o no es válida. Volvé a cotizar.' },
          { status: 409 },
        )
      }

      if (quote.cp !== codigoPostalDigits) {
        return responder(
          { error: 'La cotización de envío no corresponde al código postal ingresado.' },
          { status: 409 },
        )
      }

      const hashActual = await hashCarrito(itemsResueltos)
      if (quote.items_hash !== hashActual) {
        return responder(
          { error: 'El carrito cambió desde que cotizaste el envío. Volvé a cotizar.' },
          { status: 409 },
        )
      }
    }

    if (!esRetiro && !correspondeEnvioGratis && paqueteEnvio.requiereCotizacionManual) {
      return responder(
        {
          error:
            'Tu pedido supera los 25 kg y requiere cotización manual de envío. Escribinos por WhatsApp para coordinarlo.',
          code: 'ENVIO_COTIZACION_MANUAL',
          peso_gramos: paqueteEnvio.weight,
        },
        { status: 409 },
      )
    }

    let costoEnvioFinal = 0

    if (correspondeEnvioGratis || esRetiro) {
      costoEnvioFinal = 0
    } else {
      if (!quote) {
        return responder(
          { error: 'No pudimos validar el envío. Volvé a elegir una opción de envío.' },
          { status: 409 },
        )
      }

      // Una cotización firmada en $0 solo puede venir de Oberá o del envío
      // gratis por monto. Si el subtotal real no alcanza el umbral, se
      // rechaza: evita que alguien fuerce un quote gratis con un subtotal falso.
      if (quote.costo === 0) {
        return responder(
          { error: 'El envío gratis no corresponde para este carrito. Volvé a cotizar.' },
          { status: 409 },
        )
      }

      if (quote.costo < 0 || quote.costo > 500_000) {
        return responder({ error: 'El costo de envío cotizado no es válido.' }, { status: 409 })
      }

      costoEnvioFinal = round2(quote.costo)
    }

    const montoTotal = round2(subtotalConDescuento + costoEnvioFinal)

    if (montoTotal < 0) {
      return responder({ error: 'El total calculado no es válido.' }, { status: 500 })
    }

    // ---------------------------------------------------------------
    // PASO 7: insertar la orden con los importes del servidor.
    // ---------------------------------------------------------------
    const ordenId = crypto.randomUUID()

    // Si hay sesión, la orden queda atada a `cliente_id`. Si es invitado, se
    // genera un token de un solo uso: en la base queda solo su SHA-256.
    const guestToken = usuario ? null : generarTokenInvitado()
    const guestTokenHash = guestToken ? await hashToken(guestToken) : null
    const guestTokenExpira = guestToken
      ? new Date(Date.now() + TOKEN_INVITADO_DIAS * 24 * 60 * 60 * 1000).toISOString()
      : null

    const { error: errOrden } = await supabase.from('ordenes').insert([
      {
        id: ordenId,
        cliente_id: usuario?.id ?? null,
        cliente_nombre: nombre,
        cliente_email: email,
        cliente_telefono: telefono,
        cliente_dni: dni,
        direccion: esRetiro ? 'Retiro en showroom' : dir,
        codigo_postal: esRetiro ? '' : cp,
        metodo_pago,
        monto_total: montoTotal,
        costo_envio: costoEnvioFinal,
        cupon_codigo: codigoCupon || null,
        descuento_cupon: descuentoCupon,
        descuento_promociones: descuentoPromociones,
        promociones_aplicadas: resultadoPromociones.aplicadas,
        descuento_outfit: descuentoOutfit,
        guest_token_hash: guestTokenHash,
        guest_token_expira_at: guestTokenExpira,
        envio_detalle: detalleEnvio(quote, costoEnvioFinal, cp, esRetiro, paqueteEnvio),
      },
    ])

    if (errOrden) {
      console.error('Error creando orden:', errOrden)
      return responder({ error: 'No pudimos registrar el pedido.' }, { status: 500 })
    }

    const { error: errItems } = await supabase.from('orden_items').insert(
      itemsResueltos.map((i) => ({
        orden_id: ordenId,
        producto_id: i.producto_id,
        talle: i.talle,
        cantidad: i.cantidad,
        precio_unitario: i.precio_unitario,
      })),
    )

    if (errItems) {
      // No dejamos una orden huérfana sin items.
      await supabase.from('ordenes').delete().eq('id', ordenId)
      console.error('Error creando items de la orden:', errItems)
      return responder({ error: 'No pudimos registrar los productos del pedido.' }, { status: 500 })
    }

    const { error: errReserva } = await supabase.rpc('asegurar_reserva', {
      p_orden_id: ordenId,
      p_minutos: 30,
    })

    if (errReserva) {
      console.error('Error reservando stock:', errReserva)
      await supabase.from('ordenes').delete().eq('id', ordenId)
      return responder(
        { error: 'No hay stock suficiente para completar el pedido. Revisá tu carrito.' },
        { status: 409 },
      )
    }

    if (codigoCupon) {
      const { error: errReservaCupon } = await supabase.rpc('asegurar_cupon', {
        p_codigo: codigoCupon,
        p_orden_id: ordenId,
        p_minutos: 30,
      })

      if (errReservaCupon) {
        console.error('Error reservando cupón:', errReservaCupon)
        await supabase.rpc('liberar_reserva', { p_orden_id: ordenId })
        await supabase.from('ordenes').delete().eq('id', ordenId)
        return responder(
          { error: 'El cupón ya no está disponible. Revisá tu carrito e intentá de nuevo.' },
          { status: 409 },
        )
      }
    }

    if (resendConfigurado()) {
      try {
        const ordenEmail = await cargarOrdenParaEmail(supabase, ordenId)
        if (ordenEmail) await enviarAlertaNuevoPedido(ordenEmail)
      } catch (err) {
        console.error('No se pudo enviar la alerta de nuevo pedido:', err)
      }
    }

    // ---------------------------------------------------------------
    // PASO 8: devolver el desglose real, para que el front lo muestre.
    // ---------------------------------------------------------------
    return responder(
      {
        ordenId,
        monto_total: montoTotal,
        subtotal: subtotalReal,
        descuento_transferencia: descuentoTransferencia,
        descuento_cupon: descuentoCupon,
        descuento_promociones: descuentoPromociones,
        promociones_aplicadas: resultadoPromociones.aplicadas,
        descuento_outfit: descuentoOutfit,
        costo_envio: costoEnvioFinal,
        envio_gratis: correspondeEnvioGratis || esRetiro,
        guestToken,
        guestTokenExpira,
      },
      { status: 201 },
    )
  } catch (err) {
    const detalle = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
    console.error('crear-orden error:', detalle, err)
    return responder(
      { error: 'Error inesperado al crear el pedido. Intentá de nuevo en unos minutos.' },
      { status: 500 },
    )
  }
})