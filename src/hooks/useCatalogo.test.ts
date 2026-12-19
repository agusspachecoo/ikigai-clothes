import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useCatalogo } from './useCatalogo'

const { PRODUCTOS } = vi.hoisted(() => {
  function producto(
    numero: number,
    conStock: boolean,
    bloqueado = false,
  ) {
    return {
      id: `p-${numero}`,
      nombre: `Producto ${numero}`,
      descripcion: null,
      categoria: 'Remeras',
      precio: 1000 + numero,
      precio_transferencia: null,
      discount_percent: 0,
      imagenes: [],
      activo: true,
      drop_id: null,
      created_at: `2026-01-01T00:00:${String(numero).padStart(2, '0')}Z`,
      variaciones_stock: conStock
        ? [{ id: `v-${numero}`, producto_id: `p-${numero}`, talle: 'M', stock_disponible: 1 }]
        : [],
      bloqueado,
    }
  }

  return {
    PRODUCTOS: [
      ...Array.from({ length: 30 }, (_, i) => producto(i + 1, true)),
      producto(101, false),
      producto(102, false),
      producto(201, true, true),
      producto(202, true, true),
    ],
  }
})

vi.mock('./useProductos', () => ({
  useProductos: () => ({
    productos: PRODUCTOS,
    loading: false,
    error: null,
    total: PRODUCTOS.length,
  }),
}))

describe('useCatalogo', () => {
  it('mezcla la vista completa manteniendo stock, sin stock y bloqueados al final', () => {
    const { result } = renderHook(() => useCatalogo({}))

    expect(result.current.productos).toHaveLength(24)
    const primeraPagina = result.current.productos.map((p) => p.id)

    act(() => {
      result.current.cargarMas()
    })

    const ids = result.current.productos.map((p) => p.id)
    expect(result.current.productos).toHaveLength(34)
    expect(ids.slice(0, 24)).toEqual(primeraPagina)
    expect(new Set(ids).size).toBe(34)

    expect(ids.slice(0, 30).every((id) => Number(id.slice(2)) <= 30)).toBe(true)
    expect(new Set(ids.slice(30, 32).map((id) => Number(id.slice(2))))).toEqual(
      new Set([101, 102]),
    )
    expect(new Set(ids.slice(32).map((id) => Number(id.slice(2))))).toEqual(
      new Set([201, 202]),
    )
  })

  it('respeta el orden elegido cuando no es la vista general', () => {
    const { result } = renderHook(() =>
      useCatalogo({ descuentos: true, orden: 'precio-asc' }),
    )

    expect(result.current.productos[0].id).toBe('p-1')
    expect(result.current.productos[23].id).toBe('p-24')
  })

  it('deja los productos sin stock al final aunque su precio los ubique primero', () => {
    const { result } = renderHook(() =>
      useCatalogo({ descuentos: true, orden: 'precio-desc' }),
    )

    act(() => {
      result.current.cargarMas()
    })

    const ids = result.current.productos.map((p) => p.id)
    expect(ids.slice(0, 30).every((id) => Number(id.slice(2)) <= 30)).toBe(true)
    expect(ids.slice(30, 32)).toEqual(['p-102', 'p-101'])
    expect(ids.slice(32)).toEqual(['p-201', 'p-202'])
  })
})
