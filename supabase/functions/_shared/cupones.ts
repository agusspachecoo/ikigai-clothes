// ============================================================
// Lógica de cupones compartida entre Edge Functions
// ============================================================

export interface Cupon {
  codigo: string
  descripcion: string | null
  tipo: 'porcentaje' | 'fijo'
  valor: number
  descuento_maximo: number | null
  minimo_compra: number
  usos: number
  usos_max: number | null
  fecha_inicio: string | null
  fecha_fin: string | null
  activo: boolean
}

export interface ResultadoValidacion {
  ok: boolean
  motivo?: string
  descuento: number
  cupon?: Cupon
}

const HOY = () => new Date()

/** Motivo por el que un cupón no se puede aplicar (o string vacío si aplica). */
export function motivoRechazo(c: Cupon, subtotal: number, ahora = HOY()): string {
  if (!c.activo) return 'El cupón no está activo.'
  if (c.fecha_inicio && new Date(c.fecha_inicio) > ahora)
    return 'El cupón todavía no está disponible.'
  if (c.fecha_fin && new Date(c.fecha_fin) < ahora) return 'El cupón venció.'
  if (c.usos_max != null && c.usos >= c.usos_max) return 'El cupón llegó a su límite de usos.'
  if (subtotal < Number(c.minimo_compra))
    return `El cupón aplica desde $${Number(c.minimo_compra).toLocaleString('es-AR')}.`
  return ''
}

export interface ResultadoCuponPorBases {
  subtotalLista: number
  subtotalTransferencia: number
  /** Monto descontado por la tienda al pagar por transferencia (no el cupón). */
  descuentoMetodoTransferencia: number
  /** Descuento del cupón calculado sobre la base de lista. */
  descuentoLista: number
  /** Total tras aplicar el cupón sobre la base de lista. */
  totalLista: number
  /** Descuento del cupón calculado sobre la base de transferencia. */
  descuentoTransferencia: number
  /** Total tras aplicar el cupón sobre la base de transferencia. */
  totalTransferencia: number
}

export interface OpcionesCalculoCupon {
  /**
   * Subtotal usado para validar `minimo_compra` cuando la base de cálculo del
   * descuento (ej. transferencia) es distinta a la base de lista.
   */
  subtotalMinimo?: number
}

/**
 * Descuento en pesos para un cupón sobre un subtotal dado.
 * Espejo 1:1 de `src/lib/cupones.ts::calcularDescuentoCupon`.
 *
 * Para cupones porcentuales (`tipo === 'porcentaje'`), `valor` está en puntos
 * porcentuales (20 = 20%, no 0.20) y se redondea a pesos enteros con
 * `Math.round(base * (valor / 100))`. Se aplica por separado sobre cada base
 * (lista o transferencia), nunca restando el monto nominal de lista al precio
 * con descuento por transferencia.
 *
 * Para cupones fijos (`tipo === 'fijo'`), respeta `minimo_compra`,
 * `descuento_maximo` y nunca descuenta más que la base (el envío nunca entra).
 */
export function calcularDescuento(
  c: Pick<Cupon, 'tipo' | 'valor' | 'descuento_maximo' | 'minimo_compra'>,
  subtotal: number,
  opciones: OpcionesCalculoCupon = {},
): number {
  const base = Number(subtotal) || 0
  if (base <= 0) return 0

  const baseMinimo = opciones.subtotalMinimo ?? base
  if (c.minimo_compra != null && baseMinimo < Number(c.minimo_compra)) {
    return 0
  }

  const valor = Number(c.valor) || 0
  let descuento = c.tipo === 'porcentaje' ? Math.round(base * (valor / 100)) : valor

  if (c.descuento_maximo != null) {
    descuento = Math.min(descuento, Number(c.descuento_maximo))
  }

  // Nunca se descuenta más que el subtotal (el envío nunca entra en el descuento)
  return Math.max(0, Math.min(Math.round(descuento * 100) / 100, base))
}

/**
 * Calcula de forma proporcional el cupón sobre ambas bases (lista y
 * transferencia). Espejo 1:1 de `src/lib/cupones.ts::calcularCuponPorBases`.
 *
 * `descuentoTransferenciaTienda` es fracción (`0.2` = 20%, nunca `20`).
 */
export function calcularCuponPorBases(
  c: Pick<Cupon, 'tipo' | 'valor' | 'descuento_maximo' | 'minimo_compra'> | null,
  subtotalLista: number,
  descuentoTransferenciaTienda: number,
  montoPrecioFijoTransferencia = 0,
): ResultadoCuponPorBases {
  const lista = Math.max(0, Math.round((Number(subtotalLista) || 0) * 100) / 100)
  const pctTransferencia = Math.min(
    1,
    Math.max(0, Number(descuentoTransferenciaTienda) || 0),
  )
  const precioFijoTransf = Math.max(0, Number(montoPrecioFijoTransferencia) || 0)
  const baseDescuentoTransferencia = Math.max(
    0,
    Math.round((lista - precioFijoTransf) * 100) / 100,
  )
  const subtotalTransferencia = Math.max(
    0,
    Math.round(lista - baseDescuentoTransferencia * pctTransferencia),
  )
  const descuentoMetodoTransferencia = Math.max(
    0,
    Math.round((lista - subtotalTransferencia) * 100) / 100,
  )

  const descuentoLista = c
    ? calcularDescuento(c, lista, { subtotalMinimo: lista })
    : 0
  const totalLista = Math.max(0, Math.round((lista - descuentoLista) * 100) / 100)

  const descuentoTransferencia = c
    ? calcularDescuento(c, subtotalTransferencia, { subtotalMinimo: lista })
    : 0
  const totalTransferencia = Math.max(
    0,
    Math.round((subtotalTransferencia - descuentoTransferencia) * 100) / 100,
  )

  return {
    subtotalLista: lista,
    subtotalTransferencia,
    descuentoMetodoTransferencia,
    descuentoLista,
    totalLista,
    descuentoTransferencia,
    totalTransferencia,
  }
}

export function validarCupon(c: Cupon | null, subtotal: number): ResultadoValidacion {
  if (!c) return { ok: false, motivo: 'El cupón no existe.', descuento: 0 }

  const motivo = motivoRechazo(c, subtotal)
  if (motivo) return { ok: false, motivo, descuento: 0 }

  const descuento = calcularDescuento(c, subtotal)
  if (descuento <= 0) return { ok: false, motivo: 'El cupón no aplica a este monto.', descuento: 0 }

  return { ok: true, descuento, cupon: c }
}
