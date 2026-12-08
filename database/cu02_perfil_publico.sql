-- CU02, etapa 2. Propuesta incremental para revisar con el equipo.
-- Aplicar DESPUES de CU01 y cu02_perfil_basico.sql. No recrea el esquema base.
BEGIN;

CREATE TABLE IF NOT EXISTS public.perfil_publico (
    id_usuario UUID PRIMARY KEY REFERENCES public.usuario(id_usuario) ON DELETE CASCADE,
    biografia TEXT NOT NULL DEFAULT '' CHECK (length(biografia) <= 600),
    resumen_profesional TEXT NOT NULL DEFAULT '' CHECK (length(resumen_profesional) <= 1000),
    distinciones TEXT NOT NULL DEFAULT '' CHECK (length(distinciones) <= 2000),
    imagen_ruta TEXT,
    perfil_visible BOOLEAN NOT NULL DEFAULT TRUE,
    ubicacion_visible BOOLEAN NOT NULL DEFAULT FALSE,
    contacto_visible BOOLEAN NOT NULL DEFAULT FALSE,
    email_contacto TEXT NOT NULL DEFAULT '' CHECK (length(email_contacto) <= 254),
    telefono_contacto TEXT NOT NULL DEFAULT '' CHECK (length(telefono_contacto) <= 30),
    horarios_atencion TEXT NOT NULL DEFAULT '' CHECK (length(horarios_atencion) <= 300),
    enlaces_externos JSONB NOT NULL DEFAULT '[]' CHECK (
        jsonb_typeof(enlaces_externos) = 'array' AND jsonb_array_length(enlaces_externos) <= 5
    )
);

ALTER TABLE public.perfil_publico ADD COLUMN IF NOT EXISTS resumen_profesional TEXT NOT NULL DEFAULT '' CHECK (length(resumen_profesional) <= 1000);
ALTER TABLE public.perfil_publico ADD COLUMN IF NOT EXISTS distinciones TEXT NOT NULL DEFAULT '' CHECK (length(distinciones) <= 2000);

CREATE TABLE IF NOT EXISTS public.catalogo_preferencia_perfil (
    tipo TEXT NOT NULL CHECK (tipo IN ('genero', 'interes')),
    nombre TEXT NOT NULL CHECK (length(nombre) BETWEEN 1 AND 100),
    PRIMARY KEY (tipo, nombre)
);
CREATE TABLE IF NOT EXISTS public.preferencia_perfil (
    id_usuario UUID NOT NULL REFERENCES public.perfil_publico(id_usuario) ON DELETE CASCADE,
    tipo TEXT NOT NULL,
    nombre TEXT NOT NULL,
    PRIMARY KEY (id_usuario, tipo, nombre),
    FOREIGN KEY (tipo, nombre) REFERENCES public.catalogo_preferencia_perfil(tipo, nombre)
);
CREATE INDEX IF NOT EXISTS idx_preferencia_perfil_catalogo ON public.preferencia_perfil(tipo, nombre);

-- Conservar la elección anterior de los lectores existentes.
INSERT INTO public.perfil_publico(id_usuario, perfil_visible)
SELECT u.id_usuario, coalesce(l.perfil_publico, TRUE)
FROM public.usuario u LEFT JOIN public.lector_escritor l USING(id_usuario)
WHERE u.tipo_usuario IN ('lector_escritor', 'biblioteca', 'editorial')
ON CONFLICT (id_usuario) DO NOTHING;

ALTER TABLE public.perfil_publico ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogo_preferencia_perfil ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preferencia_perfil ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.perfil_publico, public.catalogo_preferencia_perfil, public.preferencia_perfil FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.catalogo_preferencia_perfil TO anon, authenticated;
GRANT SELECT ON public.perfil_publico, public.preferencia_perfil TO authenticated;
GRANT ALL ON public.perfil_publico, public.catalogo_preferencia_perfil, public.preferencia_perfil TO service_role;
DROP POLICY IF EXISTS cu02_perfil_propio ON public.perfil_publico;
CREATE POLICY cu02_perfil_propio ON public.perfil_publico FOR SELECT TO authenticated
    USING (id_usuario = (SELECT auth.uid()) AND public.fn_usuario_activo());
DROP POLICY IF EXISTS cu02_preferencias_propias ON public.preferencia_perfil;
CREATE POLICY cu02_preferencias_propias ON public.preferencia_perfil FOR SELECT TO authenticated
    USING (id_usuario = (SELECT auth.uid()) AND public.fn_usuario_activo());
DROP POLICY IF EXISTS cu02_catalogo_publico ON public.catalogo_preferencia_perfil;
CREATE POLICY cu02_catalogo_publico ON public.catalogo_preferencia_perfil FOR SELECT TO anon, authenticated USING (TRUE);

-- Lectura propia con valores predeterminados para cuentas creadas despues del SQL.
CREATE OR REPLACE FUNCTION public.fn_obtener_mi_perfil_publico()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_resultado JSONB;
BEGIN
    IF auth.uid() IS NULL OR NOT public.fn_usuario_activo() THEN
        RAISE EXCEPTION 'Tu cuenta no está habilitada para consultar el perfil' USING ERRCODE = '42501';
    END IF;
    SELECT jsonb_build_object(
        'biografia', coalesce(p.biografia, ''), 'imagen_ruta', p.imagen_ruta,
        'resumen_profesional', coalesce(p.resumen_profesional,''), 'distinciones', coalesce(p.distinciones,''),
        'perfil_visible', coalesce(p.perfil_visible, l.perfil_publico, TRUE),
        'ubicacion_visible', coalesce(p.ubicacion_visible, FALSE),
        'contacto_visible', coalesce(p.contacto_visible, FALSE),
        'email_contacto', coalesce(p.email_contacto, ''), 'telefono_contacto', coalesce(p.telefono_contacto, ''),
        'horarios_atencion', coalesce(p.horarios_atencion, ''), 'enlaces_externos', coalesce(p.enlaces_externos, '[]'),
        'generos', coalesce((SELECT jsonb_agg(nombre ORDER BY nombre) FROM public.preferencia_perfil WHERE id_usuario = u.id_usuario AND tipo = 'genero'), '[]'),
        'intereses', coalesce((SELECT jsonb_agg(nombre ORDER BY nombre) FROM public.preferencia_perfil WHERE id_usuario = u.id_usuario AND tipo = 'interes'), '[]'),
        'obras_publicadas', coalesce((SELECT jsonb_agg(jsonb_build_object(
            'id', o.id_obra, 'titulo', o.titulo, 'tipo', coalesce(o.genero, 'Escrito'),
            'fecha', to_char(o.fecha_publicacion, 'DD/MM/YYYY'), 'estado', 'Publicada'
        ) ORDER BY o.fecha_publicacion DESC, o.id_obra DESC)
        FROM public.escrito e JOIN public.obra o USING(id_obra)
        WHERE e.id_autor = u.id_usuario AND o.estado = 'publicada'), '[]')
    ) INTO v_resultado FROM public.usuario u
    LEFT JOIN public.perfil_publico p USING(id_usuario)
    LEFT JOIN public.lector_escritor l USING(id_usuario)
    WHERE u.id_usuario = auth.uid() AND u.tipo_usuario IN ('lector_escritor','biblioteca','editorial');
    IF v_resultado IS NULL THEN RAISE EXCEPTION 'Este tipo de cuenta no tiene un perfil editable'; END IF;
    RETURN v_resultado;
END;
$$;

-- Se modifica un solo campo, sin permitir elegir id_usuario ni enviar columnas libres.
CREATE OR REPLACE FUNCTION public.fn_actualizar_perfil_publico(p_campo TEXT, p_valor JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_tipo public.tipo_usuario_enum;
    v_estado public.estado_usuario_enum;
    v_texto TEXT;
    v_grupo TEXT;
    v_enlace JSONB;
BEGIN
    SELECT tipo_usuario, estado INTO v_tipo, v_estado FROM public.usuario WHERE id_usuario = auth.uid() FOR UPDATE;
    IF NOT FOUND OR v_estado <> 'activo' THEN
        RAISE EXCEPTION 'Tu cuenta no está habilitada para editar el perfil' USING ERRCODE = '42501';
    END IF;
    IF v_tipo NOT IN ('lector_escritor','biblioteca','editorial') THEN
        RAISE EXCEPTION 'Este tipo de cuenta no tiene un perfil editable';
    END IF;
    INSERT INTO public.perfil_publico(id_usuario, perfil_visible)
    VALUES (auth.uid(), coalesce((SELECT perfil_publico FROM public.lector_escritor WHERE id_usuario = auth.uid()), TRUE))
    ON CONFLICT (id_usuario) DO NOTHING;

    IF p_campo = 'biografia' THEN
        IF jsonb_typeof(p_valor) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'La presentación no es válida'; END IF;
        v_texto := trim(p_valor #>> '{}');
        IF length(v_texto) > (CASE WHEN v_tipo = 'lector_escritor' THEN 400 ELSE 600 END) THEN
            RAISE EXCEPTION 'La presentación supera la longitud permitida';
        END IF;
        UPDATE public.perfil_publico SET biografia = v_texto WHERE id_usuario = auth.uid();
    ELSIF p_campo IN ('resumenProfesional','distinciones') AND v_tipo='lector_escritor' THEN
        IF jsonb_typeof(p_valor) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'La presentación profesional no es válida'; END IF;
        v_texto:=trim(p_valor #>> '{}');
        IF length(v_texto)>(CASE WHEN p_campo='resumenProfesional' THEN 1000 ELSE 2000 END) THEN RAISE EXCEPTION 'El texto supera la longitud permitida'; END IF;
        IF p_campo='resumenProfesional' THEN UPDATE public.perfil_publico SET resumen_profesional=v_texto WHERE id_usuario=auth.uid();
        ELSE UPDATE public.perfil_publico SET distinciones=v_texto WHERE id_usuario=auth.uid(); END IF;
    ELSIF p_campo IN ('generos', 'intereses') THEN
        IF (p_campo = 'generos' AND v_tipo = 'biblioteca') OR (p_campo = 'intereses' AND v_tipo <> 'lector_escritor') THEN
            RAISE EXCEPTION 'Este dato no admite edición para el tipo de cuenta actual';
        END IF;
        IF jsonb_typeof(p_valor) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'La selección no es válida'; END IF;
        IF jsonb_array_length(p_valor) > 12 THEN RAISE EXCEPTION 'Podés seleccionar hasta doce opciones'; END IF;
        v_grupo := CASE WHEN p_campo = 'generos' THEN 'genero' ELSE 'interes' END;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_valor) x WHERE jsonb_typeof(x) <> 'string')
           OR (SELECT count(*) <> count(DISTINCT value) FROM jsonb_array_elements_text(p_valor))
           OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_valor) x WHERE NOT EXISTS (
               SELECT 1 FROM public.catalogo_preferencia_perfil c WHERE c.tipo = v_grupo AND c.nombre = x.value
           )) THEN RAISE EXCEPTION 'Seleccioná opciones distintas del catálogo'; END IF;
        DELETE FROM public.preferencia_perfil WHERE id_usuario = auth.uid() AND tipo = v_grupo;
        INSERT INTO public.preferencia_perfil(id_usuario, tipo, nombre)
        SELECT auth.uid(), v_grupo, value FROM jsonb_array_elements_text(p_valor);
    ELSIF p_campo = 'horariosAtencion' AND v_tipo = 'biblioteca' THEN
        IF jsonb_typeof(p_valor) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Los horarios no son válidos'; END IF;
        v_texto := trim(p_valor #>> '{}');
        IF length(v_texto) > 300 THEN RAISE EXCEPTION 'Los horarios no pueden superar los 300 caracteres'; END IF;
        UPDATE public.perfil_publico SET horarios_atencion = v_texto WHERE id_usuario = auth.uid();
    ELSIF p_campo = 'enlacesExternos' THEN
        IF jsonb_typeof(p_valor) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Los enlaces no son válidos'; END IF;
        IF jsonb_array_length(p_valor) > 5 THEN RAISE EXCEPTION 'Podés agregar hasta cinco enlaces'; END IF;
        FOR v_enlace IN SELECT value FROM jsonb_array_elements(p_valor) LOOP
            IF jsonb_typeof(v_enlace) IS DISTINCT FROM 'object'
               OR jsonb_typeof(v_enlace->'etiqueta') IS DISTINCT FROM 'string'
               OR jsonb_typeof(v_enlace->'url') IS DISTINCT FROM 'string'
               OR length(trim(v_enlace->>'etiqueta')) NOT BETWEEN 1 AND 50
               OR length(v_enlace->>'url') > 2048
               OR (v_enlace->>'url') !~* '^https?://([[:alnum:]-]+(\.[[:alnum:]-]+)*|\[[0-9a-f:]+\])(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
            THEN RAISE EXCEPTION 'Cada enlace debe tener un nombre y una dirección http o https válida'; END IF;
        END LOOP;
        SELECT coalesce(jsonb_agg(jsonb_build_object('etiqueta', trim(x->>'etiqueta'), 'url', trim(x->>'url'))), '[]')
        INTO p_valor FROM jsonb_array_elements(p_valor) x;
        UPDATE public.perfil_publico SET enlaces_externos = p_valor WHERE id_usuario = auth.uid();
    ELSIF p_campo IN ('perfilVisible', 'ubicacionVisible') THEN
        IF jsonb_typeof(p_valor) IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'La visibilidad no es válida'; END IF;
        IF p_campo = 'perfilVisible' THEN
            UPDATE public.perfil_publico SET perfil_visible = p_valor::boolean,
                ubicacion_visible = CASE WHEN p_valor::boolean THEN ubicacion_visible ELSE FALSE END,
                contacto_visible = CASE WHEN p_valor::boolean THEN contacto_visible ELSE FALSE END
            WHERE id_usuario = auth.uid();
            UPDATE public.lector_escritor SET perfil_publico = p_valor::boolean WHERE id_usuario = auth.uid();
        ELSE
            IF p_valor::boolean AND NOT (SELECT perfil_visible FROM public.perfil_publico WHERE id_usuario = auth.uid()) THEN
                RAISE EXCEPTION 'Un perfil privado no puede mostrar su ubicación';
            END IF;
            UPDATE public.perfil_publico SET ubicacion_visible = p_valor::boolean WHERE id_usuario = auth.uid();
        END IF;
    ELSIF p_campo = 'contacto' THEN
        IF jsonb_typeof(p_valor) IS DISTINCT FROM 'object'
           OR jsonb_typeof(p_valor->'email') IS DISTINCT FROM 'string'
           OR jsonb_typeof(p_valor->'telefono') IS DISTINCT FROM 'string'
           OR jsonb_typeof(p_valor->'visible') IS DISTINCT FROM 'boolean' THEN
            RAISE EXCEPTION 'Los datos de contacto no son válidos';
        END IF;
        IF length(trim(p_valor->>'email')) > 254 OR
           (trim(p_valor->>'email') <> '' AND trim(p_valor->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') OR
           length(trim(p_valor->>'telefono')) > 30 OR
           ((p_valor->>'visible')::boolean AND trim(p_valor->>'email') = '' AND trim(p_valor->>'telefono') = '') THEN
            RAISE EXCEPTION 'Completá al menos un medio de contacto válido antes de hacerlo visible';
        END IF;
        IF (p_valor->>'visible')::boolean AND NOT (SELECT perfil_visible FROM public.perfil_publico WHERE id_usuario = auth.uid()) THEN
            RAISE EXCEPTION 'Un perfil privado no puede mostrar su contacto';
        END IF;
        UPDATE public.perfil_publico SET email_contacto = trim(p_valor->>'email'),
            telefono_contacto = trim(p_valor->>'telefono'), contacto_visible = (p_valor->>'visible')::boolean
        WHERE id_usuario = auth.uid();
    ELSIF p_campo = 'imagen' THEN
        IF p_valor = 'null'::jsonb THEN v_texto := NULL;
        ELSIF jsonb_typeof(p_valor) = 'string' THEN
            v_texto := p_valor #>> '{}';
            IF v_texto !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
               OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'imagenes-perfil' AND name = v_texto) THEN
                RAISE EXCEPTION 'La imagen no pertenece a tu cuenta o no terminó de cargarse';
            END IF;
        ELSE RAISE EXCEPTION 'La imagen no es válida'; END IF;
        UPDATE public.perfil_publico SET imagen_ruta = v_texto WHERE id_usuario = auth.uid();
    ELSE RAISE EXCEPTION 'Este dato no admite edición para el tipo de cuenta actual';
    END IF;
END;
$$;

-- La tabla privada nunca se abre a terceros. Esta RPC publica solo los campos
-- elegidos, sin correo de acceso, telefono privado, CUIT ni razon social.
CREATE OR REPLACE FUNCTION public.fn_obtener_perfil_publico(p_id_usuario UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT jsonb_build_object(
        'id_usuario', u.id_usuario, 'tipo_usuario', u.tipo_usuario,
        'nombre_publico', coalesce(l.apodo, b.nombre, e.nombre_fantasia),
        'biografia', coalesce(p.biografia, ''), 'imagen_ruta', p.imagen_ruta,
        'resumen_profesional', CASE WHEN u.tipo_usuario='lector_escritor' THEN coalesce(p.resumen_profesional,'') ELSE '' END,
        'distinciones', CASE WHEN u.tipo_usuario='lector_escritor' THEN coalesce(p.distinciones,'') ELSE '' END,
        'recomendaciones', coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.id_obra,'titulo',o.titulo,'genero',o.genero) ORDER BY r.orden,o.id_obra)
            FROM public.editorial_obra_recomendada r JOIN public.obra o USING(id_obra) WHERE r.id_editorial=u.id_usuario AND o.estado='publicada'),'[]'),
        'ubicacion', CASE WHEN coalesce(p.ubicacion_visible, FALSE) THEN concat_ws(', ', u.localidad, u.pais) ELSE NULL END,
        'email_contacto', CASE WHEN coalesce(p.contacto_visible, FALSE) THEN p.email_contacto ELSE '' END,
        'telefono_contacto', CASE WHEN coalesce(p.contacto_visible, FALSE) THEN p.telefono_contacto ELSE '' END,
        'horarios_atencion', coalesce(p.horarios_atencion, ''), 'enlaces_externos', coalesce(p.enlaces_externos, '[]'),
        'generos', coalesce((SELECT jsonb_agg(nombre ORDER BY nombre) FROM public.preferencia_perfil WHERE id_usuario = u.id_usuario AND tipo = 'genero'), '[]'),
        'intereses', coalesce((SELECT jsonb_agg(nombre ORDER BY nombre) FROM public.preferencia_perfil WHERE id_usuario = u.id_usuario AND tipo = 'interes'), '[]')
    ) FROM public.usuario u LEFT JOIN public.perfil_publico p USING(id_usuario)
    LEFT JOIN public.lector_escritor l USING(id_usuario) LEFT JOIN public.biblioteca b USING(id_usuario)
    LEFT JOIN public.editorial e USING(id_usuario)
    WHERE u.id_usuario = p_id_usuario AND u.estado = 'activo'
    AND u.tipo_usuario IN ('lector_escritor','biblioteca','editorial')
    AND (coalesce(p.perfil_visible, l.perfil_publico, TRUE) OR u.id_usuario = auth.uid());
$$;

REVOKE ALL ON FUNCTION public.fn_obtener_mi_perfil_publico(), public.fn_actualizar_perfil_publico(TEXT, JSONB), public.fn_obtener_perfil_publico(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_obtener_mi_perfil_publico(), public.fn_actualizar_perfil_publico(TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_obtener_perfil_publico(UUID) TO anon, authenticated;

-- Bucket privado: la ruta no basta para acceder. La imagen actual solo es
-- visible a terceros si la cuenta esta activa y su perfil es publico.
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('imagenes-perfil', 'imagenes-perfil', FALSE, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.fn_cu02_imagen_visible(p_ruta TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.usuario u LEFT JOIN public.perfil_publico p USING(id_usuario)
        WHERE u.estado = 'activo' AND u.tipo_usuario IN ('lector_escritor','biblioteca','editorial')
        AND split_part(p_ruta, '/', 1) = u.id_usuario::text
        AND (u.id_usuario = auth.uid() OR (p.imagen_ruta = p_ruta AND p.perfil_visible))
    );
$$;
REVOKE ALL ON FUNCTION public.fn_cu02_imagen_visible(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cu02_imagen_visible(TEXT) TO anon, authenticated;
DROP POLICY IF EXISTS cu02_imagen_lectura ON storage.objects;
CREATE POLICY cu02_imagen_lectura ON storage.objects FOR SELECT TO anon, authenticated
    USING (bucket_id = 'imagenes-perfil' AND public.fn_cu02_imagen_visible(name));
DROP POLICY IF EXISTS cu02_imagen_alta ON storage.objects;
CREATE POLICY cu02_imagen_alta ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'imagenes-perfil' AND public.fn_usuario_activo()
        AND name ~ ('^' || (SELECT auth.uid())::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));
DROP POLICY IF EXISTS cu02_imagen_baja ON storage.objects;
CREATE POLICY cu02_imagen_baja ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'imagenes-perfil' AND public.fn_usuario_activo()
        AND split_part(name, '/', 1) = (SELECT auth.uid())::text);

COMMIT;
