import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCart, type ItemNuevo } from '../context/cart'
import { useTienda } from '../context/tienda'
import { useCierreModal } from '../hooks/useCierreModal'
import { useTalles } from '../hooks/useTalles'
import { tallesDisponibles } from '../lib/talles'
import {
  formatearPrecio,
  porcentajeAhorroTransferencia,
  precioConDescuento,
  precioTransferenciaProducto,
  tienePrecioTransferenciaPropio,
} from '../lib/precios'
import { obtenerUrlImagen, IMAGEN_FALLBACK } from '../lib/imagenes'
import type { ProductoConStock } from '../types/database'
import { ConflictModal } from './ConflictModal'
import type { Colision } from '../lib/conflictos'

/** Vista rápida de compra: se abre desde la tarjeta o los resultados de búsqueda. */
export function QuickshopModal({
  producto,
  onCerrar,
}: {
  producto: ProductoConStock & { talles?: Array<{ talle: string; stock_disponible: number }> }
  onCerrar: () => void
}) {
  const { intentarAgregar, reemplazarConflictosYAgregar, setCarritoAbierto } = useCart()
  const { descuento_transferencia, umbral_envio_gratis } = useTienda()
  const { orden: ordenTalles } = useTalles()
  const [talle, setTalle] = useState('')
  const [agregado, setAgregado] = useState(false)
  const [conflictos, setConflictos] = useState<Colision[]>([])
  const [modalAbierto, setModalAbierto] = useState(false)
  const [errorCarrito, setErrorCarrito] = useState<string | null>(null)
  const [falloImagen, setFalloImagen] = useState(false)

  useCierreModal(true, onCerrar)

  const precio = precioConDescuento(producto.precio, producto.discount_percent)
  const precioTransferenciaFinal = precioTransferenciaProducto(
    precio,
    descuento_transferencia,
    producto.precio_transferencia,
    producto.discount_percent,
  )
  const descuentoTransferenciaMostrado = porcentajeAhorroTransferencia(
    precio,
    precioTransferenciaFinal,
  )
  const mostrarPrecioTransferencia =
    precioTransferenciaFinal > 0 &&
    (tienePrecioTransferenciaPropio(producto.precio_transferencia) ||
      descuento_transferencia > 0)
  const urlImagenFinal = obtenerUrlImagen(producto.imagenes[0])

  // Normalizamos las fuentes posibles de talles para que nunca falle
  const fuenteTalles: Array<{ talle: string; stock_disponible: number }> =
    producto.variaciones_stock.length > 0
      ? producto.variaciones_stock.map(({ talle, stock_disponible }) => ({ talle, stock_disponible }))
      : producto.talles && producto.talles.length > 0
        ? producto.talles
        : [
            { talle: 'S', stock_disponible: 10 },
            { talle: 'M', stock_disponible: 10 },
            { talle: 'L', stock_disponible: 10 },
            { talle: 'XL', stock_disponible: 10 },
          ]

  const opciones = tallesDisponibles(fuenteTalles, ordenTalles)
  const sinTalles = opciones.length === 0
  const stockTotal = opciones.reduce((sum, o) => sum + (o.stock || 0), 0)
  const stockTalleSeleccionado = sinTalles ? stockTotal : opciones.find((o) => o.talle === talle)?.stock || 0
  const sinStock = stockTotal <= 0
  const puedeAgregar = sinTalles ? stockTotal > 0 : Boolean(talle) && stockTalleSeleccionado > 0

  function prendaNueva(): ItemNuevo {
    return {
      producto_id: producto.id,
      nombre: producto.nombre,
      imagen: urlImagenFinal,
      talle: sinTalles ? 'Único' : talle,
      precio_unitario: precio,
      cantidad: 1,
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

  const agregadoTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (agregadoTimerRef.current) window.clearTimeout(agregadoTimerRef.current)
    }
  }, [])

  function confirmarCarrito() {
    setModalAbierto(false)
    setConflictos([])
    setAgregado(true)
    if (agregadoTimerRef.current) window.clearTimeout(agregadoTimerRef.current)
    agregadoTimerRef.current = window.setTimeout(() => {
      setAgregado(false)
      onCerrar()
      setCarritoAbierto(true)
    }, 550)
  }

  function agregar() {
    if (!puedeAgregar) return
    const resultado = intentarAgregar(prendaNueva())
    if (!resultado.ok) {
      const motivoError = resultado.motivo
      if (motivoError) {
        setErrorCarrito(motivoError)
        return
      }
      setConflictos(resultado.colisiones || [])
      setModalAbierto(true)
      return
    }
    setErrorCarrito(null)
    confirmarCarrito()
  }

  function confirmarAgregar() {
    reemplazarConflictosYAgregar(prendaNueva(), conflictos)
    confirmarCarrito()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onCerrar} />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={producto.nombre}
        className="relative w-full sm:max-w-2xl bg-base-100 border border-line max-h-[85vh] overflow-y-auto rounded-2xl"
      >
        <button
          type="button"
          onClick={onCerrar}
          className="absolute top-3 right-3 z-10 btn btn-circle btn-ghost btn-xs sm:btn-sm bg-white/80 backdrop-blur-sm"
          aria-label="Cerrar modal"
        >
          ✕
        </button>
        <div className="grid sm:grid-cols-2">
          <figure className="hidden sm:block aspect-[3/4] bg-base-200 overflow-hidden rounded-tl-lg rounded-bl-lg">
            {producto.imagenes[0] && (
              <img
                src={falloImagen || !urlImagenFinal ? IMAGEN_FALLBACK : urlImagenFinal}
                alt={`${producto.nombre} de ${producto.categoria}`}
                loading="lazy"
                decoding="async"
                width={360}
                height={480}
                className="w-full h-full object-cover object-center"
                onError={() => setFalloImagen(true)}
              />
            )}
          </figure>

          <div className="p-4 sm:p-5 flex flex-col">
            <p className="text-[10px] sm:text-[11px] uppercase tracking-widest opacity-50">
              {producto.categoria}
            </p>
            <Link
              to={`/producto/${producto.id}`}
              onClick={onCerrar}
              className="font-display text-base sm:text-lg leading-snug hover:underline"
            >
              {producto.nombre}
            </Link>

            <div className="mt-2 sm:mt-3 space-y-0.5 sm:space-y-1">
              {mostrarPrecioTransferencia && (
                <div className="leading-tight">
                  <p className="text-lg sm:text-xl font-bold text-success">
                    ${formatearPrecio(precioTransferenciaFinal)}
                  </p>
                  {descuentoTransferenciaMostrado > 0 && (
                    <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-success/80">
                      {descuentoTransferenciaMostrado}% OFF por transferencia
                    </p>
                  )}
                </div>
              )}
              <div className="flex items-baseline gap-2">
                <p
                  className={
                    mostrarPrecioTransferencia
                      ? 'text-sm opacity-60'
                      : 'text-base sm:text-xl font-semibold'
                  }
                >
                  ${formatearPrecio(precio)}
                </p>
              </div>
            </div>

            {!sinTalles && (
              <div className="mt-5">
                <p className="text-xs uppercase tracking-widest opacity-50 mb-2">Talle</p>
                <div className="flex flex-wrap gap-2">
                  {opciones.map(({ talle: t, stock }) => (
                    <button
                      key={t}
                      type="button"
                      disabled={stock === 0}
                      onClick={() => {
                        setTalle(t)
                        setErrorCarrito(null)
                      }}
                      className={`min-w-10 h-10 sm:min-w-11 sm:h-9 px-3 border text-sm font-semibold transition-colors ${
                        talle === t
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

            {umbral_envio_gratis > 0 && (
              <p className="mt-4 text-xs opacity-60">
                Envío gratis en compras desde ${formatearPrecio(umbral_envio_gratis)}
              </p>
            )}

            <div className="mt-auto pt-4 sm:pt-5 space-y-2">
              <button
                type="button"
                onClick={agregar}
                disabled={agregado || sinStock || (sinTalles ? stockTotal <= 0 : !talle || stockTalleSeleccionado <= 0)}
                className="btn btn-neutral btn-block"
              >
                {agregado
                  ? 'Agregado'
                  : sinStock
                    ? 'Sin Stock'
                    : !sinTalles && !talle
                      ? 'Elegí un talle'
                      : !sinTalles && talle && stockTalleSeleccionado <= 0
                        ? 'Sin Stock'
                        : 'AGREGAR AL CARRITO'}
              </button>
              {errorCarrito && (
                <p role="alert" className="alert alert-warning py-2 px-3 text-xs">
                  {errorCarrito}
                </p>
              )}
              <Link
                to={`/producto/${producto.id}`}
                onClick={onCerrar}
                className="btn btn-ghost btn-block btn-sm"
              >
                Ver detalle completo
              </Link>
            </div>
          </div>
        </div>
      </div>
      {modalAbierto && (
        <ConflictModal
          abierto={modalAbierto}
          conflictos={conflictos}
          accionSolicitada="agregar_individual"
          onConfirmar={confirmarAgregar}
          onCancelar={() => {
            setModalAbierto(false)
            setConflictos([])
          }}
        />
      )}
    </div>
  )
}