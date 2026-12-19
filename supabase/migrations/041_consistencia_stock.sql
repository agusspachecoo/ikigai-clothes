-- ============================================================
-- 041_consistencia_stock.sql
--
-- Endurece el stock por talle para evitar desfasajes entre el panel,
-- la tienda y `crear-orden`:
--   1. Normaliza y consolida filas duplicadas de `variaciones_stock`
--      por (producto_id, talle). No debería haber duplicados, pero si
--      los hubiera, el panel sumaba todas las filas y `crear-orden`
--      leía solo la primera.
--   2. Agrega un índice único (producto_id, talle) para que no vuelvan
--      a aparecer duplicados.
--   3. Agrega `guardar_variantes_stock()` para que el panel guarde las
--      variaciones de forma atómica (upsert + borrado de talles que ya
--      no están) en vez de DELETE + INSERT desde el navegador.
--   4. Reemplaza `liberar_ordenes_vencidas()` para que también libere
--      reservas activas ya vencidas (30 min) antes de cancelar órdenes
--      viejas, sin tocar órdenes pagadas.
--
-- Después de aplicar, reconciliación manual idempotente:
--   select public.liberar_reservas_vencidas();
--   select public.liberar_ordenes_vencidas(40);
-- ============================================================

-- 1. Normalizar espacios en talles antes de agrupar.
UPDATE public.variaciones_stock
   SET talle = btrim(talle)
 WHERE talle <> btrim(talle);

-- Consolidar duplicados por (producto_id, talle): se conserva la fila más
-- antigua (menor id) y su stock pasa a ser la suma de las filas duplicadas.
WITH duplicados AS (
  SELECT id,
         first_value(id) OVER (PARTITION BY producto_id, talle ORDER BY id) AS conservar_id,
         sum(greatest(stock_disponible, 0)) OVER (PARTITION BY producto_id, talle) AS stock_total,
         count(*) OVER (PARTITION BY producto_id, talle) AS filas
    FROM public.variaciones_stock
)
UPDATE public.variaciones_stock v
   SET stock_disponible = d.stock_total::integer
  FROM duplicados d
 WHERE v.id = d.conservar_id
   AND d.filas > 1;

WITH duplicados AS (
  SELECT id,
         row_number() OVER (PARTITION BY producto_id, talle ORDER BY id) AS rn
    FROM public.variaciones_stock
)
DELETE FROM public.variaciones_stock v
 USING duplicados d
 WHERE v.id = d.id
   AND d.rn > 1;

-- 2. Un solo registro por producto y talle.
CREATE UNIQUE INDEX IF NOT EXISTS variaciones_stock_producto_talle_uidx
  ON public.variaciones_stock (producto_id, talle);

-- 3. Guardado atómico de variaciones desde el panel.
CREATE OR REPLACE FUNCTION public.guardar_variantes_stock(
  p_producto_id uuid,
  p_variaciones jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_item jsonb;
  v_talle text;
  v_stock integer;
  v_talles text[] := '{}';
BEGIN
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'No autorizado.' USING ERRCODE = '42501';
  END IF;

  IF p_variaciones IS NULL OR jsonb_typeof(p_variaciones) <> 'array' THEN
    RAISE EXCEPTION 'Las variaciones deben ser un arreglo JSON.';
  END IF;

  PERFORM 1
    FROM public.productos
   WHERE id = p_producto_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El producto no existe.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_variaciones)
  LOOP
    v_talle := btrim(COALESCE(v_item->>'talle', ''));
    IF v_talle = '' THEN
      CONTINUE;
    END IF;

    IF v_talle = ANY (v_talles) THEN
      RAISE EXCEPTION 'El talle % está repetido.', v_talle;
    END IF;

    BEGIN
      v_stock := COALESCE((v_item->>'stock_disponible')::integer, 0);
    EXCEPTION
      WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'El stock del talle % no es un número válido.', v_talle;
    END;

    IF v_stock < 0 THEN
      RAISE EXCEPTION 'El stock del talle % no puede ser negativo.', v_talle;
    END IF;

    INSERT INTO public.variaciones_stock (producto_id, talle, stock_disponible)
    VALUES (p_producto_id, v_talle, v_stock)
    ON CONFLICT (producto_id, talle)
    DO UPDATE SET stock_disponible = EXCLUDED.stock_disponible;

    v_talles := array_append(v_talles, v_talle);
  END LOOP;

  DELETE FROM public.variaciones_stock
   WHERE producto_id = p_producto_id
     AND NOT (talle = ANY (v_talles));
END;
$$;

REVOKE ALL ON FUNCTION public.guardar_variantes_stock(uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.guardar_variantes_stock(uuid, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.guardar_variantes_stock(uuid, jsonb) TO authenticated, service_role;

-- 4. Al liberar órdenes vencidas, primero devolver stock de reservas activas
--    cuya ventana de 30 minutos ya expiró. Luego sí cancelar órdenes MP viejas.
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
  v_total := coalesce(public.liberar_reservas_vencidas(), 0);

  -- Red de seguridad: reservas activas de órdenes que ya estaban canceladas.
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

-- Verificación rápida:
--   select producto_id, talle, count(*)
--     from public.variaciones_stock
--    group by 1, 2 having count(*) > 1;
--   select has_function_privilege('authenticated', 'public.guardar_variantes_stock(uuid,jsonb)', 'EXECUTE');
