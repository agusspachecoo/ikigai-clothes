import { useEffect, useState } from 'react'
import { IMAGEN_FALLBACK, obtenerUrlImagen } from '../lib/imagenes'

export interface ProductoLightbox {
  nombre: string
  talle?: string | null
  imagen?: string | null
}

export function LightboxProducto({
  producto,
  onCerrar,
}: {
  producto: ProductoLightbox | null
  onCerrar: () => void
}) {
  const abierto = producto !== null
  const url = obtenerUrlImagen(producto?.imagen ?? null) || IMAGEN_FALLBACK
  const [urlFallida, setUrlFallida] = useState<string | null>(null)
  const src = urlFallida === url ? IMAGEN_FALLBACK : url

  useEffect(() => {
    if (!abierto) return

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      onCerrar()
    }

    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [abierto, onCerrar])

  if (!producto) return null

  const talle = producto.talle || 'único'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Imagen ampliada de ${producto.nombre}`}
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      style={{ zIndex: 1000 }}
      onClick={onCerrar}
    >
      <div
        className="relative flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-base-100 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="relative flex min-h-0 items-center justify-center bg-base-200">
          <img
            src={src}
            alt={`Imagen ampliada de ${producto.nombre}, talle ${talle}`}
            loading="lazy"
            decoding="async"
            className="max-h-[70dvh] w-auto max-w-full object-contain"
            onError={() => {
              if (src !== IMAGEN_FALLBACK) setUrlFallida(url)
            }}
          />
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar imagen ampliada"
            className="btn btn-circle btn-sm absolute right-3 top-3 border-0 bg-base-100/90 text-base-content shadow-md hover:bg-base-100"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-base font-semibold">{producto.nombre}</p>
          <p className="mt-0.5 text-sm opacity-60">Talle {talle}</p>
        </div>
      </div>
    </div>
  )
}
