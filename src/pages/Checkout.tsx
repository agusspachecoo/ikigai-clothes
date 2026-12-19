import { useState, useEffect, useRef, useCallback, type FormEvent, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import { useCart } from '../context/cart'
import { useAuth } from '../context/auth'
import { useTienda } from '../context/tienda'
import { usePerfil } from '../hooks/usePerfil'
import { crearOrden, type DatosOrden } from '../lib/ordenes'
import { cancelarOrdenPendiente, crearPreferenciaMP } from '../lib/mercadopago'
import {
  clavePedido,
  guardarPedidoPendiente,
  leerPedidoPendienteActual,
  limpiarPedidoPendiente,
} from '../lib/pedidoPendiente'
import { claveOpcion, nombreTransporte, ORIGEN_CP, type OpcionEnvio, type ResultadoCotizacion } from '../lib/tarifasEnvio'
import { cotizarEnvio } from '../lib/cotizacionEnvio'
import { PASOS_PAGO, TEXTO_METODO, type MetodoPago } from '../lib/pagos'
import { guardarResumen, type ResumenPedido } from '../lib/resumenPedido'
import { CouponInput } from '../components/CouponInput'
import { DatosBancarios } from '../components/DatosBancarios'
import { AvisoReclamoPedido } from '../components/AvisoReclamoPedido'
import { AccesoCheckout } from '../components/AccesoCheckout'
import { formatearPrecio } from '../lib/precios'
import { subirComprobante, actualizarComprobanteOrden } from '../lib/adminApi'
import { comprimirImagen, blobToFile, tamañoEnKB } from '../lib/imageCompression'
import { esImagenSoportada } from '../lib/heic'
import { CONTACTO } from '../lib/contacto'
import {
  validarFormulario,
  type Campo,
  type ErroresFormulario,
} from '../lib/validacion'
import { ImagenSegura } from '../components/ImagenSegura'

const initialState = {
  nombre: '',
  email: '',
  telefono: '',
  dni: '',
  direccion: '',
  codigo_postal: '',
}

/** Campos que se limpian de dígitos mientras se tipea. */
const SOLO_DIGITOS: Partial<Record<Campo, boolean>> = {
  dni: true,
}

/**
 * Solo los 4 dígitos del CP, que es lo que necesita el tarifario local.
 */
function digitosCp(valor: string): string {
  return valor.replace(/\D/g, '')
}

/**
 * Valida que el código postal tenga exactamente 4 dígitos (formato argentino)
 * y no sea un patrón ficticio/repetido (ej: 3333, 0000, 1111).
 * Devuelve un mensaje de error o null.
 */
function validarCodigoPostal(cp: string): string | null {
  if (!cp || cp.length !== 4) return 'Ingresá un código postal válido'
  const primerDigito = cp[0]
  if (cp.split('').every((d) => d === primerDigito)) return 'Ingresá un código postal válido'
  return null
}

const OPCION_SHOWROOM: OpcionEnvio = {
  id_servicio: 'showroom',
  correo_id: null,
  carrier: { id: null, name: 'Retiro en showroom', rating: null, logo: null },
  service_type: { code: 'RETIRO_SHOWROOM', name: 'Retiro en showroom (sin cargo)' },
  costo: 0,
  tiempo_estimado: 'A coordinar',
  modalidad: 'retiro',
  despacho: null,
  horas_entrega: null,
  cumplimiento: null,
  anomalos: null,
  logistic_type: null,
  estimado: {
    minimo_dias: null,
    maximo_dias: null,
    estimado: null,
    leyenda: 'A coordinar por WhatsApp',
  },
  tags: ['cheapest', 'fastest'],
  selectable: true,
}

type PedidoConfirmado = ResumenPedido

export function Checkout() {
  const {
    items,
    total,
    vaciar,
    eliminarProductos,
    sincronizarConCatalogo,
    cupon,
    totalesTarjeta,
    totalesTransferencia,
  } = useCart()
  const { descuento_transferencia, umbral_envio_gratis, envio_gratis_activo, cuotas_sin_interes } =
    useTienda()
  const { user } = useAuth()
  const [form, setForm] = useState(() =>
    user?.email ? { ...initialState, email: user.email } : initialState,
  )
  const { perfil } = usePerfil(user?.id)

  useEffect(() => {
    async function sincronizarPerfil() {
      if (!perfil) return
      const nombrePerfil = [perfil.nombre, perfil.apellido].filter(Boolean).join(' ').trim()
      setForm((prev) => ({
        nombre: prev.nombre || nombrePerfil,
        dni: prev.dni || perfil.dni || '',
        telefono: prev.telefono || perfil.telefono || '',
        email: prev.email || user?.email || '',
        direccion: prev.direccion,
        codigo_postal: prev.codigo_postal,
      }))
    }
    sincronizarPerfil()
  }, [perfil, user?.email])

  const [metodoPago, setMetodoPago] = useState<MetodoPago>('mercadopago')
  const [enviando, setEnviando] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [avisoMsg, setAvisoMsg] = useState<string | null>(null)

  const [tocados, setTocados] = useState<Partial<Record<Campo, boolean>>>({})
  const [enviado, setEnviado] = useState(false)
  const [confirmacion, setConfirmacion] = useState<PedidoConfirmado | null>(null)

  const [opcionesEnvio, setOpcionesEnvio] = useState<OpcionEnvio[]>([])
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const [opcionEnvio, setOpcionEnvio] = useState<OpcionEnvio | null>(null)
  const [cotizacion, setCotizacion] = useState<ResultadoCotizacion | null>(null)
  const [cargandoEnvio, setCargandoEnvio] = useState(false)
  const [opcionesDeCp, setOpcionesDeCp] = useState<string | null>(null)
  const secuenciaCotizacionRef = useRef(0)
  const montadoRef = useRef(true)
  const submitSeqRef = useRef(0)
  const submitAbortRef = useRef<AbortController | null>(null)

  const resetCarga = useCallback(() => {
    submitSeqRef.current += 1
    submitAbortRef.current?.abort()
    submitAbortRef.current = null
    secuenciaCotizacionRef.current += 1
    setEnviando(false)
    setCargandoEnvio(false)
  }, [])

  useEffect(() => {
    montadoRef.current = true

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) resetCarga()
    }
    const onPopState = () => resetCarga()
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') resetCarga()
    }

    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('popstate', onPopState)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      montadoRef.current = false
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('popstate', onPopState)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      submitSeqRef.current += 1
      secuenciaCotizacionRef.current += 1
      submitAbortRef.current?.abort()
      submitAbortRef.current = null
    }
  }, [resetCarga])

  const retiro = opcionEnvio?.id_servicio === OPCION_SHOWROOM.id_servicio

  const esTransferencia = metodoPago === 'transferencia'
  const totales = esTransferencia ? totalesTransferencia : totalesTarjeta
  const {
    descuentoPromociones,
    promocionesAplicadas,
    descuentoCupon,
    descuentoOutfit,
    descuentoTransferencia,
  } = totales
  const subtotalConDescuento = totales.totalConDescuento

  const aplicarCotizacion = useCallback(
    (res: ResultadoCotizacion | null, cpConsultado: string) => {
      if (!res) return
      const sinCobertura =
        res.error ||
        !res.opciones ||
        res.opciones.length === 0 ||
        res.codigo_postal !== cpConsultado
      if (sinCobertura) {
        setOpcionesEnvio([])
        setOpcionEnvio(null)
        setCotizacion(null)
        setOpcionesDeCp(null)
        setErrorEnvio('El código postal ingresado no existe o no tiene cobertura de envío.')
        return
      }
      setCotizacion(res)
      setOpcionesEnvio(res.opciones)
      setOpcionesDeCp(res.codigo_postal)
      setErrorEnvio(null)
      if (res.opciones.length === 0) {
        setOpcionEnvio(null)
      } else {
        setOpcionEnvio((actual: OpcionEnvio | null) => {
          if (!actual || actual.id_servicio === OPCION_SHOWROOM.id_servicio) return actual
          const gratis = res.opciones.find((o) => o.costo === 0 || o.service_type?.code === 'GRATIS')
          if (gratis) return gratis
          const sigue = res.opciones.some((o) => o.id_servicio === actual.id_servicio)
          return sigue ? actual : null
        })
      }
    },
    [],
  )

  useEffect(() => {
    const cp = digitosCp(form.codigo_postal)
    if (retiro) return

    const invalido = validarCodigoPostal(cp)
    if (invalido) {
      const timer = window.setTimeout(() => {
        setErrorEnvio(invalido)
        setOpcionesEnvio([])
        setOpcionEnvio(null)
        setCotizacion(null)
        setOpcionesDeCp(null)
      }, 0)
      return () => window.clearTimeout(timer)
    }

    let cancelled = false
    const secuencia = ++secuenciaCotizacionRef.current

    const timer = window.setTimeout(async () => {
      setCargandoEnvio(true)
      try {
        const res = await cotizarEnvio(cp, items, subtotalConDescuento)
        if (cancelled || secuencia !== secuenciaCotizacionRef.current) return
        aplicarCotizacion(res, cp)
      } finally {
        if (!cancelled && secuencia === secuenciaCotizacionRef.current) {
          setCargandoEnvio(false)
        }
      }
    }, 400)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [form.codigo_postal, retiro, items, aplicarCotizacion, subtotalConDescuento])

  const cpActual = digitosCp(form.codigo_postal)
  const cotizando = cargandoEnvio && !retiro && cpActual.length >= 4
  const opcionesVigentes = opcionesDeCp !== null && opcionesDeCp === cpActual

  const esEnvioGratisObera = !retiro && cpActual === '3360'
  const costoEnvio = esEnvioGratisObera ? 0 : (opcionEnvio?.costo ?? 0)

  const etiquetaTransporte = (o: OpcionEnvio | null) =>
    o ? `${nombreTransporte(o)}${o.service_type.name ? ` · ${o.service_type.name}` : ''}` : ''

  const correspondeEnvioGratis =
    envio_gratis_activo && umbral_envio_gratis > 0 && subtotalConDescuento >= umbral_envio_gratis
  const costoEnvioCobrado = retiro || esEnvioGratisObera || correspondeEnvioGratis ? 0 : costoEnvio
  const totalFinal = subtotalConDescuento + costoEnvioCobrado
  const faltaParaEnvioGratis = Math.max(0, umbral_envio_gratis - subtotalConDescuento)

  const errores: ErroresFormulario = validarFormulario(form, { retiro })
  const errorVisible = (campo: Campo) => (tocados[campo] ? errores[campo] : undefined)

  const primeraFalta = (campos: Campo[]) => campos.find((c) => errores[c])
  const faltaContacto =
    primeraFalta(['nombre', 'email', 'telefono', 'dni']) ??
    (retiro ? undefined : primeraFalta(['direccion', 'codigo_postal']))

  const datosCompletos = Object.keys(errores).length === 0
  const envioResuelto = retiro || esEnvioGratisObera || Boolean(opcionEnvio)
  const puedePagar = datosCompletos && envioResuelto

  function actualizar(campo: Campo, valor: string) {
    let limpio = SOLO_DIGITOS[campo] ? valor.replace(/\D/g, '') : valor
    if (campo === 'codigo_postal') {
      limpio = limpio.toUpperCase().replace(/[^A-Z0-9]/g, '')
    }
    setForm((prev) => ({ ...prev, [campo]: limpio }))
    setTocados((prev) => ({ ...prev, [campo]: true }))
    if (campo === 'codigo_postal') {
      setOpcionEnvio(null)
      setOpcionesEnvio([])
      setErrorEnvio(null)
      setCotizacion(null)
    }
  }

  function marcarTocado(campo: Campo) {
    setTocados((prev) => ({ ...prev, [campo]: true }))
  }

  function cambiarRetiro(checked: boolean) {
    if (checked) {
      setOpcionEnvio(OPCION_SHOWROOM)
      setOpcionesEnvio([])
      setOpcionesDeCp(null)
      setErrorEnvio(null)
      setCotizacion(null)
    } else {
      setOpcionEnvio(null)
    }
    setErrorMsg(null)
  }

  function elegirModoEnvio(querido: boolean) {
    if (querido === retiro) return
    cambiarRetiro(querido)
  }

  if (items.length === 0 && !confirmacion) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20 text-center">
        <h2 className="text-2xl font-bold mb-4">Tu carrito está vacío</h2>
        {avisoMsg && (
          <p role="status" className="mb-6 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
            {avisoMsg}
          </p>
        )}
        <p className="opacity-60 mb-8">Agregá productos para continuar con la compra.</p>
        <Link to="/catalogo" className="btn btn-primary">Ir al Catálogo</Link>
      </div>
    )
  }

  if (confirmacion) {
    return (
      <ConfirmacionPedido
        pedido={confirmacion}
        enviado={enviado}
        onComprobanteEnviado={() => setEnviado(true)}
        onVolver={() => (
          <Link to="/catalogo" className="btn btn-primary btn-block mt-8">Volver al Catálogo</Link>
        )}
      />
    )
  }

  async function handleCotizarEnvio() {
    const limpio = digitosCp(form.codigo_postal)
    if (limpio === '3360') {
      setErrorEnvio(null)
      setOpcionEnvio({
        id_servicio: 'local-obera-gratis',
        correo_id: 'LOCAL',
        carrier: { id: null, name: 'Envío gratis', rating: null, logo: null },
        service_type: { code: 'GRATIS', name: 'Envío gratis' },
        costo: 0,
        tiempo_estimado: 'Inmediato',
        modalidad: 'domicilio',
        despacho: null,
        horas_entrega: 0,
        cumplimiento: null,
        anomalos: null,
        logistic_type: 'PUERTA_A_PUERTA',
        estimado: { minimo_dias: 0, maximo_dias: 0, estimado: null, leyenda: 'Inmediato' },
        tags: ['cheapest'],
        selectable: true,
      } as OpcionEnvio)
      setOpcionesDeCp(limpio)
      return
    }

    const invalido = validarCodigoPostal(limpio)
    if (invalido) {
      setErrorEnvio(invalido)
      setOpcionesEnvio([])
      setOpcionEnvio(null)
      setCotizacion(null)
      setOpcionesDeCp(null)
      return
    }

    setErrorEnvio(null)

    ++secuenciaCotizacionRef.current
    setCargandoEnvio(true)
    try {
      const res = await cotizarEnvio(limpio, items, subtotalConDescuento)
      aplicarCotizacion(res, limpio)
    } finally {
      setCargandoEnvio(false)
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (enviando) return
    setErrorMsg(null)

    setTocados({
      nombre: true,
      email: true,
      telefono: true,
      dni: true,
      direccion: true,
      codigo_postal: true,
    })

    const found = validarFormulario(form, { retiro })
    if (Object.keys(found).length > 0) {
      setErrorMsg(
        found.telefono && form.telefono.trim()
          ? found.telefono
          : 'Revisá los campos marcados en rojo para continuar.',
      )
      return
    }

    const esOberaValidar = digitosCp(form.codigo_postal) === '3360'
    if (!retiro && !esOberaValidar && !opcionEnvio) {
      setErrorMsg('Seleccioná un método de envío para continuar.')
      return
    }

    setAvisoMsg(null)
    setEnviando(true)

    const intento = ++submitSeqRef.current
    submitAbortRef.current?.abort()
    const controller = new AbortController()
    submitAbortRef.current = controller
    const signal = controller.signal
    const vigente = () =>
      montadoRef.current && intento === submitSeqRef.current && !signal.aborted

    const nombreCompleto = form.nombre.trim()
    const direccionEntrega = retiro ? 'Retiro en showroom' : form.direccion.trim()
    const cpEntrega = retiro ? '' : form.codigo_postal.trim()
    const cuponCodigo = cupon?.codigo ?? null
    const envioLabel = retiro
      ? 'Retiro en showroom'
      : cpActual === '3360'
        ? 'Envío gratis · GRATIS'
        : correspondeEnvioGratis
          ? `${etiquetaTransporte(opcionEnvio)} · GRATIS`
          : `${etiquetaTransporte(opcionEnvio)} · $${formatearPrecio(costoEnvio)}`

    const datosOrden: DatosOrden = {
      cliente_nombre: nombreCompleto,
      cliente_email: form.email.trim(),
      cliente_telefono: form.telefono.trim(),
      cliente_dni: form.dni.trim(),
      direccion: direccionEntrega,
      codigo_postal: cpEntrega,
      metodo_pago: metodoPago,
      costo_envio: retiro ? 0 : costoEnvio,
      cupon_codigo: cuponCodigo,
      envio: retiro
        ? { metodo: 'retiro' }
        : {
            metodo: 'envio',
            carrier: opcionEnvio ? nombreTransporte(opcionEnvio) : undefined,
            carrier_id: opcionEnvio?.carrier.id ?? null,
            servicio: opcionEnvio?.service_type.name,
            service_type: opcionEnvio?.service_type.code,
            logistic_type: opcionEnvio?.logistic_type,
            costo: costoEnvio,
            codigo_postal: form.codigo_postal,
            origen_cp: (cotizacion?.origen_cp ?? ORIGEN_CP) || null,
            tiempo: opcionEnvio?.estimado.leyenda || null,
            mock: cotizacion?.mock === true,
            quote_token: opcionEnvio?.quote_token,
            seleccion: opcionEnvio,
            cotizacion,
          },
      items: items.map((i) => ({
        producto_id: i.producto_id,
        talle: i.talle,
        cantidad: i.cantidad,
        precio_unitario: i.precio_unitario,
      })),
    }

    const clave = clavePedido({
      cliente_nombre: datosOrden.cliente_nombre,
      cliente_email: datosOrden.cliente_email,
      cliente_telefono: datosOrden.cliente_telefono,
      cliente_dni: datosOrden.cliente_dni,
      direccion: datosOrden.direccion,
      codigo_postal: datosOrden.codigo_postal,
      metodo_pago: datosOrden.metodo_pago,
      costo_envio: datosOrden.costo_envio,
      cupon_codigo: datosOrden.cupon_codigo ?? null,
      items: datosOrden.items,
      envio: retiro
        ? { metodo: 'retiro' }
        : {
            metodo: 'envio',
            carrier: datosOrden.envio?.carrier,
            service_type: datosOrden.envio?.service_type,
          },
    })

    const pendienteActual = leerPedidoPendienteActual()
    if (pendienteActual && pendienteActual.clave !== clave) {
      // Al cambiar de método de pago o de carrito, intentamos cancelar el
      // pedido anterior para liberar stock, pero no bloqueamos el reintento si
      // esa cancelación falla (por red, orden ya vencida, etc.).
      await cancelarOrdenPendiente(pendienteActual.ordenId, pendienteActual.ordenToken, { signal })
      if (!vigente()) return
      limpiarPedidoPendiente()
    }

    if (metodoPago === 'mercadopago' && pendienteActual?.clave === clave) {
      const pref = await crearPreferenciaMP(
        pendienteActual.ordenId,
        pendienteActual.ordenToken,
        { signal },
      )
      if (!vigente()) return

      if (!pref.error && pref.init_point) {
        guardarResumen(pendienteActual.resumen)
        window.location.href = pref.init_point
        return
      }

      const error = pref.error ?? 'No se pudo iniciar el pago.'
      if (/ya está pagado|ya fue pagado/i.test(error)) {
        setEnviando(false)
        setErrorMsg(error)
        return
      }

      if (
        /cancelad|no existe|no encontrad|expirad|stock insuficiente|no tiene productos|no se paga/i.test(
          error,
        )
      ) {
        await cancelarOrdenPendiente(pendienteActual.ordenId, pendienteActual.ordenToken, { signal })
        if (!vigente()) return
        limpiarPedidoPendiente()
      } else {
        setEnviando(false)
        setErrorMsg(error)
        return
      }
    }

    const sync = await sincronizarConCatalogo()
    if (!vigente()) return
    if (sync.error) {
      setEnviando(false)
      setErrorMsg(sync.error)
      return
    }
    if (sync.cambios.length > 0) {
      setEnviando(false)
      setAvisoMsg(`${sync.cambios.join(' ')} Revisá tu carrito y volvé a intentar.`)
      return
    }

    const res = await crearOrden(datosOrden, { signal })
    if (!vigente()) return

    if (res.error) {
      setEnviando(false)

      if (res.code === 'PRODUCTOS_NO_DISPONIBLES' && Array.isArray(res.productos_invalidos)) {
        const ids = res.productos_invalidos.map((p) => p.producto_id).filter(Boolean)
        if (ids.length > 0) eliminarProductos(ids)
        const nombres = res.productos_invalidos
          .map((p) => p.nombre)
          .filter((n): n is string => Boolean(n))
        const detalle = nombres.length > 0 ? ` (${nombres.join(', ')})` : ''
        setAvisoMsg(
          `Quitamos del carrito los productos que ya no están disponibles${detalle}. Revisá tu pedido y volvé a intentar.`,
        )
        setErrorMsg(null)
        return
      }

      if (res.code === 'STOCK_INSUFICIENTE') {
        const actualizado = await sincronizarConCatalogo({ quitarSinStock: true })
        if (!vigente()) return
        if (actualizado.cambios.length > 0) {
          setAvisoMsg(
            `${actualizado.cambios.join(' ')} Revisá tu carrito y volvé a intentar.`,
          )
        }
        setErrorMsg(actualizado.error ?? res.error ?? 'No hay stock suficiente.')
        return
      }

      setErrorMsg(res.error)
      return
    }

    const pedido: PedidoConfirmado = {
      id: res.ordenId,
      metodo: metodoPago,
      items,
      subtotal: res.subtotal ?? total,
      descuentoTransferencia: res.descuento_transferencia ?? 0,
      descuentoCupon: res.descuento_cupon ?? 0,
      descuentoPromociones: res.descuento_promociones ?? descuentoPromociones,
      promocionesAplicadas: res.promociones_aplicadas ?? promocionesAplicadas,
      descuentoOutfit: res.descuento_outfit ?? descuentoOutfit,
      costoEnvio: res.costo_envio ?? costoEnvioCobrado,
      envioGratis: res.envio_gratis ?? false,
      total: res.monto_total ?? totalFinal,
      cuponCodigo,
      envioLabel,
      retiro,
      nombre: nombreCompleto,
      email: form.email.trim(),
      ordenToken: res.guestToken ?? null,
    }

    if (metodoPago === 'transferencia') {
      setEnviando(false)
      setConfirmacion(pedido)
      vaciar()
      window.scrollTo(0, 0)
      return
    }

    guardarPedidoPendiente({
      clave,
      ordenId: res.ordenId,
      ordenToken: res.guestToken ?? null,
      resumen: pedido,
    })

    const pref = await crearPreferenciaMP(res.ordenId, res.guestToken, { signal })
    if (!vigente()) return

    setEnviando(false)

    if (pref.error || !pref.init_point) {
      setErrorMsg(
        `${pref.error ?? 'No se pudo iniciar el pago.'} Tu pedido quedó reservado: volvé a intentar sin recargar el carrito.`,
      )
      return
    }

    guardarResumen(pedido)

    window.location.href = pref.init_point
  }

  const pasos = PASOS_PAGO[metodoPago]

  return (
    <div className="max-w-6xl mx-auto px-4 py-10">
      <h1 className="text-2xl font-bold mb-2">Finalizar compra</h1>
      <p className="text-sm opacity-60 mb-8">
        Los campos con <span className="text-error">*</span> son obligatorios. Usamos tu email para
        mandarte la confirmación y tu teléfono para coordinar la entrega.
      </p>

      <AccesoCheckout />

      <form onSubmit={handleSubmit} noValidate className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Formulario */}
        <div className="lg:col-span-2 space-y-6">
          <fieldset className="bg-base-200 rounded-2xl p-5">
            <legend className="font-semibold text-sm px-2 mb-1">Datos de contacto</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <Campo
                  etiqueta="Nombre completo"
                  campo="nombre"
                  valor={form.nombre}
                  error={errorVisible('nombre')}
                  autoComplete="name"
                  onChange={(v) => actualizar('nombre', v)}
                  onBlur={() => marcarTocado('nombre')}
                />
              </div>
              <Campo
                etiqueta="Email"
                campo="email"
                tipo="email"
                valor={form.email}
                error={errorVisible('email')}
                autoComplete="email"
                inputMode="email"
                placeholder="tu@mail.com"
                ayuda="Acá te mandamos la confirmación del pedido."
                onChange={(v) => actualizar('email', v)}
                onBlur={() => marcarTocado('email')}
              />
              <Campo
                etiqueta="Teléfono / WhatsApp"
                campo="telefono"
                tipo="tel"
                valor={form.telefono}
                error={errorVisible('telefono')}
                autoComplete="tel"
                inputMode="tel"
                placeholder="1155551234"
                ayuda="Para coordinar la entrega"
                onChange={(v) => actualizar('telefono', v)}
                onBlur={() => marcarTocado('telefono')}
              />
              <div className="sm:col-span-2">
                <Campo
                  etiqueta="DNI / CUIT"
                  campo="dni"
                  valor={form.dni}
                  error={errorVisible('dni')}
                  inputMode="numeric"
                  maxLength={11}
                  placeholder="12345678 o 30123456789"
                  ayuda="Requerido para la pasarela de pago y envío"
                  onChange={(v) => actualizar('dni', v)}
                  onBlur={() => marcarTocado('dni')}
                />
              </div>
            </div>
          </fieldset>

          <fieldset className="bg-base-200 rounded-2xl p-5">
            <legend className="font-semibold text-sm px-2 mb-1">Entrega</legend>

            <div
              role="radiogroup"
              aria-label="Tipo de entrega"
              className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4"
            >
              <button
                type="button"
                role="radio"
                aria-checked={retiro}
                onClick={() => elegirModoEnvio(true)}
                className={`h-full rounded-xl border-2 p-4 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 ${
                  retiro
                    ? 'border-black bg-white shadow-sm'
                    : 'border-neutral-200 bg-neutral-50 hover:border-neutral-300'
                }`}
              >
                <span className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                      retiro ? 'border-black' : 'border-neutral-300'
                    }`}
                  >
                    {retiro && <span className="h-2 w-2 rounded-full bg-black" />}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-neutral-900">Retiro en showroom</span>
                      <span className="shrink-0 rounded-full bg-black px-3 py-1 text-[11px] font-semibold tracking-wide text-white">
                        SIN CARGO
                      </span>
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500 leading-relaxed">
                      Oberá, Misiones
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500 leading-relaxed">
                      No hace falta la dirección. Coordinamos día y horario por WhatsApp.
                    </span>
                  </span>
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={!retiro}
                onClick={() => elegirModoEnvio(false)}
                className={`h-full rounded-xl border-2 p-4 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 ${
                  !retiro
                    ? 'border-black bg-white shadow-sm'
                    : 'border-neutral-200 bg-neutral-50 hover:border-neutral-300'
                }`}
              >
                <span className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                      !retiro ? 'border-black' : 'border-neutral-300'
                    }`}
                  >
                    {!retiro && <span className="h-2 w-2 rounded-full bg-black" />}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-neutral-900">Envío por correo</span>
                      <span className="shrink-0 rounded-full bg-neutral-100 px-3 py-1 text-[11px] font-semibold tracking-wide text-neutral-700 border border-neutral-200">
                        SEGÚN DESTINO
                      </span>
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500 leading-relaxed">
                      A domicilio o para retirar en sucursal
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500 leading-relaxed">
                      Ingresá tu código postal para ver el costo y los plazos.
                    </span>
                  </span>
                </span>
              </button>
            </div>

            {retiro ? (
              <p className="text-sm opacity-70 bg-base-100 rounded-xl p-4">
                No necesitás completar la dirección. Después de confirmar el pago te escribimos por
                WhatsApp para coordinar día y horario.
              </p>
            ) : (
              <div className="space-y-4">
                <Campo
                  etiqueta="Dirección"
                  campo="direccion"
                  valor={form.direccion}
                  error={errorVisible('direccion')}
                  autoComplete="street-address"
                  placeholder="Calle y número, ej: Av. San Martín 1234"
                  onChange={(v) => actualizar('direccion', v)}
                  onBlur={() => marcarTocado('direccion')}
                />

                <div>
                  <Campo
                    etiqueta="Código Postal"
                    campo="codigo_postal"
                    valor={form.codigo_postal}
                    error={errorVisible('codigo_postal')}
                    inputMode="text"
                    autoComplete="postal-code"
                    maxLength={8}
                    placeholder="3360 o N3360ABC"
                    ayuda="4 dígitos (3360) o CPA completo (N3360ABC)."
                    onChange={(v) => {
                      actualizar('codigo_postal', v)
                    }}
                    onBlur={() => marcarTocado('codigo_postal')}
                  />
                  <button
                    type="button"
                    disabled={digitosCp(form.codigo_postal).length < 4 || cotizando}
                    onClick={handleCotizarEnvio}
                    className="btn btn-outline btn-sm mt-2"
                  >
                    {cotizando && <span className="loading loading-spinner loading-xs" />}
                    Calcular envío
                  </button>

                  {errorEnvio && <p className="text-error text-xs mt-2">{errorEnvio}</p>}

                  {cotizando && !errorEnvio && (
                    <p className="text-xs opacity-60 mt-2 flex items-center gap-2">
                      <span className="loading loading-spinner loading-xs" />
                      Calculando envío…
                    </p>
                  )}

                  {!cotizando &&
                    !errorEnvio &&
                    opcionesEnvio.length === 0 &&
                    cpActual.length >= 4 && (
                      <p className="text-xs opacity-60 mt-2">
                        Calculamos el envío automáticamente. Elegí una opción para continuar.
                      </p>
                    )}

                  {!cotizando && opcionesVigentes && opcionesEnvio.length > 0 && (
                    <ul className="mt-3 space-y-2 max-h-52 overflow-y-auto">
                      {opcionesEnvio.map((opt, idx) => {
                        const isSelected = claveOpcion(opcionEnvio) === claveOpcion(opt)
                        return (
                          <li key={`${opt.carrier.id ?? idx}-${opt.service_type.code}`}>
                            <button
                              type="button"
                              onClick={() => {
                                setOpcionEnvio(opt)
                                setErrorMsg(null)
                              }}
                              disabled={!opt.selectable}
                              className={`w-full text-left rounded-xl p-3 border-2 transition-all ${
                                isSelected
                                  ? 'border-primary bg-primary/5'
                                  : 'border-base-300 hover:border-primary/50'
                              } ${!opt.selectable ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-sm">
                                  {nombreTransporte(opt)}
                                  {opt.service_type.name && (
                                    <span className="text-xs font-medium opacity-70">
                                      {' '}
                                      · {opt.service_type.name}
                                    </span>
                                  )}
                                </span>
                                <span className="font-bold text-sm text-primary">
                                  ${opt.costo.toLocaleString('es-AR')}
                                </span>
                              </div>
                              <span className="text-xs opacity-60">
                                {opt.estimado.leyenda || 'Entrega a confirmar'}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </fieldset>

          {/* Método de pago */}
          <div className="bg-base-200 rounded-2xl p-5">
            <h3 className="text-lg font-bold text-zinc-900 tracking-tight">Método de pago</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 my-4">
              <MetodoBoton
                seleccionado={metodoPago === 'mercadopago'}
                onClick={() => setMetodoPago('mercadopago')}
                etiqueta="Mercado Pago"
                descripcion={
                  cuotas_sin_interes > 1
                    ? `${cuotas_sin_interes} cuotas sin interés`
                    : 'Tarjeta de crédito o débito'
                }
                badge={{ texto: 'COMPRA SEGURA', clases: 'bg-sky-50 text-sky-600 border-sky-100' }}
                activo="border-zinc-900 ring-zinc-900"
              />
              <MetodoBoton
                seleccionado={metodoPago === 'transferencia'}
                onClick={() => setMetodoPago('transferencia')}
                etiqueta="Transferencia bancaria"
                descripcion={
                  descuento_transferencia > 0
                    ? `${Math.round(descuento_transferencia * 100)}% de descuento, sin comisión`
                    : 'Sin comisión'
                }
                badge={
                  descuento_transferencia > 0
                    ? {
                        texto: `${Math.round(descuento_transferencia * 100)}% DE DESCUENTO`,
                        clases: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                      }
                    : undefined
                }
                activo="border-emerald-600 ring-emerald-600"
              />
            </div>

            <ol className="space-y-2 bg-base-100 rounded-xl p-4">
              {pasos.map((paso, i) => (
                <li key={paso} className="flex gap-3 text-sm">
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-neutral text-neutral-content text-[11px] font-bold flex items-center justify-center">
                    {i + 1}
                  </span>
                  <span className="opacity-80">{paso}</span>
                </li>
              ))}
            </ol>

            {esTransferencia && (
              <div className="mt-4 bg-base-100 rounded-xl p-4">
                <p className="text-sm font-semibold">Datos de la cuenta</p>
                <p className="text-xs opacity-60 mt-1 mb-3">
                  Podés dejar la transferencia lista desde ahora. El importe exacto a transferir es el
                  total que ves en el resumen.
                </p>
                <DatosBancarios monto={totalFinal} />
              </div>
            )}
          </div>

          {avisoMsg && <div className="alert alert-warning text-sm">{avisoMsg}</div>}
          {errorMsg && <div className="alert alert-error text-sm">{errorMsg}</div>}
        </div>

        {/* Resumen */}
        <div className="lg:col-span-1">
          <aside
            aria-label="Resumen del pedido"
            className="sticky top-24 overflow-hidden rounded-2xl border border-line/60 bg-base-100 shadow-sm"
          >
            <div className="flex items-center justify-between gap-3 border-b border-line/60 px-5 py-4">
              <div>
                <h2 className="font-sans text-sm font-semibold text-base-content">Tu pedido</h2>
                <p className="mt-0.5 text-xs text-base-content/50">
                  {items.length} {items.length === 1 ? 'artículo' : 'artículos'}
                </p>
              </div>
              <span className="rounded-full bg-base-200 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-base-content/60">
                Resumen
              </span>
            </div>

            <div className="p-5">
              <ul className="divide-y divide-line/60">
                {items.map((item) => (
                  <li
                    key={`${item.producto_id}-${item.talle}`}
                    className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line/60 bg-base-200">
                      <ImagenSegura
                        src={item.imagen}
                        alt={`${item.nombre}, talle ${item.talle || 'único'}`}
                        loading="lazy"
                        decoding="async"
                        width={56}
                        height={56}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-semibold leading-snug text-base-content">
                        {item.nombre}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-base-content/50">
                        <span>Talle {item.talle || 'único'}</span>
                        <span aria-hidden="true" className="h-1 w-1 rounded-full bg-base-content/30" />
                        <span>Cant. {item.cantidad}</span>
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">
                      ${(item.precio_unitario * item.cantidad).toLocaleString('es-AR')}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-5 border-t border-line/60 pt-5">
                <CouponInput variant="checkout" />
              </div>

              <dl className="mt-5 space-y-3 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-base-content/50">Subtotal</dt>
                  <dd className="font-medium tabular-nums">${formatearPrecio(total)}</dd>
                </div>

                {(descuentoPromociones > 0 ||
                  descuentoOutfit > 0 ||
                  descuentoTransferencia > 0 ||
                  descuentoCupon > 0) && (
                  <div className="space-y-2 rounded-xl bg-success/5 px-3 py-2.5">
                    {descuentoPromociones > 0 && (
                      <div className="flex items-baseline justify-between gap-4 text-success">
                        <dt className="min-w-0 font-medium">
                          Promociones
                          <span className="block truncate text-xs font-normal opacity-70">
                            {promocionesAplicadas.map((p) => p.nombre).join(', ')}
                          </span>
                        </dt>
                        <dd className="shrink-0 font-semibold tabular-nums">
                          -${formatearPrecio(descuentoPromociones)}
                        </dd>
                      </div>
                    )}

                    {descuentoOutfit > 0 && (
                      <div className="flex items-baseline justify-between gap-4 text-success">
                        <dt className="font-medium">Descuento outfit</dt>
                        <dd className="font-semibold tabular-nums">
                          -${formatearPrecio(descuentoOutfit)}
                        </dd>
                      </div>
                    )}

                    {descuentoTransferencia > 0 && (
                      <div className="flex items-baseline justify-between gap-4 text-success">
                        <dt className="font-medium">
                          Descuento transferencia -{Math.round(descuento_transferencia * 100)}%
                        </dt>
                        <dd className="font-semibold tabular-nums">
                          -${formatearPrecio(descuentoTransferencia)}
                        </dd>
                      </div>
                    )}

                    {descuentoCupon > 0 && (
                      <div className="flex items-baseline justify-between gap-4 text-success">
                        <dt className="font-medium">Cupón {cupon?.codigo}</dt>
                        <dd className="font-semibold tabular-nums">
                          -${formatearPrecio(descuentoCupon)}
                        </dd>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-base-content/50">Envío</dt>
                    <dd className="text-right font-medium">
                      {retiro
                        ? 'Sin cargo'
                        : esEnvioGratisObera
                          ? 'Envío gratis · GRATIS'
                          : correspondeEnvioGratis
                            ? opcionEnvio
                              ? `${etiquetaTransporte(opcionEnvio)} · GRATIS`
                              : 'Gratis'
                            : opcionEnvio
                              ? `${etiquetaTransporte(opcionEnvio)} · $${formatearPrecio(costoEnvio)}`
                              : 'Calculá tu envío'}
                    </dd>
                  </div>

                  {!retiro &&
                    !esEnvioGratisObera &&
                    !correspondeEnvioGratis &&
                    faltaParaEnvioGratis > 0 && (
                      <p className="mt-1 text-right text-xs text-base-content/50">
                        Te faltan ${formatearPrecio(faltaParaEnvioGratis)} para el envío gratis
                      </p>
                    )}
                </div>
              </dl>

              <div className="mt-5 rounded-2xl bg-base-200/70 p-4">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-base-content/50">
                      Total final
                    </p>
                    <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums">
                      ${formatearPrecio(totalFinal)}
                    </p>
                  </div>

                  {descuentoPromociones +
                    descuentoOutfit +
                    descuentoTransferencia +
                    descuentoCupon >
                    0 && (
                    <span className="shrink-0 rounded-full bg-success/10 px-2.5 py-1 text-[10px] font-semibold text-success">
                      Ahorrás ${formatearPrecio(
                        descuentoPromociones +
                          descuentoOutfit +
                          descuentoTransferencia +
                          descuentoCupon,
                      )}
                    </span>
                  )}
                </div>

                {metodoPago === 'mercadopago' && cuotas_sin_interes > 1 && (
                  <p className="mt-2 text-xs text-base-content/50">
                    o {cuotas_sin_interes} cuotas sin interés de $
                    {formatearPrecio(totalFinal / cuotas_sin_interes)}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={enviando || !puedePagar}
                className={`btn btn-lg btn-block mt-4 rounded-xl shadow-sm transition-shadow disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none ${
                  puedePagar
                    ? esTransferencia
                      ? 'btn-success'
                      : 'btn-primary'
                    : 'bg-base-300 text-base-content/50 border-base-300'
                }`}
              >
                {enviando ? (
                  <span className="loading loading-spinner loading-sm" />
                ) : esTransferencia ? (
                  `Confirmar pedido por $${formatearPrecio(totalFinal)}`
                ) : (
                  'Pagar con Mercado Pago'
                )}
              </button>

              {faltaContacto ? (
                <p className="mt-2 text-center text-xs text-base-content/50">
                  {`Falta completar: ${faltaContacto.replace('_', ' ')}.`}
                </p>
              ) : !opcionEnvio && !retiro && !esEnvioGratisObera ? (
                <p className="mt-2 text-center text-xs text-base-content/50">
                  Elegí una opción de envío para continuar.
                </p>
              ) : null}
            </div>
          </aside>
        </div>
      </form>
    </div>
  )
}

function Campo({
  etiqueta,
  campo,
  valor,
  error,
  ayuda,
  tipo = 'text',
  inputMode,
  autoComplete,
  placeholder,
  maxLength,
  onChange,
  onBlur,
}: {
  etiqueta: string
  campo: Campo
  valor: string
  error?: string
  ayuda?: string
  tipo?: string
  inputMode?: 'text' | 'numeric' | 'tel' | 'email'
  autoComplete?: string
  placeholder?: string
  maxLength?: number
  onChange: (valor: string) => void
  onBlur: () => void
}) {
  const idInput = `campo-${campo}`
  const idAyuda = `ayuda-${campo}`
  const hayAyuda = Boolean(error ?? ayuda)

  return (
    <div>
      <label htmlFor={idInput} className="block text-sm font-medium mb-1.5">
        {etiqueta} <span className="text-error">*</span>
      </label>
      <input
        id={idInput}
        type={tipo}
        className={`input w-full ${error ? 'input-error' : ''}`}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        inputMode={inputMode}
        autoComplete={autoComplete}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-invalid={!!error}
        aria-describedby={hayAyuda ? idAyuda : undefined}
      />
      {error ? (
        <p id={idAyuda} className="text-error text-xs mt-1 flex items-center gap-1">
          <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          {error}
        </p>
      ) : ayuda ? (
        <p id={idAyuda} className="text-xs opacity-50 mt-1">{ayuda}</p>
      ) : null}
    </div>
  )
}

function MetodoBoton({
  seleccionado,
  onClick,
  etiqueta,
  descripcion,
  badge,
  activo,
}: {
  seleccionado: boolean
  onClick: () => void
  etiqueta: string
  descripcion: string
  badge?: { texto: string; clases: string }
  activo: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={seleccionado}
      className={`relative flex flex-col justify-between p-5 rounded-xl border text-left transition-all duration-200 cursor-pointer ${
        seleccionado ? `bg-white ring-2 ${activo} shadow-sm` : 'bg-white border-zinc-200 hover:border-zinc-400'
      }`}
    >
      <div className="flex items-center justify-between w-full mb-4">
        {badge ? (
          <span className={`text-xs font-bold tracking-wider uppercase px-2.5 py-1 rounded-md border ${badge.clases}`}>
            {badge.texto}
          </span>
        ) : (
          <span />
        )}
        <div
          className={`w-5 h-5 rounded-full border flex items-center justify-center ${
            seleccionado ? `${activo} border-2` : 'border-zinc-300'
          }`}
        >
          {seleccionado && <div className="w-2 h-2 rounded-full bg-white" />}
        </div>
      </div>
      <div>
        <p className="text-base font-bold text-zinc-900">{etiqueta}</p>
        <p className="text-xs font-medium text-zinc-500 mt-0.5">{descripcion}</p>
      </div>
    </button>
  )
}

function ConfirmacionPedido({
  pedido,
  enviado,
  onComprobanteEnviado,
  onVolver,
}: {
  pedido: PedidoConfirmado
  enviado: boolean
  onComprobanteEnviado: () => void
  onVolver: () => React.ReactNode
}) {
  const esTransferencia = pedido.metodo === 'transferencia'
  const codigoPedido = pedido.id.slice(0, 8).toUpperCase()
  const pasos = PASOS_PAGO[pedido.metodo]

  const whatsappComprobante = `${CONTACTO.whatsapp}?text=${encodeURIComponent(
    `Hola Ikigai Clothes! Acabo de hacer una compra por transferencia.\nPedido: ${codigoPedido}\nImporte: $${pedido.total}\nTe paso el comprobante.`,
  )}`

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <div className="text-center mb-8">
        <div className="bg-success/10 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6">
          <svg className="h-10 w-10 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
        </div>
        <h2 className="text-2xl font-bold">
          {enviado ? '¡Gracias por tu compra!' : '¡Pedido registrado!'}
        </h2>
        <p className="opacity-70 mt-2 text-sm max-w-md mx-auto leading-relaxed">
          {enviado
            ? 'Recibimos tu comprobante y estamos verificando la acreditación. Te escribimos por WhatsApp cuando esté confirmada.'
            : esTransferencia
              ? 'Tu pedido quedó guardado. Completá la transferencia y subí el comprobante para que lo verifiquemos.'
              : 'Tu pedido quedó guardado. Te avisamos por WhatsApp para coordinar la entrega.'}
        </p>
        <div className="inline-flex flex-col items-center mt-4">
          <p className="text-xs opacity-50 mb-1">Número de pedido</p>
          <p className="font-mono text-lg font-bold bg-base-200 rounded-lg px-4 py-2 tracking-wider">
            {codigoPedido}
          </p>
          <p className="text-xs opacity-40 mt-1">
            Guardalo: es lo que vamos a pedir si necesitás consultar algo.
          </p>
        </div>
      </div>

      <div className="mb-6">
        <AvisoReclamoPedido ordenId={pedido.id} email={pedido.email} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-6">
          <section className="bg-base-200 rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-4">Detalle del pedido</h3>

            <ul className="space-y-3 mb-4">
              {pedido.items.map((item, i) => (
                <li key={`${item.producto_id}-${item.talle}-${i}`} className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-lg overflow-hidden bg-neutral-200 flex items-center justify-center shrink-0 border border-line/40">
                    <ImagenSegura
                      src={item.imagen}
                      alt={`${item.nombre}, talle ${item.talle || 'único'}`}
                      loading="lazy"
                      decoding="async"
                      width={48}
                      height={48}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 text-sm min-w-0">
                    <p className="font-medium">{item.nombre}</p>
                    <p className="opacity-50 text-xs">
                      Talle {item.talle} · {item.cantidad} × ${formatearPrecio(item.precio_unitario)}
                    </p>
                  </div>
                  <span className="text-sm font-bold whitespace-nowrap">
                    ${formatearPrecio(item.precio_unitario * item.cantidad)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="border-t border-line pt-3 space-y-2">
              <Fila etiqueta="Subtotal" valor={`$${formatearPrecio(pedido.subtotal)}`} />
              {pedido.descuentoPromociones > 0 && (
                <Fila
                  etiqueta={`Promociones${
                    (pedido.promocionesAplicadas ?? []).length > 0
                      ? `: ${(pedido.promocionesAplicadas ?? []).map((p) => p.nombre).join(', ')}`
                      : ''
                  }`}
                  valor={`-$${formatearPrecio(pedido.descuentoPromociones)}`}
                  clase="text-success font-medium"
                />
              )}
              {pedido.descuentoOutfit > 0 && (
                <Fila
                  etiqueta="Descuento outfit"
                  valor={`-$${formatearPrecio(pedido.descuentoOutfit)}`}
                  clase="text-success font-medium"
                />
              )}
              {pedido.descuentoTransferencia > 0 && (
                <Fila
                  etiqueta="Descuento por transferencia"
                  valor={`-$${formatearPrecio(pedido.descuentoTransferencia)}`}
                  clase="text-success font-medium"
                />
              )}
              {pedido.descuentoCupon > 0 && (
                <Fila
                  etiqueta={`Cupón ${pedido.cuponCodigo ?? ''}`.trim()}
                  valor={`-$${formatearPrecio(pedido.descuentoCupon)}`}
                  clase="text-success font-medium"
                />
              )}
              <Fila
                etiqueta="Envío"
                valor={
                  pedido.retiro || pedido.envioGratis
                    ? 'Sin cargo'
                    : pedido.costoEnvio > 0
                      ? `$${formatearPrecio(pedido.costoEnvio)}`
                      : 'Sin cargo'
                }
              />
              <div className="h-px bg-line my-2" />
              <div className="flex justify-between items-baseline">
                <span className="font-bold">Total</span>
                <span className="text-xl font-bold text-success">
                  ${formatearPrecio(pedido.total)}
                </span>
              </div>
            </div>
          </section>

          <section className="bg-base-200 rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-3">Cómo sigue</h3>
            <ol className="space-y-3">
              {pasos.map((paso, i) => (
                <li key={paso} className="flex gap-3 text-sm">
                  <span className="flex-shrink-0 w-6 h-6 rounded-full bg-neutral text-neutral-content text-xs font-bold flex items-center justify-center">
                    {i + 1}
                  </span>
                  <span className="opacity-80 pt-0.5">{paso}</span>
                </li>
              ))}
            </ol>

            <div className="mt-4 pt-4 border-t border-line flex flex-wrap gap-2">
              <a
                href={esTransferencia ? whatsappComprobante : `${CONTACTO.whatsapp}?text=${encodeURIComponent(`Hola Ikigai Clothes! Consulta sobre el pedido ${codigoPedido}.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm btn-outline"
              >
                Consultar por WhatsApp
              </a>
              <Link to="/catalogo" className="btn btn-sm btn-ghost">
                Seguir comprando
              </Link>
            </div>
          </section>
        </div>

        <div className="lg:col-span-2 space-y-6">
          <section className="bg-base-200 rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-3">Método de pago</h3>
            <p className="text-sm font-medium">{TEXTO_METODO[pedido.metodo].titulo}</p>
            <p className="text-xs opacity-60 mt-1">{TEXTO_METODO[pedido.metodo].resumen}</p>
          </section>

          <section className="bg-base-200 rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-1">Entrega</h3>
            <p className="text-sm font-medium">{pedido.envioLabel}</p>
            {pedido.retiro ? (
              <p className="text-xs opacity-60 mt-1">
                Te contactamos por WhatsApp para coordinar el horario en el showroom.
              </p>
            ) : (
              <p className="text-xs opacity-60 mt-1">
                Envío a domicilio al código postal que cargaste.
              </p>
            )}
          </section>

          {esTransferencia && !enviado && (
            <section className="bg-base-200 rounded-2xl p-5">
              <h3 className="font-semibold text-sm mb-1">Datos de la cuenta</h3>
              <p className="text-xs opacity-60 mb-3">
                Transferí el importe exacto y después subí el comprobante.
              </p>
              <DatosBancarios monto={pedido.total} />
            </section>
          )}

          {esTransferencia && (
            <UploadComprobante
              ordenId={pedido.id}
              ordenToken={pedido.ordenToken}
              enviado={enviado}
              onEnviado={onComprobanteEnviado}
            />
          )}
        </div>
      </div>

      <div className="mt-8">{onVolver()}</div>
    </div>
  )
}

function Fila({ etiqueta, valor, clase = '' }: { etiqueta: string; valor: string; clase?: string }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="opacity-60">{etiqueta}</span>
      <span className={clase}>{valor}</span>
    </div>
  )
}

function UploadComprobante({
  ordenId,
  ordenToken,
  enviado,
  onEnviado,
}: {
  ordenId: string
  ordenToken?: string | null
  enviado: boolean
  onEnviado: () => void
}) {
  const [comprobanteFile, setComprobanteFile] = useState<File | null>(null)
  const [comprobantePreview, setComprobantePreview] = useState<string | null>(null)
  const [subiendo, setSubiendo] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [infoCompresion, setInfoCompresion] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dropRef = useRef<HTMLDivElement>(null)
  const previewUrlRef = useRef<string | null>(null)

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    }
  }, [])

  function actualizarPreview(url: string | null) {
    if (previewUrlRef.current && previewUrlRef.current !== url) {
      URL.revokeObjectURL(previewUrlRef.current)
    }
    previewUrlRef.current = url
    setComprobantePreview(url)
  }

  async function handleFile(file: File) {
    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    if (!validTypes.includes(file.type) && !esImagenSoportada(file)) {
      setUploadError('Formato no válido. Subí JPG, PNG, WEBP, HEIC o PDF.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('El archivo no puede superar 10 MB.')
      return
    }

    let archivoFinal: File = file

    if (esImagenSoportada(file)) {
      try {
        const blob = await comprimirImagen(file)
        archivoFinal = blobToFile(blob, file.name)
        actualizarPreview(URL.createObjectURL(blob))
        setInfoCompresion(`Comprimida a ${tamañoEnKB(blob.size)}`)
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'No se pudo comprimir la imagen.')
        return
      }
    } else {
      actualizarPreview(null)
    }

    setComprobanteFile(archivoFinal)
    setUploadError(null)
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault()
    dropRef.current?.classList.remove('border-primary', 'bg-primary/5')
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }

  function handleDragOver(e: DragEvent) {
    e.preventDefault()
    dropRef.current?.classList.add('border-primary', 'bg-primary/5')
  }

  function handleDragLeave() {
    dropRef.current?.classList.remove('border-primary', 'bg-primary/5')
  }

  async function handleSubirComprobante() {
    if (!comprobanteFile) return
    setSubiendo(true)
    setUploadError(null)

    const { url, error } = await subirComprobante(comprobanteFile, ordenId, ordenToken)
    if (error || !url) {
      setSubiendo(false)
      setUploadError(error ?? 'No se pudo subir el comprobante.')
      return
    }

    const { error: updateError } = await actualizarComprobanteOrden(ordenId, url, ordenToken)
    setSubiendo(false)

    if (updateError) {
      setUploadError('Se subió el archivo pero no se pudo vincular al pedido. Contactanos.')
      return
    }

    onEnviado()
  }

  if (enviado) {
    return (
      <section className="bg-success/10 border border-success/30 rounded-2xl p-5">
        <div className="flex items-start gap-3">
          <svg className="h-6 w-6 text-success shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          <div>
            <p className="font-semibold text-sm">Comprobante recibido</p>
            <p className="text-xs opacity-70 mt-1 leading-relaxed">
              Lo estamos verificando. Te escribimos por WhatsApp cuando el pago se acredite.
            </p>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="bg-base-200 rounded-2xl p-5">
      <h3 className="font-semibold text-sm mb-1">Subir comprobante</h3>
      <p className="text-xs opacity-60 mb-3">
        Es la forma más rápida de que verifiquemos tu pago.
      </p>

      <div
        ref={dropRef}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onClick={() => fileInputRef.current?.click()}
        className="border-2 border-dashed border-base-300 rounded-xl p-5 text-center cursor-pointer hover:border-primary/50 transition-colors"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.heic,.heif,.HEIC,.HEIF"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) handleFile(file)
          }}
        />

        {comprobantePreview ? (
          <ImagenSegura
            src={comprobantePreview}
            alt="Comprobante"
            className="max-h-32 mx-auto rounded-lg"
          />
        ) : comprobanteFile ? (
          <div className="flex items-center justify-center gap-2 text-sm">
            <svg className="h-5 w-5 text-primary shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
            </svg>
            <span className="font-medium truncate max-w-[12rem]">{comprobanteFile.name}</span>
            <button
              type="button"
              className="btn btn-xs btn-ghost text-error shrink-0"
              onClick={(e) => {
                e.stopPropagation()
                setComprobanteFile(null)
                setComprobantePreview(null)
                setInfoCompresion(null)
              }}
            >
              Quitar
            </button>
          </div>
        ) : (
          <>
            <svg className="h-8 w-8 mx-auto opacity-40 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
            </svg>
            <p className="text-sm opacity-60">Arrastrá el comprobante o hacé click</p>
            <p className="text-xs opacity-40 mt-1">JPG, PNG, WEBP, HEIC o PDF — máximo 10 MB</p>
          </>
        )}
      </div>

      {uploadError && <p className="text-error text-xs mt-2">{uploadError}</p>}
      {infoCompresion && <p className="text-success text-xs mt-2">{infoCompresion}</p>}

      <button
        type="button"
        disabled={!comprobanteFile || subiendo}
        onClick={handleSubirComprobante}
        className="btn btn-success btn-block btn-sm mt-4"
      >
        {subiendo ? (
          <span className="loading loading-spinner loading-sm" />
        ) : (
          'Enviar comprobante'
        )}
      </button>
    </section>
  )
}