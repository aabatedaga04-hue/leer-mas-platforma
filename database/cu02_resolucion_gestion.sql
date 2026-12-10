-- Extension propia CU02: no reemplaza la bandeja ni las RPC de altas de CU16.
BEGIN;
CREATE OR REPLACE FUNCTION public.fn_cu02_listar_gestiones(p_estado public.estado_solicitud_enum DEFAULT 'pendiente',p_desde INTEGER DEFAULT 0)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
    IF NOT public.fn_es_administrador() THEN RAISE EXCEPTION 'Solo Administración puede consultar estas solicitudes' USING ERRCODE='42501'; END IF;
    IF p_desde IS NULL OR p_desde<0 OR p_desde>100000 THEN RAISE EXCEPTION 'La página solicitada no es válida'; END IF;
    RETURN (WITH pedidos AS MATERIALIZED (
        SELECT s.*,u.tipo_usuario,
            CASE WHEN u.tipo_usuario='biblioteca' THEN b.nombre ELSE e.nombre_fantasia END AS nombre_institucion,
            public.fn_cu02_obligaciones_internas(s.id_usuario) AS obligaciones
        FROM public.solicitud_gestion_cuenta s JOIN public.usuario u USING(id_usuario)
        LEFT JOIN public.biblioteca b USING(id_usuario) LEFT JOIN public.editorial e USING(id_usuario)
        WHERE p_estado IS NULL OR s.estado=p_estado
        ORDER BY s.fecha_solicitud DESC,s.id_solicitud DESC LIMIT 21 OFFSET p_desde
    ) SELECT jsonb_build_object('solicitudes',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.fecha_solicitud DESC,x.id_solicitud DESC)
        FROM (SELECT * FROM pedidos ORDER BY fecha_solicitud DESC,id_solicitud DESC LIMIT 20) x),'[]'),
        'hay_mas',(SELECT count(*)>20 FROM pedidos)));
END;
$$;
REVOKE ALL ON FUNCTION public.fn_cu02_listar_gestiones(public.estado_solicitud_enum,INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cu02_listar_gestiones(public.estado_solicitud_enum,INTEGER) TO authenticated;

-- Solo Edge: el administrador procede de Auth.getUser y se vuelve a comprobar aqui.
CREATE OR REPLACE FUNCTION public.fn_cu02_resolver_gestion(p_administrador UUID,p_id INTEGER,p_aprobar BOOLEAN,p_comentario TEXT DEFAULT '')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_usuario UUID; v_cuenta public.usuario%ROWTYPE; v_pedido public.solicitud_gestion_cuenta%ROWTYPE;
    v_actuales JSONB; v_nombre TEXT; v_cuit TEXT;
BEGIN
    IF p_administrador IS NULL OR NOT public.fn_es_administrador(p_administrador) THEN
        RAISE EXCEPTION 'Solo un administrador activo puede resolver esta solicitud' USING ERRCODE='42501';
    END IF;
    IF p_id IS NULL OR p_id<1 OR p_aprobar IS NULL OR length(coalesce(p_comentario,''))>1000 THEN RAISE EXCEPTION 'La resolución no es válida'; END IF;
    SELECT id_usuario INTO v_usuario FROM public.solicitud_gestion_cuenta WHERE id_solicitud=p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud no existe'; END IF;
    -- Mismo orden de bloqueos que creacion de solicitudes y baja personal.
    SELECT * INTO v_cuenta FROM public.usuario WHERE id_usuario=v_usuario FOR UPDATE;
    SELECT * INTO v_pedido FROM public.solicitud_gestion_cuenta WHERE id_solicitud=p_id FOR UPDATE;
    IF v_pedido.id_usuario IS DISTINCT FROM v_usuario THEN RAISE EXCEPTION 'La solicitud cambió. Actualizá la lista'; END IF;
    IF v_cuenta.tipo_usuario NOT IN ('biblioteca','editorial') THEN RAISE EXCEPTION 'El pedido no corresponde a una institución'; END IF;
    IF v_pedido.estado<>'pendiente' THEN
        -- Solo permite completar el bloqueo de Auth de una baja ya aprobada.
        IF p_aprobar AND v_pedido.estado='aprobada' AND v_pedido.tipo='desactivacion_institucional' AND v_cuenta.estado='baja' THEN
            RETURN jsonb_build_object('resuelta',true,'estado','aprobada','id_solicitud',p_id,'id_usuario',v_usuario,'desactivar_auth',true,'ya_resuelta',true);
        END IF;
        RAISE EXCEPTION 'La solicitud ya fue resuelta. Actualizá la lista';
    END IF;
    IF p_aprobar THEN
        IF v_cuenta.estado<>'activo' THEN RAISE EXCEPTION 'La institución ya no tiene una cuenta activa'; END IF;
        IF v_pedido.tipo='modificacion_institucional' THEN
            IF v_cuenta.tipo_usuario='biblioteca' THEN
                SELECT jsonb_build_object('nombre_verificado',nombre,'cuit',cuit) INTO v_actuales FROM public.biblioteca WHERE id_usuario=v_usuario FOR UPDATE;
            ELSE
                SELECT jsonb_build_object('nombre_verificado',razon_social,'cuit',cuit) INTO v_actuales FROM public.editorial WHERE id_usuario=v_usuario FOR UPDATE;
            END IF;
            IF v_actuales IS NULL OR v_actuales IS DISTINCT FROM v_pedido.datos_actuales THEN
                RAISE EXCEPTION 'Los datos verificados cambiaron desde el pedido. Rechazalo y solicitá uno actualizado';
            END IF;
            v_nombre:=trim(v_pedido.datos_solicitados->>'nombre_verificado');
            v_cuit:=regexp_replace(v_pedido.datos_solicitados->>'cuit','[^0-9]','','g');
            IF v_nombre IS NULL OR length(v_nombre) NOT BETWEEN 1 AND 150 OR v_cuit IS NULL OR v_cuit!~'^[0-9]{11}$' THEN
                RAISE EXCEPTION 'Los datos solicitados no son válidos';
            END IF;
            IF EXISTS(SELECT 1 FROM public.cuit_institucional WHERE cuit_normalizado=v_cuit AND id_usuario<>v_usuario) THEN RAISE EXCEPTION 'Ese CUIT ya está asociado a otra institución'; END IF;
            -- CU01 reserva el CUIT al dar de alta; CU02 mantiene esa reserva al editar.
            -- La clave unica central resuelve tambien carreras con nuevos registros.
            INSERT INTO public.cuit_institucional(cuit_normalizado,id_usuario,tipo_usuario)
            VALUES(v_cuit,v_usuario,v_cuenta.tipo_usuario)
            ON CONFLICT(id_usuario) DO UPDATE SET cuit_normalizado=EXCLUDED.cuit_normalizado,tipo_usuario=EXCLUDED.tipo_usuario;
            IF v_cuenta.tipo_usuario='biblioteca' THEN UPDATE public.biblioteca SET nombre=v_nombre,cuit=v_cuit WHERE id_usuario=v_usuario;
            ELSE UPDATE public.editorial SET razon_social=v_nombre,cuit=v_cuit WHERE id_usuario=v_usuario; END IF;
        ELSE
            IF NOT (public.fn_cu02_obligaciones_internas(v_usuario)->>'puede_desactivar')::boolean THEN
                RAISE EXCEPTION 'La institución tiene obligaciones pendientes. No puede aprobarse la baja';
            END IF;
            UPDATE public.usuario SET estado='baja' WHERE id_usuario=v_usuario;
            UPDATE public.perfil_publico SET perfil_visible=false,ubicacion_visible=false,contacto_visible=false WHERE id_usuario=v_usuario;
        END IF;
    END IF;
    UPDATE public.solicitud_gestion_cuenta SET estado=CASE WHEN p_aprobar THEN 'aprobada'::public.estado_solicitud_enum ELSE 'rechazada'::public.estado_solicitud_enum END,
        fecha_resolucion=now(),id_admin_resuelve=p_administrador,comentario_resolucion=nullif(trim(coalesce(p_comentario,'')),'') WHERE id_solicitud=p_id;
    INSERT INTO public.notificacion(id_usuario_destino,tipo,contenido,referencia_id)
    VALUES(v_usuario,'general',CASE WHEN p_aprobar THEN 'Administración aprobó tu solicitud de gestión de cuenta.' ELSE 'Administración rechazó tu solicitud de gestión de cuenta. Consultá el comentario en Mi perfil.' END,p_id);
    RETURN jsonb_build_object('resuelta',true,'estado',CASE WHEN p_aprobar THEN 'aprobada' ELSE 'rechazada' END,'id_solicitud',p_id,'id_usuario',v_usuario,
        'desactivar_auth',p_aprobar AND v_pedido.tipo='desactivacion_institucional','ya_resuelta',false);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_cu02_resolver_gestion(UUID,INTEGER,BOOLEAN,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cu02_resolver_gestion(UUID,INTEGER,BOOLEAN,TEXT) TO service_role;
COMMIT;
