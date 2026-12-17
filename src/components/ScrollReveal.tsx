import { useEffect } from 'react'

const SELECTOR = '[data-reveal]:not(.is-visible)'

/**
 * Observa una sola vez los elementos marcados con `data-reveal` y les agrega
 * `is-visible`. Usa un único IntersectionObserver y un MutationObserver para
 * cubrir contenido que aparece después (catálogo, filtros, carruseles).
 */
export function ScrollReveal() {
  useEffect(() => {
    const reducirMovimiento = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    if (reducirMovimiento || typeof IntersectionObserver === 'undefined') {
      document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.add('is-visible'))
      return
    }

    const observados = new WeakSet<Element>()
    const observer = new IntersectionObserver(
      (entradas) => {
        for (const entrada of entradas) {
          if (!entrada.isIntersecting) continue
          entrada.target.classList.add('is-visible')
          observer.unobserve(entrada.target)
        }
      },
      { threshold: 0.05, rootMargin: '0px 0px -8% 0px' },
    )

    let frame = 0

    function observar() {
      document.querySelectorAll(SELECTOR).forEach((el) => {
        if (observados.has(el)) return
        observados.add(el)
        observer.observe(el)
      })
    }

    function programar() {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        observar()
      })
    }

    observar()

    const mutaciones = new MutationObserver(programar)
    mutaciones.observe(document.body, { childList: true, subtree: true })

    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      observer.disconnect()
      mutaciones.disconnect()
    }
  }, [])

  return null
}
