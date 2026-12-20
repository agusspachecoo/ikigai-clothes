// ============================================================
// IKIGAI CLOTHES - validar-cupon
// Valida un código de descuento contra el subtotal del carrito.
//
// Usa el service role a propósito: los cupones no tienen política de
// lectura pública, así que el navegador no puede enumerar los códigos.
// ============================================================

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeadersFor, json } from '../_shared/cors.ts'
import { validarCupon, type Cupon } from '../_shared/cupones.ts'

const MAX_CODIGO_LEN = 64
const MAX_SUBTOTAL = 100_000_000

function getSupabaseAdmin() {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!url || !key) {
    throw new Error('Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')
  }
  return createClient(url, key)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeadersFor(req) })

  try {
    const body = await req.json().catch(() => ({}))
    const rawCodigo = (body as { codigo?: unknown }).codigo
    const rawSubtotal = (body as { subtotal?: unknown }).subtotal

    if (typeof rawCodigo !== 'string') {
      return json({ ok: false, motivo: 'Ingresá un código de descuento.', descuento: 0 }, {}, req)
    }

    const codigo = rawCodigo.trim().toUpperCase()
    if (!codigo || codigo.length > MAX_CODIGO_LEN || !/^[A-Z0-9_-]+$/.test(codigo)) {
      return json({ ok: false, motivo: 'El cupón no es válido.', descuento: 0 }, {}, req)
    }

    const subtotalNum = typeof rawSubtotal === 'number' ? rawSubtotal : Number(rawSubtotal)
    if (!Number.isFinite(subtotalNum) || subtotalNum < 0 || subtotalNum > MAX_SUBTOTAL) {
      return json({ ok: false, motivo: 'El cupón no es válido.', descuento: 0 }, {}, req)
    }

    const supabase = getSupabaseAdmin()
    const { data, error } = await supabase
      .from('cupones')
      .select('*')
      .eq('codigo', codigo)
      .maybeSingle()

    if (error) throw error

    const resultado = validarCupon((data ?? null) as Cupon | null, subtotalNum)

    if (!resultado.ok) {
      return json({ ok: false, motivo: resultado.motivo, descuento: 0 }, {}, req)
    }

    return json(
      {
        ok: true,
        descuento: resultado.descuento,
        cupon: {
          codigo: resultado.cupon!.codigo,
          descripcion: resultado.cupon!.descripcion,
          tipo: resultado.cupon!.tipo,
          valor: resultado.cupon!.valor,
          descuento_maximo: resultado.cupon!.descuento_maximo,
          minimo_compra: resultado.cupon!.minimo_compra,
        },
      },
      {},
      req,
    )
  } catch (e) {
    console.error('validar-cupon:', e)
    return json(
      { ok: false, motivo: 'No pudimos validar el cupón. Probá de nuevo.', descuento: 0 },
      { status: 500 },
      req,
    )
  }
})
