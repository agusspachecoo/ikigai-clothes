import { useCallback, useEffect, useState, type RefObject } from 'react'

/**
 * Controla un carrusel horizontal: indica si hay recorrido hacia cada lado y
 * expone un desplazamiento suave con `scrollBy`.
 */
export function useCarruselFlechas<T extends HTMLElement>(
  ref: RefObject<T | null>,
  itemsKey?: string | number,
) {
  const [puedeAnterior, setPuedeAnterior] = useState(false)
  const [puedeSiguiente, setPuedeSiguiente] = useState(false)

  const actualizar = useCallback(() => {
    const el = ref.current
    if (!el) return

    const max = el.scrollWidth - el.clientWidth
    setPuedeAnterior(el.scrollLeft > 1)
    setPuedeSiguiente(max > 1 && el.scrollLeft < max - 1)
  }, [ref])

  useEffect(() => {
    const el = ref.current
    if (!el) return

    actualizar()
    el.addEventListener('scroll', actualizar, { passive: true })

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(actualizar) : null
    observer?.observe(el)
    window.addEventListener('resize', actualizar)

    return () => {
      el.removeEventListener('scroll', actualizar)
      observer?.disconnect()
      window.removeEventListener('resize', actualizar)
    }
  }, [ref, actualizar, itemsKey])

  const desplazar = useCallback(
    (direccion: -1 | 1, paso?: number) => {
      const el = ref.current
      if (!el) return

      const ancho = paso && paso > 0 ? paso : el.clientWidth * 0.8
      if (ancho <= 0) return

      el.scrollBy({ left: direccion * ancho, behavior: 'smooth' })
    },
    [ref],
  )

  return { puedeAnterior, puedeSiguiente, desplazar, actualizar }
}
