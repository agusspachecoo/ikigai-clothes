-- ============================================================
-- 039_produccion_hardening.sql
--
-- Consolidado de endurecimiento para producción:
--   1. Allowlist de administradores (CONFIGURABLE al inicio).
--   2. RLS y grants mínimos en tablas sensibles.
--   3. Storage: comprobantes privados, sin subida anónima directa.
--   4. Promociones: sólo dentro de su ventana de vigencia.
--   5. Drops: búsqueda sin filtrar por el nombre real oculto.
--   6. SECURITY DEFINER con search_path seguro.
--   7. Reservas atómicas de stock y cupones con expiración.
--
-- Aplicar después de 001..038 en el SQL Editor de Supabase.
-- ============================================================


-- ============================================================
-- 0. CONFIGURACIÓN: ADMINISTRADORES
-- ============================================================
-- EDITAR SOLAMENTE ESTA LISTA antes de ejecutar la migración.
-- Dejar los emails exactos de TODOS los administradores actuales.
--Esta migración revoca es_admin a cualquier perfil cuyo email (en
--minúsculas) NO esté acá, y promueve a los emails listados que ya
--tengan perfil. Si un admin nuevo no está en la lista, perderá el
--acceso al panel hasta que se lo agregue y se vuelva a ejecutar.
DO $$
DECLARE
  ADMIN_EMAILS text[] := ARRAY[
    'ikigaiclothes.contacto@gmail.com'
  ];
  email_admin text;
BEGIN
  RAISE NOTICE 'Allowlist de admins: %', array_to_string(ADMIN_EMAILS, ', ');

  UPDATE public.perfiles p
     SET es_admin = false
   WHERE p.es_admin IS TRUE
     AND NOT EXISTS (
       SELECT 1
         FROM unnest(ADMIN_EMAILS) AS a(email)
        WHERE lower(btrim(a.email)) = lower(btrim(COALESCE(p.email, '')))
     );

  FOREACH email_admin IN ARRAY ADMIN_EMAILS LOOP
    UPDATE public.perfiles p
       SET es_admin = true
     WHERE lower(btrim(COALESCE(p.email, ''))) = lower(btrim(email_admin));
  END LOOP;
END $$;


-- ============================================================
-- 1. RLS Y GRANTS MÍNIMOS
-- ============================================================
ALTER TABLE public.productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.variaciones_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outfits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outfit_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordenes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orden_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resenas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comunidad_fotos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cupones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.config_tienda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promociones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promocion_grupos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promocion_grupo_productos ENABLE ROW LEVEL SECURITY;

-- Cerrar puertas históricas abiertas por 001/016/018 aunque alguna
-- migración posterior no se haya aplicado en el proyecto remoto.
DROP POLICY IF EXISTS "Admin panel - leer cupones" ON public.cupones;
DROP POLICY IF EXISTS "Admin panel - gestionar cupones" ON public.cupones;
DROP POLICY IF EXISTS "Cualquiera puede crear orden" ON public.ordenes;
DROP POLICY IF EXISTS "Cualquiera puede crear items de orden" ON public.orden_items;
DROP POLICY IF EXISTS "Admin actualiza órdenes" ON public.ordenes;
DROP POLICY IF EXISTS "Admin gestiona órdenes" ON public.ordenes;
DROP POLICY IF EXISTS "Admin gestiona items de orden" ON public.orden_items;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.ordenes FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.orden_items FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.config_tienda FROM anon, authenticated;
REVOKE ALL ON public.cupones FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.cupones FROM authenticated;

DROP POLICY IF EXISTS "Admin gestiona cupones" ON public.cupones;
CREATE POLICY "Admin gestiona cupones" ON public.cupones
  FOR ALL TO authenticated
  USING (public.es_admin())
  WITH CHECK (public.es_admin());

DROP POLICY IF EXISTS "El usuario lee sus propias órdenes" ON public.ordenes;
CREATE POLICY "El usuario lee sus propias órdenes" ON public.ordenes
  FOR SELECT TO authenticated
  USING (cliente_id = auth.uid() OR public.es_admin());

DROP POLICY IF EXISTS "El usuario lee los items de sus órdenes" ON public.orden_items;
CREATE POLICY "El usuario lee los items de sus órdenes" ON public.orden_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.ordenes o
       WHERE o.id = orden_items.orden_id
         AND (o.cliente_id = auth.uid() OR public.es_admin())
    )
  );

-- Config pública: sólo lectura, nunca escritura desde el navegador.
DROP POLICY IF EXISTS "Config legible" ON public.config_tienda;
DROP POLICY IF EXISTS "Admin panel - gestionar config" ON public.config_tienda;
DROP POLICY IF EXISTS "Admin gestiona config" ON public.config_tienda;
DROP POLICY IF EXISTS "Config pública para la tienda" ON public.config_tienda;
CREATE POLICY "Admin gestiona config" ON public.config_tienda
  FOR ALL TO authenticated
  USING (public.es_admin())
  WITH CHECK (public.es_admin());
CREATE POLICY "Config pública para la tienda" ON public.config_tienda
  FOR SELECT TO anon, authenticated
  USING (true);


-- ============================================================
-- 2. STORAGE
-- ============================================================
UPDATE storage.buckets
   SET public = true,
       file_size_limit = 5242880
 WHERE id = 'product-images';

UPDATE storage.buckets
   SET public = false
 WHERE id = 'comprobantes';

DROP POLICY IF EXISTS "Storage Permitir todo publico" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can view comprobantes" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can upload comprobantes" ON storage.objects;
DROP POLICY IF EXISTS "Invitado sube su comprobante de transferencia" ON storage.objects;

DROP POLICY IF EXISTS "Invitado sube foto de reseña" ON storage.objects;
CREATE POLICY "Invitado sube foto de reseña" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] = 'reviews'
    AND name ~* '\.(png|jpe?g|webp)$'
  );

DROP POLICY IF EXISTS "Lectura pública de imágenes" ON storage.objects;
CREATE POLICY "Lectura pública de imágenes" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'product-images');


-- ============================================================
-- 3. PROMOCIONES DENTRO DE SU VENTANA
-- ============================================================
DROP POLICY IF EXISTS "Promociones vigentes publicas" ON public.promociones;
CREATE POLICY "Promociones vigentes publicas" ON public.promociones
  FOR SELECT TO anon, authenticated
  USING (
    activo = true
    AND (fecha_inicio IS NULL OR fecha_inicio <= now())
    AND (fecha_fin IS NULL OR fecha_fin >= now())
  );

DROP POLICY IF EXISTS "Grupos de promociones vigentes publicos" ON public.promocion_grupos;
CREATE POLICY "Grupos de promociones vigentes publicos" ON public.promocion_grupos
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.promociones p
       WHERE p.id = promocion_grupos.promocion_id
         AND p.activo = true
         AND (p.fecha_inicio IS NULL OR p.fecha_inicio <= now())
         AND (p.fecha_fin IS NULL OR p.fecha_fin >= now())
    )
  );

DROP POLICY IF EXISTS "Productos de promociones vigentes publicos" ON public.promocion_grupo_productos;
CREATE POLICY "Productos de promociones vigentes publicos" ON public.promocion_grupo_productos
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.promocion_grupos pg
        JOIN public.promociones p ON p.id = pg.promocion_id
       WHERE pg.id = promocion_grupo_productos.grupo_id
         AND p.activo = true
         AND (p.fecha_inicio IS NULL OR p.fecha_inicio <= now())
         AND (p.fecha_fin IS NULL OR p.fecha_fin >= now())
    )
  );


-- ============================================================
-- 4. DROPS FUTUROS: NO ENUMERAR EL NOMBRE REAL POR BÚSQUEDA
-- ============================================================
CREATE OR REPLACE FUNCTION public.productos_proximos(
  p_categoria text DEFAULT NULL,
  p_buscar    text DEFAULT NULL
)
RETURNS TABLE (
  id                   uuid,
  nombre               text,
  descripcion          text,
  categoria            text,
  precio               numeric,
  precio_transferencia numeric,
  discount_percent     integer,
  imagenes             text[],
  activo               boolean,
  drop_id              uuid,
  created_at           timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog
STABLE
AS $$
  SELECT
    p.id,
    'Próximamente...'::text,
    NULL::text,
    p.categoria,
    0::numeric,
    NULL::numeric,
    0::integer,
    CASE WHEN coalesce(array_length(p.imagenes, 1), 0) >= 1
         THEN ARRAY[p.imagenes[1]]
         ELSE '{}'::text[]
    END,
    p.activo,
    p.drop_id,
    p.created_at
  FROM public.productos p
  JOIN public.drops d ON d.id = p.drop_id
  WHERE p.activo
    AND d.activo
    AND d.fecha_lanzamiento > now()
    AND (p_categoria IS NULL OR p.categoria = p_categoria)
    AND (
      p_buscar IS NULL
      OR btrim(p_buscar) = ''
      OR p.categoria ILIKE '%' || p_buscar || '%'
    )
  ORDER BY p.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.productos_proximos(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.productos_proximos(text, text) TO anon, authenticated, service_role;


-- ============================================================
-- 5. SEARCH_PATH SEGURO EN SECURITY DEFINER
-- ============================================================
ALTER FUNCTION public.handle_new_user() SET search_path = pg_catalog;
ALTER FUNCTION public.es_admin() SET search_path = pg_catalog;
ALTER FUNCTION public.proteger_es_admin() SET search_path = pg_catalog;
ALTER FUNCTION public.asignar_cliente_id_orden() SET search_path = pg_catalog;
ALTER FUNCTION public.drop_preview(uuid) SET search_path = pg_catalog;
ALTER FUNCTION public.productos_mas_vendidos(integer) SET search_path = pg_catalog;
ALTER FUNCTION public.guardar_promocion(jsonb) SET search_path = pg_catalog;

REVOKE ALL ON FUNCTION public.drop_preview(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.drop_preview(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.productos_mas_vendidos(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.productos_mas_vendidos(integer) TO anon, authenticated, service_role;


-- ============================================================
-- 6. RESERVAS ATÓMICAS DE STOCK Y CUPONES
-- ============================================================
CREATE TABLE IF NOT EXISTS public.reservas_stock (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  orden_id uuid NOT NULL REFERENCES public.ordenes(id) ON DELETE CASCADE,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
  talle text NOT NULL,
  cantidad integer NOT NULL CHECK (cantidad > 0),
  estado text NOT NULL DEFAULT 'activa'
    CHECK (estado IN ('activa', 'consumida', 'liberada')),
  creada_at timestamptz NOT NULL DEFAULT now(),
  expira_en timestamptz NOT NULL,
  consumida_at timestamptz,
  liberada_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS reservas_stock_activas_orden_variante
  ON public.reservas_stock (orden_id, producto_id, talle)
  WHERE estado = 'activa';

CREATE INDEX IF NOT EXISTS reservas_stock_expira_idx
  ON public.reservas_stock (expira_en)
  WHERE estado = 'activa';

CREATE TABLE IF NOT EXISTS public.cupon_reservas (
  orden_id uuid PRIMARY KEY REFERENCES public.ordenes(id) ON DELETE CASCADE,
  codigo text NOT NULL,
  estado text NOT NULL DEFAULT 'activa'
    CHECK (estado IN ('activa', 'consumida', 'liberada')),
  creada_at timestamptz NOT NULL DEFAULT now(),
  expira_en timestamptz NOT NULL,
  consumida_at timestamptz,
  liberada_at timestamptz
);

CREATE INDEX IF NOT EXISTS cupon_reservas_expira_idx
  ON public.cupon_reservas (expira_en)
  WHERE estado = 'activa';

ALTER TABLE public.reservas_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cupon_reservas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.reservas_stock FROM anon, authenticated;
REVOKE ALL ON public.cupon_reservas FROM anon, authenticated;
GRANT ALL ON public.reservas_stock TO service_role;
GRANT ALL ON public.cupon_reservas TO service_role;

CREATE OR REPLACE FUNCTION public.liberar_reserva(p_orden_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT id, producto_id, talle, cantidad
      FROM public.reservas_stock
     WHERE orden_id = p_orden_id AND estado = 'activa'
     ORDER BY producto_id, talle
     FOR UPDATE
  LOOP
    UPDATE public.variaciones_stock v
       SET stock_disponible = v.stock_disponible + r.cantidad
     WHERE v.producto_id = r.producto_id AND v.talle = r.talle;

    UPDATE public.reservas_stock
       SET estado = 'liberada', liberada_at = now()
     WHERE id = r.id;
  END LOOP;

  FOR r IN
    SELECT codigo FROM public.cupon_reservas
     WHERE orden_id = p_orden_id AND estado = 'activa'
     FOR UPDATE
  LOOP
    UPDATE public.cupones
       SET usos = GREATEST(usos - 1, 0)
     WHERE codigo = r.codigo;

    UPDATE public.cupon_reservas
       SET estado = 'liberada', liberada_at = now()
     WHERE orden_id = p_orden_id;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.asegurar_reserva(
  p_orden_id uuid,
  p_minutos integer DEFAULT 30
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_minutos integer := least(greatest(coalesce(p_minutos, 30), 1), 1440);
  v_orden record;
  v_item record;
  v_activas integer := 0;
BEGIN
  SELECT id, estado, estado_pago INTO v_orden
    FROM public.ordenes
   WHERE id = p_orden_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La orden no existe.';
  END IF;

  IF v_orden.estado IN ('cancelado', 'entregado') OR v_orden.estado_pago <> 'pendiente' THEN
    RAISE EXCEPTION 'La orden ya no admite reservas.';
  END IF;

  SELECT count(*) INTO v_activas
    FROM public.reservas_stock
   WHERE orden_id = p_orden_id
     AND estado = 'activa'
     AND expira_en > now();

  IF v_activas > 0 THEN
    RETURN;
  END IF;

  PERFORM public.liberar_reserva(p_orden_id);

  FOR v_item IN
    SELECT oi.producto_id, oi.talle, sum(oi.cantidad)::integer AS cantidad
      FROM public.orden_items oi
     WHERE oi.orden_id = p_orden_id
     GROUP BY oi.producto_id, oi.talle
     ORDER BY oi.producto_id, oi.talle
  LOOP
    UPDATE public.variaciones_stock v
       SET stock_disponible = v.stock_disponible - v_item.cantidad
     WHERE v.producto_id = v_item.producto_id
       AND v.talle = v_item.talle
       AND v.stock_disponible >= v_item.cantidad;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Stock insuficiente para el talle % del producto %.',
        v_item.talle, v_item.producto_id;
    END IF;

    INSERT INTO public.reservas_stock
      (orden_id, producto_id, talle, cantidad, expira_en)
    VALUES
      (p_orden_id, v_item.producto_id, v_item.talle, v_item.cantidad,
       now() + make_interval(mins => v_minutos));
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.asegurar_cupon(
  p_codigo text,
  p_orden_id uuid,
  p_minutos integer DEFAULT 30
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_minutos integer := least(greatest(coalesce(p_minutos, 30), 1), 1440);
  v_codigo text := upper(btrim(coalesce(p_codigo, '')));
  v_orden record;
  v_activa boolean := false;
BEGIN
  IF v_codigo = '' THEN
    RETURN;
  END IF;

  SELECT id, estado, estado_pago INTO v_orden
    FROM public.ordenes
   WHERE id = p_orden_id;

  IF NOT FOUND OR v_orden.estado_pago <> 'pendiente' THEN
    RAISE EXCEPTION 'La orden ya no admite reservas de cupón.';
  END IF;

  SELECT true INTO v_activa
    FROM public.cupon_reservas
   WHERE orden_id = p_orden_id
     AND estado = 'activa'
     AND expira_en > now();

  IF v_activa THEN
    RETURN;
  END IF;

  PERFORM public.liberar_reserva(p_orden_id);

  UPDATE public.cupones c
     SET usos = c.usos + 1
   WHERE c.codigo = v_codigo
     AND c.activo
     AND (c.usos_max IS NULL OR c.usos < c.usos_max)
     AND (c.fecha_inicio IS NULL OR c.fecha_inicio <= now())
     AND (c.fecha_fin IS NULL OR c.fecha_fin >= now());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El cupón no está disponible.';
  END IF;

  INSERT INTO public.cupon_reservas (orden_id, codigo, expira_en)
  VALUES (p_orden_id, v_codigo, now() + make_interval(mins => v_minutos))
  ON CONFLICT (orden_id) DO UPDATE
     SET codigo = EXCLUDED.codigo,
         estado = 'activa',
         creada_at = now(),
         expira_en = EXCLUDED.expira_en,
         consumida_at = NULL,
         liberada_at = NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.confirmar_reserva(p_orden_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_item record;
  v_reservas integer := 0;
  v_cambio boolean := false;
BEGIN
  UPDATE public.ordenes
     SET stock_descontado = true,
         cupon_consumido = coalesce(cupon_consumido, now())
   WHERE id = p_orden_id
     AND estado_pago = 'pagado'
     AND stock_descontado = false;

  GET DIAGNOSTICS v_cambio = ROW_COUNT;
  IF NOT v_cambio THEN
    RETURN false;
  END IF;

  SELECT count(*) INTO v_reservas
    FROM public.reservas_stock
   WHERE orden_id = p_orden_id AND estado = 'activa';

  IF v_reservas > 0 THEN
    UPDATE public.reservas_stock
       SET estado = 'consumida', consumida_at = now()
     WHERE orden_id = p_orden_id AND estado = 'activa';
  ELSE
    -- Pedidos creados antes de esta migración: descuento directo y sin clamp
    -- silencioso, para nunca vender más unidades de las disponibles.
    FOR v_item IN
      SELECT producto_id, talle, sum(cantidad)::integer AS cantidad
        FROM public.orden_items
       WHERE orden_id = p_orden_id
       GROUP BY producto_id, talle
       ORDER BY producto_id, talle
    LOOP
      UPDATE public.variaciones_stock v
         SET stock_disponible = v.stock_disponible - v_item.cantidad
       WHERE v.producto_id = v_item.producto_id
         AND v.talle = v_item.talle
         AND v.stock_disponible >= v_item.cantidad;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Stock insuficiente para el talle % del producto %.',
          v_item.talle, v_item.producto_id;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.cupon_reservas
     SET estado = 'consumida', consumida_at = now()
   WHERE orden_id = p_orden_id AND estado = 'activa';

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.liberar_reservas_vencidas()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_orden uuid;
  v_total integer := 0;
BEGIN
  FOR v_orden IN
    SELECT DISTINCT r.orden_id
      FROM public.reservas_stock r
      JOIN public.ordenes o ON o.id = r.orden_id
     WHERE r.estado = 'activa'
       AND r.expira_en < now()
       AND o.estado_pago = 'pendiente'
  LOOP
    PERFORM public.liberar_reserva(v_orden);
    v_total := v_total + 1;
  END LOOP;

  RETURN v_total;
END;
$$;

-- Compatibilidad: los pedidos nuevos ya no incrementan usos acá (el cupón se
-- reserva en crear-orden). Este RPC sigue sirviendo para pedidos antiguos.
CREATE OR REPLACE FUNCTION public.usar_cupon(p_codigo text, p_orden_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_codigo text := upper(btrim(coalesce(p_codigo, '')));
  v_reserva boolean := false;
BEGIN
  SELECT true INTO v_reserva
    FROM public.cupon_reservas
   WHERE orden_id = p_orden_id AND codigo = v_codigo AND estado = 'activa';

  IF v_reserva THEN
    UPDATE public.cupon_reservas
       SET estado = 'consumida', consumida_at = now()
     WHERE orden_id = p_orden_id AND codigo = v_codigo AND estado = 'activa';
  ELSE
    UPDATE public.cupones
       SET usos = usos + 1
     WHERE codigo = v_codigo;
  END IF;

  UPDATE public.ordenes
     SET cupon_consumido = now()
   WHERE id = p_orden_id
     AND (cupon_codigo IS NULL OR upper(btrim(cupon_codigo)) = v_codigo)
     AND cupon_consumido IS NULL;
END;
$$;

-- descontar_stock queda como capa de compatibilidad (no la usan los flujos
-- nuevos), pero deja de descontar dos veces sobre reservas confirmadas.
CREATE OR REPLACE FUNCTION public.descontar_stock(p_orden_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM public.confirmar_reserva(p_orden_id);
END;
$$;

REVOKE ALL ON FUNCTION public.liberar_reserva(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.asegurar_reserva(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.asegurar_cupon(text, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirmar_reserva(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.liberar_reservas_vencidas() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.descontar_stock(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.usar_cupon(text, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.liberar_reserva(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.asegurar_reserva(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.asegurar_cupon(text, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirmar_reserva(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.liberar_reservas_vencidas() TO service_role;
GRANT EXECUTE ON FUNCTION public.descontar_stock(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.usar_cupon(text, uuid) TO service_role;


-- ============================================================
-- 7. VERIFICACIÓN (la migración falla si queda una puerta abierta)
-- ============================================================
DO $$
DECLARE
  v_abiertas text[] := '{}';
BEGIN
  SELECT array_agg(tablename || '.' || policyname)
    INTO v_abiertas
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN (
       'cupones', 'perfiles', 'ordenes', 'orden_items',
       'reservas_stock', 'cupon_reservas'
     )
     AND 'anon' = ANY(roles);

  IF coalesce(cardinality(v_abiertas), 0) > 0 THEN
    RAISE EXCEPTION
      '039: quedaron policies anónimas en tablas sensibles: %',
      array_to_string(v_abiertas, ', ');
  END IF;

END $$;

-- Chequeos manuales recomendados después de aplicar:
--   select id, public, file_size_limit from storage.buckets
--    where id in ('product-images','comprobantes');
--   select tablename, policyname, cmd, roles from pg_policies
--    where schemaname = 'public' and tablename in
--      ('cupones','ordenes','orden_items','reservas_stock','cupon_reservas');
--   select p.email, p.es_admin from public.perfiles p where p.es_admin;
