// ============================================================
// IKIGAI CLOTHES - preparar-comprobante
//
// Genera una signed upload URL para que el cliente suba el comprobante
// directamente a Storage sin permiso de INSERT anónimo.
//
// Autorización:
//   - dueño de la orden (JWT), o
//   - invitado con el token de la orden.
//
// La policy anónima de Storage de 027 se elimina en 028.
// ============================================================

import { getSupabaseAdmin, getUsuario, puedeAccederOrden } from '../_shared/auth.ts'
import { corsHeadersFor, json } from '../_shared/cors.ts'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BUCKET = 'comprobantes'
const DIAS_MAX = 30
const ESTADOS_CERRADOS = new Set(['pagado', 'enviado', 'entregado', 'cancelado'])
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000

function extension(nombre: unknown): string {
  return String(nombre ?? '')
    .split('.')
    .pop()
    ?.toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 5) || 'jpg'
}

function randomHex(bytes = 8): string {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
}

function base64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

async function firmarPath(path: string, ordenId: string, exp: number, secret: string): Promise<string> {
  const payload = `${path}|${ordenId}|${exp}`
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  return `${exp}.${base64Url(new Uint8Array(sig))}`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeadersFor(req) })
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, { status: 405 }, req)

  try {
    let body: {
      ordenId?: unknown
      ordenToken?: unknown
      nombreArchivo?: unknown
    }
    try {
      body = await req.json()
    } catch {
      return json({ error: 'Cuerpo JSON inválido.' }, { status: 400 }, req)
    }

    const ordenId = String(body.ordenId ?? '').trim()
    const ordenToken = String(body.ordenToken ?? '').trim()
    if (!UUID_RE.test(ordenId)) {
      return json({ error: 'ordenId inválido.' }, { status: 400 }, req)
    }

    const secret = Deno.env.get('COMPROBANTE_PATH_SECRET') ?? ''
    if (!secret) {
      console.error('preparar-comprobante: falta COMPROBANTE_PATH_SECRET')
      return json({ error: 'No se pudo preparar la subida del comprobante.' }, { status: 500 }, req)
    }

    const supabase = getSupabaseAdmin()
    const usuario = await getUsuario(req, supabase)

    const { data: orden, error: errOrden } = await supabase
      .from('ordenes')
      .select('id, cliente_id, cliente_email, guest_token_hash, guest_token_expira_at, metodo_pago, estado, estado_pago, created_at')
      .eq('id', ordenId)
      .maybeSingle()

    if (errOrden) {
      console.error('preparar-comprobante: error leyendo orden:', errOrden.message)
      return json({ error: 'No se pudo leer el pedido.' }, { status: 500 }, req)
    }

    if (!orden || !(await puedeAccederOrden(orden, usuario, ordenToken))) {
      return json({ error: 'Pedido no encontrado.' }, { status: 404 }, req)
    }

    if (orden.metodo_pago !== 'transferencia') {
      return json({ error: 'El pedido no es por transferencia.' }, { status: 409 }, req)
    }

    if (orden.estado_pago === 'pagado' || ESTADOS_CERRADOS.has(String(orden.estado))) {
      return json({ error: 'El pedido ya no admite comprobantes.' }, { status: 409 }, req)
    }

    const creadaEn = Date.parse(String(orden.created_at ?? ''))
    if (!Number.isFinite(creadaEn) || Date.now() - creadaEn > DIAS_MAX * 24 * 60 * 60 * 1000) {
      return json({ error: 'El pedido es demasiado antiguo.' }, { status: 410 }, req)
    }

    // `createSignedUploadUrl` recibe el path RELATIVO al bucket. El path que se
    // guarda en `ordenes.comprobante_url` sí lleva el prefijo del bucket.
    const pathRelativo = `${ordenId}-${Date.now()}-${randomHex(8)}.${extension(body.nombreArchivo)}`
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUploadUrl(pathRelativo, { upsert: false })

    if (error || !data) {
      console.error('preparar-comprobante: error creando signed upload:', error?.message)
      return json({ error: 'No se pudo preparar la subida del comprobante.' }, { status: 500 }, req)
    }

    const comprobanteUrl = `${BUCKET}/${data.path ?? pathRelativo}`
    const exp = Date.now() + TOKEN_TTL_MS
    const pathToken = await firmarPath(comprobanteUrl, ordenId, exp, secret)

    return json({
      path: data.path ?? pathRelativo,
      token: data.token,
      signedUrl: data.signedUrl,
      comprobanteUrl,
      pathToken,
    }, {}, req)
  } catch (error) {
    console.error('preparar-comprobante error:', error)
    return json({ error: 'Error inesperado.' }, { status: 500 }, req)
  }
})
