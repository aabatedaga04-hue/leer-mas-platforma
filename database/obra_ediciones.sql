-- ============================================================
-- Obra y ediciones: un libro del catálogo es la OBRA; sus ediciones
-- (cada volumen de Google Books, ISBN, editorial, portada) cuelgan de ella.
-- Ejecutar en el SQL Editor DESPUES de cu06_listas.sql.
-- ============================================================
--
-- Problema: fn_catalogar_libro identificaba un libro por su google_books_id,
-- y Google le da un id distinto a cada edición. Catalogar otra edición del
-- mismo libro creaba otra obra, y las reseñas (CU07) y listas (CU06), que son
-- de la obra, quedaban repartidas.
--
-- Cambios:
--   1. obra.wikidata_id          identidad estable de la obra (Q191838 = El
--                                conde de Montecristo), la misma fuente que ya
--                                usa la app para el año original.
--   2. tabla edicion             una fila por edición, colgada de libro.
--   3. migración                 cada libro actual pasa a tener 1 edición.
--   4. datos de los 8 libros     wikidata_id resuelto, título de obra limpio
--                                (id 8) y año original corregido (id 9).
--   5. ejemplar -> edicion       un ejemplar físico es de una edición concreta.
--   6. libro pierde los datos    google_books_id, isbn, portada_url y
--      de edición                editorial_texto pasan a edicion.
--   7. vista_obra_busqueda       mismas columnas que antes (las de edición
--                                salen de la edición principal) + wikidata_id
--                                y cantidad_ediciones.
--   8. RLS de edicion            lectura pública; escritura solo por funciones.
--   9. fn_catalogar_libro        si la edición ya existe devuelve su obra; si
--                                la obra ya existe (wikidata_id) le suma la
--                                edición; si no, crea obra + libro + edición.
--                                Firma compatible: agrega 4 parámetros
--                                opcionales al final.
--  10. fn_agregar_edicion        suma una edición a un libro ya catalogado
--                                (la biblioteca la necesita para registrar un
--                                ejemplar de una edición que no estaba).
--  11. fn_registrar_prestamo     el título de la notificación sale de la
--                                edición del ejemplar (antes, de id_libro).
--
-- Datos al escribirse: 8 libros, 2 ejemplares, 1 préstamo, 0 escritos.
-- Todo corre en una transacción: si algo falla, no se aplica nada.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Identidad de la obra
-- ------------------------------------------------------------
ALTER TABLE public.obra ADD COLUMN wikidata_id varchar(20);
ALTER TABLE public.obra
  ADD CONSTRAINT obra_wikidata_id_formato CHECK (wikidata_id ~ '^Q[0-9]+$');
CREATE UNIQUE INDEX obra_wikidata_id_uniq ON public.obra (wikidata_id)
  WHERE wikidata_id IS NOT NULL;

-- ------------------------------------------------------------
-- 2. Ediciones
-- ------------------------------------------------------------
CREATE TABLE public.edicion (
  id_edicion       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- FK a libro, no a obra: solo los libros tienen ediciones (no los escritos).
  id_obra          integer NOT NULL REFERENCES public.libro(id_obra) ON DELETE CASCADE,
  google_books_id  varchar(50),
  titulo           varchar(255),   -- título de la edición ("... (edición ilustrada)")
  isbn             varchar(20),
  editorial        varchar(150),
  anio_edicion     smallint CHECK (anio_edicion BETWEEN 1 AND 9999),
  idioma           varchar(10),
  portada_url      varchar(500),
  cantidad_paginas integer CHECK (cantidad_paginas > 0),
  fecha_alta       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX edicion_google_books_id_uniq ON public.edicion (google_books_id)
  WHERE google_books_id IS NOT NULL;
CREATE UNIQUE INDEX edicion_isbn_uniq ON public.edicion (isbn)
  WHERE isbn IS NOT NULL;
CREATE INDEX edicion_id_obra_idx ON public.edicion (id_obra);

-- ------------------------------------------------------------
-- 3. Migrar la edición de cada libro actual
-- ------------------------------------------------------------
INSERT INTO public.edicion (id_obra, google_books_id, titulo, isbn, editorial, idioma, portada_url)
SELECT l.id_obra, l.google_books_id, o.titulo, l.isbn, l.editorial_texto, o.idioma, l.portada_url
FROM public.libro l
JOIN public.obra o ON o.id_obra = l.id_obra;

-- ------------------------------------------------------------
-- 4. Datos de obra de los libros existentes (resueltos en Wikidata).
--    Cada fila verifica el título para no tocar otra obra si los ids
--    no coinciden con los de esta base.
-- ------------------------------------------------------------
UPDATE public.obra o
SET wikidata_id = v.qid
FROM (VALUES
  (1, 'rayuela',                  'Q1755351'),
  (2, 'cien años de soledad',     'Q178869'),
  (3, 'ficciones',                'Q2483432'),
  (4, 'pedro páramo',             'Q1427966'),
  (5, 'la casa de los espíritus', 'Q1168267'),
  (6, 'el túnel',                 'Q2833629'),
  (8, 'los detectives salvajes',  'Q898056'),
  (9, 'el conde de montecristo',  'Q191838')
) AS v(id, prefijo, qid)
WHERE o.id_obra = v.id AND lower(o.titulo) LIKE v.prefijo || '%';

-- El título de la obra no lleva aclaraciones de edición (quedan en edicion.titulo).
UPDATE public.obra SET titulo = 'Los detectives salvajes'
WHERE id_obra = 8 AND titulo = 'Los detectives salvajes (edición ilustrada)';

-- Año original: 2024 era el de una edición española.
UPDATE public.libro SET fecha_publicacion_original = '1844'
WHERE id_obra = 9 AND fecha_publicacion_original = '2024';

-- ------------------------------------------------------------
-- 5. El ejemplar pasa a apuntar a la edición
-- ------------------------------------------------------------
ALTER TABLE public.ejemplar ADD COLUMN id_edicion integer REFERENCES public.edicion(id_edicion);

-- Hoy cada libro tiene exactamente una edición: el mapeo es directo.
UPDATE public.ejemplar e
SET id_edicion = ed.id_edicion
FROM public.edicion ed
WHERE ed.id_obra = e.id_libro;

ALTER TABLE public.ejemplar ALTER COLUMN id_edicion SET NOT NULL;
CREATE INDEX idx_ejemplar_edicion ON public.ejemplar (id_edicion);
-- Arrastra ejemplar_id_libro_fkey e idx_ejemplar_libro.
ALTER TABLE public.ejemplar DROP COLUMN id_libro;

-- ------------------------------------------------------------
-- 6. libro conserva solo datos de la obra
-- ------------------------------------------------------------
DROP VIEW public.vista_obra_busqueda;  -- depende de las columnas que se van

ALTER TABLE public.libro
  DROP COLUMN google_books_id,   -- arrastra libro_google_books_id_key
  DROP COLUMN isbn,
  DROP COLUMN portada_url,
  DROP COLUMN editorial_texto;

-- ------------------------------------------------------------
-- 7. Vista de búsqueda: mismas columnas que antes, más wikidata_id y
--    cantidad_ediciones. Los datos de edición salen de la edición
--    principal: la que tiene portada, después la que tiene ISBN, después
--    la más antigua en el catálogo.
-- ------------------------------------------------------------
CREATE VIEW public.vista_obra_busqueda WITH (security_invoker = on) AS
SELECT
  o.id_obra,
  o.titulo,
  o.genero,
  o.sinopsis,
  o.fecha_publicacion,
  o.promedio_calificacion,
  CASE
    WHEN l.id_obra IS NOT NULL THEN 'libro'::text
    WHEN e.id_obra IS NOT NULL THEN 'escrito'::text
    ELSE NULL::text
  END AS tipo,
  COALESCE(l.autor_texto, le.apodo) AS autor,
  ed.google_books_id,
  ed.isbn,
  ed.portada_url,
  e.id_autor,
  e.contenido_url,
  l.fecha_publicacion_original,
  COALESCE(
    CASE
      WHEN l.fecha_publicacion_original::text ~ '^[0-9]{4}'
        THEN left(l.fecha_publicacion_original::text, 4)::integer
      ELSE NULL::integer
    END,
    EXTRACT(year FROM o.fecha_publicacion)::integer
  ) AS anio_publicacion,
  o.estado,
  o.idioma,
  ed.editorial AS editorial_texto,
  e.fragmento,
  le.perfil_publico,
  (SELECT array_agg(et.nombre ORDER BY et.nombre)
     FROM public.obra_etiqueta oe
     JOIN public.etiqueta et ON et.id_etiqueta = oe.id_etiqueta
    WHERE oe.id_obra = o.id_obra) AS etiquetas,
  o.wikidata_id,
  (SELECT count(*) FROM public.edicion x WHERE x.id_obra = o.id_obra)::integer AS cantidad_ediciones
FROM public.obra o
LEFT JOIN public.libro l ON l.id_obra = o.id_obra
LEFT JOIN public.escrito e ON e.id_obra = o.id_obra
LEFT JOIN public.lector_escritor le ON le.id_usuario = e.id_autor
LEFT JOIN LATERAL (
  SELECT x.google_books_id, x.isbn, x.portada_url, x.editorial
  FROM public.edicion x
  WHERE x.id_obra = o.id_obra
  ORDER BY (x.portada_url IS NULL), (x.isbn IS NULL), x.id_edicion
  LIMIT 1
) ed ON true;

-- Antes tenía todos los privilegios; una vista de lectura solo necesita SELECT.
GRANT SELECT ON public.vista_obra_busqueda TO anon, authenticated;

-- ------------------------------------------------------------
-- 8. RLS de edicion: lectura pública, escritura solo vía funciones
-- ------------------------------------------------------------
ALTER TABLE public.edicion ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS edicion_select_publico ON public.edicion;
CREATE POLICY edicion_select_publico ON public.edicion
  FOR SELECT TO anon, authenticated
  USING (true);

REVOKE ALL ON public.edicion FROM anon, authenticated;
GRANT SELECT ON public.edicion TO anon, authenticated;

-- Misma validación de cuenta activa que el alta de libro.
CREATE TRIGGER trg_cu01_validar_alta_edicion
  BEFORE INSERT ON public.edicion
  FOR EACH ROW EXECUTE FUNCTION public.fn_cu01_validar_alta_libro();

-- ------------------------------------------------------------
-- 9. fn_catalogar_libro: obra primero, edición después
-- ------------------------------------------------------------
DROP FUNCTION public.fn_catalogar_libro(
  varchar, varchar, varchar, varchar, text, varchar, varchar, varchar, varchar, varchar, text[]);

CREATE FUNCTION public.fn_catalogar_libro(
  p_google_books_id            varchar,
  p_titulo                     varchar,             -- título de la OBRA
  p_autor_texto                varchar DEFAULT NULL,
  p_genero                     varchar DEFAULT NULL,
  p_sinopsis                   text    DEFAULT NULL,
  p_isbn                       varchar DEFAULT NULL,
  p_portada_url                varchar DEFAULT NULL,
  p_fecha_publicacion_original varchar DEFAULT NULL,
  p_idioma                     varchar DEFAULT NULL,
  p_editorial_texto            varchar DEFAULT NULL,
  p_etiquetas                  text[]  DEFAULT NULL,
  p_wikidata_id                varchar DEFAULT NULL,
  p_titulo_edicion             varchar DEFAULT NULL,
  p_anio_edicion               smallint DEFAULT NULL,
  p_cantidad_paginas           integer DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id_obra     integer;
  v_etiqueta    text;
  v_id_etiqueta integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Se requiere una sesión iniciada para catalogar libros.'
      USING ERRCODE = '42501';
  END IF;

  IF p_google_books_id IS NULL OR p_titulo IS NULL THEN
    RAISE EXCEPTION 'google_books_id y titulo son obligatorios.'
      USING ERRCODE = '22004';
  END IF;

  -- Un id de Wikidata mal formado no se guarda: no debe impedir catalogar.
  IF p_wikidata_id IS NOT NULL AND p_wikidata_id !~ '^Q[0-9]+$' THEN
    p_wikidata_id := NULL;
  END IF;

  -- 1. ¿La edición ya está? Por id de Google o por ISBN.
  SELECT id_obra INTO v_id_obra
  FROM edicion
  WHERE google_books_id = p_google_books_id
     OR (p_isbn IS NOT NULL AND isbn = p_isbn)
  LIMIT 1;
  IF FOUND THEN
    RETURN v_id_obra;
  END IF;

  -- 2. ¿La obra ya está? Por su identidad en Wikidata.
  IF p_wikidata_id IS NOT NULL THEN
    SELECT o.id_obra INTO v_id_obra
    FROM obra o
    JOIN libro l ON l.id_obra = o.id_obra
    WHERE o.wikidata_id = p_wikidata_id;
  END IF;

  IF v_id_obra IS NULL THEN
    -- 3a. Obra nueva: obra + libro + etiquetas.
    INSERT INTO obra (titulo, genero, sinopsis, idioma, wikidata_id)
    VALUES (p_titulo, p_genero, p_sinopsis, p_idioma, p_wikidata_id)
    RETURNING id_obra INTO v_id_obra;

    INSERT INTO libro (id_obra, autor_texto, fecha_publicacion_original)
    VALUES (v_id_obra, p_autor_texto, p_fecha_publicacion_original);

    -- Las etiquetas se comparten entre obras: se reutiliza la que ya exista.
    FOREACH v_etiqueta IN ARRAY COALESCE(p_etiquetas, ARRAY[]::text[])
    LOOP
      v_etiqueta := NULLIF(btrim(v_etiqueta), '');
      CONTINUE WHEN v_etiqueta IS NULL;

      SELECT id_etiqueta INTO v_id_etiqueta FROM etiqueta WHERE nombre = v_etiqueta;
      IF NOT FOUND THEN
        INSERT INTO etiqueta (nombre) VALUES (left(v_etiqueta, 60))
        RETURNING id_etiqueta INTO v_id_etiqueta;
      END IF;

      INSERT INTO obra_etiqueta (id_obra, id_etiqueta)
      VALUES (v_id_obra, v_id_etiqueta)
      ON CONFLICT DO NOTHING;
    END LOOP;
  ELSE
    -- 3b. Obra existente: solo completa el año original si faltaba.
    UPDATE libro
    SET fecha_publicacion_original = COALESCE(fecha_publicacion_original, p_fecha_publicacion_original)
    WHERE id_obra = v_id_obra;
  END IF;

  -- 4. La edición. ON CONFLICT cubre la carrera con otra sesión que la
  --    agregó entre el paso 1 y acá.
  INSERT INTO edicion (id_obra, google_books_id, titulo, isbn, editorial,
                       anio_edicion, idioma, portada_url, cantidad_paginas)
  VALUES (v_id_obra, p_google_books_id, COALESCE(p_titulo_edicion, p_titulo), p_isbn,
          p_editorial_texto, p_anio_edicion, p_idioma, p_portada_url, p_cantidad_paginas)
  ON CONFLICT DO NOTHING;

  RETURN v_id_obra;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_catalogar_libro(
  varchar, varchar, varchar, varchar, text, varchar, varchar, varchar, varchar, varchar, text[],
  varchar, varchar, smallint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_catalogar_libro(
  varchar, varchar, varchar, varchar, text, varchar, varchar, varchar, varchar, varchar, text[],
  varchar, varchar, smallint, integer) TO authenticated;

-- ------------------------------------------------------------
-- 10. fn_agregar_edicion: suma una edición a un libro ya catalogado
-- ------------------------------------------------------------
CREATE FUNCTION public.fn_agregar_edicion(
  p_id_obra          integer,
  p_google_books_id  varchar,
  p_titulo           varchar  DEFAULT NULL,
  p_isbn             varchar  DEFAULT NULL,
  p_editorial        varchar  DEFAULT NULL,
  p_anio_edicion     smallint DEFAULT NULL,
  p_idioma           varchar  DEFAULT NULL,
  p_portada_url      varchar  DEFAULT NULL,
  p_cantidad_paginas integer  DEFAULT NULL
)
RETURNS integer  -- id_edicion
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id_edicion integer;
  v_id_obra    integer;
BEGIN
  IF auth.uid() IS NULL OR NOT fn_usuario_activo() THEN
    RAISE EXCEPTION 'Necesitás una cuenta activa para agregar ediciones.'
      USING ERRCODE = '42501';
  END IF;

  IF p_google_books_id IS NULL THEN
    RAISE EXCEPTION 'google_books_id es obligatorio.' USING ERRCODE = '22004';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM libro WHERE id_obra = p_id_obra) THEN
    RAISE EXCEPTION 'La obra no es un libro del catálogo.' USING ERRCODE = 'P0002';
  END IF;

  -- Idempotente: si la edición ya está en esta obra, devuelve su id.
  SELECT id_edicion, id_obra INTO v_id_edicion, v_id_obra
  FROM edicion
  WHERE google_books_id = p_google_books_id
     OR (p_isbn IS NOT NULL AND isbn = p_isbn)
  LIMIT 1;

  IF FOUND THEN
    IF v_id_obra <> p_id_obra THEN
      RAISE EXCEPTION 'Esa edición ya está asociada a otra obra del catálogo.'
        USING ERRCODE = '23505';
    END IF;
    RETURN v_id_edicion;
  END IF;

  INSERT INTO edicion (id_obra, google_books_id, titulo, isbn, editorial,
                       anio_edicion, idioma, portada_url, cantidad_paginas)
  VALUES (p_id_obra, p_google_books_id, p_titulo, p_isbn, p_editorial,
          p_anio_edicion, p_idioma, p_portada_url, p_cantidad_paginas)
  RETURNING id_edicion INTO v_id_edicion;

  RETURN v_id_edicion;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_agregar_edicion(
  integer, varchar, varchar, varchar, varchar, smallint, varchar, varchar, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_agregar_edicion(
  integer, varchar, varchar, varchar, varchar, smallint, varchar, varchar, integer) TO authenticated;

-- ------------------------------------------------------------
-- 11. fn_registrar_prestamo: único cambio, el título sale de la edición
--     del ejemplar (ejemplar.id_libro ya no existe).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_registrar_prestamo(
  p_id_ejemplar integer, p_id_lector uuid, p_fecha_devolucion_estimada date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
$function$;

COMMIT;
