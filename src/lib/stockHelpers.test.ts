import { describe, expect, it } from 'vitest'
import { conStockPrimero, tieneStock } from './talles'
import { outfitTieneStock } from './outfits'
import type { OutfitConItems, VariacionStock } from '../types/database'

describe('tieneStock', () => {
  it('devuelve false si no hay variaciones', () => {
    expect(tieneStock([])).toBe(false)
    expect(tieneStock(null)).toBe(false)
    expect(tieneStock(undefined)).toBe(false)
  })

  it('devuelve true si alguna variación tiene stock', () => {
    const variaciones: VariacionStock[] = [
      { id: '1', producto_id: 'p', talle: 'M', stock_disponible: 0 },
      { id: '2', producto_id: 'p', talle: 'L', stock_disponible: 2 },
    ]
    expect(tieneStock(variaciones)).toBe(true)
  })

  it('devuelve false si todo está en 0', () => {
    const variaciones: VariacionStock[] = [
      { id: '1', producto_id: 'p', talle: 'M', stock_disponible: 0 },
    ]
    expect(tieneStock(variaciones)).toBe(false)
  })
})

describe('conStockPrimero', () => {
  it('mantiene el orden original dentro de cada grupo y deja sin stock al final', () => {
    const productos = [
      { id: 'sin-1', variaciones_stock: [{ stock_disponible: 0 }] },
      { id: 'con-1', variaciones_stock: [{ stock_disponible: 1 }] },
      { id: 'sin-2', variaciones_stock: [] },
      { id: 'con-2', variaciones_stock: [{ stock_disponible: 0 }, { stock_disponible: 2 }] },
    ]

    expect(conStockPrimero(productos).map((p) => p.id)).toEqual([
      'con-1',
      'con-2',
      'sin-1',
      'sin-2',
    ])
  })

  it('usa el criterio recibido como desempate sin mezclar agotados entre los disponibles', () => {
    const productos = [
      { id: 'caro-sin', precio: 300, variaciones_stock: [{ stock_disponible: 0 }] },
      { id: 'barato-sin', precio: 100, variaciones_stock: [] },
      { id: 'caro-con', precio: 200, variaciones_stock: [{ stock_disponible: 1 }] },
      { id: 'barato-con', precio: 50, variaciones_stock: [{ stock_disponible: 1 }] },
    ]

    expect(
      conStockPrimero(productos, (a, b) => a.precio - b.precio).map((p) => p.id),
    ).toEqual(['barato-con', 'caro-con', 'barato-sin', 'caro-sin'])
  })

  it('no muta el arreglo original', () => {
    const productos = [
      { id: 'sin-stock', variaciones_stock: [] },
      { id: 'con-stock', variaciones_stock: [{ stock_disponible: 1 }] },
    ]

    const resultado = conStockPrimero(productos)
    expect(resultado.map((p) => p.id)).toEqual(['con-stock', 'sin-stock'])
    expect(productos.map((p) => p.id)).toEqual(['sin-stock', 'con-stock'])
  })
})

describe('outfitTieneStock', () => {
  it('devuelve false si no hay items', () => {
    const outfit = { outfit_items: [] } as unknown as OutfitConItems
    expect(outfitTieneStock(outfit)).toBe(false)
  })

  it('devuelve true solo si todas las prendas tienen stock', () => {
    const outfit = {
      outfit_items: [
        { producto: { variaciones_stock: [{ id: '1', producto_id: 'a', talle: 'M', stock_disponible: 1 }] } },
        { producto: { variaciones_stock: [{ id: '2', producto_id: 'b', talle: 'S', stock_disponible: 0 }, { id: '3', producto_id: 'b', talle: 'L', stock_disponible: 3 }] } },
      ],
    } as unknown as OutfitConItems
    expect(outfitTieneStock(outfit)).toBe(true)
  })

  it('devuelve false si alguna prenda sin stock', () => {
    const outfit = {
      outfit_items: [
        { producto: { variaciones_stock: [{ id: '1', producto_id: 'a', talle: 'M', stock_disponible: 1 }] } },
        { producto: { variaciones_stock: [{ id: '2', producto_id: 'b', talle: 'S', stock_disponible: 0 }] } },
      ],
    } as unknown as OutfitConItems
    expect(outfitTieneStock(outfit)).toBe(false)
  })
})
