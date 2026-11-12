-- ============================================================
-- Módulo Bibliotecas — CU08, CU09, CU10, CU11 y CU16
-- Ejecutar en el SQL Editor DESPUÉS de cu01_autenticacion_registro.sql
-- y cu01_politicas_transversales.sql (usa fn_es_administrador y
-- fn_usuario_activo, que se definen ahí).
-- ============================================================
--
-- Lo que agrega:
--   fn_registrar_prestamo     CU09: alta del préstamo + ejemplar "prestado"
--   fn_registrar_devolucion   CU09: cierre del préstamo + ejemplar "disponible"
--   fn_listar_solicitudes_rol CU16: bandeja del administrador con los datos
--                             de la institución (editorial y usuario no son
--                             legibles por el admin vía RLS)
--   fn_resolver_solicitud_rol CU16: aprobar o rechazar; la activación de la
--                             cuenta la hace trg_notificar_resolucion_solicitud
--
-- Préstamo y devolución van por función y no por insert/update directos
-- porque tocan dos tablas (prestamo y ejemplar) que tienen que cambiar juntas:
-- si el segundo update fallara, quedaría un ejemplar "disponible" con un
-- préstamo activo encima.
--
-- El estado "atrasado" no se guarda con un job: se deduce al leer
-- (activo + fecha_devolucion_estimada < hoy). Así nunca queda desactualizado.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- CU09 — Registrar préstamo
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_registrar_prestamo(
    p_id_ejemplar               INTEGER,
    p_id_lector                 UUID,
    p_fecha_devolucion_estimada DATE
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ejemplar    public.ejemplar%ROWTYPE;
    v_id_prestamo INTEGER;
    v_titulo      TEXT;
BEGIN
    IF NOT public.fn_usuario_activo() OR NOT EXISTS (
        SELECT 1 FROM public.usuario
        WHERE id_usuario = auth.uid() AND tipo_usuario = 'biblioteca'
    ) THEN
        RAISE EXCEPTION 'Solo una biblioteca activa puede registrar préstamos.'
            USING ERRCODE = '42501';
    END IF;

    -- FOR UPDATE: dos préstamos simultáneos del mismo ejemplar no pueden pasar los dos.
    SELECT * INTO v_ejemplar
    FROM public.ejemplar
    WHERE id_ejemplar = p_id_ejemplar
    FOR UPDATE;

    IF NOT FOUND OR v_ejemplar.id_biblioteca <> auth.uid() THEN
        RAISE EXCEPTION 'El ejemplar no existe o no pertenece a tu biblioteca.'
            USING ERRCODE = '42501';
    END IF;

    IF v_ejemplar.estado <> 'disponible' THEN
        RAISE EXCEPTION 'El ejemplar no está disponible (estado actual: %).', v_ejemplar.estado
            USING ERRCODE = 'P0001';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.lector_escritor le
        JOIN public.usuario u ON u.id_usuario = le.id_usuario
        WHERE le.id_usuario = p_id_lector AND u.estado = 'activo'
    ) THEN
        RAISE EXCEPTION 'El lector no existe o su cuenta no está activa.'
            USING ERRCODE = 'P0001';
    END IF;

    IF p_fecha_devolucion_estimada IS NULL OR p_fecha_devolucion_estimada < CURRENT_DATE THEN
        RAISE EXCEPTION 'La fecha de devolución no puede ser anterior a hoy.'
            USING ERRCODE = '22007';
    END IF;

    INSERT INTO public.prestamo (id_ejemplar, id_lector, fecha_devolucion_estimada)
    VALUES (p_id_ejemplar, p_id_lector, p_fecha_devolucion_estimada)
    RETURNING id_prestamo INTO v_id_prestamo;

    UPDATE public.ejemplar SET estado = 'prestado' WHERE id_ejemplar = p_id_ejemplar;

    SELECT o.titulo INTO v_titulo
    FROM public.obra o
    WHERE o.id_obra = v_ejemplar.id_libro;

    INSERT INTO public.notificacion (id_usuario_destino, tipo, contenido, referencia_id)
    VALUES (
        p_id_lector,
        'prestamo',
        format('Se registró el préstamo de "%s". Devolvelo antes del %s.',
               COALESCE(v_titulo, 'un libro'),
               to_char(p_fecha_devolucion_estimada, 'DD/MM/YYYY')),
        v_id_prestamo
    );

    RETURN v_id_prestamo;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_registrar_prestamo(INTEGER, UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_registrar_prestamo(INTEGER, UUID, DATE) TO authenticated;

-- ------------------------------------------------------------
-- CU09 — Registrar devolución
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_registrar_devolucion(p_id_prestamo INTEGER)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_prestamo public.prestamo%ROWTYPE;
BEGIN
    IF NOT public.fn_usuario_activo() THEN
        RAISE EXCEPTION 'Tu cuenta no está activa.' USING ERRCODE = '42501';
    END IF;

    SELECT p.* INTO v_prestamo
    FROM public.prestamo p
    JOIN public.ejemplar e ON e.id_ejemplar = p.id_ejemplar
    WHERE p.id_prestamo = p_id_prestamo
      AND e.id_biblioteca = auth.uid()
    FOR UPDATE OF p;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El préstamo no existe o no pertenece a tu biblioteca.'
            USING ERRCODE = '42501';
    END IF;

    IF v_prestamo.estado = 'devuelto' THEN
        RAISE EXCEPTION 'Ese préstamo ya fue devuelto.' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.prestamo
    SET estado = 'devuelto',
        fecha_devolucion_real = CURRENT_DATE
    WHERE id_prestamo = p_id_prestamo;

    UPDATE public.ejemplar
    SET estado = 'disponible'
    WHERE id_ejemplar = v_prestamo.id_ejemplar;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_registrar_devolucion(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_registrar_devolucion(INTEGER) TO authenticated;

-- ------------------------------------------------------------
-- CU16 — Bandeja de solicitudes de rol
-- ------------------------------------------------------------
-- Junta en una fila lo que el admin necesita para decidir: datos de la
-- institución, CUIT, correo y los documentos adjuntos.
CREATE OR REPLACE FUNCTION public.fn_listar_solicitudes_rol(p_estado public.estado_solicitud_enum DEFAULT NULL)
RETURNS TABLE (
    id_solicitud     INTEGER,
    id_usuario       UUID,
    tipo_rol         public.tipo_usuario_enum,
    estado           public.estado_solicitud_enum,
    fecha_solicitud  TIMESTAMP,
    fecha_resolucion TIMESTAMP,
    email            VARCHAR,
    telefono         VARCHAR,
    nombre           VARCHAR,
    razon_social     VARCHAR,
    cuit             VARCHAR,
    direccion        VARCHAR,
    sitio_web        VARCHAR,
    documentos       JSONB
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.fn_es_administrador() THEN
        RAISE EXCEPTION 'Solo un administrador puede ver las solicitudes.'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        s.id_solicitud,
        s.id_usuario,
        s.tipo_rol,
        s.estado,
        s.fecha_solicitud,
        s.fecha_resolucion,
        u.email,
        u.telefono,
        COALESCE(b.nombre, ed.nombre_fantasia)::VARCHAR,
        ed.razon_social,
        COALESCE(b.cuit, ed.cuit)::VARCHAR,
        b.direccion,
        ed.sitio_web,
        COALESCE(
            (SELECT jsonb_agg(jsonb_build_object(
                        'ruta', d.ruta_storage,
                        'nombre', d.nombre_original,
                        'tamano_bytes', d.tamano_bytes)
                    ORDER BY d.fecha_carga)
             FROM public.documento_solicitud_rol d
             WHERE d.id_solicitud = s.id_solicitud),
            '[]'::JSONB
        )
    FROM public.solicitud_rol s
    JOIN public.usuario u       ON u.id_usuario = s.id_usuario
    LEFT JOIN public.biblioteca b ON b.id_usuario = s.id_usuario
    LEFT JOIN public.editorial ed ON ed.id_usuario = s.id_usuario
    WHERE p_estado IS NULL OR s.estado = p_estado
    ORDER BY (s.estado = 'pendiente') DESC, s.fecha_solicitud;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_listar_solicitudes_rol(public.estado_solicitud_enum) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_listar_solicitudes_rol(public.estado_solicitud_enum) TO authenticated;

-- ------------------------------------------------------------
-- CU16 — Resolver solicitud
-- ------------------------------------------------------------
-- Al pasar a 'aprobada', trg_notificar_resolucion_solicitud (schema) activa
-- la cuenta y avisa a la institución; al pasar a 'rechazada' solo avisa.
CREATE OR REPLACE FUNCTION public.fn_resolver_solicitud_rol(
    p_id_solicitud INTEGER,
    p_aprobar      BOOLEAN
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.fn_es_administrador() THEN
        RAISE EXCEPTION 'Solo un administrador puede resolver solicitudes.'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.solicitud_rol
    SET estado = CASE WHEN p_aprobar THEN 'aprobada' ELSE 'rechazada' END::public.estado_solicitud_enum,
        fecha_resolucion = CURRENT_TIMESTAMP,
        id_admin_resuelve = auth.uid()
    WHERE id_solicitud = p_id_solicitud
      AND estado = 'pendiente';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La solicitud no existe o ya fue resuelta.' USING ERRCODE = 'P0001';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_resolver_solicitud_rol(INTEGER, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_resolver_solicitud_rol(INTEGER, BOOLEAN) TO authenticated;

COMMIT;
