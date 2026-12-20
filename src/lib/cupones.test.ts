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

  it('devuelve 0 sin cupón o con subtotal no positivo', () => {
    expect(calcularDescuentoCupon(null, 50_000)).toBe(0)
    expect(calcularDescuentoCupon(BASE, 0)).toBe(0)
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
