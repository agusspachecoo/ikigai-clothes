import type { DropResumen } from '../types/database'

/**
 * Relación `drops` que se embebe en las consultas públicas de productos.
 * Trae la fecha de lanzamiento y el estado para poder descartar en el
 * frontend los productos de drops futuros o desactivados.
 */
export const DROP_EMBED = 'drop:drops(id, fecha_lanzamiento, activo)'

type ProductoConDrop = {
  drop?: DropResumen | DropResumen[] | null
}

function dropDe(producto: ProductoConDrop): DropResumen | null {
  const drop = producto.drop
  if (Array.isArray(drop)) return drop[0] ?? null
  return drop ?? null
}

/** `true` si el producto pertenece a un drop activo que aún no se lanzó. */
export function esDropFuturo(producto: ProductoConDrop): boolean {
  const drop = dropDe(producto)
  if (!drop || !drop.activo) return false
  const fecha = new Date(drop.fecha_lanzamiento).getTime()
  return Number.isFinite(fecha) && fecha > Date.now()
}

/** `true` si el producto pertenece a un drop desactivado. */
export function esDropInactivo(producto: ProductoConDrop): boolean {
  const drop = dropDe(producto)
  return Boolean(drop && !drop.activo)
}

/**
 * Un producto se puede mostrar en las vistas públicas si no pertenece a un
 * drop desactivado ni a un drop futuro todavía no lanzado.
 */
export function esProductoPublicable(producto: ProductoConDrop): boolean {
  return !esDropInactivo(producto) && !esDropFuturo(producto)
}

/**
 * Descarta los productos que no deben mostrarse en las vistas públicas. La
 * RLS también los oculta, pero este filtro protege la UI ante respuestas
 * cacheadas, sesiones admin o variantes que sí traen el drop embebido.
 */
export function filtrarProductosPublicables<T extends ProductoConDrop>(productos: T[]): T[] {
  return productos.filter(esProductoPublicable)
}
