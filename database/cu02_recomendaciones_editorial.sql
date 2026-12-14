-- CU02: seleccion ordenada de obras existentes, sin modificar el catalogo.
BEGIN;
REVOKE INSERT,UPDATE,DELETE ON public.editorial_obra_recomendada FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.fn_cu02_listar_recomendaciones()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
    IF NOT public.fn_usuario_activo() OR NOT EXISTS(SELECT 1 FROM public.usuario WHERE id_usuario=auth.uid() AND tipo_usuario='editorial') THEN
        RAISE EXCEPTION 'Solo una editorial activa puede gestionar recomendaciones' USING ERRCODE='42501';
    END IF;
    RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id_obra,
        'titulo',CASE WHEN o.estado='publicada' THEN o.titulo ELSE 'Obra no disponible' END,
        'genero',CASE WHEN o.estado='publicada' THEN o.genero ELSE NULL END,
        'disponible',o.estado='publicada') ORDER BY r.orden,r.id_obra)
        FROM public.editorial_obra_recomendada r JOIN public.obra o USING(id_obra) WHERE r.id_editorial=auth.uid()),'[]');
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_cu02_buscar_recomendables(p_consulta TEXT DEFAULT '',p_desde INTEGER DEFAULT 0)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
    IF NOT public.fn_usuario_activo() OR NOT EXISTS(SELECT 1 FROM public.usuario WHERE id_usuario=auth.uid() AND tipo_usuario='editorial') THEN
        RAISE EXCEPTION 'Solo una editorial activa puede seleccionar recomendaciones' USING ERRCODE='42501';
    END IF;
    IF length(coalesce(p_consulta,''))>100 OR p_desde IS NULL OR p_desde<0 OR p_desde>10000 THEN RAISE EXCEPTION 'La búsqueda no es válida'; END IF;
    RETURN (WITH candidatas AS MATERIALIZED (
        SELECT id_obra AS id,titulo,genero,true AS disponible FROM public.obra
        WHERE estado='publicada' AND strpos(translate(lower(titulo),'áéíóúüñ','aeiouun'),translate(lower(trim(coalesce(p_consulta,''))),'áéíóúüñ','aeiouun'))>0
        ORDER BY lower(titulo),id_obra LIMIT 21 OFFSET p_desde
    ) SELECT jsonb_build_object('obras',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT * FROM candidatas LIMIT 20) x),'[]'),
        'hay_mas',(SELECT count(*)>20 FROM candidatas)));
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_cu02_guardar_recomendaciones(p_obras INTEGER[])
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_estado public.estado_usuario_enum; v_tipo public.tipo_usuario_enum;
BEGIN
    SELECT estado,tipo_usuario INTO v_estado,v_tipo FROM public.usuario WHERE id_usuario=auth.uid() FOR UPDATE;
    IF NOT FOUND OR v_estado<>'activo' OR v_tipo<>'editorial' THEN RAISE EXCEPTION 'Solo una editorial activa puede gestionar recomendaciones' USING ERRCODE='42501'; END IF;
    IF p_obras IS NULL OR (cardinality(p_obras)>0 AND array_ndims(p_obras)<>1)
       OR EXISTS(SELECT 1 FROM unnest(p_obras) id WHERE id IS NULL OR id<1)
       OR (SELECT count(*)<>count(DISTINCT id) FROM unnest(p_obras) id) THEN RAISE EXCEPTION 'La selección contiene obras inválidas o repetidas'; END IF;
    IF (SELECT count(*) FROM public.obra WHERE id_obra=ANY(p_obras) AND estado='publicada')<>cardinality(p_obras) THEN
        RAISE EXCEPTION 'Una obra ya no está disponible. Quitala de las recomendaciones antes de guardar';
    END IF;
    DELETE FROM public.editorial_obra_recomendada WHERE id_editorial=auth.uid();
    INSERT INTO public.editorial_obra_recomendada(id_editorial,id_obra,orden)
    SELECT auth.uid(),id,orden::integer FROM unnest(p_obras) WITH ORDINALITY AS seleccion(id,orden);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_cu02_listar_recomendaciones(),public.fn_cu02_buscar_recomendables(TEXT,INTEGER),public.fn_cu02_guardar_recomendaciones(INTEGER[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cu02_listar_recomendaciones(),public.fn_cu02_buscar_recomendables(TEXT,INTEGER),public.fn_cu02_guardar_recomendaciones(INTEGER[]) TO authenticated;
COMMIT;
