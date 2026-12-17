import { useEffect, useState } from 'react'
import { WHATSAPP_URL } from '../lib/contacto'

function esVisible(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false
  if (el.closest('[hidden], [aria-hidden="true"]')) return false

  const estilo = window.getComputedStyle(el)
  return (
    estilo.display !== 'none' &&
    estilo.visibility !== 'hidden' &&
    estilo.opacity !== '0'
  )
}

function cubreLaPantalla(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.classList.contains('pointer-events-none')) return false

  const clases = el.classList
  if (
    clases.contains('fixed') &&
    (clases.contains('inset-0') ||
      (clases.contains('inset-x-0') && clases.contains('inset-y-0')))
  ) {
    return true
  }

  const estilo = window.getComputedStyle(el)
  if (estilo.position !== 'fixed') return false

  const rect = el.getBoundingClientRect()
  return (
    rect.width >= window.innerWidth * 0.95 &&
    rect.height >= window.innerHeight * 0.95
  )
}

/**
 * Detecta cualquier modal, drawer o visor ampliado visible en el documento.
 *
 * Cubre los `<dialog>` nativos y los modales de DaisyUI (`modal-open`), los
 * elementos con `role="dialog"`/`aria-modal="true"` y los overlays a pantalla
 * completa montados como `<div>` (también si vienen de un portal). El banner de
 * cookies queda afuera: no es modal y no bloquea la página.
 */
function hayOverlayAbierto(): boolean {
  if (typeof document === 'undefined') return false

  const modales = document.querySelectorAll(
    'dialog[open], dialog.modal-open, [aria-modal="true"], [role="dialog"]',
  )
  for (const modal of modales) {
    if (!esVisible(modal)) continue
    if (modal.getAttribute('role') === 'dialog' && !modal.hasAttribute('aria-modal')) {
      // Un role="dialog" sin aria-modal solo se considera modal si ocupa la
      // pantalla (drawers/lightboxes); así no se oculta por el aviso de cookies.
      if (cubreLaPantalla(modal)) return true
      continue
    }
    return true
  }

  const overlays = document.querySelectorAll(
    '[class~="fixed"][class~="inset-0"], [class~="fixed"][class~="inset-x-0"][class~="inset-y-0"]',
  )
  for (const overlay of overlays) {
    if (esVisible(overlay) && cubreLaPantalla(overlay)) return true
  }

  return false
}

export function WhatsAppButton() {
  const [oculto, setOculto] = useState(false)

  useEffect(() => {
    let frame = 0

    const actualizar = () => {
      frame = 0
      setOculto(hayOverlayAbierto())
    }

    const programar = () => {
      if (frame) return
      frame = window.requestAnimationFrame(actualizar)
    }

    actualizar()

    const observer = new MutationObserver(programar)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'open', 'hidden', 'aria-modal', 'aria-hidden', 'role', 'style'],
    })
    window.addEventListener('resize', programar)

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', programar)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  if (oculto) return null

  return (
    <a
      href={WHATSAPP_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Contactanos por WhatsApp"
      className="whatsapp-flotante fixed bottom-20 right-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-[#25D366] text-white hover:bg-[#1fb958] hover:scale-110 transition-all lg:bottom-6 lg:right-6 lg:h-14 lg:w-14"
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6 lg:h-7 lg:w-7" fill="currentColor" aria-hidden="true">
        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
      </svg>
    </a>
  )
}
