import { Link, useParams } from 'react-router-dom'
import { useState, useEffect, useRef, useMemo } from 'react'
import { useProducto, useVariantesColor, type VarianteColorProducto } from '../hooks/useProductos'
import { useSeo, urlAbsoluta } from '../hooks/useSeo'
import { useResenas } from '../hooks/useResenas'
import { useCart, type ItemNuevo } from '../context/cart'
import { useAuth } from '../context/auth'
import { imagenProducto } from '../lib/imagenes'
import { ConflictModal } from '../components/ConflictModal'
import type { Colision } from '../lib/conflictos'
import { EnvioCalculator } from '../components/EnvioCalculator'
import { RatingProducto } from '../components/RatingProducto'
import { FAQSection } from '../components/FAQSection'
import { ProductosRelacionados } from '../components/ProductosRelacionados'
import { BeneficiosSection } from '../components/BeneficiosSection'
import { comprimirImagen, blobToFile } from '../lib/imageCompression'
import { subirImagen } from '../lib/adminApi'
import { parseResenaImagenes } from '../types/database'
import { useCierreModal } from '../hooks/useCierreModal'
import { useSwipe } from '../hooks/useSwipe'
import { useTienda } from '../context/tienda'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { BotonCompartir } from '../components/BotonCompartir'
import { tallesDisponibles } from '../lib/talles'
import { useTalles } from '../hooks/useTalles'
import { slugify } from '../lib/categorias'
import { ImagenSegura } from '../components/ImagenSegura'
import { MediosPagoBadges } from '../components/MediosPagoBadges'
import {
  formatearPrecio,
  montoCuota,
  precioConDescuento,
  precioTransferenciaProducto,
  tienePrecioTransferenciaPropio,
} from '../lib/precios'

const COLOR_FALLBACK = '#e5e5e5'

function colorHexValido(hex: string | null | undefined): string {
  const valor = hex?.trim() ?? ''
  return /^#[0-9a-fA-F]{6}$/.test(valor) ? valor : COLOR_FALLBACK
}

export function Producto() {
  const { id } = useParams<{ id: string }>()
  const { producto, loading, error } = useProducto(id ?? null)
  const { intentarAgregar, reemplazarConflictosYAgregar, setCarritoAbierto } = useCart()
  const { user, abrirAuthModal } = useAuth()
  const { orden: ordenTalles } = useTalles()
  const [imagenActiva, setImagenActiva] = useState(0)
  const [talleSeleccionado, setTalleSeleccionado] = useState<string | null>(null)
  const [conflictos, setConflictos] = useState<Colision[]>([])
  const [modalConflictoAbierto, setModalConflictoAbierto] = useState(false)
  const [errorCarrito, setErrorCarrito] = useState<string | null>(null)
  const [fotoResena, setFotoResena] = useState<File | null>(null)
  const [subiendoResena, setSubiendoResena] = useState(false)
  const [errorResena, setErrorResena] = useState<string | null>(null)
  const [exitoResena, setExitoResena] = useState(false)
  const [lightboxResena, setLightboxResena] = useState<{
    resenaId: string
    urls: string[]
    index: number
  } | null>(null)
  const [zoomAbierto, setZoomAbierto] = useState(false)
  const [zoomScale, setZoomScale] = useState(1)
  const [zoomPos, setZoomPos] = useState({ x: 0, y: 0 })
  const [arrastrando, setArrastrando] = useState(false)
  const [barraCompraVisible, setBarraCompraVisible] = useState(true)
  const hayProducto = Boolean(producto)
  const arrastreRef = useRef({ startX: 0, startY: 0, posX: 0, posY: 0 })
  const finPaginaRef = useRef<HTMLDivElement>(null)
  const { descuento_transferencia, cuotas_sin_interes, umbral_envio_gratis, envio_gratis_activo } =
    useTienda()
  useCierreModal(Boolean(lightboxResena), () => setLightboxResena(null))
  useCierreModal(zoomAbierto, () => {
    setZoomAbierto(false)
    setZoomScale(1)
    setZoomPos({ x: 0, y: 0 })
  })

  useEffect(() => {
    const nodo = finPaginaRef.current
    if (!nodo || typeof IntersectionObserver === 'undefined') return

    const observador = new IntersectionObserver(([entrada]) => {
      setBarraCompraVisible(!entrada.isIntersecting)
    })
    observador.observe(nodo)

    return () => observador.disconnect()
  }, [producto?.id])

  useEffect(() => {
    if (!hayProducto || !barraCompraVisible) return

    document.body.classList.add('con-barra-compra')
    return () => document.body.classList.remove('con-barra-compra')
  }, [hayProducto, barraCompraVisible])

  const totalImagenes = producto?.imagenes.length ?? 0

  function cambiarImagen(delta: number) {
    if (totalImagenes <= 1) return
    setImagenActiva((i) => (i + delta + totalImagenes) % totalImagenes)
  }

  const swipeGaleria = useSwipe({
    enabled: totalImagenes > 1,
    onSwipeLeft: () => cambiarImagen(1),
    onSwipeRight: () => cambiarImagen(-1),
  })

  const swipeZoom = useSwipe({
    enabled: zoomAbierto && zoomScale === 1 && totalImagenes > 1,
    onSwipeLeft: () => {
      setZoomScale(1)
      setZoomPos({ x: 0, y: 0 })
      cambiarImagen(1)
    },
    onSwipeRight: () => {
      setZoomScale(1)
      setZoomPos({ x: 0, y: 0 })
      cambiarImagen(-1)
    },
  })

  const totalFotosResena = lightboxResena?.urls.length ?? 0

  function cambiarFotoResena(delta: number) {
    setLightboxResena((actual) => {
      if (!actual || actual.urls.length <= 1) return actual
      return {
        ...actual,
        index: (actual.index + delta + actual.urls.length) % actual.urls.length,
      }
    })
  }

  const swipeResena = useSwipe({
    enabled: totalFotosResena > 1,
    onSwipeLeft: () => cambiarFotoResena(1),
    onSwipeRight: () => cambiarFotoResena(-1),
  })

  // Al navegar entre productos (mismo componente, sin remount) hay que resetear
  // todo el estado local para no mostrar datos stale del producto anterior.
  const idProducto = id ?? null
  const [vistaPreviaResena, setVistaPreviaResena] = useState<string | null>(null)

  const estadoReseteadoId = useRef(idProducto)
  useEffect(() => {
    if (estadoReseteadoId.current !== idProducto) {
      estadoReseteadoId.current = idProducto
      setImagenActiva(0)
      setTalleSeleccionado(null)
      setFotoResena(null)
      setVistaPreviaResena(null)
      setSubiendoResena(false)
      setErrorResena(null)
      setExitoResena(false)
      setLightboxResena(null)
      setZoomAbierto(false)
      setZoomScale(1)
      setZoomPos({ x: 0, y: 0 })
    }
  }, [idProducto, setVistaPreviaResena])

  // La navegación entre productos reutiliza este componente: sin esto se
  // mantiene el scroll de la página anterior.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [idProducto])

  useEffect(() => {
    if (!zoomAbierto) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setZoomScale(1)
        setZoomPos({ x: 0, y: 0 })
        setImagenActiva((i) => (i - 1 + (producto?.imagenes.length ?? 1)) % (producto?.imagenes.length ?? 1))
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        setZoomScale(1)
        setZoomPos({ x: 0, y: 0 })
        setImagenActiva((i) => (i + 1) % (producto?.imagenes.length ?? 1))
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setZoomAbierto(false)
        setZoomScale(1)
        setZoomPos({ x: 0, y: 0 })
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [zoomAbierto, producto?.imagenes.length])

  const { resenas, error: errorResenas, insertarResena } = useResenas(id ?? null)
  const { variantes: variantesColor, loading: cargandoVariantes } = useVariantesColor(
    producto?.grupo_modelo,
    id ?? null,
  )

  // Metadatos por producto. El título y la descripción se calculan siempre
  // (también durante el loading) para que crawlers y previews no queden vacíos.
  const seo = useMemo(() => {
    if (!producto) return {}
    const precio = formatearPrecio(
      precioConDescuento(producto.precio, producto.discount_percent),
    )
    const descripcionBase = producto.descripcion?.trim()
    const descripcion =
      descripcionBase && descripcionBase.length > 40
        ? descripcionBase.slice(0, 155).trim() + '…'
        : `${producto.nombre} en Ikigai Clothes. ${producto.categoria} por ${precio}. Envíos a todo el país desde Oberá, Misiones.`
    return {
      title: `${producto.nombre} · ${producto.categoria} | Ikigai Clothes`,
      description: descripcion,
      image: urlAbsoluta(producto.imagenes?.[0]),
      type: 'product',
    }
  }, [producto])

  useSeo(seo)

  const [formResena, setFormResena] = useState({
    nombre_usuario: '',
    puntuacion: 5,
    comentario: '',
  })

  useEffect(() => {
    return () => {
      if (vistaPreviaResena) URL.revokeObjectURL(vistaPreviaResena)
    }
  }, [vistaPreviaResena, setVistaPreviaResena])

  useEffect(() => {
    if (user && !formResena.nombre_usuario) {
      const nombreSugerido =
        user.user_metadata?.full_name ??
        user.user_metadata?.name ??
        user.email?.split('@')[0] ??
        ''
      if (nombreSugerido) {
        // Prefill del nombre al iniciar sesión en plena navegación.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setFormResena((f) => ({ ...f, nombre_usuario: nombreSugerido }))
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  async function handleFotoResena(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const blob = await comprimirImagen(file, { maxWidth: 1200, quality: 0.8 })
    const comprimido = blobToFile(blob, file.name)
    if (vistaPreviaResena) URL.revokeObjectURL(vistaPreviaResena)
    const url = URL.createObjectURL(comprimido)
    setFotoResena(comprimido)
    setVistaPreviaResena(url)
  }

  if (loading) {
    return (
      <div className="max-w-[1600px] mx-auto px-3 sm:px-5 py-8">
        <div className="skeleton h-96 w-full rounded-lg mb-4"></div>
        <div className="skeleton h-8 w-1/3 mb-2"></div>
        <div className="skeleton h-6 w-1/4"></div>
      </div>
    )
  }

  if (error || !producto) {
    return (
      <div className="max-w-[1600px] mx-auto px-3 sm:px-5 py-16 text-center">
        <p className="text-error">{error ?? 'Producto no encontrado'}</p>
      </div>
    )
  }

  const variantesDisponibles: VarianteColorProducto[] = [
    {
      id: producto.id,
      nombre: producto.nombre,
      imagenes: producto.imagenes,
      color_hex: producto.color_hex ?? null,
      color_nombre: producto.color_nombre ?? null,
    },
    ...variantesColor,
  ]
  const mostrarSelectorColor = !cargandoVariantes && variantesDisponibles.length > 1

  const precioOriginal = Number(producto.precio) || 0
  const descuento = Number(producto.discount_percent) || 0
  const precioOferta = precioConDescuento(precioOriginal, descuento)

  const talles = producto ? tallesDisponibles(producto.variaciones_stock, ordenTalles) : []
  const sinStock = talles.length === 0 || talles.every((t) => t.stock === 0)
  const stockTalleSeleccionado =
    talles.find((t) => t.talle === talleSeleccionado)?.stock ?? 0
  // El precio propio manda, pero con la oferta aplicada; si no, el precio
  // transferencia podía quedar por encima del precio ofertado.
  const precioTransferenciaFinal = precioTransferenciaProducto(
    precioOferta,
    descuento_transferencia,
    producto.precio_transferencia,
    descuento,
  )
  const mostrarPrecioTransferencia =
    precioTransferenciaFinal > 0 &&
    (tienePrecioTransferenciaPropio(producto.precio_transferencia) ||
      descuento_transferencia > 0)

  const promedioResenas = resenas.length
    ? Math.round((resenas.reduce((s, r) => s + r.puntuacion, 0) / resenas.length) * 10) / 10
    : 0

  function prendaDelProducto(): ItemNuevo | null {
    if (!producto || !talleSeleccionado) return null
    return {
      producto_id: producto.id,
      nombre: producto.nombre,
      imagen: imagenProducto(producto.imagenes[0], 0),
      talle: talleSeleccionado,
      precio_unitario: precioOferta,
      stock_disponible: stockTalleSeleccionado,
      origen: 'individual',
      outfitId: null,
      outfitNombre: null,
      categoria: producto.categoria,
      peso_gramos: producto.peso_gramos ?? null,
      largo_cm: producto.largo_cm ?? null,
      ancho_cm: producto.ancho_cm ?? null,
      alto_cm: producto.alto_cm ?? null,
    }
  }

  function agregarAlCarrito() {
    const nueva = prendaDelProducto()
    if (!nueva) return
    // Stock unitario: si la prenda ya está (suelta o dentro de un look), no se
    // agrega nada hasta que el usuario confirme el reemplazo en el modal.
    const resultado = intentarAgregar(nueva)
    if (!resultado.ok) {
      if (resultado.motivo) {
        setErrorCarrito(resultado.motivo)
        return
      }
      setConflictos(resultado.colisiones)
      setModalConflictoAbierto(true)
      return
    }
    setErrorCarrito(null)
    setCarritoAbierto(true)
  }

  function confirmarReemplazo() {
    const nueva = prendaDelProducto()
    if (nueva) reemplazarConflictosYAgregar(nueva, conflictos)
    setModalConflictoAbierto(false)
    setConflictos([])
    setCarritoAbierto(true)
  }

  async function handleSubmitResena(e: React.FormEvent) {
    e.preventDefault()
    if (!id) return

    if (formResena.nombre_usuario.trim().length < 2) {
      setErrorResena('Escribí tu nombre para saber quién tukió.')
      return
    }
    if (formResena.comentario.trim().length < 5) {
      setErrorResena('Contanos un poco más: al menos unas pocas palabras.')
      return
    }

    setSubiendoResena(true)
    setErrorResena(null)
    setExitoResena(false)

    try {
      let imagenUrl: string | null = null
      if (fotoResena) {
        const { url, error } = await subirImagen(fotoResena, 'reviews')
        if (error || !url) throw new Error(error ?? 'No se pudo subir la imagen')
        imagenUrl = JSON.stringify([url])
      }

      const { ok, error } = await insertarResena({
        ...formResena,
        nombre_usuario: formResena.nombre_usuario.trim(),
        comentario: formResena.comentario.trim(),
        producto_id: id,
        imagen_url: imagenUrl,
      })

      if (!ok) {
        setErrorResena(error ?? 'No pudimos guardar tu reseña.')
        return
      }

      setFormResena({ nombre_usuario: '', puntuacion: 5, comentario: '' })
      setFotoResena(null)
      setVistaPreviaResena(null)
      setExitoResena(true)
    } catch (error) {
      // Sin este catch, un fallo al subir la fotoPromise quedaba rechazada sin
      // mostrar nada: el usuario apretaba Enviar y no pasaba nada.
      setErrorResena(
        error instanceof Error && error.message
          ? `No pudimos enviar tu reseña: ${error.message}`
          : 'No pudimos enviar tu reseña. Probá de nuevo.',
      )
    } finally {
      setSubiendoResena(false)
    }
  }

  return (
    <div className="max-w-[1600px] mx-auto px-3 sm:px-5 pt-6 pb-28 md:py-6">
      <Breadcrumbs
        items={[
          { label: 'Inicio', to: '/' },
          { label: 'Productos', to: '/catalogo' },
          { label: producto.categoria, to: `/catalogo?categoria=${slugify(producto.categoria)}` },
          { label: producto.nombre },
        ]}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div>
          <div className="flex gap-3">
            {producto.imagenes.length > 1 && (
              <div className="hidden md:flex flex-col gap-2 max-h-[560px] overflow-y-auto pr-1" id="miniaturas-vertical">
                {(() => {
                  const total = producto.imagenes.length
                  const maxVisibles = 6
                  if (total <= maxVisibles) {
                    return producto.imagenes.map((img, i) => (
                      <button
                        key={i}
                        type="button"
                        aria-label={`Ver foto ${i + 1} de ${producto.nombre}`}
                        aria-current={i === imagenActiva}
                        className={`relative w-16 h-20 shrink-0 bg-neutral-100 rounded-md overflow-hidden border transition-colors ${
                          i === imagenActiva
                            ? 'border-neutral ring-1 ring-neutral'
                            : 'border-line hover:border-neutral/50'
                        }`}
                        onClick={() => setImagenActiva(i)}
                      >
                        <ImagenSegura
                          src={img}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-cover object-center"
                        />
                      </button>
                    ))
                  }
                  const visibles = producto.imagenes.slice(0, maxVisibles - 1)
                  const restantes = total - (maxVisibles - 1)
                  return (
                    <>
                      {visibles.map((img, i) => (
                        <button
                          key={i}
                          type="button"
                          aria-label={`Ver foto ${i + 1} de ${producto.nombre}`}
                          aria-current={i === imagenActiva}
                          className={`relative w-16 h-20 shrink-0 bg-neutral-100 rounded-md overflow-hidden border transition-colors ${
                            i === imagenActiva
                              ? 'border-neutral ring-1 ring-neutral'
                              : 'border-line hover:border-neutral/50'
                          }`}
                          onClick={() => setImagenActiva(i)}
                        >
                          <ImagenSegura
                            src={img}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="absolute inset-0 w-full h-full object-cover object-center"
                          />
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-label={`Ver ${restantes} fotos más`}
                        className="relative w-16 h-20 shrink-0 bg-neutral-100 rounded-md overflow-hidden border border-line"
                        onClick={() => {
                          setImagenActiva(maxVisibles - 1)
                          setZoomAbierto(true)
                          setZoomScale(1)
                          setZoomPos({ x: 0, y: 0 })
                        }}
                      >
                        <ImagenSegura
                          src={producto.imagenes[maxVisibles - 1]}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-cover object-center"
                        />
                        <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                          <span className="text-white text-xs font-semibold">+{restantes}</span>
                        </div>
                      </button>
                    </>
                  )
                })()}
              </div>
            )}
            <figure
              className="relative w-full max-w-[560px] mx-auto aspect-[3/4] bg-neutral-100 rounded-lg overflow-hidden flex items-center justify-center touch-pan-y"
              {...swipeGaleria.handlers}
            >
              {producto.imagenes[imagenActiva] && (
            <button
              type="button"
              onClick={() => {
                if (swipeGaleria.consumirSwipe()) return
                setZoomAbierto(true)
                setZoomScale(1)
                setZoomPos({ x: 0, y: 0 })
              }}
              className="absolute inset-0 w-full h-full cursor-zoom-in"
              aria-label="Ampliar imagen"
                >
                  <ImagenSegura
                    key={imagenActiva}
                    src={producto.imagenes[imagenActiva]}
                    alt={
                      imagenActiva === 0
                        ? `${producto.nombre} de ${producto.categoria}, vista frontal`
                        : `${producto.nombre}, foto ${imagenActiva + 1} de ${producto.imagenes.length}`
                    }
                    loading={imagenActiva === 0 ? 'eager' : 'lazy'}
                    fetchPriority={imagenActiva === 0 ? 'high' : 'auto'}
                    decoding={imagenActiva === 0 ? 'sync' : 'async'}
                    className="absolute inset-0 w-full h-full object-cover object-center select-none animate-image-in"
                  />
                </button>
              )}
            </figure>
          </div>

          {producto.imagenes.length > 1 && (
            <div className="flex md:hidden gap-2 mt-3 overflow-x-auto overflow-y-clip pb-1 scroll-touch" id="miniaturas-horizontal">
              {(() => {
                const total = producto.imagenes.length
                const maxVisibles = 5
                if (total <= maxVisibles) {
                  return producto.imagenes.map((img, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-label={`Ver foto ${i + 1} de ${producto.nombre}`}
                      aria-current={i === imagenActiva}
                      className={`relative w-16 h-20 shrink-0 bg-neutral-100 rounded-md overflow-hidden border transition-colors ${
                        i === imagenActiva ? 'border-neutral ring-1 ring-neutral' : 'border-line hover:border-neutral/50'
                      }`}
                      onClick={() => setImagenActiva(i)}
                    >
                      <ImagenSegura
                        src={img}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-cover object-center"
                      />
                    </button>
                  ))
                }
                const visibles = producto.imagenes.slice(0, maxVisibles - 1)
                const restantes = total - (maxVisibles - 1)
                return (
                  <>
                    {visibles.map((img, i) => (
                      <button
                        key={i}
                        type="button"
                        aria-label={`Ver foto ${i + 1} de ${producto.nombre}`}
                        aria-current={i === imagenActiva}
                        className={`relative w-16 h-20 shrink-0 bg-neutral-100 rounded-md overflow-hidden border transition-colors ${
                          i === imagenActiva ? 'border-neutral ring-1 ring-neutral' : 'border-line hover:border-neutral/50'
                        }`}
                        onClick={() => setImagenActiva(i)}
                      >
                        <ImagenSegura
                          src={img}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-cover object-center"
                        />
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-label={`Ver ${restantes} fotos más`}
                      className="relative w-16 h-20 shrink-0 bg-neutral-100 rounded-md overflow-hidden border border-line"
                      onClick={() => {
                        setImagenActiva(maxVisibles - 1)
                        setZoomAbierto(true)
                        setZoomScale(1)
                        setZoomPos({ x: 0, y: 0 })
                      }}
                    >
                      <ImagenSegura
                        src={producto.imagenes[maxVisibles - 1]}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-cover object-center"
                      />
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                        <span className="text-white text-xs font-semibold">+{restantes}</span>
                      </div>
                    </button>
                  </>
                )
              })()}
            </div>
          )}
        </div>

        {/* Detalles */}
        <div>
          <div className="flex items-start justify-between gap-4">
            <h1 className="font-display text-2xl md:text-3xl">{producto.nombre}</h1>
            <BotonCompartir titulo={producto.nombre} texto={`Mirá ${producto.nombre} en Ikigai Clothes`} />
          </div>

          <RatingProducto promedio={promedioResenas} cantidad={resenas.length} className="mt-2" />

          <p className="text-[11px] uppercase tracking-widest opacity-50 mt-3">
            {producto.categoria}
          </p>

          {/* Precio: descuento y precio final arriba, transferencia y cuotas a la vista */}
          <div className="mt-5">
            {descuento > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-block bg-oferta text-white text-[10px] font-semibold uppercase tracking-widest px-2 py-1">
                  -{descuento}% off
                </span>
                <span className="text-sm opacity-50 line-through">
                  ${formatearPrecio(precioOriginal)}
                </span>
              </div>
            )}

            <p className="font-display text-3xl sm:text-4xl leading-tight mt-2">
              ${formatearPrecio(precioOferta)}
            </p>

            {mostrarPrecioTransferencia && (
              <div className="border-2 border-emerald-600 bg-emerald-50 px-4 py-3 mt-4 rounded-lg">
                <p className="text-[10px] font-semibold uppercase tracking-widest text-emerald-700">
                  Pagando por transferencia
                </p>
                <p className="text-2xl font-semibold text-emerald-700">
                  ${formatearPrecio(precioTransferenciaFinal)}
                </p>
              </div>
            )}

            {cuotas_sin_interes > 1 && (
              <p className="mt-3 text-sm font-medium text-base-content">
                Hasta {cuotas_sin_interes} cuotas sin interés de $
                {formatearPrecio(montoCuota(precioOferta, cuotas_sin_interes))}
              </p>
            )}
          </div>

          

          {/* Variantes de color del mismo modelo */}
          {mostrarSelectorColor && (
            <div className="mt-6">
              <p className="text-xs uppercase tracking-widest mb-2">
                Color
                {producto.color_nombre?.trim() && (
                  <span className="ml-2 normal-case tracking-normal opacity-60">
                    · {producto.color_nombre.trim()}
                  </span>
                )}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {variantesDisponibles.map((variante) => {
                  const seleccionado = variante.id === producto.id
                  const etiqueta = variante.color_nombre?.trim() || variante.nombre
                  return (
                    <Link
                      key={variante.id}
                      to={`/producto/${variante.id}`}
                      title={etiqueta}
                      aria-label={`Color ${etiqueta}`}
                      aria-current={seleccionado ? 'page' : undefined}
                      className={`relative flex h-10 w-10 items-center justify-center rounded-full border-2 transition-colors ${
                        seleccionado
                          ? 'border-neutral'
                          : 'border-transparent hover:border-neutral/50'
                      }`}
                    >
                      <span
                        className="h-7 w-7 rounded-full border border-black/10"
                        style={{ backgroundColor: colorHexValido(variante.color_hex) }}
                      />
                    </Link>
                  )
                })}
              </div>
              <p className="text-[11px] opacity-60 mt-2">
                {variantesDisponibles.length} colores disponibles
              </p>
            </div>
          )}

          {/* Selector de talles */}
          {talles.length > 0 && (
            <div id="selector-talles" className="mt-6">
              <p className="text-xs uppercase tracking-widest mb-2">
                Talle
                {sinStock && (
                  <span className="ml-2 normal-case tracking-normal opacity-60">
                    · todos agotados
                  </span>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                {talles.map(({ talle: t, stock }) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={t === talleSeleccionado}
                    disabled={stock === 0}
                    onClick={() => {
                      setTalleSeleccionado(t)
                      setErrorCarrito(null)
                    }}
                    className={`min-w-12 h-10 px-4 border text-sm transition-colors ${
                      t === talleSeleccionado
                        ? 'bg-neutral text-neutral-content border-neutral'
                        : stock === 0
                          ? 'border-line opacity-40 line-through cursor-not-allowed'
                          : 'border-line hover:border-neutral'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Agregar al carrito */}
          <div className="mt-7">
            <button
              type="button"
              onClick={agregarAlCarrito}
              disabled={!talleSeleccionado || sinStock}
              className="btn btn-primary rounded-none w-full"
            >
              {sinStock
                ? 'Sin Stock'
                : talleSeleccionado
                  ? 'Agregar al carrito'
                  : 'Elegí un talle'}
            </button>
            {errorCarrito && (
              <p role="alert" className="alert alert-warning mt-3 py-2 px-3 text-sm">
                {errorCarrito}
              </p>
            )}
          </div>

          {/* Medios de pago y envío */}
          <ul className="mt-6 border-t border-line text-xs divide-y divide-line">
            <li className="flex items-center justify-between py-2.5">
              <span className="opacity-60">Envíos</span>
              <span>
                {envio_gratis_activo && umbral_envio_gratis > 0
                  ? `Gratis desde $${formatearPrecio(umbral_envio_gratis)}`
                  : 'A todo el país'}
              </span>
            </li>
            <li className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="opacity-60">Pago</span>
              <MediosPagoBadges />
            </li>
          </ul>

          <div className="mt-6">
            <EnvioCalculator
              items={[
                {
                  producto_id: producto.id,
                  nombre: producto.nombre,
                  imagen: producto.imagenes[0] ?? '',
                  talle: talleSeleccionado ?? '',
                  precio_unitario: precioOferta,
                  cantidad: 1,
                  categoria: producto.categoria,
                  peso_gramos: producto.peso_gramos ?? null,
                  largo_cm: producto.largo_cm ?? null,
                  ancho_cm: producto.ancho_cm ?? null,
                  alto_cm: producto.alto_cm ?? null,
                },
              ]}
            />
          </div>
        </div>
        
      </div>
      {/* Descripción */}
      {producto.descripcion && (
            <p className="mt-4 text-sm opacity-70 leading-relaxed">{producto.descripcion}</p>
     )}
      {/* Productos relacionados */}
      <ProductosRelacionados categoria={producto.categoria} productoId={producto.id} />

      {/* Preguntas frecuentes */}
      <FAQSection />

      {/* Reseñas */}
      <section className="mt-16">
        <h2 className="text-2xl font-bold mb-6">Reseñas</h2>

        {/* Formulario de reseña */}
        {user ? (
          <form onSubmit={handleSubmitResena} className="card bg-base-100 shadow-sm p-6 mb-8">
          <h3 className="font-semibold mb-4">Dejá tu reseña</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              type="text"
              className="input input-bordered"
              placeholder="Tu nombre"
              value={formResena.nombre_usuario}
              onChange={(e) => {
                setFormResena(f => ({ ...f, nombre_usuario: e.target.value }))
                setErrorResena(null)
              }}
              required
            />
            <div className="flex flex-col items-start gap-2">
              <span className="text-sm font-semibold">Puntuación</span>
              <div className="rating gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <input
                    key={n}
                    type="radio"
                    name="rating"
                    className="mask mask-star-2 bg-warning"
                    checked={formResena.puntuacion === n}
                    onChange={() => setFormResena(f => ({ ...f, puntuacion: n }))}
                  />
                ))}
              </div>
            </div>
          </div>
          <textarea
            className="textarea textarea-bordered mt-4"
            placeholder="Tu comentario..."
            rows={3}
            value={formResena.comentario}
            onChange={(e) => {
              setFormResena(f => ({ ...f, comentario: e.target.value }))
              setErrorResena(null)
            }}
            required
          />

          {/* Foto opcional de la reseña */}
          <div className="mt-4">
            <span className="text-sm font-semibold">Sumá una foto (opcional)</span>
            <label className="mt-2 flex items-center justify-center w-full h-24 border-2 border-dashed border-base-300 rounded-xl cursor-pointer hover:border-primary transition-colors overflow-hidden relative">
              {vistaPreviaResena ? (
                <>
                  <ImagenSegura
                    src={vistaPreviaResena}
                    alt="Vista previa de la foto que vas a adjuntar a la reseña"
                    decoding="async"
                    className="max-w-full max-h-full object-contain p-1"
                  />
                  <button
                    type="button"
                    onClick={() => { setFotoResena(null); setVistaPreviaResena(null) }}
                    className="absolute top-1 right-1 btn btn-circle btn-xs text-white"
                    aria-label="Quitar foto"
                  >
                    ✕
                  </button>
                </>
              ) : (
                <span className="text-sm opacity-60 flex flex-col items-center gap-1">
                  <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
                  </svg>
                  Subir foto
                </span>
              )}
              <input
                type="file"
                accept="image/*,.heic,.heif,.HEIC,.HEIF,image/heic,image/heif"
                className="hidden"
                onChange={handleFotoResena}
              />
            </label>
          </div>

          {errorResena && (
            <div
              role="alert"
              className="alert alert-error mt-4 py-2 px-3 text-sm items-start"
            >
              <svg className="h-4 w-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
              </svg>
              <span>{errorResena}</span>
            </div>
          )}

          {exitoResena && (
            <div role="status" className="alert alert-success mt-4 py-2 px-3 text-sm items-start">
              <svg className="h-4 w-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>
                ¡Gracias {formResena.nombre_usuario.trim().split(' ')[0] || 'por la reseña'}! Se publica
                apenas la aprobemos.
              </span>
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary mt-4 self-start px-6 py-3 rounded-xl cursor-pointer"
            disabled={subiendoResena}
            aria-busy={subiendoResena}
          >
            {subiendoResena ? 'Subiendo...' : 'Enviar Reseña'}
          </button>
        </form>
        ) : (
          <div className="card bg-base-100 shadow-sm p-6 mb-8 text-center">
            <div className="mx-auto w-12 h-12 rounded-full bg-base-200 flex items-center justify-center mb-3">
              <svg className="h-6 w-6 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
              </svg>
            </div>
            <p className="font-semibold mb-1">Dejá tu reseña</p>
            <p className="text-sm opacity-70 max-w-sm mx-auto mb-4">
              Iniciá sesión para dejar tu reseña sobre este producto.
            </p>
            <button
              type="button"
              className="btn btn-primary mx-auto px-6 py-3 rounded-xl cursor-pointer"
              onClick={() => abrirAuthModal()}
            >
              Iniciar sesión
            </button>
          </div>
        )}

        {errorResenas && (
          <p className="mb-4 text-sm text-error">No se pudieron cargar las reseñas.</p>
        )}

        {/* Lista de reseñas */}
        {resenas.length === 0 ? (
          <p className="opacity-60">No hay reseñas todavía. Sé el primero en comentar.</p>
        ) : (
          <div className="space-y-4">
            {resenas.map((r) => {
              const fotos = parseResenaImagenes(r.imagen_url)

              return (
                <div key={r.id} className="card bg-base-100 shadow-sm p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{r.nombre_usuario}</span>
                    <div className="rating rating-sm">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <input
                          key={i}
                          type="radio"
                          className="mask mask-star-2 bg-warning"
                          disabled
                          checked={i < r.puntuacion}
                        />
                      ))}
                    </div>
                  </div>
                  <p className="mt-2 text-sm">{r.comentario}</p>
                  {fotos.length > 0 && (
                    <div className="flex gap-2 mt-3 flex-wrap">
                      {fotos.map((foto, i) => (
                        <button
                          key={`${r.id}-${i}`}
                          type="button"
                          className="w-20 h-20 rounded-lg overflow-hidden cursor-pointer border border-base-300 bg-neutral-100 relative group"
                          onClick={() => setLightboxResena({ resenaId: r.id, urls: fotos, index: i })}
                          aria-label="Ver foto de la reseña"
                        >
                          <ImagenSegura
                            src={foto}
                            alt={`Foto ${i + 1} de la reseña de ${r.nombre_usuario}`}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Beneficios (antes del footer) */}
      <BeneficiosSection />

      {/* Lightbox de reseña */}
      {lightboxResena && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4 cursor-zoom-out touch-pan-y"
          {...swipeResena.handlers}
          onClick={() => {
            if (swipeResena.consumirSwipe()) return
            setLightboxResena(null)
          }}
        >
          <button
            type="button"
            aria-label="Cerrar imagen"
            className="absolute top-4 right-4 btn btn-circle btn-sm bg-white/90 text-black z-20"
            onClick={(e) => {
              e.stopPropagation()
              setLightboxResena(null)
            }}
          >
            ✕
          </button>

          {totalFotosResena > 1 && (
            <button
              type="button"
              aria-label="Foto anterior"
              className="absolute left-2 md:left-6 btn btn-circle btn-sm bg-white/90 text-black z-20"
              onClick={(e) => {
                e.stopPropagation()
                cambiarFotoResena(-1)
              }}
            >
              ‹
            </button>
          )}

          <ImagenSegura
            key={`${lightboxResena.resenaId}-${lightboxResena.index}`}
            src={lightboxResena.urls[lightboxResena.index]}
            alt="Foto de la reseña ampliada"
            decoding="async"
            className="max-w-full max-h-[90vh] rounded-lg object-contain select-none animate-image-in"
            onClick={(e) => {
              e.stopPropagation()
              swipeResena.consumirSwipe()
            }}
          />

          {totalFotosResena > 1 && (
            <>
              <button
                type="button"
                aria-label="Foto siguiente"
                className="absolute right-2 md:right-6 btn btn-circle btn-sm bg-white/90 text-black z-20"
                onClick={(e) => {
                  e.stopPropagation()
                  cambiarFotoResena(1)
                }}
              >
                ›
              </button>
              <p className="absolute bottom-4 text-sm text-white z-20">
                {lightboxResena.index + 1} de {totalFotosResena}
              </p>
            </>
          )}
        </div>
      )}

      {zoomAbierto && producto.imagenes.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => {
            setZoomAbierto(false)
            setZoomScale(1)
            setZoomPos({ x: 0, y: 0 })
          }}
        >
          <button
            type="button"
            aria-label="Cerrar zoom"
            className="absolute top-4 right-4 btn btn-circle btn-sm bg-white/90 text-black z-20"
            onClick={(e) => {
              e.stopPropagation()
              setZoomAbierto(false)
              setZoomScale(1)
              setZoomPos({ x: 0, y: 0 })
            }}
          >
            ✕
          </button>
          <button
            type="button"
            aria-label="Imagen anterior"
            className="absolute left-2 md:left-6 btn btn-circle btn-sm bg-white/90 text-black z-20"
            onClick={(e) => {
              e.stopPropagation()
              setZoomScale(1)
              setZoomPos({ x: 0, y: 0 })
              setImagenActiva((i) => (i - 1 + producto.imagenes.length) % producto.imagenes.length)
            }}
          >
            ‹
          </button>
          <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
            <ImagenSegura
              key={imagenActiva}
              src={producto.imagenes[imagenActiva]}
              alt={`${producto.nombre} ampliada`}
              decoding="async"
              className={`max-w-full max-h-[90vh] rounded-lg object-contain select-none touch-pan-y ${
                zoomScale > 1
                  ? 'cursor-move'
                  : 'cursor-zoom-in animate-image-in'
              }`}
              style={{
                transform: `scale(${zoomScale}) translate(${zoomPos.x / zoomScale}px, ${zoomPos.y / zoomScale}px)`,
              }}
              {...swipeZoom.handlers}
              onClick={(e) => {
                e.stopPropagation()
                if (swipeZoom.consumirSwipe() || arrastrando) return
                if (zoomScale === 1) {
                  setZoomScale(2)
                  setZoomPos({ x: 0, y: 0 })
                } else if (zoomScale === 2) {
                  setZoomScale(2.6)
                } else {
                  setZoomScale(1)
                  setZoomPos({ x: 0, y: 0 })
                }
              }}
              onMouseDown={(e) => {
                if (zoomScale <= 1) return
                e.preventDefault()
                e.stopPropagation()
                setArrastrando(true)
                arrastreRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  posX: zoomPos.x,
                  posY: zoomPos.y,
                }
              }}
              onMouseMove={(e) => {
                if (!arrastrando || zoomScale <= 1) return
                e.preventDefault()
                e.stopPropagation()
                const dx = e.clientX - arrastreRef.current.startX
                const dy = e.clientY - arrastreRef.current.startY
                setZoomPos({
                  x: arrastreRef.current.posX + dx,
                  y: arrastreRef.current.posY + dy,
                })
              }}
              onMouseUp={(e) => {
                if (!arrastrando) return
                e.stopPropagation()
                setArrastrando(false)
              }}
              onMouseLeave={(e) => {
                if (!arrastrando) return
                e.stopPropagation()
                setArrastrando(false)
              }}
            />
          </div>
          <button
            type="button"
            aria-label="Imagen siguiente"
            className="absolute right-2 md:right-6 btn btn-circle btn-sm bg-white/90 text-black z-20"
            onClick={(e) => {
              e.stopPropagation()
              setZoomScale(1)
              setZoomPos({ x: 0, y: 0 })
              setImagenActiva((i) => (i + 1) % producto.imagenes.length)
            }}
          >
            ›
          </button>
          <div className="absolute bottom-4 text-white text-xs z-20">
            {imagenActiva + 1} / {producto.imagenes.length}
          </div>
        </div>
      )}

      {/* Colisión de stock unitario */}
      {modalConflictoAbierto && (
        <ConflictModal
          abierto={modalConflictoAbierto}
          conflictos={conflictos}
          accionSolicitada="agregar_individual"
          onConfirmar={confirmarReemplazo}
          onCancelar={() => {
            setModalConflictoAbierto(false)
            setConflictos([])
          }}
        />
      )}

      <div ref={finPaginaRef} aria-hidden="true" />

      {barraCompraVisible && (
        <div className="fixed inset-x-0 bottom-14 z-30 border-t border-line bg-base-100/95 backdrop-blur-sm md:hidden">
          <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-3 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:px-5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] leading-tight opacity-60">
                Precio de lista
                {descuento > 0 && <span className="ml-1.5 text-oferta">· -{descuento}% off</span>}
              </p>
              <p className="text-lg font-semibold leading-tight">
                ${formatearPrecio(precioOferta)}
              </p>
              {mostrarPrecioTransferencia && (
                <p className="truncate text-[11px] font-medium leading-tight text-success">
                  ${formatearPrecio(precioTransferenciaFinal)} por transferencia
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={sinStock}
              className="btn btn-primary rounded-none px-4 shrink-0 sm:px-5"
              onClick={() => {
                if (talles.length > 0 && !talleSeleccionado) {
                  document.getElementById('selector-talles')?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center',
                  })
                  return
                }
                agregarAlCarrito()
              }}
            >
              {sinStock
                ? 'Sin Stock'
                : talles.length > 0 && !talleSeleccionado
                  ? 'Elegí un talle'
                  : (
                    <>
                      <span className="sm:hidden">Agregar</span>
                      <span className="hidden sm:inline">Agregar al carrito</span>
                    </>
                  )}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}