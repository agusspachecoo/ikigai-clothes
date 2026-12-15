import { describe, expect, it } from 'vitest'
import { calcularTotalesCarrito } from './totales'
import type { Promocion } from './promociones'

const PACK_2X35: Promocion = {
  id: 'pack-2x35',
  nombre: '2 remeras por $35.000',
  tipo: 'pack',
  descuento_porcentaje: null,
  precio_fijo: 35_000,
  prioridad: 0,
  activo: true,
  grupos: [{ cantidad_requerida: 2, producto_ids: ['remera'], orden: 0 }],
}

describe('calcularTotalesCarrito: promociones de precio fijo', () => {
  it('con transferencia deja la promo exactamente en el monto promocional', () => {
    const totales = calcularTotalesCarrito({
      items: [{ producto_id: 'remera', talle: 'M', cantidad: 2, precio_unitario: 50_000 }],
      promociones: [PACK_2X35],
      outfits: [],
      cupon: null,
      descuentoTransferenciaTienda: 0.2,
      esTransferencia: true,
    })

    expect(totales.descuentoPromociones).toBe(65_000)
    expect(totales.descuentoTransferencia).toBe(0)
    expect(totales.totalConDescuento).toBe(35_000)
  })

  it('con tarjeta usa el precio de lista equivalente sin descuento de transferencia', () => {
    const totales = calcularTotalesCarrito({
      items: [{ producto_id: 'remera', talle: 'M', cantidad: 2, precio_unitario: 50_000 }],
      promociones: [PACK_2X35],
      outfits: [],
      cupon: null,
      descuentoTransferenciaTienda: 0.2,
      esTransferencia: false,
    })

    expect(totales.descuentoPromociones).toBe(56_250)
    expect(totales.descuentoTransferencia).toBe(0)
    expect(totales.totalConDescuento).toBe(43_750)
  })

  it('con transferencia aplica el descuento global solo a las unidades fuera de la promo', () => {
    const totales = calcularTotalesCarrito({
      items: [
        { producto_id: 'remera', talle: 'M', cantidad: 2, precio_unitario: 50_000 },
        { producto_id: 'pantalon', talle: '40', cantidad: 1, precio_unitario: 50_000 },
      ],
      promociones: [PACK_2X35],
      outfits: [],
      cupon: null,
      descuentoTransferenciaTienda: 0.2,
      esTransferencia: true,
    })

    expect(totales.descuentoPromociones).toBe(65_000)
    expect(totales.descuentoTransferencia).toBe(10_000)
    expect(totales.totalConDescuento).toBe(75_000)
  })

  it('mantiene el descuento de transferencia normal cuando no hay promociones', () => {
    const totales = calcularTotalesCarrito({
      items: [{ producto_id: 'remera', talle: 'M', cantidad: 1, precio_unitario: 50_000 }],
      promociones: [],
      outfits: [],
      cupon: null,
      descuentoTransferenciaTienda: 0.2,
      esTransferencia: true,
    })

    expect(totales.descuentoPromociones).toBe(0)
    expect(totales.descuentoTransferencia).toBe(10_000)
    expect(totales.totalConDescuento).toBe(40_000)
  })
})
