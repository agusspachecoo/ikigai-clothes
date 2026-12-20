import { describe, expect, it } from 'vitest'
import { calcularTotalesCarrito } from './totales'
import type { CuponAplicado } from './cupones'
import type { Promocion } from './promociones'

const CUPON_10: CuponAplicado = {
  codigo: 'DIEZ',
  descripcion: '10% de descuento',
  tipo: 'porcentaje',
  valor: 10,
  descuento_maximo: null,
  minimo_compra: 0,
}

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

describe('calcularTotalesCarrito: cupones', () => {
  it('calcula el porcentaje sobre el subtotal con promociones y nunca sobre el envío', () => {
    const totales = calcularTotalesCarrito({
      items: [{ producto_id: 'remera', talle: 'M', cantidad: 2, precio_unitario: 50_000 }],
      promociones: [PACK_2X35],
      outfits: [],
      cupon: CUPON_10,
      descuentoTransferenciaTienda: 0.2,
      esTransferencia: false,
    })

    expect(totales.total).toBe(100_000)
    expect(totales.subtotalPostPromociones).toBe(43_750)
    expect(totales.descuentoCupon).toBe(4_375)
    expect(totales.totalConDescuento).toBe(39_375)
  })

  it('cupón y transferencia se calculan sobre la misma base (no en cascada)', () => {
    const totales = calcularTotalesCarrito({
      items: [{ producto_id: 'remera', talle: 'M', cantidad: 1, precio_unitario: 100_000 }],
      promociones: [],
      outfits: [],
      cupon: CUPON_10,
      descuentoTransferenciaTienda: 0.2,
      esTransferencia: true,
    })

    expect(totales.descuentoCupon).toBe(10_000)
    expect(totales.descuentoTransferencia).toBe(20_000)
    expect(totales.totalConDescuento).toBe(70_000)
  })

  it('recalcula el porcentaje cuando cambia el subtotal del carrito', () => {
    const unico = calcularTotalesCarrito({
      items: [{ producto_id: 'remera', talle: 'M', cantidad: 1, precio_unitario: 50_000 }],
      promociones: [],
      outfits: [],
      cupon: CUPON_10,
      descuentoTransferenciaTienda: 0.2,
      esTransferencia: false,
    })
    const doble = calcularTotalesCarrito({
      items: [{ producto_id: 'remera', talle: 'M', cantidad: 2, precio_unitario: 50_000 }],
      promociones: [],
      outfits: [],
      cupon: CUPON_10,
      descuentoTransferenciaTienda: 0.2,
      esTransferencia: false,
    })

    expect(unico.descuentoCupon).toBe(5_000)
    expect(doble.descuentoCupon).toBe(10_000)
  })
})
