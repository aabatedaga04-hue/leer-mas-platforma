-- CU02: sincronizar exclusivamente el correo que Auth ya confirmo.
-- Propuesta para revisar/aplicar con la etapa de seguridad; sin backfill masivo.
BEGIN;
CREATE OR REPLACE FUNCTION public.fn_cu02_sincronizar_correo()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.email IS NOT NULL AND NEW.email_confirmed_at IS NOT NULL
       AND (NEW.email IS DISTINCT FROM OLD.email OR OLD.email_confirmed_at IS NULL) THEN
        UPDATE public.usuario SET email = lower(trim(NEW.email)) WHERE id_usuario = NEW.id;
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_cu02_sincronizar_correo() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_cu02_sincronizar_correo ON auth.users;
CREATE TRIGGER trg_cu02_sincronizar_correo AFTER UPDATE OF email, email_confirmed_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.fn_cu02_sincronizar_correo();
COMMIT;
