CREATE OR REPLACE FUNCTION public.fn_crear_perfil_desde_auth()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$
