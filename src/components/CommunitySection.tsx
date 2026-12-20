import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { ComunidadFoto } from '../types/database'
import { ImagenSegura } from './ImagenSegura'
import { useSwipe } from '../hooks/useSwipe'
import { useCarruselFlechas } from '../hooks/useCarruselFlechas'
import { FlechasCarrusel } from './FlechasCarrusel'

const NOMBRE_USUARIOS = [
  '@lucas.fit',
  '@sofia.style',
  '@mati.urban',
  '@camila.look',
  '@juanki.street',
  '@valen.mode',
  '@agustín.kai',
  '@flor.outfit',
]

const FOTOS_FALLBACK = [
  'https://images.unsplash.com/photo-1523398002811-999ca8dec234?w=600&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1487222477894-8943e31ef7b2?w=600&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1503342394128-c104d54dba01?w=600&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1529139574466-a303027c1d8b?w=600&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=600&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1503342217505-b0a15ec3261c?w=600&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=600&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1488161628813-04466f872be2?w=600&q=80&auto=format&fit=crop',
]

interface FotoDisplay {
  id: string
  autor: string
  handle: string | null
  img: string
}

export function CommunitySection() {
  const carouselRef = useRef<HTMLDivElement>(null)
  const [fotos, setFotos] = useState<FotoDisplay[]>([])
  const [cargado, setCargado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const { puedeAnterior, puedeSiguiente, desplazar } = useCarruselFlechas(
    carouselRef,
    fotos.length,
  )

  useEffect(() => {
    let activo = true

    async function cargar() {
      const { data, error: err } = await supabase
        .from('comunidad_fotos')
        .select('*')
        .eq('aprobado', true)
        .order('orden', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false })

      if (!activo) return

      if (err) {
        setError('No se pudieron cargar las fotos de la comunidad.')
        setFotos([])
        setCargado(true)
        return
      }

      const reales = (data ?? []) as ComunidadFoto[]
      if (reales.length > 0) {
        setFotos(
          reales.map((f) => ({
            id: f.id,
            autor: f.nombre_usuario || '@ikigai',
            handle: f.instagram_handle ?? null,
            img: f.imagen_url,
          })),
        )
      } else {
        setFotos(
          FOTOS_FALLBACK.map((img, i) => ({
            id: `fallback-${i}`,
            autor: NOMBRE_USUARIOS[i] ?? '@ikigai',
            handle: null,
            img,
          })),
        )
      }
      setCargado(true)
    }

    cargar()
    return () => {
      activo = false
    }
  }, [])

  useEffect(() => {
    if (lightboxIndex === null) return

    function onKey(e: KeyboardEvent) {
      const total = fotos.length
      if (e.key === 'Escape') {
        setLightboxIndex(null)
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setLightboxIndex((i) => ((i ?? 0) - 1 + total) % total)
        return
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        setLightboxIndex((i) => ((i ?? 0) + 1) % total)
      }
    }

    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [lightboxIndex, fotos.length])

  const irASiguiente = useCallback(() => {
    setLightboxIndex((i) => ((i ?? 0) + 1) % fotos.length)
  }, [fotos.length])

  const irAAnterior = useCallback(() => {
    setLightboxIndex((i) => ((i ?? 0) - 1 + fotos.length) % fotos.length)
  }, [fotos.length])

  const swipeLightbox = useSwipe({
    enabled: lightboxIndex !== null && fotos.length > 1,
    onSwipeLeft: irASiguiente,
    onSwipeRight: irAAnterior,
  })

  if (!cargado) {
    return (
      <section className="max-w-[1600px] mx-auto px-3 sm:px-5 py-6">
        <div className="bg-white rounded-sm border border-base-300/60 p-6 my-8">
          <div className="skeleton h-8 w-72 mb-6 rounded-sm"></div>
          <div className="flex gap-3 overflow-hidden">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="shrink-0 w-40 md:w-44 aspect-[9/16] skeleton rounded-sm"></div>
            ))}
          </div>
        </div>
      </section>
    )
  }

  if (error) {
    return (
      <section className="max-w-[1600px] mx-auto px-3 sm:px-5 py-6">
        <div className="bg-white rounded-sm border border-base-300/60 p-6 my-8">
          <h2 className="text-2xl md:text-3xl font-bold mb-3">Nuestra Comunidad Vistiendo Ikigai!</h2>
          <p className="text-sm text-error">{error}</p>
        </div>
      </section>
    )
  }

  if (fotos.length === 0) {
    return (
      <section className="max-w-[1600px] mx-auto px-3 sm:px-5 py-6">
        <div className="bg-white rounded-sm border border-base-300/60 p-6 my-8">
          <h2 className="text-2xl md:text-3xl font-bold mb-3">Nuestra Comunidad Vistiendo Ikigai!</h2>
          <p className="text-sm opacity-70">Todavía no hay fotos aprobadas de la comunidad.</p>
        </div>
      </section>
    )
  }

  return (
    <section className="max-w-[1600px] mx-auto px-3 sm:px-5 py-6">
      <div className="bg-white rounded-sm border border-base-300/60 p-6 my-8">
        <h2 className="text-2xl md:text-3xl font-bold mb-6">
          Nuestra Comunidad Vistiendo Ikigai!
        </h2>

        <div className="relative">
          <FlechasCarrusel
            puedeAnterior={puedeAnterior}
            puedeSiguiente={puedeSiguiente}
            onAnterior={() => desplazar(-1)}
            onSiguiente={() => desplazar(1)}
            etiquetaAnterior="Ver fotos anteriores de la comunidad"
            etiquetaSiguiente="Ver más fotos de la comunidad"
          />

          <div
            ref={carouselRef}
            className="flex gap-3 overflow-x-auto snap-x snap-proximity pb-3 scrollbar-thin-ikigai touch-pan-y overscroll-x-contain scroll-touch"
          >
            {fotos.map((foto, i) => (
              <div
                key={foto.id}
                className="snap-center shrink-0 w-40 md:w-44 aspect-[9/16] rounded-sm overflow-hidden bg-base-200 border border-base-300/60 relative group"
              >
                <button
                  type="button"
                  aria-label={`Ver foto ampliada de ${foto.autor}`}
                  onClick={() => setLightboxIndex(i)}
                  className="w-full h-full block relative cursor-pointer"
                >
                  <ImagenSegura
                    src={foto.img}
                    alt={
                      foto.handle
                        ? `Look de la comunidad de ${foto.autor} (${foto.handle})`
                        : `Look de la comunidad de ${foto.autor}`
                    }
                    className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    loading="lazy"
                    decoding="async"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/50 to-transparent pointer-events-none" />
                  <span className="absolute bottom-2 left-2 text-white text-xs font-semibold drop-shadow">
                    {foto.autor}
                  </span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {lightboxIndex !== null && fotos.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visor de fotos de la comunidad"
          className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4 cursor-zoom-out touch-pan-y"
          {...swipeLightbox.handlers}
          onClick={() => {
            if (swipeLightbox.consumirSwipe()) return
            setLightboxIndex(null)
          }}
        >
          <button
            type="button"
            aria-label="Cerrar imagen"
            className="absolute top-4 right-4 btn btn-circle btn-sm bg-white/90 text-black z-20"
            onClick={(e) => {
              e.stopPropagation()
              setLightboxIndex(null)
            }}
          >
            ✕
          </button>
          <button
            type="button"
            aria-label="Foto anterior"
            className="absolute left-2 md:left-6 btn btn-circle btn-sm bg-white/90 text-black z-20"
            onClick={(e) => {
              e.stopPropagation()
              irAAnterior()
            }}
          >
            ‹
          </button>
          <div className="relative w-full max-w-[960px] flex items-center justify-center overflow-hidden">
            <ImagenSegura
              src={fotos[lightboxIndex].img}
              alt={`Look de la comunidad de ${fotos[lightboxIndex].autor}`}
              decoding="async"
              className="max-w-full max-h-[85vh] rounded-lg object-contain select-none"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
          <button
            type="button"
            aria-label="Foto siguiente"
            className="absolute right-2 md:right-6 btn btn-circle btn-sm bg-white/90 text-black z-20"
            onClick={(e) => {
              e.stopPropagation()
              irASiguiente()
            }}
          >
            ›
          </button>
          <p className="mt-3 text-sm text-white">
            {lightboxIndex + 1} de {fotos.length}
          </p>
        </div>
      )}
    </section>
  )
}