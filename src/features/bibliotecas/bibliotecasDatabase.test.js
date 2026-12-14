import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

// PostgreSQL real en WASM, con los scripts del equipo en el orden en que se
// corrieron en leer-mas-db: base, Contenido, CU01, Bibliotecas, listas y
// ediciones (busqueda_sin_tildes.sql no: usa unaccent, que PGlite no trae
// y no toca Bibliotecas). Al final se vuelve a correr bibliotecas_cu08_cu16.sql para
// comprobar que es idempotente y compatible con obra_ediciones.sql.
const db = new PGlite()
const idBiblioteca = '00000000-0000-4000-8000-0000000000b1'
const idLector = '00000000-0000-4000-8000-0000000000a1'
const idOtroLector = '00000000-0000-4000-8000-0000000000a2'

// Las huellas auditadas corresponden a LF; Git para Windows puede escribir CRLF.
// Normalizar la copia de prueba no modifica scripts ni guardas del despliegue.
const leer = async (archivo) => (await readFile(new URL(`../../../database/${archivo}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const primera = async (sql, parametros = []) => (await db.query(sql, parametros)).rows[0]
const identidad = async (id, rol = 'authenticated') => {
  await db.exec('RESET ROLE')
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id ?? ''])
  await db.exec(`SET ROLE ${rol}`)
}
const alta = (id, metadatos) =>
  db.query('INSERT INTO auth.users (id,email,raw_user_meta_data,email_confirmed_at) VALUES ($1,$2,$3,now())', [
    id,
    `${id}@ejemplo.com`,
    JSON.stringify({
      politicas_aceptadas: 'true', terminos_version: 'MVP-1', privacidad_version: 'MVP-1',
      telefono: '+54 1112345678', pais: 'Argentina', provincia: 'Buenos Aires', localidad: 'La Plata',
      ...metadatos,
    }),
  ])

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb,
                            email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean,
                                  file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects (id uuid DEFAULT gen_random_uuid(), bucket_id text,
                                 name text, owner_id text, PRIMARY KEY(bucket_id,name));
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS
      $$ SELECT (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
    GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA storage TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
  `)
  await db.exec((await leer('schema_LEER_supabase.sql')).replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";[^\n]*/, ''))
  const orden = [
    'vista_obra_busqueda.sql', 'fn_catalogar_libro.sql', 'fecha_publicacion_original.sql', 'orden_por_anio.sql',
    'ficha_obra_completa.sql', 'cu01_autenticacion_registro.sql', 'cu01_politicas_transversales.sql',
    'cu01_cierre_seguridad.sql', 'bibliotecas_cu08_cu16.sql', 'cu06_listas.sql', 'obra_ediciones.sql',
    'bibliotecas_cu08_cu16.sql',
  ]
  for (const archivo of orden) await db.exec(await leer(archivo))
  // El ajuste de permisos de CU01 audita las RPC de CU16: no debe abortar.
  await db.exec((await leer('cu01_permisos_solicitudes.sql')).replace(/^\s*(BEGIN|COMMIT);\s*$/gm, ''))

  await alta(idBiblioteca, { tipo_usuario: 'biblioteca', cuit: '30999999990', nombre_institucion: 'Biblioteca de Prueba', direccion: 'Calle Falsa 123' })
  await alta(idLector, { tipo_usuario: 'lector_escritor', nombre: 'Lucía', apellido: 'Prueba', apodo: 'lector_prueba' })
  await alta(idOtroLector, { tipo_usuario: 'lector_escritor', nombre: 'Otro', apellido: 'Lector', apodo: 'otro_lector' })
  await db.query("UPDATE usuario SET estado='activo' WHERE id_usuario = ANY($1)", [[idBiblioteca, idLector, idOtroLector]])

  const obra = await primera("INSERT INTO obra (titulo, idioma) VALUES ('El túnel','es') RETURNING id_obra")
  await db.query("INSERT INTO libro (id_obra, autor_texto) VALUES ($1,'Ernesto Sabato')", [obra.id_obra])
  await db.query("INSERT INTO edicion (id_obra, titulo, isbn, editorial) VALUES ($1,'El túnel','9789500000001','Seix Barral')", [obra.id_obra])
})
beforeEach(async () => { await db.exec('BEGIN') })
afterEach(async () => { await db.exec('ROLLBACK; RESET ROLE') })
after(async () => { await db.close() })

const nuevoEjemplar = async (codigo = 'BIB-001') => {
  const { id_edicion } = await primera('SELECT id_edicion FROM edicion LIMIT 1')
  await identidad(idBiblioteca)
  return (await primera(
    'INSERT INTO ejemplar (id_biblioteca, id_edicion, codigo_interno) VALUES ($1,$2,$3) RETURNING id_ejemplar',
    [idBiblioteca, id_edicion, codigo],
  )).id_ejemplar
}

test('existen las relaciones que usa la app para leer ejemplar → edición → libro → obra', async () => {
  const fks = (await db.query(`
    SELECT conrelid::regclass::text AS tabla, confrelid::regclass::text AS destino
    FROM pg_constraint WHERE contype = 'f'
      AND conrelid::regclass::text IN ('ejemplar','edicion','libro')`)).rows
  for (const [tabla, destino] of [['ejemplar', 'edicion'], ['edicion', 'libro'], ['libro', 'obra'], ['ejemplar', 'biblioteca']]) {
    assert.ok(fks.some((fk) => fk.tabla === tabla && fk.destino === destino), `${tabla} → ${destino}`)
  }
})

test('préstamo y devolución a tiempo: cambia el estado del ejemplar y avisa al lector con el título', async () => {
  const idEjemplar = await nuevoEjemplar()
  const { id } = await primera("SELECT fn_registrar_prestamo($1,$2,CURRENT_DATE + 14) AS id", [idEjemplar, idLector])
  assert.equal((await primera('SELECT estado FROM ejemplar WHERE id_ejemplar=$1', [idEjemplar])).estado, 'prestado')

  await db.exec('RESET ROLE')
  const aviso = await primera('SELECT contenido FROM notificacion WHERE referencia_id=$1', [id])
  assert.match(aviso.contenido, /El túnel/)

  await identidad(idBiblioteca)
  const resultado = await primera('SELECT fn_registrar_devolucion($1) AS r', [id])
  assert.deepEqual(resultado.r, { dias_mora: 0, sancion_hasta: null })
  assert.equal((await primera('SELECT estado FROM ejemplar WHERE id_ejemplar=$1', [idEjemplar])).estado, 'disponible')
})

test('ejemplar no disponible: el préstamo se rechaza con el código del ejemplar (CU09 2.b)', async () => {
  const idEjemplar = await nuevoEjemplar()
  await db.query("SELECT fn_registrar_prestamo($1,$2,CURRENT_DATE + 14)", [idEjemplar, idLector])
  await assert.rejects(
    db.query("SELECT fn_registrar_prestamo($1,$2,CURRENT_DATE + 14)", [idEjemplar, idOtroLector]),
    /BIB-001 no está disponible/,
  )
})

test('devolución tardía crea la sanción y el lector queda inhabilitado (CU09 1.a.3.a y 2.a)', async () => {
  const idEjemplar = await nuevoEjemplar()
  const { id } = await primera("SELECT fn_registrar_prestamo($1,$2,CURRENT_DATE + 1) AS id", [idEjemplar, idLector])
  await db.exec('RESET ROLE')
  await db.query("UPDATE prestamo SET fecha_devolucion_estimada = CURRENT_DATE - 4 WHERE id_prestamo=$1", [id])

  await identidad(idBiblioteca)
  await db.exec('SAVEPOINT vencido')
  const otro = await nuevoEjemplar('BIB-002')
  await assert.rejects(db.query("SELECT fn_registrar_prestamo($1,$2,CURRENT_DATE + 7)", [otro, idLector]), /préstamos vencidos/)
  await db.exec('ROLLBACK TO SAVEPOINT vencido')

  const { r } = await primera('SELECT fn_registrar_devolucion($1) AS r', [id])
  assert.equal(r.dias_mora, 4)
  const otroEjemplar = await nuevoEjemplar('BIB-003')
  await assert.rejects(db.query("SELECT fn_registrar_prestamo($1,$2,CURRENT_DATE + 7)", [otroEjemplar, idLector]), /sanción vigente/)
})

test('un ejemplar dado de baja no se ve en el catálogo, pero sí lo ve quien lo tuvo prestado', async () => {
  const idEjemplar = await nuevoEjemplar()
  const { id } = await primera("SELECT fn_registrar_prestamo($1,$2,CURRENT_DATE + 7) AS id", [idEjemplar, idLector])
  await db.query('SELECT fn_registrar_devolucion($1)', [id])
  await db.query("UPDATE ejemplar SET estado='baja' WHERE id_ejemplar=$1", [idEjemplar])

  await identidad(null, 'anon')
  assert.equal((await primera('SELECT count(*)::int AS n FROM ejemplar WHERE id_ejemplar=$1', [idEjemplar])).n, 0)
  await identidad(idLector)
  assert.equal((await primera('SELECT count(*)::int AS n FROM ejemplar WHERE id_ejemplar=$1', [idEjemplar])).n, 1)
})
