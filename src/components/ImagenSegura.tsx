import { useState, type ImgHTMLAttributes } from 'react'
import { obtenerUrlImagen } from '../lib/imagenes'

interface ImagenSeguraProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null
}

export function ImagenSegura({
  src,
  srcSet,
  onError,
  style,
  draggable = false,
  loading = 'lazy',
  decoding = 'async',
  ...props
}: ImagenSeguraProps) {
  const normalizada = obtenerUrlImagen(src ?? null)
  const [urlFallida, setUrlFallida] = useState<string | null>(null)
  const oculta = urlFallida === normalizada

  return (
    <img
      decoding={decoding}
      loading={loading}
      {...props}
      draggable={draggable}
      src={normalizada || undefined}
      srcSet={oculta ? undefined : srcSet}
      style={oculta ? { ...style, display: 'none' } : style}
      data-local-fallback="1"
      onError={(event) => {
        onError?.(event)
        ;(event.currentTarget as HTMLElement).style.display = 'none'
        if (!oculta) setUrlFallida(normalizada)
      }}
    />
  )
}
