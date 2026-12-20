-- ============================================================
-- 043_cupones_permisos_admin.sql
--
-- 039_produccion_hardening.sql revocó INSERT/UPDATE/DELETE sobre
-- public.cupones para `authenticated` y todo para `anon`, pero dejó la
-- policy de administración basada en public.es_admin(). Sin el GRANT de
-- tabla, Postgres corta antes de evaluar RLS y el panel falla con
-- "permission denied for table cupones".
--
-- El checkout valida códigos a través de la Edge Function `validar-cupon`
-- (service_role), así que no hace falta exponer SELECT a `anon`.
-- ============================================================

ALTER TABLE public.cupones ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cupones TO authenticated;

DROP POLICY IF EXISTS "Admin panel - leer cupones" ON public.cupones;
DROP POLICY IF EXISTS "Admin panel - gestionar cupones" ON public.cupones;
DROP POLICY IF EXISTS "Admin gestiona cupones" ON public.cupones;

CREATE POLICY "Admin gestiona cupones" ON public.cupones
  FOR ALL TO authenticated
  USING (public.es_admin())
  WITH CHECK (public.es_admin());
