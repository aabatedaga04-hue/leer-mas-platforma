-- CU13 incremental. Aplicar despues de cu13_foros.sql.
-- Un reporte aprobado sobre el mensaje inicial oculta tambien titulo y respuestas.
ALTER TABLE public.foro ADD COLUMN estado public.estado_moderacion_enum NOT NULL DEFAULT 'activa';

DROP POLICY IF EXISTS "foro_select_autenticado" ON public.foro;
CREATE POLICY "foro_select_autenticado" ON public.foro
  FOR SELECT TO authenticated USING (estado = 'activa' AND public.fn_usuario_activo());

DROP POLICY IF EXISTS "publicacion_foro_select_autenticado" ON public.publicacion_foro;
CREATE POLICY "publicacion_foro_select_autenticado" ON public.publicacion_foro
  FOR SELECT TO authenticated USING (
    estado = 'activa' AND public.fn_usuario_activo()
    AND EXISTS (SELECT 1 FROM public.foro AS f
      WHERE f.id_foro = publicacion_foro.id_foro AND f.estado = 'activa')
  );

CREATE OR REPLACE FUNCTION public.fn_cu13_responder(
  p_id_foro integer, p_contenido text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT public.fn_usuario_activo() THEN
    RAISE EXCEPTION 'Necesitás una cuenta activa para responder.' USING ERRCODE = '42501';
  END IF;
  p_contenido := btrim(coalesce(p_contenido, ''));
  IF char_length(p_contenido) NOT BETWEEN 10 AND 4000 THEN
    RAISE EXCEPTION 'El mensaje debe tener entre 10 y 4000 caracteres.' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.foro WHERE id_foro = p_id_foro AND estado = 'activa';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El hilo ya no está disponible.' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.publicacion_foro(id_foro, id_usuario, contenido)
    VALUES (p_id_foro, (SELECT auth.uid()), p_contenido)
    RETURNING id_publicacion INTO v_id;
  INSERT INTO public.notificacion(id_usuario_destino, tipo, contenido, referencia_id)
    SELECT s.id_usuario, 'foro', 'Hay una nueva respuesta en un hilo que seguís.', p_id_foro
    FROM public.seguimiento_foro AS s
    JOIN public.usuario AS u ON u.id_usuario = s.id_usuario AND u.estado = 'activo'
    WHERE s.id_foro = p_id_foro AND s.id_usuario <> (SELECT auth.uid());
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_cu13_resolver_reporte(
  p_id_reporte bigint, p_ocultar boolean
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_publicacion integer; v_foro integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT public.fn_es_administrador() THEN
    RAISE EXCEPTION 'Solo Administración puede revisar reportes.' USING ERRCODE = '42501';
  END IF;
  IF p_ocultar IS NULL THEN
    RAISE EXCEPTION 'Elegí una resolución para el reporte.' USING ERRCODE = '22023';
  END IF;
  SELECT id_publicacion INTO v_publicacion
    FROM public.reporte_publicacion_foro
    WHERE id_reporte = p_id_reporte AND estado = 'pendiente' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El reporte ya fue revisado o no existe.' USING ERRCODE = 'P0002';
  END IF;
  IF p_ocultar IS TRUE THEN
    SELECT id_foro INTO v_foro FROM public.publicacion_foro WHERE id_publicacion = v_publicacion;
    UPDATE public.publicacion_foro SET estado = 'oculta' WHERE id_publicacion = v_publicacion;
    IF v_publicacion = (SELECT min(id_publicacion) FROM public.publicacion_foro WHERE id_foro = v_foro) THEN
      UPDATE public.foro SET estado = 'oculta' WHERE id_foro = v_foro;
    END IF;
    UPDATE public.reporte_publicacion_foro SET estado = 'revisado'
      WHERE id_publicacion = v_publicacion AND estado = 'pendiente';
  ELSE
    UPDATE public.reporte_publicacion_foro SET estado = 'descartado' WHERE id_reporte = p_id_reporte;
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cu13_responder(integer,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_cu13_resolver_reporte(bigint,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_cu13_responder(integer,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cu13_resolver_reporte(bigint,boolean) TO authenticated;
