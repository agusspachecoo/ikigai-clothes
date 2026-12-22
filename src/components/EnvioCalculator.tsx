import { useState } from 'react'
import { claveOpcion, nombreTransporte, type OpcionEnvio, type ResultadoCotizacion } from '../lib/tarifasEnvio'
import { cotizarEnvio } from '../lib/cotizacionEnvio'
import { clavePaqueteItems } from '../lib/paqueteEnvio'
import { CONTACTO } from '../lib/contacto'
import type { CartItem } from '../types/cart'
import { ImagenSegura } from './ImagenSegura'

interface EnvioCalculatorProps {
  items: CartItem[]
  onSelect?: (opcion: OpcionEnvio) => void
  selectedCarrierCode?: string | null
  showHeader?: boolean
}

export function EnvioCalculator({
  items,
  onSelect,
  selectedCarrierCode,
  showHeader = true,
}: EnvioCalculatorProps) {
  const [cp, setCp] = useState('')
  const [resultadoConKey, setResultadoConKey] = useState<{
    key: string
    data: ResultadoCotizacion
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const itemsPaqueteKey = clavePaqueteItems(items)
  // Si cambia el carrito (producto, cantidad o peso) descartamos la cotización
  // previa para no mostrar el costo de otro bulto.
  const resultado =
    resultadoConKey?.key === itemsPaqueteKey ? resultadoConKey.data : null
  const setResultado = (data: ResultadoCotizacion | null) =>
    setResultadoConKey(data ? { key: itemsPaqueteKey, data } : null)

  // Cotiza contra Correo Argentino con el mismo orquestador que el checkout,
  // para que la ficha y la caja de pago muestren exactamente lo mismo.
  async function handleCalcular(e: React.FormEvent) {
    e.preventDefault()
    const limpio = cp.trim().replace(/\D/g, '')
    if (!limpio || limpio.length < 4) {
      setError('Ingresá un código postal válido')
      setResultado(null)
      return
    }
    // Rechazar patrones ficticios o repetidos (ej: 3333, 0000, 1111).
    const primerDigito = limpio[0]
    if (limpio.split('').every((d) => d === primerDigito)) {
      setError('Ingresá un código postal válido')
      setResultado(null)
      return
    }
    if (limpio === '3360') {
      setError(null)
      setCargando(false)
      setResultado({
        codigo_postal: '3360',
        origen_cp: null,
        provincia: 'Misiones',
        destino: { city: null, state: 'Misiones' },
        paquetes: '',
        peso: 0,
          opciones: [{
            id_servicio: 'local-obera-gratis',
            correo_id: 'LOCAL',
            carrier: { id: null, name: 'Envío gratis', rating: null, logo: null },
            service_type: { code: 'GRATIS', name: 'Envío gratis' },
            costo: 0,
            tiempo_estimado: 'Inmediato',
            modalidad: 'domicilio',
            despacho: null,
            horas_entrega: 0,
            cumplimiento: null,
            anomalos: null,
            logistic_type: 'PUERTA_A_PUERTA',
            estimado: { minimo_dias: 0, maximo_dias: 0, estimado: null, leyenda: 'Inmediato' },
            tags: ['cheapest'],
            selectable: true,
          }],
          mock: false,
        })
      return
    }

    setError(null)
    setCargando(true)
    try {
      const res = await cotizarEnvio(limpio, items)
      if (res.requiereCotizacionManual) {
        setError(null)
        setResultado(res)
        return
      }
      const sinCobertura =
        res.error ||
        !res.opciones ||
        res.opciones.length === 0 ||
        res.codigo_postal !== limpio
      if (sinCobertura) {
        setError('El código postal ingresado no existe o no tiene cobertura de envío.')
        setResultado(null)
      } else {
        setResultado(res)
      }
    } finally {
      setCargando(false)
    }
  }

  const seleccionado = resultado?.opciones.find((o) => claveOpcion(o) === (selectedCarrierCode ?? ''))

  return (
    <div className="rounded-2xl border border-base-300 bg-base-100 p-5">
      {showHeader && <h3 className="font-semibold text-sm mb-3">Calcular costo de envío</h3>}

      <form onSubmit={handleCalcular} className="flex gap-2">
        <input
          type="text"
          inputMode="numeric"
          maxLength={10}
          placeholder="Código Postal"
          className="input input-bordered input-sm flex-1 rounded-xl"
          value={cp}
          onChange={(e) => {
            const val = e.target.value
            const clean = val.replace(/\D/g, '')
            setCp(clean)
            if (clean === '3360') {
              setError(null)
              setResultado({
                codigo_postal: '3360',
                origen_cp: null,
                provincia: 'Misiones',
                destino: { city: null, state: 'Misiones' },
                paquetes: '',
                peso: 0,
                opciones: [{
                  id_servicio: 'local-obera-gratis',
                  correo_id: 'LOCAL',
                  carrier: { id: null, name: 'Envío gratis', rating: null, logo: null },
                  service_type: { code: 'GRATIS', name: 'Envío gratis' },
                  costo: 0,
                  tiempo_estimado: 'Inmediato',
                  modalidad: 'domicilio',
                  despacho: null,
                  horas_entrega: 0,
                  cumplimiento: null,
                  anomalos: null,
                  logistic_type: 'PUERTA_A_PUERTA',
                  estimado: { minimo_dias: 0, maximo_dias: 0, estimado: null, leyenda: 'Inmediato' },
                  tags: ['cheapest'],
                  selectable: true,
                }],
                mock: false,
              })
            }
            setError(null)
          }}
        />
        <button
          type="submit"
          disabled={!cp.trim() || cargando}
          className="btn btn-sm btn-primary rounded-xl whitespace-nowrap"
        >
          {cargando && <span className="loading loading-spinner loading-xs" />}
          Calcular Envío
        </button>
      </form>

      {error && (
        <p className="text-error text-xs mt-2">{error}</p>
      )}

      {cargando && (
        <p className="text-xs opacity-60 mt-3 flex items-center gap-2">
          <span className="loading loading-spinner loading-xs" />
          Calculando envío…
        </p>
      )}

      {resultado && !error && !cargando && resultado.requiereCotizacionManual && (
        <div className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs space-y-2">
          <p className="font-semibold text-base-content">
            Este pedido supera los 25 kg y requiere cotización manual de envío.
          </p>
          <a
            href={`${CONTACTO.whatsapp}?text=${encodeURIComponent(
              `Hola Ikigai Clothes! Necesito cotizar un envío de más de 25 kg al CP ${resultado.codigo_postal}.`,
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-xs btn-warning"
          >
            Cotizar por WhatsApp
          </a>
        </div>
      )}

      {resultado && !error && !cargando && !resultado.requiereCotizacionManual && resultado.opciones.length === 0 && (
        <p className="text-xs opacity-60 mt-2">
          No se encontraron opciones de envío para el código postal {resultado.codigo_postal}.
        </p>
      )}

      {resultado && !cargando && resultado.opciones.length > 0 && (
        <>
          {resultado.codigo_postal === '3360' && (
            <div className="mt-3 rounded-xl bg-emerald-50 border-2 border-emerald-600 p-3 text-center">
              <p className="text-lg font-extrabold text-emerald-700">¡Envío gratis!</p>
              <p className="text-xs text-emerald-600 mt-1">Envío local en Oberá (CP 3360)</p>
            </div>
          )}
          <ul className="mt-3 space-y-2 max-h-56 overflow-y-auto">
            {resultado.opciones.map((opt, idx) => {
              const isSelected = onSelect && selectedCarrierCode === claveOpcion(opt)
              return (
                <li key={`${opt.carrier.id ?? idx}-${opt.service_type.code}`}>
                  <button
                    type="button"
                    onClick={() => onSelect?.(opt)}
                    disabled={!opt.selectable}
                    className={`w-full text-left rounded-xl p-3 border-2 transition-all ${
                      isSelected
                        ? 'border-primary bg-primary/5'
                        : 'border-base-300 hover:border-primary/50'
                    } ${!opt.selectable ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {opt.carrier.logo ? (
                          <ImagenSegura
                            src={opt.carrier.logo}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            width={20}
                            height={20}
                            className="w-5 h-5 rounded"
                          />
                        ) : (
                          <span className="text-xs font-bold bg-base-200 rounded px-1.5 py-0.5">
                            {nombreTransporte(opt).charAt(0)}
                          </span>
                        )}
                        <div>
                          <span className="font-semibold text-sm">{opt.service_type.name || nombreTransporte(opt)}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-sm text-emerald-600">
                          {opt.costo === 0 ? 'Gratis' : `$${opt.costo.toLocaleString('es-AR')}`}
                        </span>
                        {opt.estimado.leyenda && (
                          <span className="block text-xs opacity-60">{opt.estimado.leyenda}</span>
                        )}
                      </div>
                    </div>
                    {(opt.tags.includes('cheapest') || opt.tags.includes('fastest')) && (
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {opt.tags.includes('cheapest') && (
                          <span className="badge badge-success badge-xs">Más barato</span>
                        )}
                        {opt.tags.includes('fastest') && (
                          <span className="badge badge-info badge-xs">Más rápido</span>
                        )}
                      </div>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {seleccionado && (
        <div className="mt-3 rounded-xl bg-primary/5 border border-primary/30 p-3 text-sm">
          <div className="flex justify-between font-semibold">
            <span>{nombreTransporte(seleccionado)} · {seleccionado.service_type.name}</span>
            <span className="text-primary">${seleccionado.costo.toLocaleString('es-AR')}</span>
          </div>
          <p className="text-xs opacity-60 mt-1">
            Entrega estimada: {seleccionado.estimado.leyenda || 'A confirmar'}
          </p>
        </div>
      )}
    </div>
  )
}