import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MiniaturaProducto } from './MiniaturaProducto'

describe('MiniaturaProducto', () => {
  it('renderiza la imagen cuadrada con alt descriptivo', () => {
    render(
      <MiniaturaProducto
        src="https://cdn.example.com/remera.jpg"
        alt="Remera Negra, talle M"
      />,
    )

    const img = screen.getByRole('img', { name: 'Remera Negra, talle M' })
    expect(img.tagName).toBe('IMG')
    expect(img).toHaveAttribute('src', 'https://cdn.example.com/remera.jpg')
    expect(img).toHaveClass('w-12', 'h-12', 'object-cover', 'rounded-md', 'border')
  })

  it('usa un placeholder limpio si no hay imagen', () => {
    render(<MiniaturaProducto src={null} alt="Buzo, talle L" />)

    const placeholder = screen.getByRole('img', { name: 'Buzo, talle L' })
    expect(placeholder.tagName).toBe('DIV')
  })

  it('reemplaza la imagen por el placeholder si falla la carga', () => {
    render(<MiniaturaProducto src="https://cdn.example.com/rota.jpg" alt="Pantalón, talle 42" />)

    const img = screen.getByRole('img', { name: 'Pantalón, talle 42' })
    fireEvent.error(img)

    const placeholder = screen.getByRole('img', { name: 'Pantalón, talle 42' })
    expect(placeholder.tagName).toBe('DIV')
  })

  it('permite ampliar la imagen con un botón accesible', () => {
    const onAmpliar = vi.fn()
    render(
      <MiniaturaProducto
        src="https://cdn.example.com/remera.jpg"
        alt="Remera Negra, talle M"
        onAmpliar={onAmpliar}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Ampliar imagen de Remera Negra, talle M' }))
    expect(onAmpliar).toHaveBeenCalledTimes(1)
  })
})
