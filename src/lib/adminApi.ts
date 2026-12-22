import { supabase } from './supabase'
import { slugify } from './categorias'
import { normalizarColores } from './colores'
import { convertirHEICaJPEG, esHEIC } from './heic'
import type { ProductoConStock, OutfitConItems, Orden, OrdenItem, Resena } from '../types/database'
import type { Promocion } from './promociones'
import type { ComunidadFoto, Categoria, Banner, Talle, Drop } from '../types/database'

// ============================================
// CATEGORÍAS
// ============================================

export async function getCategoriasAdmin() {
  const { data, error } = await supabase
    .from('categorias')
    .select('*')
    .order('nombre', { ascending: true })
  return { data: (data ?? []) as Categoria[], error: error?.message ?? null }
}

export async function crearCategoria(
  nombre: string,
  imagenUrl: string | null = null,
  destacada = false,
) {
  const base = slugify(nombre) || 'categoria'

  const { data } = await supabase.from('categorias').select('slug')
  const usados = new Set((data ?? []).map((x) => x.slug))

  let slug = base
  let sufijo = 2
  while (usados.has(slug)) slug = `${base}-${sufijo++}`

  const { error } = await supabase
    .from('categorias')
    .insert([{ nombre, slug, imagen_url: imagenUrl || null, destacada }])
  return { error: error?.message ?? null }
}

/** Actualiza nombre e imagen representativa de una categoría. */
export async function actualizarCategoria(
  id: string,
  datos: { nombre?: string; imagen_url?: string | null; destacada?: boolean },
) {
  const payload: Record<string, unknown> = {}
  if (datos.nombre !== undefined) payload.nombre = datos.nombre
  if (datos.imagen_url !== undefined) payload.imagen_url = datos.imagen_url || null
  if (datos.destacada !== undefined) payload.destacada = datos.destacada

  if (Object.keys(payload).length === 0) return { error: null }

  const { error } = await supabase.from('categorias').update(payload).eq('id', id)
  return { error: error?.message ?? null }
}

export async function eliminarCategoria(id: string) {
  const { error } = await supabase.from('categorias').delete().eq('id', id)
  return { error: error?.message ?? null }
}

// ============================================
// TALLES (LISTA MAESTRA)
// ============================================

export async function getTallesAdmin() {
  const { data, error } = await supabase
    .from('talles')
    .select('*')
    .order('orden', { ascending: true })
    .order('nombre', { ascending: true })
  return { data: (data ?? []) as Talle[], error: error?.message ?? null }
}

/** Talles activos, ordenados. Lo usa la tienda para ordenar la curva. */
export async function getTallesPublic() {
  const { data, error } = await supabase
    .from('talles')
    .select('*')
    .eq('activo', true)
    .order('orden', { ascending: true })
  return { data: (data ?? []) as Talle[], error: error?.message ?? null }
}

export async function crearTalle(nombre: string, orden?: number) {
  const payload: Record<string, unknown> = { nombre: nombre.trim() }
  if (orden !== undefined) payload.orden = orden
  const { error } = await supabase.from('talles').insert([payload])
  return { error: error?.message ?? null }
}

export async function actualizarTalle(
  id: string,
  datos: { nombre?: string; orden?: number; activo?: boolean },
) {
  const payload: Record<string, unknown> = {}
  if (datos.nombre !== undefined) payload.nombre = datos.nombre.trim()
  if (datos.orden !== undefined) payload.orden = datos.orden
  if (datos.activo !== undefined) payload.activo = datos.activo

  if (Object.keys(payload).length === 0) return { error: null }

  const { error } = await supabase.from('talles').update(payload).eq('id', id)
  return { error: error?.message ?? null }
}

export async function eliminarTalle(id: string) {
  const { error } = await supabase.from('talles').delete().eq('id', id)
  return { error: error?.message ?? null }
}

// ============================================
// STORAGE (IMÁGENES)
// ============================================

export const BUCKET_IMAGENES = 'product-images'

export type CarpetaImagen =
  | 'productos'
  | 'outfits'
  | 'reviews'
  | 'comunidad'
  | 'showroom'
  | 'quienes-somos'
  | 'categorias'
  | 'banners'

/**
 * Convierte una URL pública de imágenes al path relativo al bucket.
 *
 * Storage espera el path SIN el nombre del bucket: `.remove(['productos/x.webp'])`,
 * no `.remove(['product-images/productos/x.webp'])`.
 */
function pathDeImagen(valor: string): string | null {
  const base = `${BUCKET_IMAGENES}/`
  if (valor.startsWith(base)) return valor.slice(base.length)

  try {
    const url = new URL(valor)
    const marcador = `/object/public/${base}`
    const idx = url.pathname.indexOf(marcador)
    if (idx !== -1) return decodeURIComponent(url.pathname.slice(idx + marcador.length))
  } catch {
    return null
  }
  return null
}

/**
 * Borra una imagen de `product-images` a partir de su URL pública.
 *
 * Pensado para llamarse DESPUÉS de que la fila ya apunta a la nueva imagen. Si
 * se borra antes de guardar y el guardado falla (o el usuario cancela el
 * modal), la fila queda apuntando a un archivo que ya no existe.
 */
export async function eliminarImagen(url: string | null | undefined) {
  const path = url ? pathDeImagen(url) : null
  // `pathDeImagen` devuelve null si la URL no es de este bucket: no se toca nada.
  if (!path) return { error: null }

  const { error } = await supabase.storage.from(BUCKET_IMAGENES).remove([path])
  return { error: error?.message ?? null }
}

/**
 * Sube una imagen ya comprimida.
 *
 * Esta función NO borra nada. Las imágenes viejas se limpian con
 * `eliminarImagen()`, y solo recién después de que la fila en la base ya apunte
 * a la nueva. Encadenar el borrado acá parecía más cómodo pero rompe los
 * formularios: con un modal de edición, subir una foto y cancelar dejaba la
 * fila apuntando a un archivo que ya se había borrado.
 *
 * Antes esta función tenía un `borrarAnterior` que purgaba la carpeta entera.
 * Con `categorias` eso significaba que subir la foto de "Buzos" borraba la de
 * "Remeras", porque todas comparten carpeta. No volver a un borrado por carpeta.
 */
export async function subirImagen(file: File, carpeta: CarpetaImagen = 'productos') {
  // Red de seguridad: nunca subir un HEIC/HEIF tal cual (no se ve en la web).
  // Los flujos normales ya llegan comprimidos a WebP, pero si algún llamador
  // sube el archivo original lo convertimos acá antes de tocar Storage.
  const archivo = esHEIC(file) ? await convertirHEICaJPEG(file) : file
  const ext = archivo.type === 'image/jpeg' ? 'jpg' : 'webp'
  const nombre = `${carpeta}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`

  const { error } = await supabase.storage.from(BUCKET_IMAGENES).upload(nombre, archivo, {
    cacheControl: '3600',
    upsert: false,
    contentType: archivo.type,
  })

  if (error) return { url: null, error: error.message }

  const { data } = supabase.storage.from(BUCKET_IMAGENES).getPublicUrl(nombre)
  return { url: data.publicUrl, error: null }
}

// ============================================
// PRODUCTOS
// ============================================

export async function getProductosAdmin() {
  const { data, error } = await supabase
    .from('productos')
    .select('*, variaciones_stock(*)')
    .order('created_at', { ascending: false })
  return { data: (data ?? []) as ProductoConStock[], error: error?.message ?? null }
}

export interface TalleInput {
  talle: string
  stock_disponible: number
}

export interface ProductoInput {
  id?: string
  nombre: string
  descripcion: string | null
  categoria: string
  precio: number
  precio_transferencia: number | null
  discount_percent: number
  imagenes: string[]
  activo: boolean
  drop_id?: string | null
  talles: TalleInput[]
  sku?: string | null
  grupo_modelo?: string | null
  color_hex?: string | null
  color_nombre?: string | null
  colores?: string[]
  peso_gramos?: number
  largo_cm?: number
  ancho_cm?: number
  alto_cm?: number
}

export async function guardarProducto(input: ProductoInput) {
  // Sin grupo no hay variante: se limpian los campos de color para no dejar
  // datos huérfanos que después agruparían productos por accidente.
  const grupoModelo = input.grupo_modelo?.trim() || null
  const payload = {
    nombre: input.nombre,
    descripcion: input.descripcion || null,
    categoria: input.categoria,
    precio: input.precio,
    precio_transferencia: input.precio_transferencia || null,
    discount_percent: input.discount_percent,
    imagenes: input.imagenes.filter(Boolean),
    activo: input.activo,
    drop_id: input.drop_id ?? null,
    // Vacío o solo espacios se guarda como NULL: el índice único ignora los
    // NULL, así que varios productos pueden quedarse sin SKU.
    sku: input.sku?.trim() || null,
    grupo_modelo: grupoModelo,
    color_hex: grupoModelo ? input.color_hex?.trim() || null : null,
    color_nombre: grupoModelo ? input.color_nombre?.trim() || null : null,
    ...(input.colores !== undefined ? { colores: normalizarColores(input.colores) } : {}),
    ...(input.peso_gramos !== undefined ? { peso_gramos: Math.max(1, Math.round(Number(input.peso_gramos) || 400)) } : {}),
    ...(input.largo_cm !== undefined ? { largo_cm: Math.max(1, Math.round(Number(input.largo_cm) || 30)) } : {}),
    ...(input.ancho_cm !== undefined ? { ancho_cm: Math.max(1, Math.round(Number(input.ancho_cm) || 25)) } : {}),
    ...(input.alto_cm !== undefined ? { alto_cm: Math.max(1, Math.round(Number(input.alto_cm) || 5)) } : {}),
  }

  let productoId = input.id ?? ''

  if (input.id) {
    const { error } = await supabase.from('productos').update(payload).eq('id', input.id)
    if (error) return { id: null, error: error.message }
  } else {
    const { data, error } = await supabase.from('productos').insert([payload]).select('id').single()
    if (error || !data) return { id: null, error: error?.message ?? 'No se pudo crear el producto' }
    productoId = data.id as string
  }

  const variaciones = input.talles
    .filter((t) => t.talle.trim() !== '')
    .map((t) => ({
      talle: t.talle.trim(),
      stock_disponible: Number(t.stock_disponible) || 0,
    }))

  const { error: errVar } = await supabase.rpc('guardar_variantes_stock', {
    p_producto_id: productoId,
    p_variaciones: variaciones,
  })

  const faltaRpc =
    !!errVar &&
    (errVar.code === 'PGRST202' ||
      errVar.code === '42883' ||
      /could not find the function|function .* does not exist/i.test(errVar.message))

  if (errVar && !faltaRpc) {
    return { id: productoId, error: errVar.message }
  }

  if (errVar && faltaRpc) {
    // Compatibilidad mientras la migración 041 no esté aplicada en el entorno.
    const { error: errDel } = await supabase
      .from('variaciones_stock')
      .delete()
      .eq('producto_id', productoId)
    if (errDel) return { id: productoId, error: errDel.message }

    if (variaciones.length > 0) {
      const { error: errIns } = await supabase
        .from('variaciones_stock')
        .insert(variaciones.map((v) => ({ ...v, producto_id: productoId })))
      if (errIns) return { id: productoId, error: errIns.message }
    }
  }

  return { id: productoId, error: null }
}

export async function eliminarProducto(id: string) {
  const { error } = await supabase.from('productos').delete().eq('id', id)
  return { error: error?.message ?? null }
}

export async function setProductoActivo(id: string, activo: boolean) {
  const { error } = await supabase.from('productos').update({ activo }).eq('id', id)
  return { error: error?.message ?? null }
}

// ============================================
// OUTFITS
// ============================================

export async function getOutfitsAdmin() {
  const { data, error } = await supabase
    .from('outfits')
    .select('*, outfit_items(*, producto:productos(*))')
    .order('created_at', { ascending: false })
  return { data: (data ?? []) as OutfitConItems[], error: error?.message ?? null }
}

export interface OutfitInput {
  id?: string
  nombre: string
  descripcion: string
  precio_combo: number
  imagen_portada: string
  activo: boolean
  producto_ids: string[]
}

export async function guardarOutfit(input: OutfitInput) {
  const payload = {
    nombre: input.nombre,
    descripcion: input.descripcion || null,
    precio_combo: input.precio_combo,
    imagen_portada: input.imagen_portada,
    activo: input.activo,
  }

  let outfitId = input.id ?? ''

  if (input.id) {
    const { error } = await supabase.from('outfits').update(payload).eq('id', input.id)
    if (error) return { id: null, error: error.message }
  } else {
    const { data, error } = await supabase.from('outfits').insert([payload]).select('id').single()
    if (error || !data) return { id: null, error: error?.message ?? 'No se pudo crear el outfit' }
    outfitId = data.id as string
  }

  const { error: errDel } = await supabase.from('outfit_items').delete().eq('outfit_id', outfitId)
  if (errDel) return { id: outfitId, error: errDel.message }

  const items = input.producto_ids.map((pid) => ({ outfit_id: outfitId, producto_id: pid }))
  if (items.length > 0) {
    const { error: errIns } = await supabase.from('outfit_items').insert(items)
    if (errIns) return { id: outfitId, error: errIns.message }
  }

  return { id: outfitId, error: null }
}

export async function eliminarOutfit(id: string) {
  const { error } = await supabase.from('outfits').delete().eq('id', id)
  return { error: error?.message ?? null }
}

export async function setOutfitActivo(id: string, activo: boolean) {
  const { error } = await supabase.from('outfits').update({ activo }).eq('id', id)
  return { error: error?.message ?? null }
}


// ============================================
// PROMOCIONES
// ============================================

interface PromocionFilaAdmin {
  id: string
  nombre: string
  descripcion: string | null
  tipo: 'pack' | 'combo'
  descuento_porcentaje: number | null
  precio_fijo: number | null
  prioridad: number
  activo: boolean
  fecha_inicio: string | null
  fecha_fin: string | null
  promocion_grupos:
    | Array<{
        nombre: string | null
        cantidad_requerida: number
        orden: number
        promocion_grupo_productos: Array<{ producto_id: string }> | null
      }>
    | null
}

export interface PromocionGrupoInput {
  nombre: string
  cantidad_requerida: number
  producto_ids: string[]
}

export interface PromocionInput {
  id?: string
  nombre: string
  descripcion: string | null
  tipo: 'pack' | 'combo'
  descuento_porcentaje: number | null
  precio_fijo: number | null
  prioridad: number
  activo: boolean
  fecha_inicio: string | null
  fecha_fin: string | null
  grupos: PromocionGrupoInput[]
}

export async function getPromocionesAdmin() {
  const { data, error } = await supabase
    .from('promociones')
    .select(
      'id, nombre, descripcion, tipo, descuento_porcentaje, precio_fijo, prioridad, activo, fecha_inicio, fecha_fin, promocion_grupos(nombre, cantidad_requerida, orden, promocion_grupo_productos(producto_id))',
    )
    .order('prioridad', { ascending: false })

  const promociones = ((data ?? []) as PromocionFilaAdmin[]).map((fila) => ({
    id: String(fila.id),
    nombre: fila.nombre,
    descripcion: fila.descripcion,
    tipo: fila.tipo,
    descuento_porcentaje: fila.descuento_porcentaje,
    precio_fijo: fila.precio_fijo,
    prioridad: Number(fila.prioridad) || 0,
    activo: fila.activo,
    fecha_inicio: fila.fecha_inicio,
    fecha_fin: fila.fecha_fin,
    grupos: (fila.promocion_grupos ?? [])
      .slice()
      .sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0))
      .map((grupo) => ({
        nombre: grupo.nombre ?? '',
        cantidad_requerida: Number(grupo.cantidad_requerida) || 1,
        orden: Number(grupo.orden) || 0,
        producto_ids: (grupo.promocion_grupo_productos ?? []).map((producto) =>
          String(producto.producto_id),
        ),
      })),
  })) as Promocion[]

  return { data: promociones, error: error?.message ?? null }
}

export async function guardarPromocion(input: PromocionInput) {
  const { data, error } = await supabase.rpc('guardar_promocion', { p_payload: input })
  return { id: typeof data === 'string' ? data : null, error: error?.message ?? null }
}

export async function eliminarPromocion(id: string) {
  const { error } = await supabase.from('promociones').delete().eq('id', id)
  return { error: error?.message ?? null }
}

// ============================================
// DROPS (LANZAMIENTOS)
// ============================================

export type DropConProductos = Drop & {
  productos: ProductoConStock[]
}

export interface DropInput {
  id?: string
  titulo: string
  descripcion: string | null
  fecha_lanzamiento: string
  activo: boolean
}

export async function getDropsAdmin() {
  const { data, error } = await supabase
    .from('drops')
    .select('*, productos(*, variaciones_stock(*))')
    .order('fecha_lanzamiento', { ascending: true })
  return { data: (data ?? []) as DropConProductos[], error: error?.message ?? null }
}

export async function guardarDrop(input: DropInput) {
  const payload = {
    titulo: input.titulo,
    descripcion: input.descripcion || null,
    fecha_lanzamiento: input.fecha_lanzamiento,
    activo: input.activo,
  }

  if (input.id) {
    const { error } = await supabase.from('drops').update(payload).eq('id', input.id)
    return { id: input.id, error: error?.message ?? null }
  }

  const { data, error } = await supabase.from('drops').insert([payload]).select('id').single()
  if (error || !data) return { id: null, error: error?.message ?? 'No se pudo crear el drop' }
  return { id: data.id as string, error: null }
}

export async function eliminarDrop(id: string) {
  const { error } = await supabase.from('drops').delete().eq('id', id)
  return { error: error?.message ?? null }
}

export async function setDropActivo(id: string, activo: boolean) {
  const { error } = await supabase.from('drops').update({ activo }).eq('id', id)
  return { error: error?.message ?? null }
}

// ============================================
// ORDENES
// ============================================

export type OrdenConItems = Orden & {
  orden_items: (OrdenItem & {
    producto: { nombre: string; imagenes?: string[] | null } | null
  })[]
}

export const ESTADOS_ORDEN = ['pendiente', 'pendiente_verificacion', 'pagado', 'enviado', 'entregado', 'cancelado'] as const
export type EstadoOrden = (typeof ESTADOS_ORDEN)[number]

export const ESTADO_LABEL: Record<EstadoOrden, string> = {
  pendiente: 'Pendiente de pago',
  pendiente_verificacion: 'Pendiente de verificación',
  pagado: 'Pagado',
  enviado: 'Enviado',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
}

export async function getOrdenesAdmin() {
  const { data, error } = await supabase
    .from('ordenes')
    .select('*, orden_items(*, producto:productos(nombre, imagenes))')
    .order('created_at', { ascending: false })
  return { data: (data ?? []) as OrdenConItems[], error: error?.message ?? null }
}

export async function actualizarEstadoOrden(id: string, estado: EstadoOrden) {
  // Al marcarla como pagada, el descuento de stock y el consumo del cupón
  // se ejecutan en la Edge Function `admin-estado-orden` (con service_role).
  // Esto evita revocar EXECUTE sobre descontar_stock() al navegador.
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const token = session?.access_token
    if (!token) return { error: 'Sesión de administrador no válida.' }

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
    const res = await fetch(`${supabaseUrl}/functions/v1/admin-estado-orden`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ orden_id: id, estado }),
    })

    const payload = await res.json().catch(() => ({} as unknown))

    if (!res.ok || !(payload as { ok?: boolean }).ok) {
      const err = (payload as { error?: string })?.error ?? 'No se pudo actualizar el pedido.'
      return { error: err }
    }

    return { error: null }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error inesperado al actualizar el pedido.'
    return { error: msg }
  }
}

export async function actualizarComprobanteOrden(
  id: string,
  comprobanteUrl: string,
  ordenToken: string | null | undefined,
  pathToken: string,
) {
  const { data, error } = await supabase.functions.invoke('registrar-comprobante', {
    body: {
      ordenId: id,
      path: comprobanteUrl,
      pathToken,
      ordenToken: ordenToken || undefined,
    },
  })

  if (error) {
    return {
      error: await leerErrorFuncion(error, 'No se pudo vincular el comprobante.'),
    }
  }

  const respuesta = (data ?? {}) as { ok?: boolean; error?: string }
  if (!respuesta.ok) {
    return { error: respuesta.error ?? 'No se pudo vincular el comprobante.' }
  }

  return { error: null }
}

export const BUCKET_COMPROBANTES = 'comprobantes'

export async function subirComprobante(
  file: File,
  ordenId: string,
  ordenToken?: string | null,
) {
  // La Edge Function valida ownership/token y genera el path + signed upload.
  // El bucket ya no tiene policy de INSERT anónimo (migración 028).
  const { data, error } = await supabase.functions.invoke('preparar-comprobante', {
    body: {
      ordenId,
      ordenToken: ordenToken || undefined,
      nombreArchivo: file.name,
    },
  })

  if (error) {
    return {
      url: null,
      pathToken: null,
      error: await leerErrorFuncion(error, 'No se pudo preparar el comprobante.'),
    }
  }

  const preparado = (data ?? {}) as {
    path?: string
    token?: string
    comprobanteUrl?: string
    pathToken?: string
    error?: string
  }
  if (preparado.error || !preparado.path || !preparado.token || !preparado.pathToken) {
    return {
      url: null,
      pathToken: null,
      error: preparado.error ?? 'No se pudo preparar el comprobante.',
    }
  }

  const { error: uploadError } = await supabase.storage
    .from(BUCKET_COMPROBANTES)
    .uploadToSignedUrl(preparado.path, preparado.token, file, {
      contentType: file.type,
      cacheControl: '3600',
    })

  if (uploadError) return { url: null, pathToken: null, error: uploadError.message }

  // El bucket es privado (migración 022): se guarda el path, no una URL pública.
  // Ver `comprobanteFirmado()` para abrirlo. `pathToken` es la firma HMAC que
  // exige `registrar-comprobante` para vincular exactamente este path.
  return {
    url: preparado.comprobanteUrl ?? preparado.path,
    pathToken: preparado.pathToken,
    error: null,
  }
}

async function leerErrorFuncion(
  error: { message: string; context?: Response },
  fallback: string,
): Promise<string> {
  try {
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      const cuerpo = (await ctx.json()) as { error?: string }
      if (cuerpo?.error) return cuerpo.error
    }
  } catch {
    // sin cuerpo legible
  }
  return error.message || fallback
}

const EXPIRACION_COMPROBANTE_SEG = 300

/** Acepta un path (`comprobantes/x.png`) o una URL pública legacy. */
function pathDeComprobante(valor: string): string {
  const base = `${BUCKET_COMPROBANTES}/`
  const limpio = valor.trim()
  if (limpio.startsWith(base)) return limpio.slice(base.length)

  try {
    const url = new URL(limpio)
    const marcador = `/object/public/${base}`
    const idx = url.pathname.indexOf(marcador)
    if (idx !== -1) return decodeURIComponent(url.pathname.slice(idx + marcador.length))
    return limpio
  } catch {
    return limpio
  }
}

/**
 * Genera una signed URL corta para ver el comprobante. El bucket es privado y
 * la lectura la exige `es_admin()`, así que solo el panel puede obtenerla.
 */
export async function comprobanteFirmado(
  valor: string | null | undefined,
): Promise<{ url: string | null; error: string | null }> {
  if (!valor) return { url: null, error: 'La orden no tiene comprobante' }

  const { data, error } = await supabase.storage
    .from(BUCKET_COMPROBANTES)
    .createSignedUrl(pathDeComprobante(valor), EXPIRACION_COMPROBANTE_SEG)

  if (error) return { url: null, error: error.message }
  return { url: data.signedUrl, error: null }
}

// ============================================
// RESEÑAS
// ============================================

export type ResenaConProducto = Resena & { producto: { nombre: string } | null }

export async function getResenasAdmin() {
  const { data, error } = await supabase
    .from('resenas')
    .select('*, producto:productos(nombre)')
    .order('created_at', { ascending: false })
  return { data: (data ?? []) as ResenaConProducto[], error: error?.message ?? null }
}

export async function setResenaAprobada(id: string, aprobado: boolean) {
  const { error } = await supabase.from('resenas').update({ aprobado }).eq('id', id)
  return { error: error?.message ?? null }
}

export async function eliminarResena(id: string) {
  const { error } = await supabase.from('resenas').delete().eq('id', id)
  return { error: error?.message ?? null }
}

// ============================================
// FOTOS DE LA COMUNIDAD
// ============================================

export async function getComunidadFotosAdmin() {
  const { data, error } = await supabase
    .from('comunidad_fotos')
    .select('*')
    .order('orden', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false })
  return { data: (data ?? []) as ComunidadFoto[], error: error?.message ?? null }
}

export async function insertarComunidadFoto(input: {
  nombre_usuario: string
  imagen_url: string
  instagram_handle?: string | null
  orden?: number | null
}) {
  const { error } = await supabase
    .from('comunidad_fotos')
    .insert([{ ...input, aprobado: true }])
  return { error: error?.message ?? null }
}

export async function getComunidadFotosPublic() {
  const { data, error } = await supabase
    .from('comunidad_fotos')
    .select('*')
    .eq('aprobado', true)
    .order('orden', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false })
  return { data: (data ?? []) as ComunidadFoto[], error: error?.message ?? null }
}

export async function setComunidadFotoAprobada(id: string, aprobado: boolean) {
  const { error } = await supabase.from('comunidad_fotos').update({ aprobado }).eq('id', id)
  return { error: error?.message ?? null }
}

export async function eliminarComunidadFoto(id: string) {
  const { error } = await supabase.from('comunidad_fotos').delete().eq('id', id)
  return { error: error?.message ?? null }
}

// ============================================
// BANNERS (CARRUSEL HERO)
// ============================================

export interface BannerInput {
  imagen_url: string
  /** Versión vertical para mobile. Si queda vacía se usa imagen_url. */
  imagen_mobile?: string | null
  titulo?: string | null
  /** Texto del botón CTA. Vacío usa "Ver catálogo". */
  texto_boton?: string | null
  link_url?: string | null
}

export async function getBannersPublic() {
  const { data, error } = await supabase
    .from('banners')
    .select('*')
    .eq('activo', true)
    .order('orden', { ascending: true })
  return { data: (data ?? []) as Banner[], error: error?.message ?? null }
}

export async function getBannersAdmin() {
  const { data, error } = await supabase
    .from('banners')
    .select('*')
    .order('orden', { ascending: true })
  return { data: (data ?? []) as Banner[], error: error?.message ?? null }
}

export async function guardarBanners(items: BannerInput[]) {
  // Agregamos un filtro válido para que Supabase permita el borrado general
  const { error: errDel } = await supabase.from('banners').delete().not('id', 'is', null)
  if (errDel) return { error: errDel.message }

  const limpios = items.filter((i) => i.imagen_url.trim() !== '')
  if (limpios.length === 0) return { error: null }

  const rows = limpios.map((item, orden) => ({
    imagen_url: item.imagen_url.trim(),
    imagen_mobile: item.imagen_mobile?.trim() || null,
    titulo: item.titulo?.trim() || null,
    texto_boton: item.texto_boton?.trim() || null,
    link_url: item.link_url?.trim() || null,
    orden,
    activo: true,
  }))

  const { error } = await supabase.from('banners').insert(rows)
  return { error: error?.message ?? null }
}
