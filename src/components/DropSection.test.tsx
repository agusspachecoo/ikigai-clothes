import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { DropSection } from './DropSection'
import type { DropVista } from '../hooks/useDropsDestacados'

const FUTURO = new Date(Date.now() + 60 * 60 * 1000).toISOString()

function vista(activo = true): DropVista {
  return {
    drop: {
      id: 'drop-1',
      titulo: 'Winter Drop',
      descripcion: null,
      fecha_lanzamiento: FUTURO,
      activo,
      created_at: '',
    },
    lanzado: false,
    productos: [],
    previews: [{ producto_id: 'prod-1', imagen: null }],
  }
}

function renderSeccion(dropVista: DropVista) {
  return render(
    <MemoryRouter>
      <DropSection vista={dropVista} onRevelar={() => undefined} />
    </MemoryRouter>,
  )
}

describe('DropSection', () => {
  it('muestra los productos en una fila deslizable horizontalmente', () => {
    const { container } = renderSeccion(vista())

    const track = container.querySelector('[role="list"]')
    expect(track).toHaveClass('flex', 'overflow-x-auto', 'overflow-y-visible')
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('no renderiza nada si el drop está desactivado', () => {
    const { container } = renderSeccion(vista(false))

    expect(container).toBeEmptyDOMElement()
  })
})
