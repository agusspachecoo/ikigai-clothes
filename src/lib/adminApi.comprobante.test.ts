import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const invoke = vi.fn()
  const uploadToSignedUrl = vi.fn()
  const storageFrom = vi.fn(() => ({ uploadToSignedUrl }))
  return { invoke, uploadToSignedUrl, storageFrom }
})

vi.mock('./supabase', () => ({
  supabase: {
    functions: { invoke: mocks.invoke },
    storage: { from: mocks.storageFrom },
  },
}))

import { actualizarComprobanteOrden, subirComprobante } from './adminApi'

const ORDEN = '11111111-1111-4111-8111-111111111111'
const ARCHIVO = new File(['comprobante'], 'comprobante.jpg', { type: 'image/jpeg' })

describe('comprobante de transferencia', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('conserva el pathToken y lo envía a registrar-comprobante', async () => {
    const path = `${ORDEN}-1234-abcd.jpg`
    const comprobanteUrl = `comprobantes/${path}`
    mocks.invoke
      .mockResolvedValueOnce({
        data: {
          path,
          token: 'signed-upload-token',
          comprobanteUrl,
          pathToken: 'exp.firma',
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: { ok: true }, error: null })
    mocks.uploadToSignedUrl.mockResolvedValue({ error: null })

    const subida = await subirComprobante(ARCHIVO, ORDEN, null)

    expect(subida).toEqual({ url: comprobanteUrl, pathToken: 'exp.firma', error: null })
    expect(mocks.uploadToSignedUrl).toHaveBeenCalledWith(
      path,
      'signed-upload-token',
      ARCHIVO,
      { contentType: 'image/jpeg', cacheControl: '3600' },
    )

    const vinculado = await actualizarComprobanteOrden(
      ORDEN,
      subida.url!,
      null,
      subida.pathToken!,
    )

    expect(vinculado).toEqual({ error: null })
    expect(mocks.invoke).toHaveBeenNthCalledWith(2, 'registrar-comprobante', {
      body: {
        ordenId: ORDEN,
        path: comprobanteUrl,
        pathToken: 'exp.firma',
        ordenToken: undefined,
      },
    })
  })

  it('propaga el error real de la Edge Function al vincular', async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: { json: async () => ({ error: 'Comprobante inválido.' }) },
      },
    })

    const res = await actualizarComprobanteOrden(
      ORDEN,
      `comprobantes/${ORDEN}-1234-abcd.jpg`,
      undefined,
      'exp.firma',
    )

    expect(res).toEqual({ error: 'Comprobante inválido.' })
  })
})
