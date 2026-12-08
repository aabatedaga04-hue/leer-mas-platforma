-- Fixture de contrato: definiciones existentes leidas de leer-mas-db el 2026-12-06.
-- Solo se carga en PostgreSQL local de pruebas; no despliega ni reemplaza CU16.
CREATE OR REPLACE FUNCTION public.fn_listar_solicitudes_rol(p_estado estado_solicitud_enum DEFAULT NULL::estado_solicitud_enum)
 RETURNS TABLE(id_solicitud integer, id_usuario uuid, tipo_rol tipo_usuario_enum, estado estado_solicitud_enum, fecha_solicitud timestamp without time zone, fecha_resolucion timestamp without time zone, email character varying, telefono character varying, nombre character varying, razon_social character varying, cuit character varying, direccion character varying, sitio_web character varying, documentos jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.fn_resolver_solicitud_rol(p_id_solicitud integer, p_aprobar boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;
