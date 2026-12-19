export const MENSAJE_RECUPERACION_NEUTRO =
  'Si el correo está registrado, te enviamos un enlace para restablecer la contraseña.'

export const MENSAJE_ERROR_RED =
  'No pudimos conectar. Revisá tu conexión e intentá de nuevo.'

export const MENSAJE_ERROR_RATE_LIMIT =
  'Demasiados intentos. Esperá unos minutos y volvé a intentar.'

interface ErrorRecuperacion {
  message?: string | null
  status?: number | null
  name?: string | null
}

function normalizarError(error: ErrorRecuperacion | string) {
  if (typeof error === 'string') return { mensaje: error.toLowerCase(), status: null, name: null }
  return {
    mensaje: String(error.message ?? '').toLowerCase(),
    status: error.status ?? null,
    name: error.name ?? null,
  }
}

function esErrorRed(mensaje: string, status: number | null, name: string | null) {
  return (
    status === 0 ||
    name === 'AuthRetryableFetchError' ||
    mensaje === MENSAJE_ERROR_RED.toLowerCase() ||
    /failed to fetch|fetch failed|network|timeout|timed out|load failed|no pudimos conectar/.test(
      mensaje,
    )
  )
}

function esErrorRateLimit(mensaje: string, status: number | null) {
  return (
    status === 429 ||
    mensaje === MENSAJE_ERROR_RATE_LIMIT.toLowerCase() ||
    /rate limit|too many requests|demasiados intentos/.test(mensaje)
  )
}

export function mensajeErrorRecuperacion(error: ErrorRecuperacion | string): string | null {
  const { mensaje, status, name } = normalizarError(error)
  if (esErrorRateLimit(mensaje, status)) return MENSAJE_ERROR_RATE_LIMIT
  if (esErrorRed(mensaje, status, name)) return MENSAJE_ERROR_RED
  return null
}

export function esErrorRecuperacionVisible(error: string): boolean {
  const { mensaje, status, name } = normalizarError(error)
  return esErrorRateLimit(mensaje, status) || esErrorRed(mensaje, status, name)
}
