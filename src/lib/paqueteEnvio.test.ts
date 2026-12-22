import { describe, expect, it } from 'vitest'
import {
  calcularPaqueteEnvio,
  clavePaqueteItems,
  EMPAQUE_BOLSA_G,
  EMPAQUE_CAJA_G,
  PESO_MAX_ENVIO_G,
  presetEnvioPorCategoria,
} from './paqueteEnvio'
import { calcularPaqueteEnvio as calcularPaqueteEnvioServer } from '../../supabase/functions/_shared/paqueteEnvio'

describe('presetEnvioPorCategoria', () => {
  it('asigna los pesos esperados por categoría ignorando mayúsculas y tildes', () => {
    expect(presetEnvioPorCategoria('Pantalones')?.peso_gramos).toBe(1000)
    expect(presetEnvioPorCategoria('Pantalón')?.peso_gramos).toBe(1000)
    expect(presetEnvioPorCategoria('Bermudas')?.peso_gramos).toBe(700)
    expect(presetEnvioPorCategoria('bermuda')?.peso_gramos).toBe(700)
    expect(presetEnvioPorCategoria('Remeras')?.peso_gramos).toBe(400)
    expect(presetEnvioPorCategoria('Camisas')?.peso_gramos).toBe(400)
    expect(presetEnvioPorCategoria('Traje de baño')?.peso_gramos).toBe(400)
    expect(presetEnvioPorCategoria('Mallas')?.peso_gramos).toBe(400)
    expect(presetEnvioPorCategoria('Buzos')?.peso_gramos).toBe(800)
    expect(presetEnvioPorCategoria('Accesorios')).toBeNull()
  })
})

describe('calcularPaqueteEnvio', () => {
  it('devuelve peso 0 si no hay prendas válidas', () => {
    const res = calcularPaqueteEnvio([])
    expect(res.weight).toBe(0)
    expect(res.cantidadPrendas).toBe(0)
    expect(res.requiereCotizacionManual).toBe(false)
  })

  it('usa bolsa (+50 g) hasta 5 prendas y prioriza el peso propio del producto', () => {
    const res = calcularPaqueteEnvio([
      { cantidad: 1, categoria: 'Remeras', peso_gramos: 400, largo_cm: 30, ancho_cm: 25, alto_cm: 5 },
      { cantidad: 1, categoria: 'Pantalón', peso_gramos: 1000, largo_cm: 35, ancho_cm: 28, alto_cm: 6 },
    ])

    expect(res.empaque).toBe('bolsa')
    expect(res.pesoProductos).toBe(1400)
    expect(res.pesoEmpaque).toBe(EMPAQUE_BOLSA_G)
    expect(res.weight).toBe(1450)
    expect(res.length).toBe(35)
    expect(res.width).toBe(28)
    expect(res.height).toBe(10)
    expect(res.requiereCotizacionManual).toBe(false)
    expect(calcularPaqueteEnvioServer([
      { cantidad: 1, categoria: 'Remeras', peso_gramos: 400, largo_cm: 30, ancho_cm: 25, alto_cm: 5 },
      { cantidad: 1, categoria: 'Pantalón', peso_gramos: 1000, largo_cm: 35, ancho_cm: 28, alto_cm: 6 },
    ])).toEqual(res)
  })

  it('usa bolsa exactamente con 5 prendas y cambia a caja (+250 g) desde 6 prendas', () => {
    const cinco = calcularPaqueteEnvio([{ cantidad: 5, categoria: 'Remeras' }])
    expect(cinco.empaque).toBe('bolsa')
    expect(cinco.pesoEmpaque).toBe(EMPAQUE_BOLSA_G)
    expect(cinco.weight).toBe(5 * 400 + 50)

    const seis = calcularPaqueteEnvio([{ cantidad: 6, categoria: 'Buzos' }])
    expect(seis.empaque).toBe('caja')
    expect(seis.pesoEmpaque).toBe(EMPAQUE_CAJA_G)
    expect(seis.weight).toBe(6 * 800 + 250)
    expect(seis.height).toBeLessThanOrEqual(40)
    expect(Number.isInteger(seis.length)).toBe(true)
    expect(Number.isInteger(seis.width)).toBe(true)
    expect(Number.isInteger(seis.height)).toBe(true)
    expect(Number.isInteger(seis.weight)).toBe(true)
  })

  it('marca requiereCotizacionManual cuando supera 25.000 g', () => {
    const alLimite = calcularPaqueteEnvio([
      { cantidad: 25, peso_gramos: 990, largo_cm: 30, ancho_cm: 25, alto_cm: 5 },
    ])
    expect(alLimite.weight).toBe(PESO_MAX_ENVIO_G)
    expect(alLimite.requiereCotizacionManual).toBe(false)

    const excedido = calcularPaqueteEnvio([{ cantidad: 26, categoria: 'Pantalones' }])
    expect(excedido.weight).toBe(26 * 1000 + EMPAQUE_CAJA_G)
    expect(excedido.requiereCotizacionManual).toBe(true)
  })

  it('es consistente con el helper de Edge Functions para el mismo carrito', () => {
    const items = [
      { cantidad: 3, categoria: 'Remera' },
      { cantidad: 2, categoria: 'Bermuda' },
      { cantidad: 2, categoria: 'Buzo' },
    ]
    expect(calcularPaqueteEnvio(items)).toEqual(calcularPaqueteEnvioServer(items))
  })
})

describe('clavePaqueteItems', () => {
  it('cambia al pasar de 1 a 3 pantalones e incluye id, cantidad y peso_gramos', () => {
    const base = {
      producto_id: 'pantalon-1',
      talle: 'M',
      peso_gramos: 1000,
    }
    const uno = clavePaqueteItems([{ ...base, cantidad: 1 }])
    const tres = clavePaqueteItems([{ ...base, cantidad: 3 }])
    const otroPeso = clavePaqueteItems([{ ...base, cantidad: 1, peso_gramos: 1200 }])

    expect(uno).toContain('pantalon-1')
    expect(uno).toContain(':1:1000')
    expect(tres).toContain(':3:1000')
    expect(tres).not.toBe(uno)
    expect(otroPeso).not.toBe(uno)
  })
})

describe('calcularPaqueteEnvio: 1 vs 3 pantalones', () => {
  it('consolida peso y dimensiones reales al multiplicar la cantidad', () => {
    const pantalon = {
      categoria: 'Pantalones',
      peso_gramos: 1000,
      largo_cm: 35,
      ancho_cm: 28,
      alto_cm: 6,
    }
    const uno = calcularPaqueteEnvio([{ ...pantalon, cantidad: 1 }])
    const tres = calcularPaqueteEnvio([{ ...pantalon, cantidad: 3 }])

    expect(uno.weight).toBe(1050)
    expect(tres.weight).toBe(3050)
    expect(tres.cantidadPrendas).toBe(3)
    expect(tres.height).toBeGreaterThan(uno.height)
    expect(tres.weight).not.toBe(uno.weight)
  })
})
