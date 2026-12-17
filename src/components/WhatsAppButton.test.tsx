import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { WhatsAppButton } from './WhatsAppButton'

describe('WhatsAppButton', () => {
  it('expone el gancho para desplazarlo cuando aparece la barra de compra', () => {
    render(<WhatsAppButton />)

    const enlace = screen.getByRole('link', { name: 'Contactanos por WhatsApp' })
    expect(enlace).toHaveClass('whatsapp-flotante', 'bottom-20')
  })

  it('se oculta con un modal abierto y vuelve al cerrarlo', async () => {
    render(<WhatsAppButton />)

    const modal = document.createElement('div')
    modal.setAttribute('role', 'dialog')
    modal.setAttribute('aria-modal', 'true')
    modal.className = 'fixed inset-0 z-50'
    document.body.appendChild(modal)

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Contactanos por WhatsApp' })).not.toBeInTheDocument()
    })

    modal.remove()

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Contactanos por WhatsApp' })).toBeInTheDocument()
    })
  })

  it('también se oculta con un lightbox montado como div sin role', async () => {
    render(<WhatsAppButton />)

    const lightbox = document.createElement('div')
    lightbox.className = 'fixed inset-0 z-50 bg-black/90'
    document.body.appendChild(lightbox)

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Contactanos por WhatsApp' })).not.toBeInTheDocument()
    })

    lightbox.remove()

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Contactanos por WhatsApp' })).toBeInTheDocument()
    })
  })

  it('no se oculta con el aviso de cookies, que no es un modal', () => {
    const banner = document.createElement('div')
    banner.setAttribute('role', 'dialog')
    banner.className = 'fixed inset-x-0 bottom-14 z-50'
    document.body.appendChild(banner)

    render(<WhatsAppButton />)

    expect(screen.getByRole('link', { name: 'Contactanos por WhatsApp' })).toBeInTheDocument()
    banner.remove()
  })
})
