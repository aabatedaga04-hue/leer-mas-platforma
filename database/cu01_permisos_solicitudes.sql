-- CU01/CU16: ajuste acotado a dos RPC administrativas existentes.
-- Revisar con el responsable de CU16 antes de aplicar mediante SQL Editor.
-- No cambia funciones, datos ni reglas de aprobacion. Si no existe CU16, omite
-- sus RPC; cuando se incorporen debe revisarse este contrato de permisos.
BEGIN;

DO $permisos$
DECLARE
    v_revision RECORD;
    v_funcion REGPROCEDURE;
BEGIN
    FOR v_revision IN
        SELECT * FROM (VALUES
            ('public.fn_listar_solicitudes_rol(public.estado_solicitud_enum)', '5c8504352383724ee0ef55236a6366f5'),
            ('public.fn_resolver_solicitud_rol(integer,boolean)', '0f14b42ac0b8b21278c3042d6e4e6f4c')
        ) AS revisiones(firma, huella)
    LOOP
        v_funcion := to_regprocedure(v_revision.firma);
        IF v_funcion IS NULL THEN
            CONTINUE;
        END IF;
        IF md5(pg_get_functiondef(v_funcion)) <> v_revision.huella
           OR NOT has_function_privilege('authenticated', v_funcion, 'EXECUTE') THEN
            RAISE EXCEPTION 'La RPC % cambio desde la auditoria; revisar con CU16 antes de aplicar permisos', v_revision.firma;
        END IF;
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', v_funcion);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', v_funcion);
    END LOOP;
END;
$permisos$;

COMMIT;
