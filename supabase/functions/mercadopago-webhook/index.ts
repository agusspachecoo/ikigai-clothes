// ============================================================
// IKIGAI CLOTHES - mercadopago-webhook (IPN / Notificaciones)
//
// Mercado Pago envía un POST cuando hay un cambio en un pago.
// Este handler consulta el detalle real del pago en la API de
// Mercado Pago (nunca confía en el body del webhook) y actualiza
// el estado de la orden en Supabase.
//
// Notificación configurada: <SUPABASE_URL>/functions/v1/mercadopago-webhook
// ============================================================

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, json } from '../_shared/cors.ts'
import {
  cargarOrdenParaEmail,
  enviarConfirmacionPedido,
  resendConfigurado,
} from '../_shared/resend.ts'

function getSupabaseAdmin() {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!url || !key) {
    throw new Error('Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')
  }
  return createClient(url, key)
}

function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder()
  const aa = encoder.encode(a)
  const bb = encoder.encode(b)
  if (aa.length !== bb.length) return false
  let diff = 0
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i]
  return diff === 0
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function parseSignatureHeader(header: string): { ts: string; v1: string } | null {
  const parts = header.split(',').map((p) => p.trim()).filter(Boolean)
  let ts = ''
  let v1 = ''
  for (const part of parts) {
    const [k, ...rest] = part.split('=')
    const value = rest.join('=').trim()
    if (k?.trim() === 'ts') ts = value
    if (k?.trim() === 'v1') v1 = value
  }
  if (!ts || !v1) return null
  return { ts, v1 }
}

function toCents(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    const negative = value < 0
    const fixed = Math.abs(value).toFixed(2)
    const [whole, frac = '00'] = fixed.split('.')
    const cents = Number(whole) * 100 + Number(frac)
    return negative ? -cents : cents
  }
  if (typeof value === 'string') {
    const s = value.trim()
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null
    const negative = s.startsWith('-')
    const clean = negative ? s.slice(1) : s
    const [whole, frac = ''] = clean.split('.')
    const frac2 = (frac + '00').slice(0, 2)
    if (frac.length > 2 && /[1-9]/.test(frac.slice(2))) return null
    const cents = Number(whole) * 100 + Number(frac2)
    return negative ? -cents : cents
  }
  return null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const secret = Deno.env.get('MERCADOPAGO_WEBHOOK_SECRET')
    if (!secret) {
      console.error('mercadopago-webhook: falta MERCADOPAGO_WEBHOOK_SECRET')
      return json({ ok: false, error: 'Configuración incompleta.' }, { status: 500 })
    }

    const payload = await req.json().catch(() => null)
    if (!payload || typeof payload !== 'object') {
      return json({ ok: false, error: 'Payload inválido.' }, { status: 400 })
    }

    const paymentIdRaw = (payload as Record<string, unknown>)?.data && typeof (payload as Record<string, unknown>).data === 'object'
      ? ((payload as Record<string, unknown>).data as Record<string, unknown>).id
      : (payload as Record<string, unknown>).id
    const paymentId = paymentIdRaw === undefined || paymentIdRaw === null ? '' : String(paymentIdRaw).trim()
    const xRequestId = req.headers.get('x-request-id')?.trim() ?? ''
    const signatureHeader = req.headers.get('x-signature')?.trim() ?? ''
    const parsedSig = parseSignatureHeader(signatureHeader)

    if (!paymentId || !xRequestId || !parsedSig?.ts || !parsedSig?.v1) {
      return json({ ok: false, error: 'Firma inválida.' }, { status: 401 })
    }

    const manifest = `id:${paymentId};request-id:${xRequestId};ts:${parsedSig.ts};`
    const expected = await hmacSha256Hex(secret, manifest)
    if (!timingSafeEqual(expected, parsedSig.v1.toLowerCase())) {
      return json({ ok: false, error: 'Firma inválida.' }, { status: 401 })
    }

    const payloadType = (payload as Record<string, unknown>).type
    if (payloadType !== undefined && payloadType !== 'payment') {
      return json({ ok: true, ignored: true })
    }

    const accessToken = Deno.env.get('MERCADOPAGO_ACCESS_TOKEN')
    if (!accessToken) {
      console.error('mercadopago-webhook: falta MERCADOPAGO_ACCESS_TOKEN')
      return json({ ok: false, error: 'Configuración incompleta.' }, { status: 500 })
    }

    const mpRes = await fetch(
      `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    )

    if (!mpRes.ok) {
      console.error('MP payments lookup error:', mpRes.status)
      return json({ ok: false, error: 'No se pudo validar el pago.' }, { status: 502 })
    }

    const payment = await mpRes.json()
    const ordenId = typeof payment?.external_reference === 'string' ? payment.external_reference : ''
    if (!ordenId) {
      return json({ ok: true })
    }

    const montoPagado = Number(payment?.transaction_amount)
    if (!Number.isFinite(montoPagado) || montoPagado <= 0) {
      return json({ ok: false, error: 'Pago inválido.' }, { status: 400 })
    }
    if (payment?.currency_id !== 'ARS') {
      return json({ ok: false, error: 'Moneda inválida.' }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()

    const { data: orden, error: ordenError } = await supabase
      .from('ordenes')
      .select('monto_total, estado_pago, mp_payment_id')
      .eq('id', ordenId)
      .maybeSingle()

    if (ordenError) {
      console.error('mercadopago-webhook: error leyendo orden:', ordenError.message)
      return json({ ok: false, error: 'No se pudo procesar el webhook.' }, { status: 500 })
    }

    if (!orden) {
      return json({ ok: true })
    }

    const montoPagadoCents = toCents(montoPagado)
    const montoOrdenCents = toCents(orden.monto_total)
    if (montoPagadoCents === null || montoOrdenCents === null || montoPagadoCents !== montoOrdenCents) {
      return json({ ok: false, error: 'El monto pagado no coincide con el pedido.' }, { status: 409 })
    }

    const estadoPagoMp = String(payment?.status ?? '').toLowerCase()
    const mpPaymentId = String(paymentId)
    const yaProcesado = orden.mp_payment_id === mpPaymentId && orden.estado_pago === 'pagado'

    if (estadoPagoMp === 'approved') {
      if (yaProcesado) {
        return json({ ok: true, status: estadoPagoMp, duplicado: true })
      }

      const { data: actualizada, error: errUpdate } = await supabase
        .from('ordenes')
        .update({
          mp_payment_id: mpPaymentId,
          mp_pago_detalle: payment,
          estado_pago: 'pagado',
          estado: 'pagado',
          updated_at: new Date().toISOString(),
        })
        .eq('id', ordenId)
        .neq('estado_pago', 'pagado')
        .select('id')
        .maybeSingle()

      if (errUpdate) {
        console.error('mercadopago-webhook: error actualizando orden:', errUpdate.message)
        return json({ ok: false, error: 'No se pudo procesar el webhook.' }, { status: 500 })
      }

      if (actualizada) {
        const { error: errorStock } = await supabase.rpc('confirmar_reserva', {
          p_orden_id: ordenId,
        })
        if (errorStock) {
          console.error('mercadopago-webhook: confirmar_reserva error:', errorStock.message)
          return json({ ok: false, error: 'No se pudo confirmar la reserva.' }, { status: 500 })
        }

        if (resendConfigurado()) {
          try {
            const ordenEmail = await cargarOrdenParaEmail(supabase, ordenId)
            if (ordenEmail) await enviarConfirmacionPedido(ordenEmail)
          } catch (err) {
            console.error('mercadopago-webhook: no se pudo enviar confirmación:', err)
          }
        }
      }

      return json({ ok: true, status: estadoPagoMp })
    }

    if (
      estadoPagoMp === 'rejected' ||
      estadoPagoMp === 'cancelled' ||
      estadoPagoMp === 'expired'
    ) {
      const { data: cancelada, error: errUpdate } = await supabase
        .from('ordenes')
        .update({
          mp_payment_id: mpPaymentId,
          mp_pago_detalle: payment,
          estado_pago: 'fallido',
          estado: 'cancelado',
          updated_at: new Date().toISOString(),
        })
        .eq('id', ordenId)
        .neq('estado_pago', 'pagado')
        .select('id')
        .maybeSingle()

      if (errUpdate) {
        console.error('mercadopago-webhook: error actualizando orden rechazada:', errUpdate.message)
        return json({ ok: false, error: 'No se pudo procesar el webhook.' }, { status: 500 })
      }

      if (cancelada) {
        // Idempotente: liberar_reserva() solo repone reservas activas.
        const { error: errLibres } = await supabase.rpc('liberar_reserva', {
          p_orden_id: ordenId,
        })
        if (errLibres) {
          console.error('mercadopago-webhook: error liberando reserva:', errLibres.message)
          return json({ ok: false, error: 'No se pudo liberar el stock.' }, { status: 500 })
        }
      }

      return json({ ok: true, status: estadoPagoMp })
    }

    const { error: errUpdate } = await supabase
      .from('ordenes')
      .update({
        mp_payment_id: mpPaymentId,
        mp_pago_detalle: payment,
        estado_pago: 'pendiente',
        updated_at: new Date().toISOString(),
      })
      .eq('id', ordenId)
      .neq('estado_pago', 'pagado')

    if (errUpdate) {
      console.error('mercadopago-webhook: error actualizando orden pendiente:', errUpdate.message)
      return json({ ok: false, error: 'No se pudo procesar el webhook.' }, { status: 500 })
    }

    return json({ ok: true, status: estadoPagoMp })
  } catch (err) {
    console.error('mercadopago-webhook error:', err)
    return json({ ok: false, error: 'Error inesperado en el webhook.' }, { status: 500 })
  }
})
