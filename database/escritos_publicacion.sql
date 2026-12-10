-- =============================================================================
-- Publicación de escritos de la comunidad (lector_escritor)
--
-- Qué agrega:
--   1. escrito.texto: el texto completo, pegado por el autor (hasta 50.000
--      caracteres, con CHECK para que no se pueda saltear desde fuera del
--      formulario).
--   2. escrito.tipo_escrito: lista cerrada (cuento corto, fragmento, poesía,
--      ensayo), independiente del género. Obligatorio.
--   3. fn_publicar_escrito / fn_editar_escrito / fn_eliminar_escrito: obra y
--      escrito se crean, editan y borran juntos en una sola transacción, así
--      nunca queda una obra sin escrito. obra no tiene políticas de INSERT,
--      UPDATE ni DELETE: las funciones son el único camino.
--   4. escrito deja de ser legible por cualquiera: el texto de una obra oculta
--      o en borrador solo lo ve su autor.
--
-- Todo va en una transacción: si algo falla, no queda nada aplicado.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1 y 2. Columnas nuevas
-- -----------------------------------------------------------------------------
-- tipo_escrito puede ser NOT NULL desde el inicio porque la tabla escrito está
-- vacía (si no lo estuviera, este ALTER falla y la transacción no aplica nada).
alter table public.escrito
  add column if not exists texto text,
  add column if not exists tipo_escrito varchar(20) not null;

-- char_length cuenta caracteres (un emoji es 1), igual que el contador del
-- formulario.
alter table public.escrito drop constraint if exists escrito_texto_largo;
alter table public.escrito
  add constraint escrito_texto_largo check (char_length(texto) <= 50000);

alter table public.escrito drop constraint if exists escrito_tipo_escrito_valido;
alter table public.escrito
  add constraint escrito_tipo_escrito_valido
  check (tipo_escrito in ('cuento_corto', 'fragmento', 'poesia', 'ensayo'));

-- -----------------------------------------------------------------------------
-- Validación compartida por publicar y editar. Los mismos límites que el
-- formulario: título 1-150, sinopsis hasta 1.000, género obligatorio, tipo de
-- la lista obligatorio, texto 1-50.000.
-- -----------------------------------------------------------------------------
create or replace function public.fn_escrito_validar(
  p_titulo text,
  p_sinopsis text,
  p_genero text,
  p_tipo_escrito text,
  p_texto text
)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if nullif(btrim(p_titulo), '') is null then
    raise exception 'El título es obligatorio.' using errcode = '22023';
  end if;
  if char_length(btrim(p_titulo)) > 150 then
    raise exception 'El título puede tener hasta 150 caracteres.' using errcode = '22001';
  end if;
  if char_length(coalesce(btrim(p_sinopsis), '')) > 1000 then
    raise exception 'La sinopsis puede tener hasta 1.000 caracteres.' using errcode = '22001';
  end if;
  if nullif(btrim(p_genero), '') is null then
    raise exception 'El género es obligatorio.' using errcode = '22023';
  end if;
  if char_length(btrim(p_genero)) > 100 then
    raise exception 'El género no es válido.' using errcode = '22001';
  end if;
  if p_tipo_escrito is null
     or p_tipo_escrito not in ('cuento_corto', 'fragmento', 'poesia', 'ensayo') then
    raise exception 'Elegí un tipo de escrito de la lista.' using errcode = '22023';
  end if;
  if nullif(btrim(p_texto), '') is null then
    raise exception 'El texto del escrito es obligatorio.' using errcode = '22023';
  end if;
  if char_length(p_texto) > 50000 then
    raise exception 'El texto puede tener hasta 50.000 caracteres.' using errcode = '22001';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3a. Publicar: obra + escrito en la misma transacción. Devuelve id_obra.
-- -----------------------------------------------------------------------------
create or replace function public.fn_publicar_escrito(
  p_titulo text,
  p_sinopsis text,
  p_genero text,
  p_tipo_escrito text,
  p_texto text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid := auth.uid();
  v_id_obra integer;
begin
  if v_usuario is null then
    raise exception 'Necesitás iniciar sesión para publicar.' using errcode = '42501';
  end if;
  if not public.fn_usuario_activo(v_usuario) then
    raise exception 'Tu cuenta no está habilitada para publicar.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.lector_escritor where id_usuario = v_usuario) then
    raise exception 'Solo las cuentas de lector y escritor pueden publicar escritos.'
      using errcode = '42501';
  end if;

  perform public.fn_escrito_validar(p_titulo, p_sinopsis, p_genero, p_tipo_escrito, p_texto);

  -- Los escritos de LEER+ son siempre en castellano.
  insert into public.obra (titulo, genero, sinopsis, idioma)
  values (btrim(p_titulo), btrim(p_genero), nullif(btrim(p_sinopsis), ''), 'es')
  returning id_obra into v_id_obra;

  -- Si este insert falla, la función aborta y el insert de obra se deshace.
  insert into public.escrito (id_obra, id_autor, texto, tipo_escrito)
  values (v_id_obra, v_usuario, p_texto, p_tipo_escrito);

  return v_id_obra;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3b. Editar: solo el autor, obra y escrito juntos.
-- -----------------------------------------------------------------------------
create or replace function public.fn_editar_escrito(
  p_id_obra integer,
  p_titulo text,
  p_sinopsis text,
  p_genero text,
  p_tipo_escrito text,
  p_texto text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid := auth.uid();
begin
  if v_usuario is null then
    raise exception 'Necesitás iniciar sesión para editar.' using errcode = '42501';
  end if;
  if not public.fn_usuario_activo(v_usuario) then
    raise exception 'Tu cuenta no está habilitada para editar escritos.' using errcode = '42501';
  end if;

  -- FOR UPDATE: dos ediciones simultáneas del mismo escrito van en orden.
  perform 1 from public.escrito
  where id_obra = p_id_obra and id_autor = v_usuario
  for update;
  if not found then
    raise exception 'No encontramos ese escrito entre los tuyos.' using errcode = 'P0002';
  end if;

  perform public.fn_escrito_validar(p_titulo, p_sinopsis, p_genero, p_tipo_escrito, p_texto);

  update public.obra
  set titulo = btrim(p_titulo),
      genero = btrim(p_genero),
      sinopsis = nullif(btrim(p_sinopsis), '')
  where id_obra = p_id_obra;

  update public.escrito
  set texto = p_texto,
      tipo_escrito = p_tipo_escrito
  where id_obra = p_id_obra;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3c. Eliminar: solo el autor. Borra la obra y lo que otros usuarios tengan de
-- ella (reseñas, ítems de listas, seguimientos de lectura, recomendaciones de
-- editoriales), porque esas tablas apuntan a obra sin ON DELETE CASCADE.
-- escrito, etiquetas y visualizaciones caen solas por cascada.
-- Si el escrito forma parte de un desafío no se borra: dejaría el desafío de
-- otros usuarios incompleto.
-- -----------------------------------------------------------------------------
create or replace function public.fn_eliminar_escrito(p_id_obra integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid := auth.uid();
begin
  if v_usuario is null then
    raise exception 'Necesitás iniciar sesión para eliminar.' using errcode = '42501';
  end if;
  if not public.fn_usuario_activo(v_usuario) then
    raise exception 'Tu cuenta no está habilitada para eliminar escritos.' using errcode = '42501';
  end if;

  perform 1 from public.escrito
  where id_obra = p_id_obra and id_autor = v_usuario
  for update;
  if not found then
    raise exception 'No encontramos ese escrito entre los tuyos.' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.desafio_obra where id_obra = p_id_obra) then
    raise exception 'Este escrito forma parte de un desafío y no se puede eliminar.'
      using errcode = '23503';
  end if;

  delete from public.lista_obra where id_obra = p_id_obra;
  delete from public.resena where id_obra = p_id_obra;
  delete from public.seguimiento_lectura where id_obra = p_id_obra;
  delete from public.editorial_obra_recomendada where id_obra = p_id_obra;
  delete from public.obra where id_obra = p_id_obra;
end;
$$;

-- Solo usuarios con sesión. La validación es interna: no hace falta exponerla.
revoke all on function public.fn_escrito_validar(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.fn_publicar_escrito(text, text, text, text, text) from public, anon;
revoke all on function public.fn_editar_escrito(integer, text, text, text, text, text) from public, anon;
revoke all on function public.fn_eliminar_escrito(integer) from public, anon;
grant execute on function public.fn_publicar_escrito(text, text, text, text, text) to authenticated;
grant execute on function public.fn_editar_escrito(integer, text, text, text, text, text) to authenticated;
grant execute on function public.fn_eliminar_escrito(integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Quién puede leer escrito (y su texto)
--
-- Antes: cualquiera (USING true). Ahora: el autor siempre; el resto, solo si la
-- obra está publicada. La consulta a obra va en una función SECURITY DEFINER
-- porque la política de obra ya consulta escrito: hacerlo directo en la
-- política provocaría una recursión infinita entre las dos.
-- -----------------------------------------------------------------------------
create or replace function public.fn_obra_publicada(p_id_obra integer)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.obra
    where id_obra = p_id_obra and estado = 'publicada'
  );
$$;

revoke all on function public.fn_obra_publicada(integer) from public;
grant execute on function public.fn_obra_publicada(integer) to anon, authenticated;

drop policy if exists escrito_select_publico on public.escrito;
drop policy if exists escrito_select_visible on public.escrito;
create policy escrito_select_visible on public.escrito
  for select
  using (id_autor = auth.uid() or public.fn_obra_publicada(id_obra));

commit;
