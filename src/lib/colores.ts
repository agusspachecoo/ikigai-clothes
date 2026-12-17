export const COLORES_SUGERIDOS = [
  'Negro',
  'Blanco',
  'Gris',
  'Beige',
  'Crema',
  'Marrón',
  'Azul',
  'Celeste',
  'Verde',
  'Rojo',
  'Bordó',
  'Rosa',
  'Amarillo',
  'Naranja',
  'Violeta',
]

function claveColor(color: string): string {
  return color
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

/** Normaliza y deduplica nombres de color sin perder el orden original. */
export function normalizarColores(valor: unknown): string[] {
  const crudos = (Array.isArray(valor) ? valor : [valor]).flatMap((item) =>
    typeof item === 'string' ? item.split(',') : [],
  )

  const vistos = new Set<string>()
  const resultado: string[] = []

  for (const crudo of crudos) {
    const color = crudo.trim()
    if (!color) continue
    const clave = claveColor(color)
    if (!clave || vistos.has(clave)) continue
    vistos.add(clave)
    resultado.push(color)
  }

  return resultado
}

export function coloresDelCatalogo(
  productos: { colores?: string[] | null }[],
): string[] {
  const porClave = new Map<string, string>()

  for (const producto of productos) {
    for (const color of normalizarColores(producto.colores)) {
      const clave = claveColor(color)
      if (!porClave.has(clave)) porClave.set(clave, color)
    }
  }

  return [...porClave.values()].sort((a, b) => a.localeCompare(b, 'es'))
}

export function productoCoincideColor(
  producto: { colores?: string[] | null },
  coloresSeleccionados: string[],
): boolean {
  if (coloresSeleccionados.length === 0) return true

  const disponibles = new Set(normalizarColores(producto.colores).map(claveColor))
  return coloresSeleccionados.some((color) => disponibles.has(claveColor(color)))
}

const HEX_POR_COLOR: Record<string, string> = {
  negro: '#111111',
  blanco: '#ffffff',
  'off white': '#fafafa',
  crudo: '#f2ead8',
  crema: '#f5f0e1',
  beige: '#d8c3a5',
  arena: '#d9c7a7',
  natural: '#e8dcc8',
  gris: '#9ca3af',
  'gris claro': '#d1d5db',
  'gris oscuro': '#4b5563',
  plateado: '#c0c0c0',
  marron: '#6b4423',
  chocolate: '#5b3a29',
  camel: '#c19a6b',
  azul: '#2563eb',
  'azul marino': '#1e3a5f',
  'azul petroleo': '#1f4e5f',
  celeste: '#7dd3fc',
  'celeste claro': '#bae6fd',
  verde: '#16a34a',
  'verde militar': '#4b5d3a',
  'verde oliva': '#708238',
  'verde agua': '#7fcfc0',
  rojo: '#dc2626',
  bordo: '#7f1d1d',
  vino: '#6b1f2a',
  rosa: '#ec4899',
  'rosa palo': '#f4c2c2',
  amarillo: '#facc15',
  mostaza: '#d4a017',
  naranja: '#f97316',
  violeta: '#8b5cf6',
  lila: '#c4b5fd',
  purpura: '#7e22ce',
  fucsia: '#d946ef',
  turquesa: '#14b8a6',
  dorado: '#d4af37',
}

const COLOR_SWATCH_FALLBACK = '#d4d4d4'

const CLAVES_POR_LONGITUD = Object.keys(HEX_POR_COLOR).sort((a, b) => b.length - a.length)

/** Devuelve un color CSS (hex) para pintar el swatch de un nombre de color. */
export function colorHex(color: string): string {
  const crudo = color.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(crudo)) return crudo

  const clave = claveColor(crudo)
  if (!clave) return COLOR_SWATCH_FALLBACK
  if (HEX_POR_COLOR[clave]) return HEX_POR_COLOR[clave]

  const parcial = CLAVES_POR_LONGITUD.find((k) => clave.includes(k))
  return parcial ? HEX_POR_COLOR[parcial] : COLOR_SWATCH_FALLBACK
}

/** true si el color es claro y necesita un borde visible en el swatch. */
export function colorEsClaro(hex: string): boolean {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!match) return true

  const valor = match[1]
  const r = parseInt(valor.slice(0, 2), 16)
  const g = parseInt(valor.slice(2, 4), 16)
  const b = parseInt(valor.slice(4, 6), 16)
  const luminancia = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminancia > 0.72
}
