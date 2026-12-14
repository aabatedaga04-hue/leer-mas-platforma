import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
const ana = '00000000-0000-4000-8000-000000000001'
const bruno = '00000000-0000-4000-8000-000000000002'
const pendiente = '00000000-0000-4000-8000-000000000003'
const admin = '00000000-0000-4000-8000-000000000004'
const primera = async (query, params = []) => (await db.query(query, params)).rows[0]

async function identidad(id, rol = 'authenticated') {
  await db.exec('RESET ROLE')
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id ?? ''])
  await db.exec(`SET ROLE ${rol}`)
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    CREATE TYPE tipo_notificacion_enum AS ENUM ('solicitud_rol','foro','prestamo','desafio','general');
    CREATE TYPE estado_moderacion_enum AS ENUM ('activa','oculta','reportada');
    CREATE TABLE public.usuario(id_usuario uuid PRIMARY KEY, estado text NOT NULL, tipo_usuario text NOT NULL);
    CREATE TABLE public.lector_escritor(id_usuario uuid PRIMARY KEY REFERENCES public.usuario, apodo text NOT NULL);
    CREATE TABLE public.biblioteca(id_usuario uuid PRIMARY KEY REFERENCES public.usuario, nombre text NOT NULL);
    CREATE TABLE public.editorial(id_usuario uuid PRIMARY KEY REFERENCES public.usuario, nombre_fantasia text);
    CREATE TABLE public.foro(id_foro serial PRIMARY KEY, titulo varchar(200) NOT NULL,
      categoria varchar(100), id_usuario_creador uuid NOT NULL REFERENCES public.usuario,
      fecha_creacion timestamp NOT NULL DEFAULT now());
    CREATE TABLE public.publicacion_foro(id_publicacion serial PRIMARY KEY,
      id_foro integer NOT NULL REFERENCES public.foro ON DELETE CASCADE,
      id_usuario uuid NOT NULL REFERENCES public.usuario, contenido text NOT NULL,
      fecha_publicacion timestamp NOT NULL DEFAULT now(),
      estado estado_moderacion_enum NOT NULL DEFAULT 'activa');
    CREATE TABLE public.notificacion(id_notificacion serial PRIMARY KEY,
      id_usuario_destino uuid NOT NULL REFERENCES public.usuario,
      tipo tipo_notificacion_enum NOT NULL, contenido text NOT NULL,
      referencia_id integer, leida boolean NOT NULL DEFAULT false);
    CREATE FUNCTION public.fn_usuario_activo() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS(SELECT 1 FROM public.usuario WHERE id_usuario=auth.uid() AND estado='activo') $$;
    CREATE FUNCTION public.fn_es_administrador() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS(SELECT 1 FROM public.usuario WHERE id_usuario=auth.uid() AND estado='activo' AND tipo_usuario='administrador') $$;
    GRANT USAGE ON SCHEMA auth,public TO anon,authenticated;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.foro,public.publicacion_foro TO authenticated;
    GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
    ALTER TABLE public.foro ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.publicacion_foro ENABLE ROW LEVEL SECURITY;
    CREATE POLICY foro_select_autenticado ON public.foro FOR SELECT USING (public.fn_usuario_activo());
    CREATE POLICY foro_insert_autenticado ON public.foro FOR INSERT WITH CHECK (auth.uid()=id_usuario_creador AND public.fn_usuario_activo());
    CREATE POLICY publicacion_foro_select_autenticado ON public.publicacion_foro FOR SELECT USING (public.fn_usuario_activo());
    CREATE POLICY publicacion_foro_insert_propia ON public.publicacion_foro FOR INSERT WITH CHECK (auth.uid()=id_usuario AND public.fn_usuario_activo());
    CREATE POLICY publicacion_foro_update_propia ON public.publicacion_foro FOR UPDATE USING (auth.uid()=id_usuario AND public.fn_usuario_activo());
    INSERT INTO public.usuario VALUES
      ('${ana}','activo','lector_escritor'),('${bruno}','activo','biblioteca'),
      ('${pendiente}','pendiente','editorial'),('${admin}','activo','administrador');
    INSERT INTO public.lector_escritor VALUES ('${ana}','AnaLectora');
    INSERT INTO public.biblioteca VALUES ('${bruno}','Biblioteca del Sur');
    INSERT INTO public.editorial VALUES ('${pendiente}','Editorial Pendiente');
  `)
  const migracion = await readFile(new URL('../../../database/cu13_foros.sql', import.meta.url), 'utf8')
  await db.exec(migracion)
  const moderacion = await readFile(new URL('../../../database/cu13_moderacion_hilo.sql', import.meta.url), 'utf8')
  await db.exec(moderacion)
})

after(async () => { await db.close() })

test('crear hilo deja un solo mensaje inicial y valida servidor y cuenta activa', async () => {
  await identidad(ana)
  const hilo = (await primera('SELECT public.fn_cu13_crear_hilo($1,$2,$3) AS id',
    ['Una lectura compartida', 'Lecturas', 'Leamos juntos este libro.'])).id
  assert.equal((await primera('SELECT nombre FROM public.fn_cu13_firmas(ARRAY[$1]::uuid[])', [ana])).nombre, 'AnaLectora')
  await identidad(null, 'postgres')
  assert.equal((await primera('SELECT count(*)::int AS n FROM public.publicacion_foro WHERE id_foro=$1', [hilo])).n, 1)
  await identidad(ana)
  await assert.rejects(db.query('SELECT public.fn_cu13_crear_hilo($1,$2,$3)',
    ['Otra lectura', 'Inventada', 'Un mensaje inicial válido.']), /Revisá/)
  await assert.rejects(db.query("INSERT INTO public.foro(titulo,categoria,id_usuario_creador) VALUES ('Hilo directo','Lecturas',$1)", [ana]), /permission denied/)
  await identidad(pendiente)
  await assert.rejects(db.query('SELECT public.fn_cu13_responder($1,$2)', [hilo, 'Una respuesta que no debe salir.']), /cuenta activa/)
  await identidad(null, 'postgres')
  assert.equal((await primera('SELECT count(*)::int AS n FROM public.foro')).n, 1)
})

test('avisos solo para seguidores activos, sin avisar al autor de la respuesta', async () => {
  await identidad(ana)
  const hilo = (await primera('SELECT public.fn_cu13_crear_hilo($1,$2,$3) AS id',
    ['Hablemos de poesía', 'Escritura', 'Quiero compartir poemas.'])).id
  await identidad(bruno)
  await db.query('INSERT INTO public.seguimiento_foro(id_foro,id_usuario) VALUES ($1,$2)', [hilo, bruno])
  await identidad(ana)
  await db.query('SELECT public.fn_cu13_responder($1,$2)', [hilo, 'Una respuesta para el hilo.'])
  await identidad(null, 'postgres')
  assert.equal((await primera('SELECT count(*)::int AS n FROM public.notificacion WHERE id_usuario_destino=$1 AND referencia_id=$2', [bruno, hilo])).n, 1)
  await identidad(bruno)
  await db.query('SELECT public.fn_cu13_responder($1,$2)', [hilo, 'Otra respuesta para el hilo.'])
  await identidad(null, 'postgres')
  assert.equal((await primera('SELECT count(*)::int AS n FROM public.notificacion WHERE referencia_id=$1', [hilo])).n, 1)
})

test('reporte único por persona, aislado del resto y visible a Administración', async () => {
  await identidad(ana)
  const hilo = (await primera('SELECT public.fn_cu13_crear_hilo($1,$2,$3) AS id',
    ['Una consulta literaria', 'Consultas', '¿Alguien recomienda autores?'])).id
  await identidad(null, 'postgres')
  const publicacion = (await primera('SELECT id_publicacion AS id FROM public.publicacion_foro WHERE id_foro=$1', [hilo])).id
  await identidad(bruno)
  await db.query('SELECT public.fn_cu13_reportar_publicacion($1,$2)', [publicacion, 'Este mensaje necesita revisión.'])
  await db.query('SELECT public.fn_cu13_reportar_publicacion($1,$2)', [publicacion, 'Actualizo el motivo del reporte.'])
  assert.equal((await primera('SELECT count(*)::int AS n FROM public.reporte_publicacion_foro')).n, 1)
  await identidad(ana)
  assert.equal((await primera('SELECT count(*)::int AS n FROM public.reporte_publicacion_foro')).n, 0)
  await identidad(admin)
  assert.equal((await primera('SELECT count(*)::int AS n FROM public.reporte_publicacion_foro')).n, 1)
  await identidad(null, 'postgres')
  await db.query("UPDATE public.publicacion_foro SET estado='oculta' WHERE id_publicacion=$1", [publicacion])
  await identidad(ana)
  assert.equal((await primera('SELECT count(*)::int AS n FROM public.publicacion_foro WHERE id_foro=$1', [hilo])).n, 0)
})

test('solo Administración puede descartar u ocultar reportes', async () => {
  await identidad(bruno)
  const hilo = (await primera('SELECT public.fn_cu13_crear_hilo($1,$2,$3) AS id',
    ['Una discusión nueva', 'Comunidad', 'Me gustaría conversar aquí.'])).id
  await identidad(null, 'postgres')
  const publicacion = (await primera('SELECT id_publicacion AS id FROM public.publicacion_foro WHERE id_foro=$1', [hilo])).id
  await identidad(ana)
  const reporte = (await primera('SELECT public.fn_cu13_reportar_publicacion($1,$2) AS id',
    [publicacion, 'Este mensaje debería revisarse.'])).id
  await assert.rejects(db.query('SELECT public.fn_cu13_resolver_reporte($1,$2)', [reporte, true]), /Solo Administración/)
  await identidad(admin)
  await db.query('SELECT public.fn_cu13_resolver_reporte($1,$2)', [reporte, true])
  await identidad(null, 'postgres')
  assert.equal((await primera('SELECT estado FROM public.publicacion_foro WHERE id_publicacion=$1', [publicacion])).estado, 'oculta')
  assert.equal((await primera('SELECT estado FROM public.foro WHERE id_foro=$1', [hilo])).estado, 'oculta')
  assert.equal((await primera('SELECT estado FROM public.reporte_publicacion_foro WHERE id_reporte=$1', [reporte])).estado, 'revisado')
  await identidad(bruno)
  assert.equal((await primera('SELECT count(*)::int AS n FROM public.foro WHERE id_foro=$1', [hilo])).n, 0)
  await assert.rejects(db.query('SELECT public.fn_cu13_responder($1,$2)', [hilo, 'Un mensaje después de ocultar.']), /no está disponible/)
})
