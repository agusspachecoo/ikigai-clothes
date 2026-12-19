import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const order = vi.fn()
  const eq = vi.fn(() => ({ order }))
  const select = vi.fn(() => ({ eq }))
  const from = vi.fn(() => ({ select }))
  const rpc = vi.fn()
  return { order, eq, select, from, rpc }
})

vi.mock('./supabase', () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}))

import { getMisPedidos } from './misPedidos'

describe('getMisPedidos', () => {
  beforeEach(() => {
    mocks.rpc.mockReset()
    mocks.from.mockClear()
    mocks.select.mockClear()
    mocks.eq.mockClear()
    mocks.order.mockReset()
  })

  it('reclama las órdenes por email antes de consultar las del usuario', async () => {
    mocks.rpc.mockResolvedValue({ data: 1, error: null })
    mocks.order.mockResolvedValue({ data: [], error: null })

    const res = await getMisPedidos('user-1')

    expect(mocks.rpc).toHaveBeenCalledWith('reclamar_ordenes_por_email')
    expect(mocks.from).toHaveBeenCalledWith('ordenes')
    expect(mocks.eq).toHaveBeenCalledWith('cliente_id', 'user-1')
    expect(res).toEqual({ data: [], error: null })
  })

  it('sigue mostrando los pedidos si el reclamo falla', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'function not found' } })
    mocks.order.mockResolvedValue({ data: [], error: null })

    const res = await getMisPedidos('user-1')

    expect(res.error).toBeNull()
    expect(res.data).toEqual([])
  })

  it('no consulta nada sin usuario', async () => {
    const res = await getMisPedidos('')

    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.from).not.toHaveBeenCalled()
    expect(res).toEqual({ data: [], error: null })
  })
})
