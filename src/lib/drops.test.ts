import { describe, expect, it } from 'vitest'
import {
  esDropFuturo,
  esDropInactivo,
  esProductoPublicable,
  filtrarProductosPublicables,
} from './drops'
import type { DropResumen, ProductoConStock } from '../types/database'

const AHORA = Date.now()
const FUTURO = new Date(AHORA + 60 * 60 * 1000).toISOString()
const PASADO = new Date(AHORA - 60 * 60 * 1000).toISOString()

function producto(drop?: DropResumen | null): ProductoConStock {
  return { id: 'prod-1', drop } as ProductoConStock
}

function drop(fecha: string, activo: boolean): DropResumen {
  return { id: 'drop-1', fecha_lanzamiento: fecha, activo }
}

describe('drops', () => {
  it('considera futuro sólo a un drop activo que todavía no salió', () => {
    expect(esDropFuturo(producto(drop(FUTURO, true)))).toBe(true)
    expect(esDropFuturo(producto(drop(PASADO, true)))).toBe(false)
    expect(esDropFuturo(producto(drop(FUTURO, false)))).toBe(false)
    expect(esDropFuturo(producto(null))).toBe(false)
  })

  it('detecta los productos de drops desactivados', () => {
    expect(esDropInactivo(producto(drop(PASADO, false)))).toBe(true)
    expect(esDropInactivo(producto(drop(FUTURO, false)))).toBe(true)
    expect(esDropInactivo(producto(drop(PASADO, true)))).toBe(false)
    expect(esDropInactivo(producto(null))).toBe(false)
  })

  it('sólo deja publicar productos sin drop, con drop lanzado o con drop activo', () => {
    expect(esProductoPublicable(producto(null))).toBe(true)
    expect(esProductoPublicable(producto(drop(PASADO, true)))).toBe(true)
    expect(esProductoPublicable(producto(drop(FUTURO, true)))).toBe(false)
    expect(esProductoPublicable(producto(drop(PASADO, false)))).toBe(false)
  })

  it('filtra productos de drops futuros y desactivados sin tocar el resto', () => {
    const visibles = filtrarProductosPublicables([
      producto(null),
      producto(drop(PASADO, true)),
      producto(drop(FUTURO, true)),
      producto(drop(PASADO, false)),
    ])

    expect(visibles).toHaveLength(2)
  })
})
