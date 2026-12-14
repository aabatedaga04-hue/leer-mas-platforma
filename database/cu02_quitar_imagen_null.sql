-- CU02: correccion incremental del borrado de imagen por RPC.
-- Aplicar despues de cu02_gestion_cuenta.sql, sin recrear tablas ni permisos.
-- Generado con migration new; ubicado en database/ por la estructura del equipo.
BEGIN;
DO $cu02$
DECLARE
    v_funcion regprocedure := 'public.fn_actualizar_perfil_publico(text,jsonb)'::regprocedure;
    v_definicion text;
    v_anterior text := 'IF p_valor = ''null''::jsonb THEN v_texto := NULL;';
    v_corregido text := 'IF p_valor IS NULL OR p_valor = ''null''::jsonb THEN v_texto := NULL;';
BEGIN
    v_definicion := pg_get_functiondef(v_funcion);
    IF position(v_corregido IN v_definicion) > 0 THEN RETURN; END IF;
    IF (length(v_definicion) - length(replace(v_definicion, v_anterior, ''))) / length(v_anterior) <> 1 THEN
        RAISE EXCEPTION 'CU02: la funcion de perfil cambio; revisar antes de corregir la imagen';
    END IF;
    -- PostgREST convierte p_valor:null a NULL SQL, distinto de 'null'::jsonb.
    -- Se cambia solo esa condicion; CREATE OR REPLACE conserva firma y grants.
    EXECUTE replace(v_definicion, v_anterior, v_corregido);
END;
$cu02$;
COMMIT;
