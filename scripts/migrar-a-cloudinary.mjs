#!/usr/bin/env node
/**
 * Migra las tablas de Ikigai Clothes a un proyecto Supabase nuevo y mueve las
 * imágenes públicas de Supabase Storage a Cloudinary.
 *
 * Requiere Node 18+ (fetch/FormData/Blob globales). No usa dependencias npm.
 *
 * Variables de entorno (también se leen de .env.local / .env / .env.migracion):
 *   OLD_SUPABASE_URL / OLD_SUPABASE_SERVICE_KEY
 *   NEW_SUPABASE_URL / NEW_SUPABASE_SERVICE_KEY
 *   CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET
 *
 * Opcionales:
 *   MIGRAR_BUCKETS=product-images     Buckets públicos a migrar (coma separada)
 *   MIGRAR_TABLAS=productos,ordenes   Subconjunto de tablas (coma separada)
 *   OMITIR_TABLAS=perfiles,favoritos  Tablas a saltear
 *   MIGRACION_MAPA=ruta.json          Archivo de URLs ya migradas (reanudable)
 */

import crypto from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

// ============================================================
// CONFIGURACIÓN
// ============================================================

function cargarEnvLocal() {
  for (const nombre of ['.env.local', '.env', '.env.migracion']) {
    const ruta = path.join(ROOT, nombre)
    if (!existsSync(ruta)) continue

    const contenido = readFileSync(ruta, 'utf8')
    for (const linea of contenido.split(/\r?\n/)) {
      const match = linea.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
      if (!match) continue
      const [, clave, valorCrudo] = match
      if (process.env[clave] !== undefined) continue

      let valor = valorCrudo.trim()
      if (
        (valor.startsWith('"') && valor.endsWith('"')) ||
        (valor.startsWith("'") && valor.endsWith("'"))
      ) {
        valor = valor.slice(1, -1)
      }
      process.env[clave] = valor
    }
  }
}

function limpiarUrl(valor) {
  return String(valor ?? '').trim().replace(/\/+$/, '')
}

function requerido(nombres) {
  for (const nombre of nombres) {
    const valor = String(process.env[nombre] ?? '').trim()
    if (valor) return valor
  }
  throw new Error(`Falta la variable de entorno: ${nombres.join(' o ')}`)
}

function cargarConfig() {
  cargarEnvLocal()

  const config = {
    oldUrl: limpiarUrl(requerido(['OLD_SUPABASE_URL'])),
    oldKey: requerido(['OLD_SUPABASE_SERVICE_KEY', 'OLD_SUPABASE_SERVICE_ROLE_KEY']),
    newUrl: limpiarUrl(requerido(['NEW_SUPABASE_URL'])),
    newKey: requerido(['NEW_SUPABASE_SERVICE_KEY', 'NEW_SUPABASE_SERVICE_ROLE_KEY']),
    cloudName: requerido(['CLOUDINARY_CLOUD_NAME']),
    cloudKey: requerido(['CLOUDINARY_API_KEY']),
    cloudSecret: requerido(['CLOUDINARY_API_SECRET']),
  }

  for (const [nombre, url] of [
    ['OLD_SUPABASE_URL', config.oldUrl],
    ['NEW_SUPABASE_URL', config.newUrl],
  ]) {
    try {
      new URL(url)
    } catch {
      throw new Error(`${nombre} no es una URL válida: ${url}`)
    }
  }

  return config
}

// ============================================================
// TABLAS (orden respetando FKs)
// ============================================================

const TABLAS = [
  { nombre: 'categorias', pk: 'id' },
  { nombre: 'talles', pk: 'id' },
  { nombre: 'drops', pk: 'id' },
  { nombre: 'productos', pk: 'id' },
  { nombre: 'variaciones_stock', pk: 'id' },
  { nombre: 'outfits', pk: 'id' },
  { nombre: 'outfit_items', pk: 'id' },
  { nombre: 'banners', pk: 'id' },
  { nombre: 'cupones', pk: 'id' },
  { nombre: 'promociones', pk: 'id' },
  { nombre: 'promocion_grupos', pk: 'id' },
  { nombre: 'promocion_grupo_productos', pk: 'id' },
  { nombre: 'config_tienda', pk: 'clave' },
  { nombre: 'perfiles', pk: 'id' },
  { nombre: 'ordenes', pk: 'id' },
  { nombre: 'orden_items', pk: 'id' },
  { nombre: 'resenas', pk: 'id' },
  { nombre: 'comunidad_fotos', pk: 'id' },
  { nombre: 'favoritos', pk: 'id' },
  { nombre: 'suscriptores_newsletter', pk: 'id' },
  { nombre: 'reservas_stock', pk: 'id' },
  { nombre: 'cupon_reservas', pk: 'orden_id' },
]

const ALIAS_TABLAS = {
  configuracion: 'config_tienda',
  pedidos: 'ordenes',
  comunidad: 'comunidad_fotos',
}

function listaEnv(nombre) {
  return String(process.env[nombre] ?? '')
    .split(',')
    .map((valor) => valor.trim())
    .filter(Boolean)
}

// ============================================================
// ESTADO / MAPA
// ============================================================

const config = cargarConfig()
const rutaMapa =
  process.env.MIGRACION_MAPA || path.join(__dirname, 'migrar-a-cloudinary.map.json')

const mapa = {}
const fallosImagen = new Set()
const errores = []
const advertencias = []
const bucketsPermitidos = new Set(
  (listaEnv('MIGRAR_BUCKETS').length ? listaEnv('MIGRAR_BUCKETS') : ['product-images']).map(
    (bucket) => bucket.trim(),
  ),
)
const tablasPermitidas = new Set(listaEnv('MIGRAR_TABLAS').map((t) => ALIAS_TABLAS[t] ?? t))
const tablasOmitidas = new Set(listaEnv('OMITIR_TABLAS').map((t) => ALIAS_TABLAS[t] ?? t))

const stats = {
  tablas: {},
  imagenesMigradas: 0,
  imagenesYaMigradas: 0,
  imagenesOmitidas: 0,
  erroresImagenes: 0,
}

async function cargarMapa() {
  try {
    const contenido = await readFile(rutaMapa, 'utf8')
    const datos = JSON.parse(contenido)
    if (datos && typeof datos === 'object' && !Array.isArray(datos)) {
      Object.assign(mapa, datos)
    }
    console.log(`Mapa cargado: ${Object.keys(mapa).length} imágenes ya migradas.`)
  } catch {
    // Primera corrida o archivo corrupto: se empieza vacío.
  }
}

async function guardarMapa() {
  await mkdir(path.dirname(rutaMapa), { recursive: true })
  const temporal = `${rutaMapa}.tmp`
  await writeFile(temporal, JSON.stringify(mapa, null, 2), 'utf8')
  await rename(temporal, rutaMapa)
}

// ============================================================
// CLOUDINARY (subida firmada, sin transformaciones)
// ============================================================

function firmarCloudinary(params, secreto) {
  const aFirmar = Object.keys(params)
    .sort()
    .map((clave) => `${clave}=${params[clave]}`)
    .join('&')
  return crypto.createHash('sha1').update(`${aFirmar}${secreto}`).digest('hex')
}

const MIME_POR_EXTENSION = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.tiff': 'image/tiff',
  '.pdf': 'application/pdf',
}

function mimePorExtension(ruta) {
  const extension = path.extname(ruta).toLowerCase()
  return MIME_POR_EXTENSION[extension] ?? 'application/octet-stream'
}

function carpetaDeRuta(rutaObjeto) {
  const primera = rutaObjeto.split('/')[0] || 'migracion'
  return primera.replace(/[^a-zA-Z0-9_-]/g, '-') || 'migracion'
}

async function subirCloudinary({ buffer, contentType, filename, carpeta }) {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const folder = `ikigai/${carpeta}`
  const params = {
    folder,
    timestamp,
    unique_filename: 'true',
    use_filename: 'true',
  }
  const signature = firmarCloudinary(params, config.cloudSecret)

  const form = new FormData()
  form.append('file', new Blob([buffer], { type: contentType }), filename)
  form.append('api_key', config.cloudKey)
  form.append('timestamp', timestamp)
  form.append('signature', signature)
  form.append('folder', folder)
  form.append('unique_filename', 'true')
  form.append('use_filename', 'true')

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${config.cloudName}/auto/upload`,
    {
      method: 'POST',
      body: form,
    },
  )
  const data = await res.json().catch(() => null)

  if (!res.ok || !data?.secure_url) {
    const detalle = data?.error?.message ?? `HTTP ${res.status}`
    throw new Error(`Cloudinary: ${detalle}`)
  }

  return data.secure_url
}

// ============================================================
// STORAGE (descarga del original)
// ============================================================

const PATRONES_STORAGE = [
  /^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/,
  /^\/storage\/v1\/object\/authenticated\/([^/]+)\/(.+)$/,
  /^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/,
  /^\/storage\/v1\/render\/image\/(?:public|authenticated)\/([^/]+)\/(.+)$/,
]

function parsearUrlStorage(valor) {
  let url
  try {
    url = new URL(valor)
  } catch {
    return null
  }

  const oldHost = new URL(config.oldUrl).hostname
  if (url.hostname !== oldHost && !url.hostname.endsWith('.supabase.co')) return null

  let pathname
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    pathname = url.pathname
  }

  for (const patron of PATRONES_STORAGE) {
    const match = patron.exec(pathname)
    if (match) {
      return {
        bucket: match[1],
        ruta: match[2].replace(/^\/+/, ''),
      }
    }
  }
  return null
}

async function descargarObjeto(bucket, rutaObjeto, urlOriginal) {
  const segmentos = rutaObjeto
    .split('/')
    .map((segmento) => encodeURIComponent(segmento))
    .join('/')
  const urlDescarga = `${config.oldUrl}/storage/v1/object/${encodeURIComponent(
    bucket,
  )}/${segmentos}`

  let res = await fetch(urlDescarga, {
    headers: {
      apikey: config.oldKey,
      Authorization: `Bearer ${config.oldKey}`,
    },
  })

  if (!res.ok) {
    // Fallback para URLs públicas que el endpoint autenticado no sirva.
    res = await fetch(urlOriginal)
  }

  if (!res.ok) {
    throw new Error(
      `No se pudo descargar ${bucket}/${rutaObjeto}: HTTP ${res.status}`,
    )
  }

  const contentType =
    (res.headers.get('content-type') || '').split(';')[0].trim() ||
    mimePorExtension(rutaObjeto)

  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    contentType,
  }
}

// ============================================================
// REEMPLAZO RECURSIVO DE URLs
// ============================================================

const RE_URL_STORAGE =
  /https?:\/\/[^\s"'<>]+?\/storage\/v1\/(?:object|render\/image)\/(?:public|authenticated|sign)\/[^\s"'<>]+/g

async function migrarUrlStorage(urlOriginal) {
  const parseada = parsearUrlStorage(urlOriginal)
  if (!parseada) return null

  const { bucket, ruta } = parseada
  if (bucket === 'comprobantes' || !bucketsPermitidos.has(bucket)) {
    stats.imagenesOmitidas += 1
    return null
  }

  const clave = `${bucket}/${ruta}`
  if (mapa[clave]) {
    stats.imagenesYaMigradas += 1
    return mapa[clave]
  }
  if (fallosImagen.has(clave)) {
    stats.erroresImagenes += 1
    return null
  }

  try {
    const { buffer, contentType } = await descargarObjeto(bucket, ruta, urlOriginal)
    const filename = path.basename(ruta) || `archivo-${Date.now()}`
    const carpeta = carpetaDeRuta(ruta)

    const nuevaUrl = await subirCloudinary({
      buffer,
      contentType,
      filename,
      carpeta,
    })

    mapa[clave] = nuevaUrl
    await guardarMapa()
    stats.imagenesMigradas += 1
    console.log(`  ✓ ${clave} → ${nuevaUrl}`)
    return nuevaUrl
  } catch (err) {
    const mensaje = err instanceof Error ? err.message : String(err)
    fallosImagen.add(clave)
    stats.erroresImagenes += 1
    errores.push(`Imagen ${clave}: ${mensaje}`)
    console.error(`  ✗ ${clave}: ${mensaje}`)
    return null
  }
}

async function migrarUrlsEnTexto(texto) {
  if (!texto.includes('/storage/v1/')) return texto

  const coincidencias = [...texto.matchAll(RE_URL_STORAGE)]
  if (coincidencias.length === 0) return texto

  let resultado = texto
  const procesadas = new Set()

  for (const match of coincidencias) {
    let original = match[0]
    // La URL puede venir dentro de JSON/markdown con puntuación pegada al final.
    const sufijo = original.match(/[)\]}>.,;]+$/)?.[0] ?? ''
    if (sufijo) original = original.slice(0, -sufijo.length)
    if (procesadas.has(original)) continue
    procesadas.add(original)

    const nuevaUrl = await migrarUrlStorage(original)
    if (!nuevaUrl) continue

    resultado = resultado.split(original).join(nuevaUrl)
  }

  return resultado
}

async function migrarValor(valor) {
  if (typeof valor === 'string') return migrarUrlsEnTexto(valor)
  if (Array.isArray(valor)) {
    const salida = []
    for (const item of valor) salida.push(await migrarValor(item))
    return salida
  }
  if (valor && typeof valor === 'object') {
    const salida = {}
    for (const [clave, item] of Object.entries(valor)) {
      salida[clave] = await migrarValor(item)
    }
    return salida
  }
  return valor
}

// ============================================================
// SUPABASE REST
// ============================================================

function headersSupabase(key, extras = {}) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...extras,
  }
}

function esErrorTablaInexistente(status, texto) {
  return (
    status === 404 ||
    /PGRST205|Could not find the table|relation .* does not exist|does not exist/i.test(texto)
  )
}

async function leerTabla({ nombre, pk }) {
  const filas = []
  const tamanoPagina = 1000

  for (let desde = 0; ; desde += tamanoPagina) {
    const res = await fetch(
      `${config.oldUrl}/rest/v1/${nombre}?select=*&order=${pk}.asc`,
      {
        headers: headersSupabase(config.oldKey, {
          Range: `${desde}-${desde + tamanoPagina - 1}`,
          'Range-Unit': 'items',
        }),
      },
    )

    if (!res.ok) {
      const texto = await res.text()
      if (esErrorTablaInexistente(res.status, texto)) {
        return { existe: false, filas: [] }
      }
      throw new Error(`GET ${nombre}: HTTP ${res.status} ${texto.slice(0, 400)}`)
    }

    const lote = await res.json()
    if (!Array.isArray(lote)) {
      throw new Error(`GET ${nombre}: respuesta inesperada de Supabase`)
    }

    filas.push(...lote)
    if (lote.length < tamanoPagina) break
  }

  return { existe: true, filas }
}

async function upsertTabla({ nombre, pk }, filas) {
  const tamanoLote = 200

  for (let indice = 0; indice < filas.length; indice += tamanoLote) {
    const lote = filas.slice(indice, indice + tamanoLote)
    const res = await fetch(
      `${config.newUrl}/rest/v1/${nombre}?on_conflict=${encodeURIComponent(pk)}`,
      {
        method: 'POST',
        headers: headersSupabase(config.newKey, {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(lote),
      },
    )

    if (!res.ok) {
      const texto = await res.text()
      throw new Error(
        `UPSERT ${nombre} (${indice + 1}-${indice + lote.length}): HTTP ${res.status} ${texto.slice(0, 500)}`,
      )
    }
  }
}

// ============================================================
// MAIN
// ============================================================

async function main() {
  console.log('=== Migración Ikigai Clothes → Supabase nuevo + Cloudinary ===')
  console.log(`Origen:  ${config.oldUrl}`)
  console.log(`Destino: ${config.newUrl}`)
  console.log(`Cloudinary: ${config.cloudName}`)
  console.log(`Buckets: ${[...bucketsPermitidos].join(', ')}`)
  console.log(`Mapa: ${rutaMapa}\n`)

  await cargarMapa()

  for (const tabla of TABLAS) {
    if (tablasPermitidas.size > 0 && !tablasPermitidas.has(tabla.nombre)) continue
    if (tablasOmitidas.has(tabla.nombre)) {
      console.log(`- ${tabla.nombre}: omitida por OMITIR_TABLAS`)
      stats.tablas[tabla.nombre] = { filas: 0, ok: true, omitida: true }
      continue
    }

    let lectura
    try {
      lectura = await leerTabla(tabla)
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : String(err)
      console.error(`✗ ${tabla.nombre}: ${mensaje}`)
      errores.push(`Tabla ${tabla.nombre}: ${mensaje}`)
      stats.tablas[tabla.nombre] = { filas: 0, ok: false }
      continue
    }

    if (!lectura.existe) {
      console.log(`- ${tabla.nombre}: no existe en el proyecto origen, se omite`)
      stats.tablas[tabla.nombre] = { filas: 0, ok: true, inexistente: true }
      continue
    }

    if (lectura.filas.length === 0) {
      console.log(`- ${tabla.nombre}: 0 filas`)
      stats.tablas[tabla.nombre] = { filas: 0, ok: true }
      continue
    }

    console.log(`- ${tabla.nombre}: ${lectura.filas.length} filas...`)

    const filasMigradas = []
    for (const [indice, fila] of lectura.filas.entries()) {
      filasMigradas.push(await migrarValor(fila))
      if ((indice + 1) % 100 === 0) {
        console.log(`  · ${tabla.nombre}: ${indice + 1}/${lectura.filas.length}`)
      }
    }

    try {
      await upsertTabla(tabla, filasMigradas)
      console.log(`  ✓ ${tabla.nombre}: ${filasMigradas.length} filas upsertadas`)
      stats.tablas[tabla.nombre] = { filas: filasMigradas.length, ok: true }
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : String(err)
      console.error(`  ✗ ${tabla.nombre}: ${mensaje}`)
      errores.push(`Tabla ${tabla.nombre}: ${mensaje}`)
      stats.tablas[tabla.nombre] = { filas: filasMigradas.length, ok: false }
    }
  }

  console.log('\n=== Resumen ===')
  for (const [nombre, info] of Object.entries(stats.tablas)) {
    const estado = info.ok ? 'OK' : 'ERROR'
    const nota = info.omitida
      ? ' (omitida)'
      : info.inexistente
        ? ' (no existía en origen)'
        : ` (${info.filas} filas)`
    console.log(`- ${nombre}: ${estado}${nota}`)
  }

  console.log('\nImágenes:')
  console.log(`- Nuevas subidas a Cloudinary: ${stats.imagenesMigradas}`)
  console.log(`- Ya migradas (mapa): ${stats.imagenesYaMigradas}`)
  console.log(`- Omitidas por bucket: ${stats.imagenesOmitidas}`)
  console.log(`- Errores: ${stats.erroresImagenes}`)
  console.log(`- Mapa guardado en: ${rutaMapa}`)

  if (fallosImagen.size > 0) {
    advertencias.push(
      `Hubo ${fallosImagen.size} imagen(es) con error. Revisá el detalle y volvé a correr el script (las exitosas se saltean por el mapa).`,
    )
  }

  if (advertencias.length) {
    console.log('\nAvisos:')
    for (const aviso of advertencias) console.log(`- ${aviso}`)
  }

  console.log(
    '\nNotas:\n' +
      '- Los comprobantes del bucket privado `comprobantes` no se migran a Cloudinary (son datos sensibles y siguen en Supabase Storage).\n' +
      '- Los usuarios de Auth y sus contraseñas no están en las tablas públicas: si hay perfiles/favoritos, sus IDs deben existir en auth.users del proyecto nuevo.\n' +
      '- Las imágenes referenciadas por las tablas se reemplazan por URLs de Cloudinary. Los archivos huérfanos de Storage que ninguna fila referencia no se suben.\n' +
      '- Para reanudar sin duplicar, se conserva el archivo de mapa; las imágenes con error se reintentan en la próxima corrida.',
  )

  if (errores.length > 0) {
    console.error('\nErrores:')
    for (const error of errores) console.error(`- ${error}`)
    process.exitCode = 1
  }
}

main().catch((err) => {
  console.error('\nMigración interrumpida:', err instanceof Error ? err.message : err)
  process.exitCode = 1
})
