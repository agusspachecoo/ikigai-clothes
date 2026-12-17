import { describe, expect, it } from 'vitest'
import { mezclarConSemilla } from './aleatorio'

describe('mezclarConSemilla', () => {
  it('es determinista para una misma semilla y no muta la lista original', () => {
    const original = Array.from({ length: 20 }, (_, i) => i + 1)

    const primera = mezclarConSemilla(original, 42)
    const segunda = mezclarConSemilla(original, 42)

    expect(primera).toEqual(segunda)
    expect(original).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    expect([...primera].sort((a, b) => a - b)).toEqual(original)
    expect(primera).not.toEqual(original)
  })

  it('cambia el orden con semillas distintas', () => {
    const original = Array.from({ length: 20 }, (_, i) => i + 1)

    expect(mezclarConSemilla(original, 1)).not.toEqual(mezclarConSemilla(original, 2))
  })
})
