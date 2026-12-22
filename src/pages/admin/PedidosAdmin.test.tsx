import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PedidosAdmin } from './PedidosAdmin'
import { comprobanteFirmado, getOrdenesAdmin } from '../../lib/adminApi'

vi.mock('../../lib/adminApi', () => ({
  getOrdenesAdmin: vi.fn(),
  actualizarEstadoOrden: vi.fn(),
  comprobanteFirmado: vi.fn(),
  ESTADOS_ORDEN: [
    'pendiente',
    'pendiente_verificacion',
    'pagado',
    'enviado',
    'entregado',
    'cancelado',
  ],
  ESTADO_LABEL: {
    pendiente: 'Pendiente de pago',
    pendiente_verificacion: 'Pendiente de verificacion',
    pagado: 'Pagado',
    enviado: 'Enviado',
    entregado: 'Entregado',
    cancelado: 'Cancelado',
  },
}))

const SIGNED_URL =
  'https://demo.supabase.co/storage/v1/object/sign/comprobantes/abc-123-456.jpg?token=token-demo&expiresIn=300'

const ORDEN = {
  id: '11111111-2222-3333-4444-555555555555',
  cliente_nombre: 'Martina Perez',
  cliente_email: 'martina@example.com',
  cliente_telefono: '111111111',
  cliente_dni: '12345678',
  direccion: 'Av. Siempre Viva 742',
  codigo_postal: '5000',
  metodo_pago: 'transferencia' as const,
  monto_total: 150000,
  costo_envio: 0,
  estado: 'pendiente' as const,
  estado_pago: 'pendiente' as const,
  estado_envio: 'pendiente' as const,
  comprobante_url: 'comprobantes/abc-123-456.jpg',
  cupon_codigo: null,
  descuento_cupon: 0,
  descuento_promociones: 0,
  descuento_outfit: 0,
  cupon_consumido: null,
  promociones_aplicadas: [],
  envio_detalle: null,
  created_at: '2026-10-01T12:00:00Z',
  orden_items: [],
}

describe('PedidosAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getOrdenesAdmin).mockResolvedValue({ data: [ORDEN], error: null })
    vi.mocked(comprobanteFirmado).mockResolvedValue({ url: SIGNED_URL, error: null })
  })

  it('abre el comprobante directamente sin abrir el modal de detalle', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<PedidosAdmin />)

    fireEvent.click(await screen.findByRole('button', { name: 'Ver comprobante' }))

    await waitFor(() => expect(comprobanteFirmado).toHaveBeenCalledWith('comprobantes/abc-123-456.jpg'))

    const imagen = await screen.findByRole('img', { name: 'Comprobante de pago' })
    expect(imagen).toHaveAttribute('src', SIGNED_URL)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(openSpy).not.toHaveBeenCalled()
  })

  it('muestra la miniatura del producto en el detalle del pedido', async () => {
    mockOrdenConItem()
    render(<PedidosAdmin />)
    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }))

    const img = await screen.findByAltText('Remera Negra, talle M')
    expect(img).toHaveAttribute('src', 'https://cdn.example.com/remera.jpg')
  })

  it('amplía la imagen del ítem y cierra solo el lightbox con Escape', async () => {
    mockOrdenConItem()
    render(<PedidosAdmin />)
    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Ampliar imagen de Remera Negra, talle M' }),
    )

    const lightbox = screen.getByRole('dialog', { name: 'Imagen ampliada de Remera Negra' })
    expect(lightbox).toHaveStyle({ zIndex: '1000' })
    expect(within(lightbox).getByText('Remera Negra')).toBeInTheDocument()
    expect(within(lightbox).getByText('Talle M')).toBeInTheDocument()
    expect(
      within(lightbox).getByRole('img', { name: 'Imagen ampliada de Remera Negra, talle M' }),
    ).toHaveAttribute('src', 'https://cdn.example.com/remera.jpg')

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(
      screen.queryByRole('dialog', { name: 'Imagen ampliada de Remera Negra' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Pedido 11111111/ })).toBeInTheDocument()
  })
})

function mockOrdenConItem() {
  vi.mocked(getOrdenesAdmin).mockResolvedValue({
    data: [
      {
        ...ORDEN,
        orden_items: [
          {
            id: 'item-1',
            orden_id: ORDEN.id,
            producto_id: 'prod-1',
            talle: 'M',
            cantidad: 1,
            precio_unitario: 150000,
            producto: {
              nombre: 'Remera Negra',
              imagenes: ['https://cdn.example.com/remera.jpg'],
            },
          },
        ],
      },
    ],
    error: null,
  })
}
