import { useState } from 'react'
import { obtenerUrlImagen } from '../lib/imagenes'

export function MiniaturaProducto({
  src,
  alt,
  onAmpliar,
}: {
  src?: string | null
  alt: string
  onAmpliar?: () => void
}) {
  const url = obtenerUrlImagen(src ?? null)
  const [urlFallida, setUrlFallida] = useState<string | null>(null)
  const fallo = urlFallida !== null && urlFallida === url

  if (!url || fallo) {
    return (
      <div
        role="img"
        aria-label={alt}
        className="w-12 h-12 rounded-md border border-base-300 bg-base-200 flex items-center justify-center shrink-0 text-base-content/40"
      >
        <svg
          className="h-5 w-5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M6 3.75L2.25 6.75l2.25 3 1.5-1.125V20.25h12V8.625l1.5 1.125 2.25-3L18 3.75h-1.5a2.25 2.25 0 01-4.5 0h-1.5a2.25 2.25 0 01-4.5 0H6z"
          />
        </svg>
      </div>
    )
  }

  const imagen = (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      decoding="async"
      width={48}
      height={48}
      onError={() => setUrlFallida(url)}
      className="w-12 h-12 rounded-md border border-base-300 object-cover shrink-0 bg-base-200"
    />
  )

  if (!onAmpliar) return imagen

  return (
    <button
      type="button"
      onClick={onAmpliar}
      aria-label={`Ampliar imagen de ${alt}`}
      title="Ampliar imagen"
      className="shrink-0 cursor-zoom-in rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
    >
      {imagen}
    </button>
  )
}
