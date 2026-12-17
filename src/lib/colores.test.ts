import { describe, expect, it } from 'vitest'
import {
  coloresDelCatalogo,
  normalizarColores,
  productoCoincideColor,
} from './colores'

describe('normalizarColores', () => {
  it('limpia, separa por comas y deduplica sin distinguir mayúsculas', () => {
    expect(normalizarColores([' Negro ', 'negro', 'Azul, Beige', 'azul'])).toEqual([
      'Negro',
      'Azul',
      'Beige',
    ])
  })

  it('tolera valores vacíos o inválidos', () => {
    expect(normalizarColores(null)).toEqual([])
    expect(normalizarColores(['', '   ', ','])).toEqual([])
  })
})

describe('coloresDelCatalogo', () => {
  it('junta los colores de todos los productos, ordenados alfabéticamente', () => {
    expect(
      coloresDelCatalogo([
        { colores: ['Negro', 'Azul'] },
        { colores: ['Beige', 'azul'] },
        { colores: null },
      ]),
    ).toEqual(['Azul', 'Beige', 'Negro'])
  })
})

describe('productoCoincideColor', () => {
  it('deja pasar todo si no hay colores seleccionados', () => {
    expect(productoCoincideColor({ colores: [] }, [])).toBe(true)
  })

  it('compara sin distinguir mayúsculas ni acentos', () => {
    expect(productoCoincideColor({ colores: ['Marrón'] }, ['marron'])).toBe(true)
    expect(productoCoincideColor({ colores: ['Negro'] }, ['Azul'])).toBe(false)
  })

  it('un producto sin colores no coincide con un filtro activo', () => {
    expect(productoCoincideColor({ colores: null }, ['Negro'])).toBe(false)
  })
})
