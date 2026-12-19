-- ============================================================
-- IKIGAI CLOTHES - Reconciliación de stock pre-lanzamiento
--
-- Script idempotente para pegar completo en Supabase SQL Editor.
-- Incluye la migración 041 (consistencia de variaciones y guardado atómico),
-- la liberación de reservas de pedidos cancelados/huérfanos y la limpieza
-- conservadora de productos duplicados exactos.
--
-- No borra órdenes ni productos: solo cancela pedidos pendientes sin
-- preferencia de Mercado Pago (huérfanos del bug de create-preference) y
-- desactiva productos idénticos repetidos.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Normalizar y consolidar variaciones_stock por (producto, talle)
-- ------------------------------------------------------------
UPDATE public.variaciones_stock
   SET talle = btrim(talle)
 WHERE talle <> btrim(talle);

UPDATE public.variaciones_stock
   SET stock_disponible = 0
 WHERE stock_disponible < 0;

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

CREATE UNIQUE INDEX IF NOT EXISTS variaciones_stock_producto_talle_uidx
  ON public.variaciones_stock (producto_id, talle);

-- ------------------------------------------------------------
-- 2. Guardado atómico de variaciones desde el panel
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- 3. Liberar primero reservas vencidas y luego cancelar órdenes MP viejas
-- ------------------------------------------------------------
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

  FOR v_orden IN
    SELECT o.id
      FROM public.ordenes o
     WHERE o.metodo_pago = 'mercadopago'
       AND o.estado = 'pendiente'
       AND o.estado_pago = 'pendiente'
       AND o.created_at < now() - make_interval(mins => v_minutos)
     ORDER BY o.created_at
     FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.ordenes
       SET estado = 'cancelado',
           estado_pago = 'pendiente',
           updated_at = now()
     WHERE id = v_orden
       AND estado = 'pendiente'
       AND estado_pago <> 'pagado';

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

-- ------------------------------------------------------------
-- 4. Reconciliación de reservas y órdenes huérfanas
-- ------------------------------------------------------------
-- 4.a Reservas cuya ventana ya expiró.
SELECT public.liberar_reservas_vencidas();

-- 4.b Órdenes MP pendientes SIN preferencia creada (fallaron en
-- create-preference y no se pueden pagar). Se cancelan y liberan su stock.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT o.id
      FROM public.ordenes o
     WHERE o.metodo_pago = 'mercadopago'
       AND o.estado = 'pendiente'
       AND o.estado_pago = 'pendiente'
       AND o.mp_preference_id IS NULL
       AND o.created_at < now() - interval '1 minute'
     ORDER BY o.created_at
     FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.ordenes
       SET estado = 'cancelado',
           estado_pago = 'pendiente',
           updated_at = now()
     WHERE id = r.id
       AND estado = 'pendiente'
       AND estado_pago <> 'pagado';

    IF FOUND THEN
      PERFORM public.liberar_reserva(r.id);
    END IF;
  END LOOP;
END $$;

-- 4.c Órdenes MP abandonadas de más de 40 minutos y reservas de órdenes
-- ya canceladas.
SELECT public.liberar_ordenes_vencidas(40);

-- ------------------------------------------------------------
-- 5. Desactivar solo duplicados EXACTOS de productos activos.
--    Los distintos colores/variantes de "Boardshort Vintage" tienen
--    descripciones, imágenes o precios distintos, así que se conservan.
-- ------------------------------------------------------------
WITH duplicados AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY lower(btrim(nombre)),
                        coalesce(btrim(descripcion), ''),
                        categoria,
                        imagenes,
                        precio,
                        coalesce(precio_transferencia, -1),
                        coalesce(discount_percent, 0)
           ORDER BY created_at NULLS LAST, id
         ) AS rn
    FROM public.productos
   WHERE activo = true
)
UPDATE public.productos p
   SET activo = false
  FROM duplicados d
 WHERE p.id = d.id
   AND d.rn > 1;

-- ------------------------------------------------------------
-- 6. Verificación rápida (solo lectura)
-- ------------------------------------------------------------
SELECT producto_id, talle, count(*) AS filas
  FROM public.variaciones_stock
 GROUP BY producto_id, talle
HAVING count(*) > 1;

SELECT r.id, r.orden_id, r.producto_id, r.talle, r.cantidad, r.estado,
       o.estado AS estado_orden, o.estado_pago, o.mp_preference_id
  FROM public.reservas_stock r
  JOIN public.ordenes o ON o.id = r.orden_id
 WHERE r.estado = 'activa'
 ORDER BY r.creada_at DESC;

SELECT o.id, o.estado, o.estado_pago, o.metodo_pago, o.mp_preference_id, o.created_at
  FROM public.ordenes o
 WHERE o.estado = 'pendiente'
 ORDER BY o.created_at DESC
 LIMIT 20;