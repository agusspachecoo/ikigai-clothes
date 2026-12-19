import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { DROP_EMBED, filtrarProductosPublicables } from '../lib/drops'
import { conStockPrimero } from '../lib/talles'
import type { ProductoConStock } from '../types/database'

interface ResultadoTop {
  productos: ProductoConStock[]
  loading: boolean
}

async function cargarProductosPorIds(ids: string[]): Promise<ProductoConStock[]> {
  const unicos = [...new Set(ids)]
  const mapa = new Map<string, ProductoConStock>()

  for (let i = 0; i < unicos.length; i += 100) {
    const { data, error } = await supabase
      .from('productos')
      .select(`*, variaciones_stock(*), ${DROP_EMBED}`)
      .eq('activo', true)
      .in('id', unicos.slice(i, i + 100))

    if (error) continue
    for (const p of filtrarProductosPublicables((data ?? []) as ProductoConStock[])) {
      mapa.set(p.id, p)
    }
  }

  return [...mapa.values()]
}

async function crearFallback(limit: number): Promise<ProductoConStock[]> {
  const { data } = await supabase
    .from('productos')
    .select(`*, variaciones_stock(*), ${DROP_EMBED}`)
    .eq('activo', true)
    .order('created_at', { ascending: false })
    .limit(limit)

  return filtrarProductosPublicables((data ?? []) as ProductoConStock[])
}

async function completarConRecientes(
  actuales: ProductoConStock[],
  limit: number,
): Promise<ProductoConStock[]> {
  if (actuales.length >= limit) return actuales.slice(0, limit)

  const faltantes = limit - actuales.length
  const tamanoLote = Math.max(faltantes * 3, 24)
  let completados: ProductoConStock[]

  if (actuales.length > 0) {
    const idsExistentes = actuales.map((p) => p.id)
    const { data } = await supabase
      .from('productos')
      .select(`*, variaciones_stock(*), ${DROP_EMBED}`)
      .eq('activo', true)
      .not('id', 'in', `(${idsExistentes.join(',')})`)
      .order('created_at', { ascending: false })
      .limit(tamanoLote)

    const extras = filtrarProductosPublicables((data ?? []) as ProductoConStock[]).filter(
      (p) => !idsExistentes.includes(p.id),
    )
    completados = [...actuales, ...extras]
  } else {
    completados = await crearFallback(tamanoLote)
  }

  return completados.slice(0, limit)
}

export function useMasVendidos(limit = 8): ResultadoTop {
  const [productos, setProductos] = useState<ProductoConStock[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false

    async function cargar() {
      setLoading(true)

      // `orden_items` deja de ser legible por anon (migración 028). El
      // ranking se pide a una función SECURITY DEFINER que solo devuelve
      // producto_id + total vendido, sin datos del comprador.
      const { data } = await supabase.rpc('productos_mas_vendidos', { p_limit: limit })

      if (cancelled) return

      const ordenados = (data ?? []).map((fila: { producto_id: string }) =>
        String(fila.producto_id),
      )

      const ids = await cargarProductosPorIds(ordenados)
      if (cancelled) return

      setProductos(conStockPrimero(await completarConRecientes(ids, limit)))
      setLoading(false)
    }

    cargar()
    return () => { cancelled = true }
  }, [limit])

  return { productos, loading }
}

export function useDescuentos(limit = 8): ResultadoTop {
  const [productos, setProductos] = useState<ProductoConStock[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false

    async function cargar() {
      setLoading(true)
      const { data } = await supabase
        .from('productos')
        .select(`*, variaciones_stock(*), ${DROP_EMBED}`)
        .eq('activo', true)
        .gt('discount_percent', 0)
        .order('discount_percent', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit)

      if (!cancelled) {
        setProductos(
          conStockPrimero(filtrarProductosPublicables((data ?? []) as ProductoConStock[])),
        )
        setLoading(false)
      }
    }

    cargar()
    return () => { cancelled = true }
  }, [limit])

  return { productos, loading }
}

export interface ResenaDestacada {
  id: string
  nombre_usuario: string
  puntuacion: number
  comentario: string
  imagen_url: string | null
  producto_nombre: string | null
  created_at: string
}

export function useResenasDestacadas(limit = 6): { resenas: ResenaDestacada[]; loading: boolean } {
  const [resenas, setResenas] = useState<ResenaDestacada[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false

    async function cargar() {
      setLoading(true)

      const { data } = await supabase
        .from('resenas')
        .select(
          'id, nombre_usuario, puntuacion, comentario, imagen_url, created_at, producto:productos(nombre)',
        )
        .eq('aprobado', true)
        .order('created_at', { ascending: false })
        .limit(limit)

      if (cancelled) return

      if ((data ?? []).length > 0) {
        setResenas(
          (data as unknown as (Omit<ResenaDestacada, 'producto_nombre'> & {
            producto: { nombre: string } | { nombre: string }[]
          })[]).map((r) => {
            const producto = Array.isArray(r.producto) ? r.producto[0] : r.producto
            return {
              id: r.id,
              nombre_usuario: r.nombre_usuario,
              puntuacion: r.puntuacion,
              comentario: r.comentario,
              imagen_url: r.imagen_url,
              producto_nombre: (producto as { nombre: string } | null)?.nombre ?? null,
              created_at: r.created_at,
            }
          }),
        )
      } else {
        setResenas([])
      }
      setLoading(false)
    }

    cargar()
    return () => { cancelled = true }
  }, [limit])

  return { resenas, loading }
}