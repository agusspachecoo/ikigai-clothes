import { supabase } from './supabase'
import { formatearPrecio } from './precios'

export interface CuponAplicado {
  codigo: string
  descripcion: string | null
  tipo: 'porcentaje' | 'fijo'
  /** Para `porcentaje`, en puntos porcentuales (20 = 20%, no 0.20). Para `fijo`, pesos. */
  valor: number
  /** Tope del descuento en pesos; el backend nunca descuenta más que esto */
  descuento_maximo?: number | null
  minimo_compra?: number
}

export function esCuponAplicado(valor: unknown): valor is CuponAplicado {
  if (!valor || typeof valor !== 'object') return false
  const c = valor as Partial<CuponAplicado>
  if (typeof c.codigo !== 'string' || !c.codigo.trim()) return false
  if (c.tipo !== 'porcentaje' && c.tipo !== 'fijo') return false
  if (!Number.isFinite(Number(c.valor)) || Number(c.valor) < 0) return false
  if (
    c.descuento_maximo !== undefined &&
    c.descuento_maximo !== null &&
    !Number.isFinite(Number(c.descuento_maximo))
  ) {
    return false
  }
  if (
    c.minimo_compra !== undefined &&
    (!Number.isFinite(Number(c.minimo_compra)) || Number(c.minimo_compra) < 0)
  ) {
    return false
  }
  return true
}

export type ResultadoCupon =
  | { ok: true; descuento: number; cupon: CuponAplicado }
  | { ok: false; motivo: string }

/** Texto corto del beneficio del cupón, ej. `30% OFF` o `$5.000 OFF`. */
export function formatearBeneficioCupon(
  cupon: Pick<CuponAplicado, 'tipo' | 'valor'>,
): string {
  const valor = Number(cupon.valor) || 0
  if (cupon.tipo === 'porcentaje') {
    const porcentaje = Number.isInteger(valor)
      ? String(valor)
      : valor.toLocaleString('es-AR', { maximumFractionDigits: 2 })
    return `${porcentaje}% OFF`
  }
  return `$${formatearPrecio(valor)} OFF`
}

/** Línea lista para el resumen: `Cupón IKIGAI (30% OFF)`. */
export function etiquetaCuponResumen(
  cupon: Pick<CuponAplicado, 'codigo' | 'tipo' | 'valor'>,
): string {
  return `Cupón ${cupon.codigo} (${formatearBeneficioCupon(cupon)})`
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
 * Único cálculo del descuento de cupón en el cliente. Espejo 1:1 de
 * `supabase/functions/_shared/cupones.ts::calcularDescuento`, que usan
 * `validar-cupon`, `crear-orden` y `create-preference`.
 *
 * Para cupones porcentuales (`tipo === 'porcentaje'`), redondea a pesos enteros
 * (`Math.round(base * (valor / 100))`) para evitar diferencias de centavos entre
 * pantalla y pasarela de pago. Se aplica por separado sobre la base de lista o
 * sobre la base de transferencia, evitando restar el monto nominal de lista al
 * precio con descuento por transferencia.
 *
 * Para cupones fijos (`tipo === 'fijo'`), respeta `minimo_compra`,
 * `descuento_maximo` y nunca descuenta más que la base (el total no baja de 0).
 */
export function calcularDescuentoCupon(
  cupon: CuponAplicado | null,
  subtotal: number,
  opciones: OpcionesCalculoCupon = {},
): number {
  const base = Number(subtotal) || 0
  if (!cupon || base <= 0) return 0

  const baseMinimo = opciones.subtotalMinimo ?? base
  if (cupon.minimo_compra != null && baseMinimo < Number(cupon.minimo_compra)) {
    return 0
  }

  const valor = Number(cupon.valor) || 0
  let descuento =
    cupon.tipo === 'porcentaje' ? Math.round(base * (valor / 100)) : valor

  if (cupon.descuento_maximo != null) {
    descuento = Math.min(descuento, Number(cupon.descuento_maximo))
  }

  return Math.max(0, Math.min(Math.round(descuento * 100) / 100, base))
}

/**
 * Calcula de forma proporcional el cupón sobre ambas bases (lista y
 * transferencia). Espejo 1:1 de
 * `supabase/functions/_shared/cupones.ts::calcularCuponPorBases`.
 *
 * `descuentoTransferenciaTienda` es fracción (`0.2` = 20%, nunca `20`).
 */
export function calcularCuponPorBases(
  cupon: CuponAplicado | null,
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

  const descuentoLista = calcularDescuentoCupon(cupon, lista, {
    subtotalMinimo: lista,
  })
  const totalLista = Math.max(0, Math.round((lista - descuentoLista) * 100) / 100)

  const descuentoTransferencia = calcularDescuentoCupon(
    cupon,
    subtotalTransferencia,
    { subtotalMinimo: lista },
  )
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

/**
 * Valida un cupón contra la Edge Function `validar-cupon`.
 * Los códigos no tienen política de lectura pública: la validación va por
 * backend justamente para que el navegador no pueda enumerar promociones.
 */
export async function aplicarCupon(codigo: string, subtotal: number): Promise<ResultadoCupon> {
  try {
    const { data, error } = await supabase.functions.invoke('validar-cupon', {
      body: { codigo: codigo.trim().toUpperCase(), subtotal },
    })

    if (error) {
      return { ok: false, motivo: 'No pudimos validar el cupón. Probá de nuevo.' }
    }
    if (!data?.ok) {
      return { ok: false, motivo: data?.motivo ?? 'El cupón no es válido.' }
    }
    if (!esCuponAplicado(data.cupon)) {
      return { ok: false, motivo: 'No pudimos validar el cupón. Probá de nuevo.' }
    }

    return { ok: true, descuento: Number(data.descuento) || 0, cupon: data.cupon }
  } catch {
    return { ok: false, motivo: 'No pudimos validar el cupón. Probá de nuevo.' }
  }
}
