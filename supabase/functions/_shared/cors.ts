const DEFAULT_PROD_ORIGINS = [
  'https://ikigaiclothes.com.ar',
  'https://www.ikigaiclothes.com.ar',
  'https://ikigai-clothes.vercel.app',
]

function parseAllowedOrigins(): string[] {
  const env = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return [...new Set([...DEFAULT_PROD_ORIGINS, ...env])]
}

function isLocalhostOrigin(origin: string): boolean {
  try {
    const u = new URL(origin)
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1'
  } catch {
    return false
  }
}

function resolveOrigin(origin: string): string {
  const allowed = parseAllowedOrigins()
  if (!origin) return allowed[0] ?? '*'
  if (isLocalhostOrigin(origin) || allowed.includes(origin)) return origin
  return allowed[0] ?? DEFAULT_PROD_ORIGINS[0]
}

export function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': resolveOrigin(origin),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage',
    Vary: 'Origin',
  }
}

export const corsHeaders = corsHeadersFor(new Request('https://ikigai-clothes.vercel.app'))

export function json(data: unknown, init: ResponseInit = {}, req?: Request) {
  const { status = 200, headers = {} } = init
  const base = req ? corsHeadersFor(req) : corsHeaders
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...base, ...headers },
  })
}