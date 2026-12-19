-- ============================================================
-- 042_reclamar_ordenes_por_email.sql
--
-- Un comprador sin cuenta puede crear un pedido con su email. Cuando
-- después crea/confirma una cuenta con ESE mismo email, la orden quedaba
-- con `cliente_id = NULL` y la policy de lectura (028/039) solo permite
-- `cliente_id = auth.uid()`: el pedido desaparecía de "Mis pedidos".
--
-- Esta migración:
--   1. Enlaza las órdenes históricas sin dueño con cuentas ya confirmadas.
--   2. Enlaza automáticamente al confirmar el email (trigger en auth.users).
--   3. Expone `reclamar_ordenes_por_email()` para que el cliente lo invoque
--      al iniciar sesión (ese evento no existe como trigger de base).
--
-- Solo se vincula con emails CONFIRMADOS. Si las confirmaciones de Supabase
-- Auth estuvieran apagadas, cualquier atacante podría registrarse con el
-- email de un pedido ajeno y heredarlo.
--
-- No se borra `guest_token_hash`: el comprador invitado tiene que poder
-- seguir consultando su pedido con el token aunque su cuenta se vincule.
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_ordenes_email_sin_reclamar
  ON public.ordenes (lower(btrim(cliente_email)))
  WHERE cliente_id IS NULL;

-- 1. Backfill de cuentas existentes (idempotente).
UPDATE public.ordenes o
   SET cliente_id = u.id
  FROM auth.users u
 WHERE o.cliente_id IS NULL
   AND u.email_confirmed_at IS NOT NULL
   AND u.email IS NOT NULL
   AND lower(btrim(o.cliente_email)) = lower(btrim(u.email));

-- 2. Trigger: al confirmar el email (o al crear una cuenta ya confirmada)
--    se enlazan las órdenes previas que usaron ese email como invitado.
CREATE OR REPLACE FUNCTION public.vincular_ordenes_usuario()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.email IS NULL OR NEW.email_confirmed_at IS NULL THEN
    RETURN NEW;
  END IF;

  UPDATE public.ordenes
     SET cliente_id = NEW.id
   WHERE cliente_id IS NULL
     AND lower(btrim(cliente_email)) = lower(btrim(NEW.email));

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vincular_ordenes_usuario ON auth.users;
CREATE TRIGGER trg_vincular_ordenes_usuario
  AFTER INSERT OR UPDATE OF email, email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.vincular_ordenes_usuario();

-- 3. RPC para el login: el frontend lo llama antes de leer "Mis pedidos".
--    Usa auth.uid() y el email confirmado del propio usuario; no acepta
--    parámetros, así que no puede reclamar pedidos de terceros.
CREATE OR REPLACE FUNCTION public.reclamar_ordenes_por_email()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_email text;
  v_total integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN 0;
  END IF;

  SELECT lower(btrim(u.email)) INTO v_email
    FROM auth.users u
   WHERE u.id = v_user_id
     AND u.email_confirmed_at IS NOT NULL
     AND u.email IS NOT NULL;

  IF v_email IS NULL OR v_email = '' THEN
    RETURN 0;
  END IF;

  UPDATE public.ordenes
     SET cliente_id = v_user_id
   WHERE cliente_id IS NULL
     AND lower(btrim(cliente_email)) = v_email;

  GET DIAGNOSTICS v_total = ROW_COUNT;
  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.reclamar_ordenes_por_email() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reclamar_ordenes_por_email() TO authenticated, service_role;

-- ============================================================
-- VERIFICACIÓN
-- ============================================================
-- Órdenes históricas que deberían haber quedado enlazadas (0 filas):
--   select o.id, o.cliente_email
--     from public.ordenes o
--     join auth.users u on lower(btrim(u.email)) = lower(btrim(o.cliente_email))
--    where o.cliente_id is null
--      and u.email_confirmed_at is not null;
--
-- El RPC no debe ser ejecutable por anon (false):
--   select has_function_privilege('anon', 'public.reclamar_ordenes_por_email()', 'EXECUTE');
--
-- Trigger instalado:
--   select tgname from pg_trigger
--    where tgrelid = 'auth.users'::regclass
--      and tgname = 'trg_vincular_ordenes_usuario';
