-- ============================================================
-- Módulo Bibliotecas — CU08, CU09, CU10, CU11 y CU16
-- Ejecutar en el SQL Editor DESPUÉS de cu01_autenticacion_registro.sql
-- y cu01_politicas_transversales.sql (usa fn_es_administrador y
-- fn_usuario_activo, que se definen ahí).
-- ============================================================
--
-- Se puede correr más de una vez: cada parte reemplaza su versión anterior.
--
-- Lo que agrega:
--   ejemplar.estado           CU08: suma "deteriorado" y "baja" (baja lógica:
--                             un ejemplar con préstamos no se puede borrar)
--   sancion                   CU09: suspensión por devolver tarde
--   fn_registrar_prestamo     CU09: alta del préstamo + ejemplar "prestado";
--                             rechaza lectores sancionados o con vencidos
--   fn_registrar_devolucion   CU09: cierre del préstamo + ejemplar "disponible"
--                             + sanción si hubo mora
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
-- CU08 — Estados del ejemplar
-- ------------------------------------------------------------
-- "deteriorado" lo pide el CU08 (1.a.2). "baja" es la eliminación del 1.b:
-- lógica y no física, porque prestamo referencia al ejemplar y el historial
-- del lector tiene que seguir mostrándolo.
ALTER TABLE public.ejemplar DROP CONSTRAINT IF EXISTS ejemplar_estado_check;
ALTER TABLE public.ejemplar ADD CONSTRAINT ejemplar_estado_check
    CHECK (estado IN ('disponible', 'prestado', 'en_reparacion', 'deteriorado', 'baja'));

-- Un ejemplar dado de baja deja de verse en el catálogo público (ficha de
-- obra, CU04), pero lo siguen viendo la biblioteca dueña y los lectores que
-- lo tuvieron prestado. La consulta a prestamo va por una función
-- SECURITY DEFINER: la policy de prestamo ya consulta ejemplar, y hacerlo
-- directo desde acá entraría en recursión.
CREATE OR REPLACE FUNCTION public.fn_lector_tuvo_ejemplar(p_id_ejemplar INTEGER)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.prestamo
        WHERE id_ejemplar = p_id_ejemplar AND id_lector = auth.uid()
    );
$$;

REVOKE ALL ON FUNCTION public.fn_lector_tuvo_ejemplar(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_lector_tuvo_ejemplar(INTEGER) TO anon, authenticated;

DROP POLICY IF EXISTS "ejemplar_select_publico" ON public.ejemplar;
CREATE POLICY "ejemplar_select_publico" ON public.ejemplar
    FOR SELECT USING (
        estado <> 'baja'
        OR auth.uid() = id_biblioteca
        OR public.fn_lector_tuvo_ejemplar(id_ejemplar)
    );

-- ------------------------------------------------------------
-- CU09 — Sanciones por devolución tardía
-- ------------------------------------------------------------
-- Regla: 1 día de suspensión por cada día de mora (DIAS_POR_DIA_MORA en
-- fn_registrar_devolucion). Mientras fecha_fin no pase, el lector no puede
-- recibir préstamos nuevos en ninguna biblioteca.
CREATE TABLE IF NOT EXISTS public.sancion (
    id_sancion     SERIAL PRIMARY KEY,
    id_lector      UUID NOT NULL REFERENCES public.lector_escritor(id_usuario),
    id_prestamo    INTEGER NOT NULL UNIQUE REFERENCES public.prestamo(id_prestamo),
    dias_mora      INTEGER NOT NULL CHECK (dias_mora > 0),
    fecha_inicio   DATE NOT NULL DEFAULT CURRENT_DATE,
    fecha_fin      DATE NOT NULL,
    fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sancion_lector ON public.sancion (id_lector, fecha_fin);

ALTER TABLE public.sancion ENABLE ROW LEVEL SECURITY;

-- Solo lectura: las sanciones las crea fn_registrar_devolucion.
DROP POLICY IF EXISTS "sancion_select_lector_o_biblioteca" ON public.sancion;
CREATE POLICY "sancion_select_lector_o_biblioteca" ON public.sancion
    FOR SELECT USING (
        auth.uid() = id_lector
        OR auth.uid() = (
            SELECT e.id_biblioteca
            FROM public.prestamo p
            JOIN public.ejemplar e ON e.id_ejemplar = p.id_ejemplar
            WHERE p.id_prestamo = sancion.id_prestamo
        )
    );

GRANT SELECT ON public.sancion TO authenticated;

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
    v_fin_sancion DATE;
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
        RAISE EXCEPTION 'El ejemplar % no está disponible (estado actual: %). Ingresá otro código.',
            v_ejemplar.codigo_interno, replace(v_ejemplar.estado, '_', ' ')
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

    -- CU09 2.a: lector inhabilitado por sanción vigente o préstamos vencidos.
    SELECT max(fecha_fin) INTO v_fin_sancion
    FROM public.sancion
    WHERE id_lector = p_id_lector AND fecha_fin >= CURRENT_DATE;

    IF v_fin_sancion IS NOT NULL THEN
        RAISE EXCEPTION 'El lector está inhabilitado para nuevos préstamos: tiene una sanción vigente hasta el %.',
            to_char(v_fin_sancion, 'DD/MM/YYYY')
            USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.prestamo
        WHERE id_lector = p_id_lector
          AND estado <> 'devuelto'
          AND fecha_devolucion_estimada < CURRENT_DATE
    ) THEN
        RAISE EXCEPTION 'El lector está inhabilitado para nuevos préstamos: tiene préstamos vencidos sin devolver.'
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

    -- El ejemplar es de una edición (database/obra_ediciones.sql).
    SELECT o.titulo INTO v_titulo
    FROM public.edicion ed
    JOIN public.obra o ON o.id_obra = ed.id_obra
    WHERE ed.id_edicion = v_ejemplar.id_edicion;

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
-- CU09 — Registrar devolución (y sanción si hubo mora)
-- ------------------------------------------------------------
-- Devuelve los días de mora y hasta cuándo queda sancionado el lector
-- (null si devolvió a tiempo), para informarlo en pantalla (CU09 1.a.3.a).
DROP FUNCTION IF EXISTS public.fn_registrar_devolucion(INTEGER);

CREATE OR REPLACE FUNCTION public.fn_registrar_devolucion(p_id_prestamo INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    DIAS_POR_DIA_MORA CONSTANT INTEGER := 1;
    v_prestamo   public.prestamo%ROWTYPE;
    v_dias_mora  INTEGER;
    v_fin        DATE;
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

    v_dias_mora := CURRENT_DATE - v_prestamo.fecha_devolucion_estimada;

    IF v_dias_mora > 0 THEN
        v_fin := CURRENT_DATE + v_dias_mora * DIAS_POR_DIA_MORA;

        INSERT INTO public.sancion (id_lector, id_prestamo, dias_mora, fecha_fin)
        VALUES (v_prestamo.id_lector, p_id_prestamo, v_dias_mora, v_fin);

        INSERT INTO public.notificacion (id_usuario_destino, tipo, contenido, referencia_id)
        VALUES (
            v_prestamo.id_lector,
            'prestamo',
            format('Devolviste un préstamo con %s días de atraso. No podés pedir préstamos hasta el %s.',
                   v_dias_mora, to_char(v_fin, 'DD/MM/YYYY')),
            p_id_prestamo
        );
    END IF;

    RETURN jsonb_build_object(
        'dias_mora', GREATEST(v_dias_mora, 0),
        'sancion_hasta', v_fin
    );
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
