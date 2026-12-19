import { useEffect, useMemo, useState } from 'react'

export interface Countdown {
  dias: number
  horas: number
  minutos: number
  segundos: number
  totalMs: number
  terminado: boolean
}

const CERO: Countdown = { dias: 0, horas: 0, minutos: 0, segundos: 0, totalMs: 0, terminado: true }

function calcular(objetivo: number): Countdown {
  if (!Number.isFinite(objetivo)) return CERO

  const diff = objetivo - Date.now()
  if (diff <= 0) return CERO

  const totalSeg = Math.floor(diff / 1000)
  return {
    dias: Math.floor(totalSeg / 86400),
    horas: Math.floor((totalSeg % 86400) / 3600),
    minutos: Math.floor((totalSeg % 3600) / 60),
    segundos: totalSeg % 60,
    totalMs: diff,
    terminado: false,
  }
}

/** Cuenta regresiva a una fecha ISO. Se actualiza cada segundo. */
export function useCountdown(fecha: string | null | undefined): Countdown {
  const objetivo = useMemo(() => (fecha ? new Date(fecha).getTime() : NaN), [fecha])
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!Number.isFinite(objetivo)) return

    const id = window.setInterval(() => {
      const siguiente = calcular(objetivo)
      if (siguiente.terminado) {
        window.clearInterval(id)
      } else {
        setTick((t) => t + 1)
      }
    }, 1000)

    return () => window.clearInterval(id)
  }, [objetivo])

  return calcular(objetivo)
}
