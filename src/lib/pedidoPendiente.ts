import type { ResumenPedido } from './resumenPedido'

const CLAVE = 'ikigai:checkout:pedido-pendiente'
const TTL_MS = 30 * 60 * 1000

export interface PedidoPendiente {
  clave: string
  ordenId: string
  ordenToken: string | null
  resumen: ResumenPedido
  expiraEn: number
}

export interface FirmaPedido {
  cliente_nombre: string
  cliente_email: string
  cliente_telefono: string
  cliente_dni: string
  direccion: string
  codigo_postal: string
  metodo_pago: string
  costo_envio: number
  cupon_codigo: string | null
  items: Array<{ producto_id: string; talle: string; cantidad: number }>
  envio?: {
    metodo: string
    carrier?: string
    service_type?: string | null
  }
}

/**
 * Huella estable del intento de compra. Si el comprador reintenta con los
 * mismos datos y el mismo carrito, reutilizamos la orden pendiente en vez de
 * crear otra que vuelva a reservar stock.
 */
export function clavePedido(firma: FirmaPedido): string {
  const items = firma.items
    .map((i) => ({
      producto_id: String(i.producto_id),
      talle: String(i.talle).trim(),
      cantidad: Number(i.cantidad),
    }))
    .sort((a, b) =>
      `${a.producto_id}|${a.talle}`.localeCompare(`${b.producto_id}|${b.talle}`),
    )

  return JSON.stringify({
    cliente_nombre: firma.cliente_nombre,
    cliente_email: firma.cliente_email.toLowerCase(),
    cliente_telefono: firma.cliente_telefono,
    cliente_dni: firma.cliente_dni,
    direccion: firma.direccion,
    codigo_postal: firma.codigo_postal,
    metodo_pago: firma.metodo_pago,
    costo_envio: Number(firma.costo_envio),
    cupon_codigo: firma.cupon_codigo ?? null,
    items,
    envio: firma.envio
      ? {
          metodo: firma.envio.metodo,
          carrier: firma.envio.carrier ?? null,
          service_type: firma.envio.service_type ?? null,
        }
      : null,
  })
}

export function guardarPedidoPendiente(
  pedido: Omit<PedidoPendiente, 'expiraEn'> & { expiraEn?: number },
): void {
  try {
    const datos: PedidoPendiente = {
      ...pedido,
      expiraEn: pedido.expiraEn ?? Date.now() + TTL_MS,
    }
    sessionStorage.setItem(CLAVE, JSON.stringify(datos))
  } catch {
    // Sin storage el checkout sigue funcionando; solo no se reutiliza la orden.
  }
}

export function leerPedidoPendienteActual(ahora = Date.now()): PedidoPendiente | null {
  try {
    const crudo = sessionStorage.getItem(CLAVE)
    if (!crudo) return null
    const datos = JSON.parse(crudo) as Partial<PedidoPendiente>
    if (
      !datos ||
      typeof datos.ordenId !== 'string' ||
      !datos.ordenId ||
      typeof datos.clave !== 'string' ||
      typeof datos.expiraEn !== 'number' ||
      !datos.resumen ||
      typeof datos.resumen !== 'object'
    ) {
      sessionStorage.removeItem(CLAVE)
      return null
    }
    if (datos.expiraEn <= ahora) {
      sessionStorage.removeItem(CLAVE)
      return null
    }
    return {
      clave: datos.clave,
      ordenId: datos.ordenId,
      ordenToken: typeof datos.ordenToken === 'string' ? datos.ordenToken : null,
      resumen: datos.resumen as ResumenPedido,
      expiraEn: datos.expiraEn,
    }
  } catch {
    return null
  }
}

export function leerPedidoPendiente(clave: string, ahora = Date.now()): PedidoPendiente | null {
  const pendiente = leerPedidoPendienteActual(ahora)
  if (!pendiente || pendiente.clave !== clave) return null
  return pendiente
}

export function limpiarPedidoPendiente(): void {
  try {
    sessionStorage.removeItem(CLAVE)
  } catch {
    // ignorar storage bloqueado
  }
}
