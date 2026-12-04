-- Solo lectura. Ejecutar despues de los tres scripts CU01.
DO $$
BEGIN
    IF to_regclass('public.documento_solicitud_rol') IS NULL
       OR to_regclass('public.cuit_institucional') IS NULL THEN
        RAISE EXCEPTION 'CU01 incompleto: faltan tablas';
    END IF;
    IF to_regprocedure('public.fn_finalizar_registro_institucional(uuid,jsonb)') IS NULL THEN
        RAISE EXCEPTION 'CU01 incompleto: falta la RPC institucional';
    END IF;
    IF has_table_privilege('authenticated','public.usuario','UPDATE')
       OR has_column_privilege('authenticated','public.usuario','estado','UPDATE')
       OR has_column_privilege('authenticated','public.usuario','tipo_usuario','UPDATE')
       OR has_table_privilege('authenticated','public.lector_escritor','UPDATE')
       OR has_table_privilege('authenticated','public.biblioteca','UPDATE')
       OR has_table_privilege('authenticated','public.editorial','UPDATE') THEN
        RAISE EXCEPTION 'CU01 inseguro: el cliente conserva escrituras administrativas';
    END IF;
    IF has_function_privilege('anon','public.fn_finalizar_registro_institucional(uuid,jsonb)','EXECUTE')
       OR has_function_privilege('authenticated','public.fn_finalizar_registro_institucional(uuid,jsonb)','EXECUTE')
       OR NOT has_function_privilege('service_role','public.fn_finalizar_registro_institucional(uuid,jsonb)','EXECUTE') THEN
        RAISE EXCEPTION 'CU01 inseguro: permisos incorrectos en RPC institucional';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.buckets
        WHERE id='documentacion-institucional' AND public=false
          AND file_size_limit=10485760 AND allowed_mime_types=ARRAY['application/pdf']) THEN
        RAISE EXCEPTION 'CU01 incompleto: bucket ausente, publico o mal configurado';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger
        WHERE tgname='trg_cu01_validar_alta_libro' AND NOT tgisinternal AND tgenabled='O') THEN
        RAISE EXCEPTION 'CU01 incompleto: falta bloqueo de catalogacion para pendientes';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_class WHERE oid IN
        ('public.documento_solicitud_rol'::regclass,'public.cuit_institucional'::regclass)
        AND NOT relrowsecurity) THEN
        RAISE EXCEPTION 'CU01 inseguro: falta habilitar RLS';
    END IF;
END;
$$;
SELECT 'CU01: comprobaciones estructurales y permisos correctos' AS resultado;
-- No comprueba correo, URLs, SMTP, secretos ni despliegue de Edge Functions.
