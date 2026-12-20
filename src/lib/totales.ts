import { calcularDescuentoCupon, type CuponAplicado } from './cupones'
import {
  calcularDescuentoOutfit,
  DESCUENTO_OUTFIT_PCT,
  type OutfitComposicion,
} from './outfits'
import {
  calcularPromociones,
  type ItemPromocion,
  type Promocion,
  type PromocionAplicada,
} from './promociones'

export interface TotalesCarrito {
  total: number
  subtotalPostPromociones: number
  descuentoPromociones: number
  promocionesAplicadas: PromocionAplicada[]
  unidadesConsumidas: Map<string, number>
  descuentoOutfit: number
  descuentoCupon: number
  descuentoTransferencia: number
  totalConDescuento: number
}

export interface ParametrosTotalesCarrito {
  items: ItemPromocion[]
  promociones: Promocion[]
  outfits: OutfitComposicion[]
  cupon: CuponAplicado | null
  /** Descuento global de transferencia como fracción (0.2 = 20%). */
  descuentoTransferenciaTienda: number
  esTransferencia: boolean
  ahora?: Date
}

function round2(valor: number): number {
  return Math.round(valor * 100) / 100
}

/**
 * Único cálculo de totales del carrito/checkout para un método de pago.
 * Debe coincidir con `crear-orden` y `create-preference` en Supabase.
 *
 * Orden de operaciones (igual en cliente y servidor):
 *   1. Subtotal de productos (precio unitario × cantidad).
 *   2. Promociones automáticas (packs/combos) → `subtotalPostPromociones`.
 *   3. Cupón y descuento por transferencia se calculan ambos sobre
 *      `subtotalPostPromociones` (no en cascada; el cupón no usa el subtotal
 *      ya rebajado por transferencia). El envío nunca entra en la base.
 *   4. Outfit completo: 5% sobre las unidades no consumidas por promociones.
 *   5. Total de productos = subtotalPostPromociones − cupón − transferencia − outfit.
 *      El costo de envío se suma (o no) después, fuera de este helper.
 */
export function calcularTotalesCarrito({
  items,
  promociones,
  outfits,
  cupon,
  descuentoTransferenciaTienda,
  esTransferencia,
  ahora,
}: ParametrosTotalesCarrito): TotalesCarrito {
  const total = round2(
    items.reduce(
      (n, i) => n + (Number(i.precio_unitario) || 0) * (Number(i.cantidad) || 0),
      0,
    ),
  )

  const resultadoPromociones = calcularPromociones(items, promociones, ahora, {
    esTransferencia,
    descuentoTransferencia: descuentoTransferenciaTienda,
  })
  const descuentoPromociones = resultadoPromociones.descuento
  const subtotalPostPromociones = Math.max(0, round2(total - descuentoPromociones))

  const descuentoCupon = calcularDescuentoCupon(cupon, subtotalPostPromociones)
  const descuentoOutfit = calcularDescuentoOutfit(
    items,
    outfits,
    DESCUENTO_OUTFIT_PCT,
    resultadoPromociones.unidadesConsumidas,
  )

  const pctTransferencia = Math.min(
    1,
    Math.max(0, Number(descuentoTransferenciaTienda) || 0),
  )
  const baseDescuentoTransferencia = esTransferencia
    ? Math.max(
        0,
        round2(
          subtotalPostPromociones -
            resultadoPromociones.montoPrecioFijoTransferencia,
        ),
      )
    : 0
  const descuentoTransferencia = esTransferencia
    ? round2(baseDescuentoTransferencia * pctTransferencia)
    : 0

  const totalConDescuento = Math.max(
    0,
    round2(
      subtotalPostPromociones -
        descuentoTransferencia -
        descuentoCupon -
        descuentoOutfit,
    ),
  )

  return {
    total,
    subtotalPostPromociones,
    descuentoPromociones,
    promocionesAplicadas: resultadoPromociones.aplicadas,
    unidadesConsumidas: resultadoPromociones.unidadesConsumidas,
    descuentoOutfit,
    descuentoCupon,
    descuentoTransferencia,
    totalConDescuento,
  }
}
