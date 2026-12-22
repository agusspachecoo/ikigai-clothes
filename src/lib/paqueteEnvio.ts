// ============================================================
// IKIGAI CLOTHES - Peso por categoría y consolidación de bultos
// ============================================================
// Espejo 1:1 de `supabase/functions/_shared/paqueteEnvio.ts`.
// Usado en admin, checkout y Edge Functions (cotizar-envio, crear-orden,
// micorreo-envio) para enviar dimensiones y pesos consistentes a MiCorreo.

export const DEF_PESO_G = 400
export const DEF_LARGO_CM = 30
export const DEF_ANCHO_CM = 25
export const DEF_ALTO_CM = 5

export const EMPAQUE_BOLSA_G = 50
export const EMPAQUE_CAJA_G = 250
export const UMBRAL_CAJA_PRENDAS = 5

/** Límite máximo de peso aceptado por MiCorreo (25 kg = 25.000 g). */
export const PESO_MAX_ENVIO_G = 25_000
/** Límite máximo por lado en cm aceptado por MiCorreo. */
export const MEDIDA_MAX_CM = 150
/** Alto máximo antes de ensanchar la caja para reflejar un bulto real. */
const ALTO_MAX_PILA_CM = 40

export interface MedidasEnvio {
  peso_gramos: number
  largo_cm: number
  ancho_cm: number
  alto_cm: number
}

export interface PresetEnvioCategoria extends MedidasEnvio {
  id: string
  etiqueta: string
}

export const MEDIDAS_ENVIO_DEFAULT: MedidasEnvio = {
  peso_gramos: DEF_PESO_G,
  largo_cm: DEF_LARGO_CM,
  ancho_cm: DEF_ANCHO_CM,
  alto_cm: DEF_ALTO_CM,
}

export const PRESETS_ENVIO_CATEGORIA: PresetEnvioCategoria[] = [
  { id: 'remera', etiqueta: 'Remera / Camisa (400 g)', peso_gramos: 400, largo_cm: 30, ancho_cm: 25, alto_cm: 5 },
  { id: 'malla', etiqueta: 'Traje de baño / Malla (400 g)', peso_gramos: 400, largo_cm: 28, ancho_cm: 22, alto_cm: 4 },
  { id: 'bermuda', etiqueta: 'Bermuda (700 g)', peso_gramos: 700, largo_cm: 32, ancho_cm: 26, alto_cm: 5 },
  { id: 'buzo', etiqueta: 'Buzo (800 g)', peso_gramos: 800, largo_cm: 36, ancho_cm: 30, alto_cm: 8 },
  { id: 'pantalon', etiqueta: 'Pantalón (1000 g)', peso_gramos: 1000, largo_cm: 35, ancho_cm: 28, alto_cm: 6 },
]

export interface ItemPaqueteEnvio {
  cantidad: number
  categoria?: string | null
  peso_gramos?: number | null
  largo_cm?: number | null
  ancho_cm?: number | null
  alto_cm?: number | null
}

export interface DimensionesEnvioEnteras {
  /** Peso total en gramos (entero). */
  weight: number
  /** Alto en cm (entero). */
  height: number
  /** Ancho en cm (entero). */
  width: number
  /** Largo en cm (entero). */
  length: number
}

export interface PackageSummary {
  totalItems: number
  weightGrams: number
  dimensions: DimensionesEnvioEnteras
  empaque: 'bolsa' | 'caja'
  source?: 'db' | 'fallback_categoria' | 'local'
}

export interface ItemClavePaquete {
  producto_id: string
  talle?: string | null
  cantidad: number
  peso_gramos?: number | null
}

/**
 * Clave determinística del carrito para invalidar/recalcular cotizaciones de
 * envío cuando cambia el producto, talle, cantidad o peso en gramos.
 */
export function clavePaqueteItems(items: ItemClavePaquete[]): string {
  return items
    .map((i) => ({
      id: String(i.producto_id ?? '').trim(),
      talle: String(i.talle ?? '').trim(),
      cantidad: Math.max(0, Math.floor(Number(i.cantidad) || 0)),
      peso: positivoEntero(i.peso_gramos) ?? 0,
    }))
    .filter((i) => i.id && i.cantidad > 0)
    .sort((a, b) => `${a.id}:${a.talle}`.localeCompare(`${b.id}:${b.talle}`))
    .map((i) => `${i.id}:${i.talle}:${i.cantidad}:${i.peso}`)
    .join('|')
}

export function resumenPaqueteEnvio(
  paquete: PaqueteEnvio,
  source?: PackageSummary['source'],
): PackageSummary {
  return {
    totalItems: paquete.cantidadPrendas,
    weightGrams: paquete.weight,
    dimensions: {
      weight: paquete.weight,
      height: paquete.height,
      width: paquete.width,
      length: paquete.length,
    },
    empaque: paquete.empaque,
    ...(source ? { source } : {}),
  }
}

export interface PaqueteEnvio extends DimensionesEnvioEnteras {
  /** Suma de peso de productos sin empaque, en gramos. */
  pesoProductos: number
  /** Peso de empaque: 50 g bolsa, 250 g caja (> 5 prendas). */
  pesoEmpaque: number
  empaque: 'bolsa' | 'caja'
  cantidadPrendas: number
  /** `true` si el peso total supera 25.000 g y debe cotizarse por WhatsApp. */
  requiereCotizacionManual: boolean
  descripcion: string
}

function normalizarTexto(valor: string | null | undefined): string {
  return String(valor ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function positivoEntero(valor: unknown): number | null {
  const n = Number(valor)
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.round(n)
}

/** Devuelve el preset de peso y medidas según el nombre de categoría. */
export function presetEnvioPorCategoria(
  categoria: string | null | undefined,
): MedidasEnvio | null {
  const norm = normalizarTexto(categoria)
  if (!norm) return null

  if (/pantalon/.test(norm)) {
    return { peso_gramos: 1000, largo_cm: 35, ancho_cm: 28, alto_cm: 6 }
  }
  if (/bermuda/.test(norm)) {
    return { peso_gramos: 700, largo_cm: 32, ancho_cm: 26, alto_cm: 5 }
  }
  if (/buzo/.test(norm)) {
    return { peso_gramos: 800, largo_cm: 36, ancho_cm: 30, alto_cm: 8 }
  }
  if (/(traje\s+de\s+bano|malla)/.test(norm)) {
    return { peso_gramos: 400, largo_cm: 28, ancho_cm: 22, alto_cm: 4 }
  }
  if (/(remera|camisa)/.test(norm)) {
    return { peso_gramos: 400, largo_cm: 30, ancho_cm: 25, alto_cm: 5 }
  }

  return null
}

/** Resuelve peso y medidas de una prenda usando sus datos, preset o defaults. */
export function resolverMedidasItem(item: ItemPaqueteEnvio): MedidasEnvio {
  const preset = presetEnvioPorCategoria(item.categoria) ?? MEDIDAS_ENVIO_DEFAULT
  return {
    peso_gramos: positivoEntero(item.peso_gramos) ?? preset.peso_gramos,
    largo_cm: positivoEntero(item.largo_cm) ?? preset.largo_cm,
    ancho_cm: positivoEntero(item.ancho_cm) ?? preset.ancho_cm,
    alto_cm: positivoEntero(item.alto_cm) ?? preset.alto_cm,
  }
}

/**
 * Consolida un listado de prendas en un único bulto listo para MiCorreo:
 * - Suma `peso_gramos * cantidad` + 50 g bolsa (o 250 g caja si > 5 prendas).
 * - Calcula dimensiones enteras consolidadas según volumen/cantidad.
 * - Si el peso total supera 25.000 g (25 kg), devuelve
 *   `requiereCotizacionManual: true` para derivar a WhatsApp.
 */
export function calcularPaqueteEnvio(items: ItemPaqueteEnvio[]): PaqueteEnvio {
  let cantidadPrendas = 0
  let pesoProductos = 0
  let maxLargo = 0
  let maxAncho = 0
  let maxAlto = 0
  let volumenTotal = 0

  for (const item of items) {
    const cantidad = Math.max(0, Math.floor(Number(item.cantidad) || 0))
    if (cantidad <= 0) continue

    const m = resolverMedidasItem(item)
    cantidadPrendas += cantidad
    pesoProductos += m.peso_gramos * cantidad
    maxLargo = Math.max(maxLargo, m.largo_cm)
    maxAncho = Math.max(maxAncho, m.ancho_cm)
    maxAlto = Math.max(maxAlto, m.alto_cm)
    volumenTotal += m.largo_cm * m.ancho_cm * m.alto_cm * cantidad
  }

  if (cantidadPrendas === 0) {
    return {
      weight: 0,
      height: DEF_ALTO_CM,
      width: DEF_ANCHO_CM,
      length: DEF_LARGO_CM,
      pesoProductos: 0,
      pesoEmpaque: 0,
      empaque: 'bolsa',
      cantidadPrendas: 0,
      requiereCotizacionManual: false,
      descripcion: '',
    }
  }

  const empaque: 'bolsa' | 'caja' =
    cantidadPrendas > UMBRAL_CAJA_PRENDAS ? 'caja' : 'bolsa'
  const pesoEmpaque = empaque === 'caja' ? EMPAQUE_CAJA_G : EMPAQUE_BOLSA_G
  const weight = Math.round(pesoProductos + pesoEmpaque)

  let length = Math.min(MEDIDA_MAX_CM, Math.max(1, Math.ceil(maxLargo)))
  let width = Math.min(MEDIDA_MAX_CM, Math.max(1, Math.ceil(maxAncho)))
  let height = Math.max(
    Math.ceil(maxAlto),
    Math.ceil(volumenTotal / Math.max(1, length * width)),
  )

  // Cuando se apila demasiado alto en compras grandes, ensanchamos la base de
  // la caja en pasos de 10 cm para reflejar un bulto real y su peso volumétrico.
  while (height > ALTO_MAX_PILA_CM && (length < MEDIDA_MAX_CM || width < MEDIDA_MAX_CM)) {
    if (width < length && width < MEDIDA_MAX_CM) {
      width = Math.min(MEDIDA_MAX_CM, width + 10)
    } else if (length < MEDIDA_MAX_CM) {
      length = Math.min(MEDIDA_MAX_CM, length + 10)
    } else {
      width = Math.min(MEDIDA_MAX_CM, width + 10)
    }
    height = Math.ceil(volumenTotal / Math.max(1, length * width))
  }

  if (width > length) {
    const tmp = length
    length = width
    width = tmp
  }

  height = Math.min(MEDIDA_MAX_CM, Math.max(1, Math.ceil(height)))
  const requiereCotizacionManual = weight > PESO_MAX_ENVIO_G
  const pesoKg = (weight / 1000).toFixed(2)
  const descripcion = `${empaque === 'caja' ? 'Caja' : 'Bolsa'} ${length}×${width}×${height} cm (${pesoKg} kg)`

  return {
    weight,
    height,
    width,
    length,
    pesoProductos: Math.round(pesoProductos),
    pesoEmpaque,
    empaque,
    cantidadPrendas,
    requiereCotizacionManual,
    descripcion,
  }
}
