-- ============================================================
-- 036_ocultar_productos_drops_inactivos.sql
--
-- Un drop desactivado debe ocultar todos sus productos de las vistas
-- públicas, incluso si su fecha_lanzamiento ya pasó. Antes la RLS de
-- productos sólo comparaba la fecha y no el estado del drop.
--
-- Se actualizan las políticas públicas de productos y stock para exigir
-- que el drop exista, esté activo y ya se haya lanzado.
-- ============================================================


-- ============================================================
-- PRECHECK
-- ============================================================
DO $$
BEGIN
  IF to_regclass('public.productos') IS NULL THEN
    RAISE EXCEPTION '036 no se puede aplicar: falta public.productos.';
  END IF;

  IF to_regclass('public.drops') IS NULL THEN
    RAISE EXCEPTION '036 no se puede aplicar: falta public.drops (aplicá 025).';
  END IF;

  RAISE NOTICE 'PRECHECK OK. Continuando con 036.';
END;
$$;


-- ============================================================
-- 1. Productos visibles públicamente
-- ============================================================
DROP POLICY IF EXISTS "Productos visibles públicamente" ON public.productos;
CREATE POLICY "Productos visibles públicamente" ON public.productos
  FOR SELECT TO public
  USING (
    activo
    AND (
      drop_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.drops d
        WHERE d.id = productos.drop_id
          AND d.activo
          AND d.fecha_lanzamiento <= now()
      )
    )
  );


-- ============================================================
-- 2. Stock visible públicamente
-- ============================================================
DROP POLICY IF EXISTS "Stock visible públicamente" ON public.variaciones_stock;
CREATE POLICY "Stock visible públicamente" ON public.variaciones_stock
  FOR SELECT TO public
  USING (
    EXISTS (
      SELECT 1 FROM public.productos p
      WHERE p.id = variaciones_stock.producto_id
        AND p.activo
        AND (
          p.drop_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.drops d
            WHERE d.id = p.drop_id
              AND d.activo
              AND d.fecha_lanzamiento <= now()
          )
        )
    )
  );


-- ============================================================
-- 3. Refrescar la caché de PostgREST
-- ============================================================
NOTIFY pgrst, 'reload schema';


-- ============================================================
-- VERIFICACIÓN
-- ============================================================
--   select policyname, qual
--     from pg_policies
--    where schemaname = 'public'
--      and tablename in ('productos', 'variaciones_stock');
--
--   -- Con un drop inactivo, no debería devolver productos para anon:
--   select p.id, p.nombre, d.activo
--     from public.productos p
--     join public.drops d on d.id = p.drop_id
--    where d.activo = false;


-- ============================================================
-- REVERTIR
-- ============================================================
-- drop policy if exists "Productos visibles públicamente" on public.productos;
-- create policy "Productos visibles públicamente" on public.productos
--   for select to public
--   using (
--     activo
--     and (
--       drop_id is null
--       or exists (
--         select 1 from public.drops d
--         where d.id = productos.drop_id
--           and d.fecha_lanzamiento <= now()
--       )
--     )
--   );
--
-- drop policy if exists "Stock visible públicamente" on public.variaciones_stock;
-- create policy "Stock visible públicamente" on public.variaciones_stock
--   for select to public
--   using (
--     exists (
--       select 1 from public.productos p
--       where p.id = variaciones_stock.producto_id
--         and p.activo
--         and (
--           p.drop_id is null
--           or exists (
--             select 1 from public.drops d
--             where d.id = p.drop_id
--               and d.fecha_lanzamiento <= now()
--           )
--         )
--     )
--   );
