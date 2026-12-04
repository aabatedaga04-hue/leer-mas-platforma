-- CU01: aplicar despues del alta y las politicas transversales.
-- No modifica el esquema base ni incorpora el CU02.
BEGIN;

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

COMMIT;
