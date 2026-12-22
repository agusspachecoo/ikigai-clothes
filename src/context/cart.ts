import { createContext, useContext } from 'react'
import type { CartItem } from '../types/cart'
import type { CuponAplicado } from '../lib/cupones'
import type { Colision } from '../lib/conflictos'
import type { PromocionAplicada, Promocion } from '../lib/promociones'
import type { TotalesCarrito } from '../lib/totales'

/** Item nuevo tal como lo declara la UI, antes de validarlo contra el carrito. */
export type ItemNuevo = Omit<CartItem, 'cantidad'> & { cantidad?: number }

/** Detalle necesario para construir los CartItem de un outfit. */
export type DetallePrenda = {
  nombre: string
  imagen: string
  precio_unitario: number
  categoria?: string | null
  peso_gramos?: number | null
  largo_cm?: number | null
  ancho_cm?: number | null
  alto_cm?: number | null
}

export type ResultadoValidacion =
  | { ok: true }
  | { ok: false; colisiones: Colision[]; motivo?: string }

export interface ResultadoSincronizacionCarrito {
  cambios: string[]
  error: string | null
}

export interface CartContextValue {
  items: CartItem[]
  count: number
  total: number
  /**
   * Agrega una prenda. Si la misma variante ya está suelta en el carrito,
   * incrementa la cantidad hasta el stock del talle. Si choca con otra variante
   * o con un look, devuelve las colisiones sin mutar el estado.
   */
  intentarAgregar: (nuevo: ItemNuevo) => ResultadoValidacion
  /** Reemplaza lo que colisiona y recién ahí agrega la prenda. */
  reemplazarConflictosYAgregar: (nuevo: ItemNuevo, colisiones: Colision[]) => void
  /** Agrega un combo completo como unidad transaccional. */
  intentarAgregarOutfit: (
    outfitId: string,
    outfitNombre: string,
    prendas: Array<{ producto_id: string; talle: string }>,
    detalle: Map<string, DetallePrenda>,
  ) => ResultadoValidacion
  /** Reemplaza los conflictos y agrega el combo completo. */
  reemplazarConflictosYAgregarOutfit: (
    outfitId: string,
    outfitNombre: string,
    prendas: Array<{ producto_id: string; talle: string }>,
    detalle: Map<string, DetallePrenda>,
    colisiones: Colision[],
  ) => void
  eliminarItem: (productoId: string, talle: string) => void
  eliminarProductos: (productoIds: string[]) => void
  /**
   * Relee los productos del carrito desde Supabase antes del checkout:
   * actualiza precio/stock y quita ítems inexistentes o inactivos. El stock
   * autoritativo lo valida el servidor; con `quitarSinStock` (usado cuando
   * `crear-orden` ya rechazó por stock) también quita ítems en 0 y ajusta
   * cantidades al stock disponible.
   */
  sincronizarConCatalogo: (opciones?: {
    quitarSinStock?: boolean
  }) => Promise<ResultadoSincronizacionCarrito>
  actualizarCantidad: (productoId: string, talle: string, cantidad: number) => void
  removerOutfitCompleto: (outfitId: string) => void
  vaciar: () => void
  carritoAbierto: boolean
  setCarritoAbierto: (abierto: boolean) => void
  /** Cupón aplicado (se revalida contra el backend al pagar) */
  cupon: CuponAplicado | null
  /** Descuento del cupón recalculado sobre el subtotal actual */
  descuentoCupon: number
  /** Descuento por outfit completo (5% de las prendas no consumidas por promos) */
  descuentoOutfit: number
  /** Descuento automático por packs/combos */
  descuentoPromociones: number
  /** Detalle de packs/combos aplicados */
  promocionesAplicadas: PromocionAplicada[]
  /** Promociones activas consultadas para el storefront */
  promociones: Promocion[]
  /** Total a cobrar con tarjeta/Mercado Pago: subtotal - promos - outfit - cupón */
  totalConDescuento: number
  /** Desglose completo para pago con tarjeta/Mercado Pago */
  totalesTarjeta: TotalesCarrito
  /** Desglose completo para pago por transferencia */
  totalesTransferencia: TotalesCarrito
  aplicarCupon: (cupon: CuponAplicado) => void
  quitarCupon: () => void
}

export const CartContext = createContext<CartContextValue | null>(null)

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart debe usarse dentro de CartProvider')
  return ctx
}