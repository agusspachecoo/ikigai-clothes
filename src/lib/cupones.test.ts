import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}))

vi.mock('./supabase', () => ({
  supabase: {
    functions: {
      invoke: mocks.invoke,
    },
  },
}))

import {
  aplicarCupon,
  calcularCuponPorBases,
  calcularDescuentoCupon,
  esCuponAplicado,
  etiquetaCuponResumen,
  formatearBeneficioCupon,
  type CuponAplicado,
} from './cupones'

const BASE: CuponAplicado = {
  codigo: 'PROMO20',
  descripcion: '20% de descuento',
  tipo: 'porcentaje',
  valor: 20,
  descuento_maximo: null,
  minimo_compra: 0,
}

describe('calcularDescuentoCupon', () => {
  it('interpreta el porcentaje en puntos porcentuales (20 = 20%, no 0.20)', () => {
    expect(calcularDescuentoCupon(BASE, 50_000)).toBe(10_000)
  })

  it('aplica el tope sin superar el subtotal', () => {
    expect(
      calcularDescuentoCupon({ ...BASE, valor: 50, descuento_maximo: 12_000 }, 50_000),
    ).toBe(12_000)
    expect(calcularDescuentoCupon({ ...BASE, valor: 150 }, 50_000)).toBe(50_000)
  })

  it('calcula cupones de monto fijo y redondea a centavos', () => {
    expect(
      calcularDescuentoCupon({ ...BASE, tipo: 'fijo', valor: 12_345.678, descuento_maximo: null }, 50_000),
    ).toBe(12_345.68)
  })

  it('redondea el cupón porcentual a pesos enteros', () => {
    expect(calcularDescuentoCupon({ ...BASE, valor: 10 }, 33_333)).toBe(3_333)
    expect(calcularDescuentoCupon({ ...BASE, valor: 30 }, 26_666)).toBe(8_000)
  })

  it('respeta minimo_compra y permite validar contra subtotalMinimo de lista', () => {
    const conMinimo: CuponAplicado = { ...BASE, tipo: 'fijo', valor: 10_000, minimo_compra: 90_000 }
    expect(calcularDescuentoCupon(conMinimo, 80_000)).toBe(0)
    expect(calcularDescuentoCupon(conMinimo, 80_000, { subtotalMinimo: 100_000 })).toBe(10_000)
  })

  it('devuelve 0 sin cupón o con subtotal no positivo', () => {
    expect(calcularDescuentoCupon(null, 50_000)).toBe(0)
    expect(calcularDescuentoCupon(BASE, 0)).toBe(0)
  })
})

describe('calcularCuponPorBases', () => {
  it('calcula cupones porcentuales por separado en lista y transferencia', () => {
    const resultado = calcularCuponPorBases({ ...BASE, valor: 30 }, 100_000, 0.2)

    expect(resultado).toEqual({
      subtotalLista: 100_000,
      subtotalTransferencia: 80_000,
      descuentoMetodoTransferencia: 20_000,
      descuentoLista: 30_000,
      totalLista: 70_000,
      descuentoTransferencia: 24_000,
      totalTransferencia: 56_000,
    })
  })

  it('redondea la base de transferencia y el cupón porcentual en montos impares', () => {
    const resultado = calcularCuponPorBases({ ...BASE, valor: 30 }, 33_333, 0.2)

    expect(resultado.subtotalTransferencia).toBe(26_666)
    expect(resultado.descuentoMetodoTransferencia).toBe(6_667)
    expect(resultado.descuentoLista).toBe(10_000)
    expect(resultado.totalLista).toBe(23_333)
    expect(resultado.descuentoTransferencia).toBe(8_000)
    expect(resultado.totalTransferencia).toBe(18_666)
  })

  it('aplica cupones fijos respetando tope, mínimo de compra y piso en 0', () => {
    const fijoConTope: CuponAplicado = {
      ...BASE,
      tipo: 'fijo',
      valor: 25_000,
      descuento_maximo: 15_000,
      minimo_compra: 90_000,
    }
    const resultado = calcularCuponPorBases(fijoConTope, 100_000, 0.2)
    expect(resultado.descuentoLista).toBe(15_000)
    expect(resultado.totalLista).toBe(85_000)
    expect(resultado.descuentoTransferencia).toBe(15_000)
    expect(resultado.totalTransferencia).toBe(65_000)

    const bajoMinimo = calcularCuponPorBases(fijoConTope, 80_000, 0.2)
    expect(bajoMinimo.descuentoLista).toBe(0)
    expect(bajoMinimo.descuentoTransferencia).toBe(0)

    const mayorAlTotal = calcularCuponPorBases(
      { ...BASE, tipo: 'fijo', valor: 50_000, descuento_maximo: null, minimo_compra: 0 },
      15_000,
      0.2,
    )
    expect(mayorAlTotal.descuentoLista).toBe(15_000)
    expect(mayorAlTotal.totalLista).toBe(0)
    expect(mayorAlTotal.descuentoTransferencia).toBe(12_000)
    expect(mayorAlTotal.totalTransferencia).toBe(0)
  })

  it('no vuelve a aplicar el 20% de transferencia a la porción de precio fijo', () => {
    const resultado = calcularCuponPorBases({ ...BASE, valor: 10 }, 85_000, 0.2, 35_000)

    expect(resultado.descuentoMetodoTransferencia).toBe(10_000)
    expect(resultado.subtotalTransferencia).toBe(75_000)
    expect(resultado.descuentoTransferencia).toBe(7_500)
    expect(resultado.totalTransferencia).toBe(67_500)
  })
})

describe('formatearBeneficioCupon', () => {
  it('muestra el porcentaje del cupón', () => {
    expect(formatearBeneficioCupon({ tipo: 'porcentaje', valor: 30 })).toBe('30% OFF')
    expect(formatearBeneficioCupon({ tipo: 'porcentaje', valor: 12.5 })).toBe('12,5% OFF')
  })

  it('muestra el monto cuando el cupón es fijo', () => {
    expect(formatearBeneficioCupon({ tipo: 'fijo', valor: 24_638 })).toBe('$24.638 OFF')
  })
})

describe('etiquetaCuponResumen', () => {
  it('arma la línea de descuento con código y beneficio', () => {
    expect(
      etiquetaCuponResumen({ codigo: 'IKIGAI', tipo: 'porcentaje', valor: 30 }),
    ).toBe('Cupón IKIGAI (30% OFF)')
  })
})

describe('esCuponAplicado', () => {
  it('rechaza cupones viejos que solo traen el descuento ya calculado', () => {
    expect(esCuponAplicado({ codigo: 'VIEJO', descripcion: null, descuentoFijo: 1000 })).toBe(
      false,
    )
  })

  it('acepta cupones con reglas de tipo y valor', () => {
    expect(esCuponAplicado(BASE)).toBe(true)
    expect(esCuponAplicado({ ...BASE, tipo: 'fijo', valor: 1500 })).toBe(true)
  })
})

describe('aplicarCupon', () => {
  beforeEach(() => {
    mocks.invoke.mockReset()
  })

  it('normaliza el código y devuelve las reglas para recalcular en el cliente', async () => {
    mocks.invoke.mockResolvedValue({
      data: {
        ok: true,
        descuento: 10_000,
        cupon: {
          codigo: 'PROMO20',
          descripcion: '20% de descuento',
          tipo: 'porcentaje',
          valor: 20,
          descuento_maximo: null,
          minimo_compra: 0,
        },
      },
      error: null,
    })

    const resultado = await aplicarCupon('  promo20 ', 50_000)

    expect(mocks.invoke).toHaveBeenCalledWith('validar-cupon', {
      body: { codigo: 'PROMO20', subtotal: 50_000 },
    })
    expect(resultado).toMatchObject({ ok: true, cupon: { tipo: 'porcentaje', valor: 20 } })
  })

  it('muestra el motivo real cuando el backend rechaza el cupón', async () => {
    mocks.invoke.mockResolvedValue({
      data: { ok: false, motivo: 'El cupón venció.', descuento: 0 },
      error: null,
    })

    await expect(aplicarCupon('VENCIDO', 50_000)).resolves.toEqual({
      ok: false,
      motivo: 'El cupón venció.',
    })
  })

  it('rechaza respuestas sin reglas y errores de red sin quedar colgado', async () => {
    mocks.invoke.mockResolvedValue({
      data: { ok: true, descuento: 1000, cupon: { codigo: 'X', descuentoFijo: 1000 } },
      error: null,
    })
    await expect(aplicarCupon('X', 50_000)).resolves.toEqual({
      ok: false,
      motivo: 'No pudimos validar el cupón. Probá de nuevo.',
    })

    mocks.invoke.mockRejectedValue(new Error('network'))
    await expect(aplicarCupon('X', 50_000)).resolves.toEqual({
      ok: false,
      motivo: 'No pudimos validar el cupón. Probá de nuevo.',
    })
  })
})
