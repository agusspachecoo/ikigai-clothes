// ============================================================
// IKIGAI CLOTHES - cancelar-orden
//
// Cancela una orden pendiente de Mercado Pago desde el checkout invitado
// (por ejemplo si el comprador cambia el carrito antes de pagar). Libera la
// reserva de stock de forma idempotente. No permite cancelar pedidos pagados.
//
// Body: { ordenId, ordenToken? }
// ============================================================

import { corsHeadersFor, json } from '../_shared/cors.ts'
import { getSupabaseAdmin, getUsuario, puedeAccederOrden } from '../_shared/auth.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeadersFor(req) })
  }

  const responder = (data: unknown, init?: ResponseInit) => json(data, init, req)

  if (req.method !== 'POST') {
    return responder({ error: 'Método no permitido. Usá POST.' }, { status: 405 })
  }

  try {
    let body: { ordenId?: unknown; ordenToken?: unknown }
    try {
      body = await req.json()
    } catch {
      return responder({ error: 'Cuerpo JSON inválido.' }, { status: 400 })
    }

    const ordenId = typeof body?.ordenId === 'string' ? body.ordenId.trim() : ''
    const ordenToken = typeof body?.ordenToken === 'string' ? body.ordenToken.trim() : ''

    if (!ordenId) {
      return responder({ error: 'Falta el ID del pedido.' }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const usuario = await getUsuario(req, supabase)

    const { data: orden, error: errOrden } = await supabase
      .from('ordenes')
      .select('id, cliente_id, cliente_email, guest_token_hash, guest_token_expira_at, estado, estado_pago, metodo_pago')
      .eq('id', ordenId)
      .maybeSingle()

    if (errOrden) {
      console.error('cancelar-orden: error leyendo orden:', errOrden.message)
      return responder({ error: 'No se pudo leer el pedido.' }, { status: 500 })
    }

    if (!orden) {
      return responder({ error: 'El pedido no existe.' }, { status: 404 })
    }

    const autorizado = await puedeAccederOrden(orden, usuario, ordenToken || null)
    if (!autorizado) {
      return responder({ error: 'El pedido no existe.' }, { status: 404 })
    }

    if (orden.estado_pago === 'pagado') {
      return responder({ error: 'Este pedido ya está pagado.' }, { status: 409 })
    }

    if (orden.estado === 'cancelado') {
      await supabase.rpc('liberar_reserva', { p_orden_id: ordenId })
      return responder({ ok: true, id: ordenId, cancelada: true })
    }

    if (orden.estado !== 'pendiente') {
      return responder(
        { error: 'Este pedido ya está en preparación y no se puede cancelar.' },
        { status: 409 },
      )
    }

    const { data: actualizada, error: errUpdate } = await supabase
      .from('ordenes')
      .update({ estado: 'cancelado', estado_pago: 'fallido', updated_at: nowIso() })
      .eq('id', ordenId)
      .eq('estado', 'pendiente')
      .neq('estado_pago', 'pagado')
      .select('id')
      .maybeSingle()

    if (errUpdate) {
      console.error('cancelar-orden: error actualizando orden:', errUpdate.message)
      return responder({ error: 'No se pudo cancelar el pedido.' }, { status: 500 })
    }

    if (!actualizada) {
      return responder({ ok: true, id: ordenId, cancelada: true })
    }

    const { error: errLiberar } = await supabase.rpc('liberar_reserva', {
      p_orden_id: ordenId,
    })

    if (errLiberar) {
      console.error('cancelar-orden: error liberando reserva:', errLiberar.message)
      return responder(
        {
          error: 'El pedido se canceló pero no se pudo liberar el stock. Reintentá en unos segundos.',
          estado_actualizado: true,
        },
        { status: 500 },
      )
    }

    return responder({ ok: true, id: ordenId, cancelada: true })
  } catch (err) {
    console.error('cancelar-orden error:', err)
    return responder({ error: 'Error inesperado al cancelar el pedido.' }, { status: 500 })
  }
})

function nowIso() {
  return new Date().toISOString()
}
