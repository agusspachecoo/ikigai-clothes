const FLECHA_CLS =
  'absolute top-1/2 -translate-y-1/2 z-20 hidden md:flex h-10 w-10 lg:h-11 lg:w-11 items-center justify-center rounded-full bg-white/90 text-neutral-800 shadow-md ring-1 ring-black/5 backdrop-blur transition hover:bg-white hover:scale-105 active:scale-95 disabled:opacity-30 disabled:pointer-events-none disabled:hover:scale-100'

interface Props {
  puedeAnterior: boolean
  puedeSiguiente: boolean
  onAnterior: () => void
  onSiguiente: () => void
  etiquetaAnterior?: string
  etiquetaSiguiente?: string
}

export function FlechasCarrusel({
  puedeAnterior,
  puedeSiguiente,
  onAnterior,
  onSiguiente,
  etiquetaAnterior = 'Ver anteriores',
  etiquetaSiguiente = 'Ver siguientes',
}: Props) {
  if (!puedeAnterior && !puedeSiguiente) return null

  return (
    <>
      <button
        type="button"
        aria-label={etiquetaAnterior}
        onClick={onAnterior}
        disabled={!puedeAnterior}
        className={`${FLECHA_CLS} left-1 lg:left-3`}
      >
        <span aria-hidden="true" className="-mt-0.5 text-2xl leading-none">
          ‹
        </span>
      </button>
      <button
        type="button"
        aria-label={etiquetaSiguiente}
        onClick={onSiguiente}
        disabled={!puedeSiguiente}
        className={`${FLECHA_CLS} right-1 lg:right-3`}
      >
        <span aria-hidden="true" className="-mt-0.5 text-2xl leading-none">
          ›
        </span>
      </button>
    </>
  )
}
