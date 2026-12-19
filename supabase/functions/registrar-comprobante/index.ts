import { corsHeadersFor, json } from '../_shared/cors.ts'
import { getSupabaseAdmin, getUsuario, puedeAccederOrden } from '../_shared/auth.ts'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ESTADOS_CERRADOS = new Set(['pagado', 'enviado', 'entregado', 'cancelado'])
const DIAS_MAX = 30
const BUCKET = 'comprobantes'
const EXT_RE = /^[a-z0-9]{1,5}$/

function base64UrlToBytes(value: string): Uint8Array | null {
  try {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4))
    const bin = atob(base64 + pad)
    return Uint8Array.from(bin, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

async function verificarPathToken(
  path: string,
  ordenId: string,
  token: string,
  secret: string,
): Promise<boolean> {
  const [expStr, sig] = token.split('.', 2)
  const exp = Number(expStr)
  if (!expStr || !sig || !Number.isFinite(exp) || exp <= Date.now()) return false

  const payload = `${path}|${ordenId}|${exp}`
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const sigBytes = base64UrlToBytes(sig)
  if (!sigBytes) return false
  return await crypto.subtle.verify('HMAC', key, sigBytes as unknown as BufferSource, new TextEncoder().encode(payload))
}

function pathRelativoValido(path: string, ordenId: string): string | null {
  if (path.length > 300 || path.includes('..') || path.startsWith('/')) return null
  const prefix = `${BUCKET}/`
  if (!path.startsWith(prefix)) return null
  const rel = path.slice(prefix.length)
  if (!rel || rel.includes('/') || rel.includes('..')) return null
  if (!rel.startsWith(`${ordenId}-`)) return null
  const ext = rel.split('.').pop()?.toLowerCase() ?? ''
  if (!EXT_RE.test(ext)) return null
  return rel
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeadersFor(req) })
  if (req.method !== 'POST') {
    return json({ error: 'Método no permitido.' }, { status: 405 }, req)
  }

  try {
    let body: unknown
    try {
      body = await req.json()
    } catch {
      return json({ error: 'Cuerpo JSON inválido.' }, { status: 400 }, req)
    }

    const { ordenId, path, ordenToken, pathToken } = (body ?? {}) as {
      ordenId?: unknown
      path?: unknown
      ordenToken?: unknown
      pathToken?: unknown
    }

    if (typeof ordenId !== 'string' || !UUID_RE.test(ordenId)) {
      return json({ error: 'ordenId inválido.' }, { status: 400 }, req)
    }

    if (typeof path !== 'string') {
      return json({ error: 'Comprobante inválido.' }, { status: 400 }, req)
    }

    const pathRelativo = pathRelativoValido(path, ordenId)
    if (!pathRelativo) {
      return json({ error: 'Comprobante inválido.' }, { status: 400 }, req)
    }

    if (typeof pathToken !== 'string' || !pathToken.trim()) {
      return json({ error: 'Comprobante inválido.' }, { status: 400 }, req)
    }

    const secret = Deno.env.get('COMPROBANTE_PATH_SECRET') ?? ''
    if (!secret) {
      console.error('registrar-comprobante: falta COMPROBANTE_PATH_SECRET')
      return json({ error: 'No se pudo vincular el comprobante.' }, { status: 500 }, req)
    }

    const tokenValido = await verificarPathToken(path, ordenId, pathToken.trim(), secret)
    if (!tokenValido) {
      return json({ error: 'Comprobante inválido.' }, { status: 400 }, req)
    }

    const supabase = getSupabaseAdmin()
    const usuario = await getUsuario(req, supabase)

    const { data: orden, error: errOrden } = await supabase
      .from('ordenes')
      .select('id, cliente_id, cliente_email, guest_token_hash, guest_token_expira_at, metodo_pago, estado, estado_pago, created_at')
      .eq('id', ordenId)
      .maybeSingle()

    if (errOrden) {
      console.error('registrar-comprobante: error leyendo orden:', errOrden.message)
      return json({ error: 'No se pudo leer el pedido.' }, { status: 500 }, req)
    }

    if (!orden || !(await puedeAccederOrden(orden, usuario, String(ordenToken ?? '').trim()))) {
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

    const { data: listado, error: errList } = await supabase.storage
      .from(BUCKET)
      .list('', { search: pathRelativo, limit: 10 })
    if (errList) {
      console.error('registrar-comprobante: error verificando storage:', errList.message)
      return json({ error: 'No se pudo vincular el comprobante.' }, { status: 500 }, req)
    }
    const existe = Array.isArray(listado) && listado.some((item) => item.name === pathRelativo)
    if (!existe) {
      return json({ error: 'Comprobante inválido.' }, { status: 400 }, req)
    }

    const { error: errUpdate } = await supabase
      .from('ordenes')
      .update({ comprobante_url: path, estado: 'pendiente_verificacion' })
      .eq('id', ordenId)

    if (errUpdate) {
      console.error('registrar-comprobante: error actualizando orden:', errUpdate.message)
      return json({ error: 'No se pudo vincular el comprobante.' }, { status: 500 }, req)
    }

    return json({ ok: true }, {}, req)
  } catch (err) {
    console.error('registrar-comprobante:', err)
    return json({ error: 'Error inesperado.' }, { status: 500 }, req)
  }
})
