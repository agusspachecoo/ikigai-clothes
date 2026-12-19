-- ============================================================
-- 040_liberar_ordenes_vencidas.sql
--
-- El stock se reserva al crear la orden (crear-orden -> asegurar_reserva)
-- y solo se libera al cancelar, al fallar el pago o cuando vence la reserva.
-- Hasta ahora liberar_reservas_vencidas() existía pero nadie la invocaba,
-- así que una orden de Mercado Pago abandonada dejaba stock bloqueado.
--
-- Esta migración agrega liberar_ordenes_vencidas(), que:
--   - cancela órdenes de Mercado Pago en estado 'pendiente' con más de
--     N minutos (por defecto 40, configurable);
--   - libera sus reservas activas (stock y cupón) de forma idempotente;
--   - libera también reservas activas huérfanas de órdenes ya canceladas.
--
-- Se puede invocar desde crear-orden o desde un cron con service_role.
-- ============================================================

CREATE OR REPLACE FUNCTION public.liberar_ordenes_vencidas(p_minutos integer DEFAULT 40)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_minutos integer := least(greatest(coalesce(p_minutos, 40), 1), 1440);
  v_orden uuid;
  v_total integer := 0;
BEGIN
  -- Red de seguridad: reservas activas de órdenes que ya estaban canceladas
  -- antes de este fix (por ejemplo canceladas desde el admin).
  FOR v_orden IN
    SELECT o.id
      FROM public.ordenes o
     WHERE o.estado = 'cancelado'
       AND EXISTS (
         SELECT 1
           FROM public.reservas_stock r
          WHERE r.orden_id = o.id
            AND r.estado = 'activa'
       )
     ORDER BY o.id
     FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM public.liberar_reserva(v_orden);
    v_total := v_total + 1;
  END LOOP;

  -- Órdenes de Mercado Pago abandonadas: se cancelan y se libera su stock.
  FOR v_orden IN
    SELECT o.id
      FROM public.ordenes o
     WHERE o.metodo_pago = 'mercadopago'
       AND o.estado = 'pendiente'
       AND o.estado_pago IN ('pendiente', 'fallido')
       AND o.created_at < now() - make_interval(mins => v_minutos)
     ORDER BY o.created_at
     FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.ordenes
       SET estado = 'cancelado',
           estado_pago = CASE
             WHEN estado_pago = 'pendiente' THEN 'fallido'
             ELSE estado_pago
           END,
           updated_at = now()
     WHERE id = v_orden
       AND estado = 'pendiente';

    IF FOUND THEN
      PERFORM public.liberar_reserva(v_orden);
      v_total := v_total + 1;
    END IF;
  END LOOP;

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.liberar_ordenes_vencidas(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.liberar_ordenes_vencidas(integer) TO service_role;

-- Chequeo manual después de aplicar:
--   select public.liberar_ordenes_vencidas(40);
--   select estado, estado_pago, count(*) from public.ordenes group by 1, 2;
