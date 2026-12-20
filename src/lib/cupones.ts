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

/**
 * Único cálculo del descuento de cupón en el cliente. Espejo 1:1 de
 * `supabase/functions/_shared/cupones.ts::calcularDescuento`, que usan
 * `validar-cupon`, `crear-orden` y `create-preference`.
 *
 * La base (`subtotal`) es el subtotal de productos con promociones automáticas
 * ya descontadas (`subtotalPostPromociones`), siempre sin envío. El cupón y el
 * descuento por transferencia se calculan sobre esa misma base, no en cascada.
 */
export function calcularDescuentoCupon(
  cupon: CuponAplicado | null,
  subtotal: number,
): number {
  const base = Number(subtotal) || 0
  if (!cupon || base <= 0) return 0

  const valor = Number(cupon.valor) || 0
  let descuento = cupon.tipo === 'porcentaje' ? (base * valor) / 100 : valor

  if (cupon.descuento_maximo != null) {
    descuento = Math.min(descuento, Number(cupon.descuento_maximo))
  }

  return Math.max(0, Math.min(Math.round(descuento * 100) / 100, base))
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
