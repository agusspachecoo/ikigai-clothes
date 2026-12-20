import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  validarCupon: vi.fn(),
  aplicarCupon: vi.fn(),
  quitarCupon: vi.fn(),
  cuponActual: null as null | {
    codigo: string
    descripcion: string | null
    tipo: 'porcentaje' | 'fijo'
    valor: number
    descuento_maximo: null
    minimo_compra: number
  },
}))

vi.mock('../lib/cupones', () => ({
  aplicarCupon: mocks.validarCupon,
  formatearBeneficioCupon: (cupon: { tipo: 'porcentaje' | 'fijo'; valor: number }) =>
    cupon.tipo === 'porcentaje' ? `${cupon.valor}% OFF` : `$${cupon.valor} OFF`,
}))

vi.mock('../context/cart', () => ({
  useCart: () => ({
    cupon: mocks.cuponActual,
    total: 1000,
    totalesTarjeta: { subtotalPostPromociones: 800 },
    aplicarCupon: mocks.aplicarCupon,
    quitarCupon: mocks.quitarCupon,
  }),
}))

import { CouponInput } from './CouponInput'

const CUPON = {
  codigo: 'PROMO10',
  descripcion: '10% off',
  tipo: 'porcentaje' as const,
  valor: 10,
  descuento_maximo: null,
  minimo_compra: 0,
}

function renderEnFormulario() {
  const onSubmit = vi.fn()
  render(
    <form onSubmit={onSubmit}>
      <CouponInput variant="checkout" subtotal={800} />
    </form>,
  )
  return onSubmit
}

describe('CouponInput', () => {
  beforeEach(() => {
    mocks.validarCupon.mockReset()
    mocks.aplicarCupon.mockReset()
    mocks.quitarCupon.mockReset()
    mocks.cuponActual = null
  })

  it('muestra el beneficio en el badge del cupón aplicado', () => {
    mocks.cuponActual = { ...CUPON, codigo: 'IKIGAI', valor: 30 }

    render(<CouponInput variant="checkout" />)

    expect(screen.getByText('IKIGAI · 30% OFF')).toBeInTheDocument()
  })

  it('normaliza el código y no dispara el submit del form padre', async () => {
    mocks.validarCupon.mockResolvedValue({ ok: true, descuento: 80, cupon: CUPON })
    const onSubmit = renderEnFormulario()

    fireEvent.change(screen.getByLabelText('Cupón de descuento'), {
      target: { value: ' promo10 ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

    await waitFor(() =>
      expect(mocks.validarCupon).toHaveBeenCalledWith('PROMO10', 800),
    )
    await waitFor(() => expect(mocks.aplicarCupon).toHaveBeenCalledWith(CUPON))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('muestra el error visible cuando el cupón es rechazado', async () => {
    mocks.validarCupon.mockResolvedValue({ ok: false, motivo: 'El cupón venció.' })
    renderEnFormulario()

    fireEvent.change(screen.getByLabelText('Cupón de descuento'), {
      target: { value: 'VENCIDO' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('El cupón venció.')
    expect(mocks.aplicarCupon).not.toHaveBeenCalled()
  })

  it('sale del estado de carga y muestra error si la validación falla de forma inesperada', async () => {
    mocks.validarCupon.mockRejectedValue(new Error('network'))
    renderEnFormulario()

    fireEvent.change(screen.getByLabelText('Cupón de descuento'), {
      target: { value: 'ERROR' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos validar el cupón. Probá de nuevo.',
    )
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeEnabled()
  })
})
