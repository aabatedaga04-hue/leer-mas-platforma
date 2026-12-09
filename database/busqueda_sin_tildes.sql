-- ============================================================
-- Búsqueda del catálogo sin distinguir tildes ni mayúsculas.
-- Ejecutar en el SQL Editor DESPUÉS de obra_ediciones.sql.
-- ============================================================
--
-- Problema: el buscador usa ilike, que ignora mayúsculas pero no tildes:
-- "sabato" no encuentra "Sábato" ni "garcia" a "García".
--
-- Cambios:
--   1. Extensión unaccent, en el esquema extensions (convención de Supabase).
--   2. fn_normalizar_busqueda(texto): minúsculas y sin tildes.
--   3. vista_obra_busqueda suma dos columnas al final, titulo_busqueda y
--      autor_busqueda, ya normalizadas. El frontend normaliza igual lo que
--      se tipea y filtra por esas columnas.
--      CREATE OR REPLACE conserva la vista, sus permisos y sus columnas:
--      las nuevas van al final, así que no se rompe nada de lo existente.
--   4. Permisos de la vista: solo SELECT (Supabase le había dado todos al
--      recrearla en obra_ediciones.sql; no era un riesgo, es prolijidad).
--
-- Todo corre en una transacción: si algo falla, no se aplica nada.
-- Copiar el archivo entero, hasta el COMMIT del final.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Extensión
-- ------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

-- ------------------------------------------------------------
-- 2. Normalización
--    El diccionario va calificado ('extensions.unaccent'): con la forma de
--    un solo argumento, unaccent lo busca en el search_path de quien
--    consulta, y la API no tiene "extensions" en el suyo.
--    IMMUTABLE con el diccionario fijo, para poder indexarla más adelante
--    si el catálogo crece.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_normalizar_busqueda(p_texto text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT lower(extensions.unaccent('extensions.unaccent'::regdictionary, p_texto))
$$;

REVOKE ALL ON FUNCTION public.fn_normalizar_busqueda(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_normalizar_busqueda(text) TO anon, authenticated;

-- ------------------------------------------------------------
-- 3. Vista: misma definición que hoy (tomada de la base con
--    pg_get_viewdef) + titulo_busqueda y autor_busqueda al final.
-- ------------------------------------------------------------
CREATE OR REPLACE VIEW public.vista_obra_busqueda WITH (security_invoker = on) AS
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
      WHEN l.fecha_publicacion_original::text ~ '^[0-9]{4}'::text
        THEN "left"(l.fecha_publicacion_original::text, 4)::integer
      ELSE NULL::integer
    END,
    EXTRACT(year FROM o.fecha_publicacion)::integer
  ) AS anio_publicacion,
  o.estado,
  o.idioma,
  ed.editorial AS editorial_texto,
  e.fragmento,
  le.perfil_publico,
  (SELECT array_agg(et.nombre ORDER BY et.nombre) AS array_agg
     FROM public.obra_etiqueta oe
     JOIN public.etiqueta et ON et.id_etiqueta = oe.id_etiqueta
    WHERE oe.id_obra = o.id_obra) AS etiquetas,
  o.wikidata_id,
  ((SELECT count(*) AS count
      FROM public.edicion x
     WHERE x.id_obra = o.id_obra))::integer AS cantidad_ediciones,
  public.fn_normalizar_busqueda(o.titulo) AS titulo_busqueda,
  public.fn_normalizar_busqueda(COALESCE(l.autor_texto, le.apodo)) AS autor_busqueda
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

-- ------------------------------------------------------------
-- 4. Permisos de la vista: solo lectura.
-- ------------------------------------------------------------
REVOKE ALL ON public.vista_obra_busqueda FROM anon, authenticated;
GRANT SELECT ON public.vista_obra_busqueda TO anon, authenticated;

COMMIT;
