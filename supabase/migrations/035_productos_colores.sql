-- ============================================================
-- 035_productos_colores.sql
--
-- Agrega colores libres a cualquier producto, independientes del
-- agrupamiento por modelo (`grupo_modelo`) y de la variante de color
-- usada en la ficha (`color_hex` / `color_nombre`).
--
-- Son la base del filtro por color del catálogo. Los productos
-- existentes quedan compatibles con un array vacío.
-- ============================================================


-- ============================================================
-- PRECHECK
-- ============================================================
DO $$
BEGIN
  IF to_regclass('public.productos') IS NULL THEN
    RAISE EXCEPTION '035 no se puede aplicar: falta public.productos.';
  END IF;

  RAISE NOTICE 'PRECHECK OK. Continuando con 035.';
END;
$$;


-- ============================================================
-- 1. Colores del producto
-- ============================================================
ALTER TABLE public.productos ADD COLUMN IF NOT EXISTS colores text[];

UPDATE public.productos
   SET colores = '{}'::text[]
 WHERE colores IS NULL;

-- Aprovecha los productos que ya tenían un color de variante cargado.
UPDATE public.productos
   SET colores = ARRAY[btrim(color_nombre)]
 WHERE cardinality(colores) = 0
   AND color_nombre IS NOT NULL
   AND btrim(color_nombre) <> '';

ALTER TABLE public.productos ALTER COLUMN colores SET DEFAULT '{}'::text[];
ALTER TABLE public.productos ALTER COLUMN colores SET NOT NULL;

COMMENT ON COLUMN public.productos.colores IS
  'Colores del producto para el filtro del catálogo, ej: {Negro,Beige}. No depende de grupo_modelo.';


-- ============================================================
-- 2. Índice para futuras consultas por color
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_productos_colores
  ON public.productos USING gin (colores);


-- ============================================================
-- 3. Refrescar la caché de PostgREST (Supabase API)
-- ============================================================
NOTIFY pgrst, 'reload schema';


-- ============================================================
-- VERIFICACIÓN
-- ============================================================
--   select id, nombre, colores
--     from public.productos
--    order by created_at desc
--    limit 20;
--
--   select id, nombre, colores
--     from public.productos
--    where colores @> array['Negro']::text[];


-- ============================================================
-- REVERTIR
-- ============================================================
-- drop index if exists public.idx_productos_colores;
-- alter table public.productos drop column if exists colores;
