-- =============================================================================
-- Seguir autores (lector_escritor)
--
-- Un lector puede seguir a dos tipos de autor:
--   - de la plataforma: un lector_escritor que publica escritos (id_autor);
--   - de libros del catálogo: se identifica por el nombre tal como figura en
--     el catálogo (autor_nombre), igual que su perfil (/autor/libro/:nombre).
--     autor_wikidata_id se guarda si se conoce, para usarlo más adelante en
--     recomendaciones; no forma parte de la identidad porque no siempre está.
--
-- "No seguirlo dos veces" lo garantiza la base: autor_clave identifica al
-- autor (sin tildes ni mayúsculas en el caso de los libros) y es única por
-- seguidor. Así "Ernesto Sábato" y "ernesto sabato" son el mismo.
--
-- Cada lector ve, crea y borra solo sus propios seguimientos.
--
-- TODO(recomendaciones): la relación todavía no se usa para recomendar. Queda
-- lista para eso (por ejemplo, priorizar obras de autor_clave seguidos).
--
-- Todo va en una transacción: si algo falla, no queda nada aplicado.
-- =============================================================================

begin;

create table if not exists public.seguimiento_autor (
  id_seguimiento bigint generated always as identity primary key,
  id_seguidor uuid not null
    references public.lector_escritor (id_usuario) on delete cascade,
  -- Autor de la plataforma. Si la cuenta se borra, el seguimiento también.
  id_autor uuid
    references public.lector_escritor (id_usuario) on delete cascade,
  -- Autor de libros.
  autor_nombre varchar(255),
  autor_wikidata_id varchar(20),
  -- Identidad del autor seguido: 'u:<uuid>' o 'n:<nombre normalizado>'.
  autor_clave text generated always as (
    case
      when id_autor is not null then 'u:' || id_autor::text
      else 'n:' || public.fn_normalizar_busqueda(regexp_replace(btrim(autor_nombre), '\s+', ' ', 'g'))
    end
  ) stored,
  fecha_seguimiento timestamptz not null default now(),

  -- Exactamente uno de los dos tipos de autor.
  constraint seguimiento_autor_un_tipo
    check ((id_autor is null) <> (autor_nombre is null)),
  constraint seguimiento_autor_nombre_valido
    check (autor_nombre is null or btrim(autor_nombre) <> ''),
  constraint seguimiento_autor_no_a_si_mismo
    check (id_autor is distinct from id_seguidor),
  constraint seguimiento_autor_wikidata_formato
    check (autor_wikidata_id ~ '^Q[0-9]+$'),
  constraint seguimiento_autor_unico
    unique (id_seguidor, autor_clave)
);

-- Para buscar seguidores de un autor de la plataforma (recomendaciones,
-- conteos). La consulta por seguidor ya la cubre el índice de la UNIQUE.
create index if not exists seguimiento_autor_id_autor_idx
  on public.seguimiento_autor (id_autor)
  where id_autor is not null;

alter table public.seguimiento_autor enable row level security;

revoke all on table public.seguimiento_autor from anon;
grant select, insert, delete on table public.seguimiento_autor to authenticated;

drop policy if exists seguimiento_autor_select_propio on public.seguimiento_autor;
create policy seguimiento_autor_select_propio on public.seguimiento_autor
  for select to authenticated
  using (id_seguidor = auth.uid());

-- La FK a lector_escritor ya impide que otros tipos de cuenta sigan autores.
drop policy if exists seguimiento_autor_insert_propio on public.seguimiento_autor;
create policy seguimiento_autor_insert_propio on public.seguimiento_autor
  for insert to authenticated
  with check (id_seguidor = auth.uid() and public.fn_usuario_activo(auth.uid()));

drop policy if exists seguimiento_autor_delete_propio on public.seguimiento_autor;
create policy seguimiento_autor_delete_propio on public.seguimiento_autor
  for delete to authenticated
  using (id_seguidor = auth.uid());

commit;
