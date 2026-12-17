-- ============================================
-- 037: Texto personalizable del botón CTA en banners
-- ============================================
-- Permite definir el texto del botón del banner desde el panel admin.
-- Si la columna está vacía o es NULL, la tienda muestra "Ver catálogo".
ALTER TABLE public.banners ADD COLUMN IF NOT EXISTS texto_boton text;
