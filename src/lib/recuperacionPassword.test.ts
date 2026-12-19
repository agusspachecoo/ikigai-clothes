import { describe, expect, it } from 'vitest'
import {
  MENSAJE_ERROR_RATE_LIMIT,
  MENSAJE_ERROR_RED,
  esErrorRecuperacionVisible,
  mensajeErrorRecuperacion,
} from './recuperacionPassword'

describe('recuperacionPassword', () => {
  it('oculta errores que revelan si el email existe', () => {
    expect(mensajeErrorRecuperacion({ message: 'User not found', status: 400 })).toBeNull()
    expect(mensajeErrorRecuperacion({ message: 'User not logged in', status: 401 })).toBeNull()
    expect(esErrorRecuperacionVisible('Usuario no logueado')).toBe(false)
  })

  it('mantiene el error real ante rate limit', () => {
    expect(mensajeErrorRecuperacion({ message: 'Rate limit exceeded', status: 429 })).toBe(
      MENSAJE_ERROR_RATE_LIMIT,
    )
    expect(esErrorRecuperacionVisible(MENSAJE_ERROR_RATE_LIMIT)).toBe(true)
  })

  it('mantiene el error real ante fallas de red', () => {
    expect(mensajeErrorRecuperacion({ message: 'Failed to fetch', status: 0 })).toBe(
      MENSAJE_ERROR_RED,
    )
    expect(mensajeErrorRecuperacion({ name: 'AuthRetryableFetchError', message: 'fetch failed' })).toBe(
      MENSAJE_ERROR_RED,
    )
    expect(esErrorRecuperacionVisible(MENSAJE_ERROR_RED)).toBe(true)
  })
})
