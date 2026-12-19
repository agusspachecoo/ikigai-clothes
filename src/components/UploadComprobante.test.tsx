import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  subirComprobante: vi.fn(),
  actualizarComprobanteOrden: vi.fn(),
}))

vi.mock('../lib/adminApi', () => mocks)

import { UploadComprobante } from './UploadComprobante'

const ORDEN = '11111111-1111-4111-8111-111111111111'

function elegirArchivo(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  const archivo = new File(['comprobante'], 'comprobante.pdf', { type: 'application/pdf' })
  fireEvent.change(input, { target: { files: [archivo] } })
}

describe('UploadComprobante', () => {
  beforeEach(() => {
    mocks.subirComprobante.mockReset()
    mocks.actualizarComprobanteOrden.mockReset()
  })

  it('pasa el pathToken al vincular y avisa éxito solo después', async () => {
    mocks.subirComprobante.mockResolvedValue({
      url: 'comprobantes/archivo.pdf',
      pathToken: 'exp.firma',
      error: null,
    })
    mocks.actualizarComprobanteOrden.mockResolvedValue({ error: null })
    const onEnviado = vi.fn()

    const { container } = render(
      <UploadComprobante ordenId={ORDEN} enviado={false} onEnviado={onEnviado} />,
    )

    elegirArchivo(container)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comprobante' }))

    await waitFor(() => expect(onEnviado).toHaveBeenCalledTimes(1))
    expect(mocks.actualizarComprobanteOrden).toHaveBeenCalledWith(
      ORDEN,
      'comprobantes/archivo.pdf',
      undefined,
      'exp.firma',
    )
  })

  it('muestra el error real y no marca el pedido como enviado si falla el vínculo', async () => {
    mocks.subirComprobante.mockResolvedValue({
      url: 'comprobantes/archivo.pdf',
      pathToken: 'exp.firma',
      error: null,
    })
    mocks.actualizarComprobanteOrden.mockResolvedValue({ error: 'Comprobante inválido.' })
    const onEnviado = vi.fn()

    const { container } = render(
      <UploadComprobante ordenId={ORDEN} enviado={false} onEnviado={onEnviado} />,
    )

    elegirArchivo(container)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comprobante' }))

    expect(await screen.findByText('Comprobante inválido.')).toBeInTheDocument()
    expect(onEnviado).not.toHaveBeenCalled()
  })
})
