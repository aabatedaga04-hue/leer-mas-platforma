-- CU01: actualizacion de la version previa auditada el 2026-12-04.
-- Conserva CU02 y las reglas de negocio de Contenido/Bibliotecas.
-- Ante una definicion distinta, aborta y requiere volver a comparar.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';
DO $$
BEGIN
    IF md5(pg_get_functiondef('public.fn_crear_perfil_desde_auth()'::regprocedure)) <> '146ea93aa8a1863d54d3155f08086eb5' THEN
        RAISE EXCEPTION 'La version instalada cambio desde la auditoria; no aplicar sin revisar';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_crear_perfil_desde_auth()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tipo TEXT := COALESCE(NEW.raw_user_meta_data->>'tipo_usuario', 'lector_escritor');
    v_cuit TEXT;
    v_estado public.estado_usuario_enum := 'pendiente';
BEGIN
    IF v_tipo NOT IN ('lector_escritor', 'biblioteca', 'editorial') THEN
        RAISE EXCEPTION 'Tipo de usuario no permitido';
    END IF;

    IF COALESCE(NEW.raw_user_meta_data->>'politicas_aceptadas', 'false') <> 'true' THEN
        RAISE EXCEPTION 'Es obligatorio aceptar los terminos y la politica de privacidad';
    END IF;

    IF COALESCE(NEW.raw_user_meta_data->>'terminos_version', '') <> 'MVP-1'
       OR COALESCE(NEW.raw_user_meta_data->>'privacidad_version', '') <> 'MVP-1' THEN
        RAISE EXCEPTION 'La version de las politicas no es valida';
    END IF;
    IF length(trim(COALESCE(NEW.raw_user_meta_data->>'pais', ''))) NOT BETWEEN 1 AND 100
       OR length(trim(COALESCE(NEW.raw_user_meta_data->>'provincia', ''))) NOT BETWEEN 1 AND 120
       OR length(trim(COALESCE(NEW.raw_user_meta_data->>'localidad', ''))) NOT BETWEEN 1 AND 150
       OR COALESCE(NEW.raw_user_meta_data->>'telefono', '') !~ '^\+[0-9-]{1,8} [0-9 ()-]{6,20}$' THEN
        RAISE EXCEPTION 'Completa telefono y ubicacion validos';
    END IF;
    IF v_tipo = 'biblioteca' AND (
        length(trim(COALESCE(NEW.raw_user_meta_data->>'nombre_institucion', ''))) NOT BETWEEN 1 AND 150
        OR length(trim(COALESCE(NEW.raw_user_meta_data->>'direccion', ''))) NOT BETWEEN 1 AND 255
    ) THEN
        RAISE EXCEPTION 'Completa el nombre y la direccion de la biblioteca';
    END IF;
    IF v_tipo = 'editorial' AND (
        length(trim(COALESCE(NEW.raw_user_meta_data->>'nombre_fantasia', ''))) NOT BETWEEN 1 AND 150
        OR length(trim(COALESCE(NEW.raw_user_meta_data->>'razon_social', ''))) NOT BETWEEN 1 AND 150
    ) THEN
        RAISE EXCEPTION 'Completa nombre de fantasia y razon social de la editorial';
    END IF;

    IF v_tipo = 'lector_escritor' AND (
        length(trim(COALESCE(NEW.raw_user_meta_data->>'nombre', ''))) NOT BETWEEN 1 AND 100
        OR length(trim(COALESCE(NEW.raw_user_meta_data->>'apellido', ''))) NOT BETWEEN 1 AND 100
    ) THEN
        RAISE EXCEPTION 'El nombre y el apellido son obligatorios para la cuenta personal';
    END IF;

    INSERT INTO public.usuario (
        id_usuario,
        email,
        telefono,
        estado,
        tipo_usuario,
        nombre,
        apellido,
        pais,
        provincia,
        localidad,
        terminos_version,
        privacidad_version,
        aceptacion_politicas_en
    ) VALUES (
        NEW.id,
        NEW.email,
        NULLIF(trim(NEW.raw_user_meta_data->>'telefono'), ''),
        v_estado,
        v_tipo::public.tipo_usuario_enum,
        CASE WHEN v_tipo = 'lector_escritor' THEN NULLIF(trim(NEW.raw_user_meta_data->>'nombre'), '') ELSE NULL END,
        CASE WHEN v_tipo = 'lector_escritor' THEN NULLIF(trim(NEW.raw_user_meta_data->>'apellido'), '') ELSE NULL END,
        NULLIF(trim(NEW.raw_user_meta_data->>'pais'), ''),
        NULLIF(trim(NEW.raw_user_meta_data->>'provincia'), ''),
        NULLIF(trim(NEW.raw_user_meta_data->>'localidad'), ''),
        NULLIF(NEW.raw_user_meta_data->>'terminos_version', ''),
        NULLIF(NEW.raw_user_meta_data->>'privacidad_version', ''),
        now()
    );

    IF v_tipo = 'lector_escritor' THEN
        IF length(trim(COALESCE(NEW.raw_user_meta_data->>'apodo', ''))) NOT BETWEEN 3 AND 50 THEN
            RAISE EXCEPTION 'El alias debe tener entre 3 y 50 caracteres';
        END IF;
        INSERT INTO public.lector_escritor (id_usuario, apodo)
        VALUES (NEW.id, trim(NEW.raw_user_meta_data->>'apodo'));
    ELSE
        v_cuit := regexp_replace(COALESCE(NEW.raw_user_meta_data->>'cuit', ''), '[^0-9]', '', 'g');
        IF v_cuit !~ '^[0-9]{11}$' THEN
            RAISE EXCEPTION 'El CUIT debe contener 11 digitos';
        END IF;

        INSERT INTO public.cuit_institucional (cuit_normalizado, id_usuario, tipo_usuario)
        VALUES (v_cuit, NEW.id, v_tipo::public.tipo_usuario_enum);

        IF v_tipo = 'biblioteca' THEN
            INSERT INTO public.biblioteca (id_usuario, cuit, nombre, direccion)
            VALUES (
                NEW.id,
                v_cuit,
                COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'nombre_institucion'), ''), 'Biblioteca'),
                NULLIF(trim(NEW.raw_user_meta_data->>'direccion'), '')
            );
        ELSE
            INSERT INTO public.editorial (id_usuario, nombre_fantasia, razon_social, cuit, sitio_web)
            VALUES (
                NEW.id,
                COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'nombre_fantasia'), ''), 'Editorial'),
                COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'razon_social'), ''), 'Editorial'),
                v_cuit,
                NULLIF(trim(NEW.raw_user_meta_data->>'sitio_web'), '')
            );
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_crear_perfil_desde_auth(), public.fn_activar_correo_verificado()
    FROM PUBLIC, anon, authenticated;

-- Restrictivas: se suman con AND a las reglas de CU07, sin reemplazar
-- sus comprobaciones de autoria, moderacion o visibilidad de la obra.
DROP POLICY IF EXISTS "cu01_resena_insert_activo" ON public.resena;
CREATE POLICY "cu01_resena_insert_activo" ON public.resena AS RESTRICTIVE
    FOR INSERT TO authenticated WITH CHECK (public.fn_usuario_activo());
DROP POLICY IF EXISTS "cu01_resena_update_activo" ON public.resena;
CREATE POLICY "cu01_resena_update_activo" ON public.resena AS RESTRICTIVE
    FOR UPDATE TO authenticated USING (public.fn_usuario_activo())
    WITH CHECK (public.fn_usuario_activo());
DROP POLICY IF EXISTS "cu01_resena_delete_activo" ON public.resena;
CREATE POLICY "cu01_resena_delete_activo" ON public.resena AS RESTRICTIVE
    FOR DELETE TO authenticated USING (public.fn_usuario_activo());

-- fn_catalogar_libro es SECURITY DEFINER: un cambio de policy no basta.
-- Este trigger valida la cuenta incluso cuando la escritura viene de esa
-- RPC, conservando todas las firmas y el codigo de Contenido.
CREATE OR REPLACE FUNCTION public.fn_cu01_validar_alta_libro()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.fn_usuario_activo(auth.uid()) THEN
        RAISE EXCEPTION 'La cuenta no esta habilitada para catalogar libros'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_cu01_validar_alta_libro() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_cu01_validar_alta_libro ON public.libro;
CREATE TRIGGER trg_cu01_validar_alta_libro BEFORE INSERT ON public.libro
    FOR EACH ROW EXECUTE FUNCTION public.fn_cu01_validar_alta_libro();


-- CU01: aplicar despues del alta y las politicas transversales.
-- No modifica el esquema base ni incorpora el CU02.

-- Solo Auth y las operaciones de servidor crean perfiles y subtipos.
-- El cliente no puede cambiar rol, estado, CUIT, razon social ni puntos.
REVOKE INSERT, DELETE ON public.usuario FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.lector_escritor, public.biblioteca,
    public.editorial FROM PUBLIC, anon, authenticated;
REVOKE UPDATE ON public.usuario FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (nombre, apellido, telefono, pais, provincia, localidad)
    ON public.usuario FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.usuario, public.lector_escritor, public.biblioteca,
    public.editorial, public.solicitud_rol,
    public.documento_solicitud_rol TO authenticated;
GRANT SELECT ON public.lector_escritor, public.biblioteca TO anon;

-- Dos PDF dentro del registro: la Edge Function es la unica via de carga.
-- Se conserva exclusivamente la lectura propia o administrativa con RLS.
DROP POLICY IF EXISTS "documentacion_insert_propia" ON storage.objects;
DROP POLICY IF EXISTS "documentacion_delete_propia_sin_enviar" ON storage.objects;
REVOKE ALL ON FUNCTION public.fn_completar_solicitud_institucional(JSONB)
    FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.documento_solicitud_rol,
    public.cuit_institucional FROM PUBLIC, anon, authenticated;
REVOKE INSERT, DELETE ON public.solicitud_rol FROM PUBLIC, anon, authenticated;
REVOKE UPDATE ON public.solicitud_rol FROM PUBLIC, anon, authenticated;
GRANT UPDATE (estado, fecha_resolucion, id_admin_resuelve)
    ON public.solicitud_rol TO authenticated;

-- Reserva tambien CUIT preexistentes; inconsistencias hacen fallar la
-- transaccion, en lugar de habilitar nuevas instituciones duplicadas.
INSERT INTO public.cuit_institucional (cuit_normalizado, id_usuario, tipo_usuario)
SELECT regexp_replace(cuit, '[^0-9]', '', 'g'), id_usuario, 'biblioteca'
FROM public.biblioteca WHERE cuit IS NOT NULL
ON CONFLICT (id_usuario) DO NOTHING;
INSERT INTO public.cuit_institucional (cuit_normalizado, id_usuario, tipo_usuario)
SELECT regexp_replace(cuit, '[^0-9]', '', 'g'), id_usuario, 'editorial'
FROM public.editorial
ON CONFLICT (id_usuario) DO NOTHING;

-- El CU16 resuelve solicitudes; no puede aprobar registros incompletos.
-- Solicitud y sus dos documentos se guardan en una sola transaccion RPC.
CREATE OR REPLACE FUNCTION public.fn_finalizar_registro_institucional(
    p_usuario UUID, p_documentos JSONB
)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tipo public.tipo_usuario_enum;
    v_solicitud INTEGER;
    v_documento JSONB;
    v_ruta TEXT;
BEGIN
    SELECT tipo_usuario INTO v_tipo FROM public.usuario
    WHERE id_usuario = p_usuario AND estado = 'pendiente' FOR UPDATE;
    IF NOT FOUND OR v_tipo NOT IN ('biblioteca', 'editorial') THEN
        RAISE EXCEPTION 'La cuenta no corresponde a una institucion pendiente';
    END IF;
    IF p_documentos IS NULL OR jsonb_typeof(p_documentos) <> 'array'
       OR jsonb_array_length(p_documentos) <> 2 THEN
        RAISE EXCEPTION 'Debes adjuntar exactamente dos documentos';
    END IF;
    IF EXISTS (SELECT 1 FROM public.solicitud_rol WHERE id_usuario = p_usuario) THEN
        RAISE EXCEPTION 'La institucion ya tiene una solicitud';
    END IF;
    INSERT INTO public.solicitud_rol(id_usuario, tipo_rol)
    VALUES (p_usuario, v_tipo) RETURNING id_solicitud INTO v_solicitud;
    FOR v_documento IN SELECT value FROM jsonb_array_elements(p_documentos) LOOP
        v_ruta := v_documento->>'ruta_storage';
        IF v_ruta IS NULL OR split_part(v_ruta, '/', 1) <> p_usuario::text
           OR COALESCE(v_documento->>'mime_type', '') <> 'application/pdf'
           OR COALESCE((v_documento->>'tamano_bytes')::bigint, 0) NOT BETWEEN 1 AND 10485760
           OR NOT EXISTS (SELECT 1 FROM storage.objects
                          WHERE bucket_id = 'documentacion-institucional' AND name = v_ruta) THEN
            RAISE EXCEPTION 'Uno de los documentos no es valido o no fue cargado';
        END IF;
        INSERT INTO public.documento_solicitud_rol
            (id_solicitud,id_usuario,ruta_storage,nombre_original,mime_type,tamano_bytes)
        VALUES (v_solicitud,p_usuario,v_ruta,
                left(COALESCE(v_documento->>'nombre_original','documento.pdf'),255),
                'application/pdf',(v_documento->>'tamano_bytes')::bigint);
    END LOOP;
    RETURN v_solicitud;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_finalizar_registro_institucional(UUID, JSONB)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_finalizar_registro_institucional(UUID, JSONB)
    TO service_role;

-- El CU16 resuelve solicitudes; no puede aprobar registros incompletos.
CREATE OR REPLACE FUNCTION public.fn_validar_resolucion_institucional()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.estado IS DISTINCT FROM OLD.estado THEN
        IF OLD.estado <> 'pendiente' OR NEW.estado NOT IN ('aprobada', 'rechazada') THEN
            RAISE EXCEPTION 'La solicitud ya fue resuelta';
        END IF;
        IF NEW.estado = 'aprobada' AND (
            NOT EXISTS (SELECT 1 FROM auth.users
                        WHERE id = NEW.id_usuario AND email_confirmed_at IS NOT NULL)
            OR (SELECT count(*) FROM public.documento_solicitud_rol
                WHERE id_solicitud = NEW.id_solicitud AND id_usuario = NEW.id_usuario) <> 2
        ) THEN
            RAISE EXCEPTION 'La aprobacion requiere correo verificado y dos documentos';
        END IF;
        NEW.fecha_resolucion := now();
        NEW.id_admin_resuelve := auth.uid();
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_validar_resolucion_institucional()
    FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_validar_resolucion_institucional ON public.solicitud_rol;
CREATE TRIGGER trg_validar_resolucion_institucional
    BEFORE UPDATE ON public.solicitud_rol
    FOR EACH ROW EXECUTE FUNCTION public.fn_validar_resolucion_institucional();

-- Funciones internas de trigger no son RPC publicas.
REVOKE ALL ON FUNCTION public.fn_notificar_nueva_solicitud(),
    public.fn_notificar_resolucion_solicitud() FROM PUBLIC, anon, authenticated;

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

COMMIT;
