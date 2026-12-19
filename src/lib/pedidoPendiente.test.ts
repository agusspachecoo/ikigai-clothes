import { beforeEach, describe, expect, it } from 'vitest'
import type { ResumenPedido } from './resumenPedido'
import {
  clavePedido,
  guardarPedidoPendiente,
  leerPedidoPendiente,
  leerPedidoPendienteActual,
  limpiarPedidoPendiente,
} from './pedidoPendiente'

const resumen: ResumenPedido = {
  id: 'orden-1',
  metodo: 'mercadopago',
  items: [],
  subtotal: 10_000,
  descuentoTransferencia: 0,
  descuentoCupon: 0,
  descuentoPromociones: 0,
  promocionesAplicadas: [],
  descuentoOutfit: 0,
  costoEnvio: 0,
  envioGratis: true,
  total: 10_000,
  cuponCodigo: null,
  envioLabel: 'Retiro en showroom',
  retiro: true,
  nombre: 'Ana',
  email: 'ana@example.com',
  ordenToken: 'token',
}

describe('pedidoPendiente', () => {
  beforeEach(() => sessionStorage.clear())

  it('genera la misma clave sin importar el orden de los items', () => {
    const base = {
      cliente_nombre: 'Ana',
      cliente_email: 'Ana@Example.com',
      cliente_telefono: '115',
      cliente_dni: '123',
      direccion: 'Calle 1',
      codigo_postal: '3360',
      metodo_pago: 'mercadopago',
      costo_envio: 0,
      cupon_codigo: null,
    }

    const a = clavePedido({
      ...base,
      items: [
        { producto_id: 'p1', talle: 'M', cantidad: 1 },
        { producto_id: 'p2', talle: 'L', cantidad: 2 },
      ],
    })
    const b = clavePedido({
      ...base,
      items: [
        { producto_id: 'p2', talle: 'L', cantidad: 2 },
        { producto_id: 'p1', talle: 'M', cantidad: 1 },
      ],
    })

    expect(a).toBe(b)
  })

  it('recupera el pedido solo si coincide la clave', () => {
    guardarPedidoPendiente({
      clave: 'clave-a',
      ordenId: 'orden-1',
      ordenToken: 'token',
      resumen,
    })

    expect(leerPedidoPendiente('clave-b')).toBeNull()
    expect(leerPedidoPendiente('clave-a')?.ordenId).toBe('orden-1')
    expect(leerPedidoPendienteActual()?.ordenId).toBe('orden-1')
  })

  it('descarta el pedido vencido', () => {
    guardarPedidoPendiente({
      clave: 'clave-a',
      ordenId: 'orden-1',
      ordenToken: 'token',
      resumen,
      expiraEn: 1_000,
    })

    expect(leerPedidoPendienteActual(1_001)).toBeNull()
    expect(leerPedidoPendienteActual(1_001)).toBeNull()
  })

  it('permite limpiar el pedido pendiente', () => {
    guardarPedidoPendiente({
      clave: 'clave-a',
      ordenId: 'orden-1',
      ordenToken: 'token',
      resumen,
    })

    limpiarPedidoPendiente()

    expect(leerPedidoPendienteActual()).toBeNull()
  })
})
