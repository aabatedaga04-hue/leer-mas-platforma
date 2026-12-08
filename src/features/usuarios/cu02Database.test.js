import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, afterEach, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { GENEROS_PERFIL, INTERESES_LECTURA } from './perfilPublicoValidation.js'

const db = new PGlite()
const lector = '00000000-0000-4000-8000-000000000001'
const otra = '00000000-0000-4000-8000-000000000002'
const institucion = '00000000-0000-4000-8000-000000000003'
const sql = async (archivo) => readFile(new URL(`../../../database/${archivo}`, import.meta.url), 'utf8')
const primera = async (query, params = []) => (await db.query(query, params)).rows[0]
async function identidad(id, rol = 'authenticated') {
  await db.exec('RESET ROLE')
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id ?? ''])
  await db.exec(`SET ROLE ${rol}`)
}
async function alta(id, extra = {}) {
  const metadata = { tipo_usuario: 'lector_escritor', nombre: 'Alex', apellido: 'Lopez', apodo: `alias${id.slice(-1)}`,
    telefono: '+54 1112345678', pais: 'Argentina', provincia: 'Buenos Aires', localidad: 'La Plata',
    politicas_aceptadas: 'true', terminos_version: 'MVP-1', privacidad_version: 'MVP-1', ...extra }
  await db.query('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,$2,$3)', [id, `${id}@ejemplo.com`, JSON.stringify(metadata)])
  await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [id])
}
const guardar = (campo, valor) => db.query('SELECT public.fn_actualizar_perfil_publico($1,$2::jsonb)', [campo, JSON.stringify(valor)])
const propio = async () => (await primera('SELECT public.fn_obtener_mi_perfil_publico() AS perfil')).perfil
const publico = async (id = lector) => (await primera('SELECT public.fn_obtener_perfil_publico($1) AS perfil', [id])).perfil
async function rechaza(campo, valor, patron) {
  await db.exec('SAVEPOINT invalido')
  await assert.rejects(guardar(campo, valor), patron)
  await db.exec('ROLLBACK TO SAVEPOINT invalido')
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb, email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
    CREATE TABLE storage.buckets(id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(), bucket_id text, name text, owner_id text, PRIMARY KEY(bucket_id,name));
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
    GRANT USAGE ON SCHEMA public,auth,storage TO anon,authenticated,service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA storage TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
  `)
  await db.exec((await sql('schema_LEER_supabase.sql')).replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";[^\n]*/, ''))
  for (const archivo of ['vista_obra_busqueda.sql','fn_catalogar_libro.sql','fecha_publicacion_original.sql','orden_por_anio.sql','ficha_obra_completa.sql',
    'cu01_autenticacion_registro.sql','cu01_politicas_transversales.sql','cu01_cierre_seguridad.sql','cu02_perfil_basico.sql',
    'cu02_perfil_publico.sql','cu02_catalogo_preferencias.sql','cu02_sincronizar_correo.sql']) await db.exec(await sql(archivo))
})
beforeEach(async () => { await db.exec('BEGIN'); await alta(lector); await alta(otra) })
afterEach(async () => { await db.exec('ROLLBACK; RESET ROLE') })
after(async () => { await db.close() })

test('CU02 mantiene catalogos sincronizados, datos existentes y SQL idempotente', async () => {
  await identidad(lector)
  await guardar('biografia', 'Presentación persistida')
  await identidad(null, 'postgres')
  for (const archivo of ['cu02_perfil_publico.sql','cu02_catalogo_preferencias.sql']) {
    await db.exec((await sql(archivo)).replace(/^\s*(BEGIN|COMMIT);\s*$/gm, ''))
  }
  await identidad(lector)
  assert.equal((await propio()).biografia, 'Presentación persistida')
  for (const [tipo, esperado] of [['genero', GENEROS_PERFIL], ['interes', INTERESES_LECTURA]]) {
    const { rows } = await db.query('SELECT nombre FROM catalogo_preferencia_perfil WHERE tipo=$1', [tipo])
    assert.deepEqual(rows.map((fila) => fila.nombre).sort(), [...esperado].sort())
  }
})

test('CU02 publica alias sin credenciales, con contacto y ubicacion ocultos por defecto', async () => {
  await identidad(lector)
  const datos = await propio()
  assert.equal(datos.perfil_visible, true)
  assert.equal(datos.ubicacion_visible, false)
  assert.equal(datos.contacto_visible, false)
  await guardar('contacto', { email: 'publico@ejemplo.com', telefono: '', visible: false })
  await identidad(null, 'anon')
  const visible = await publico()
  assert.equal(visible.nombre_publico, 'alias1')
  assert.equal(visible.ubicacion, null)
  assert.equal(visible.email_contacto, '')
  for (const clave of ['email', 'telefono', 'nombre', 'apellido', 'cuit', 'razon_social']) assert.equal(Object.hasOwn(visible, clave), false)
  await assert.rejects(db.exec('SELECT * FROM perfil_publico'), /permission denied/)
})

test('CU02 acepta doce opciones, rechaza trece, repetidas y ajenas sin perder la seleccion', async () => {
  await identidad(lector)
  await guardar('generos', GENEROS_PERFIL.slice(0,12))
  await guardar('intereses', INTERESES_LECTURA.slice(0,12))
  await rechaza('generos', GENEROS_PERFIL.slice(0,13), /doce/)
  await rechaza('generos', ['Novela', 'Novela'], /distintas/)
  await rechaza('generos', ['Inventado'], /catálogo/)
  await rechaza('intereses', [null], /distintas/)
  assert.equal((await propio()).generos.length, 12)
  assert.equal((await propio()).intereses.length, 12)
})

test('CU02 aisla la tabla privada y no permite escrituras directas ni campos privilegiados', async () => {
  await identidad(lector)
  await guardar('biografia', 'Solo mi presentación')
  await identidad(otra)
  assert.equal((await primera('SELECT count(*)::int AS n FROM perfil_publico')).n, 0)
  await rechaza('estado', 'activo', /no admite/)
  await db.exec('SAVEPOINT directa')
  await assert.rejects(db.exec("UPDATE perfil_publico SET perfil_visible=TRUE"), /permission denied/)
  await db.exec('ROLLBACK TO SAVEPOINT directa')
  await identidad(lector)
  assert.equal((await propio()).biografia, 'Solo mi presentación')
})

test('CU02 ocultar perfil quita contacto y ubicacion y sincroniza el contrato de CU04', async () => {
  await identidad(lector)
  await guardar('contacto', { email:'publico@ejemplo.com', telefono:'', visible:true })
  await guardar('ubicacionVisible', true)
  await identidad(otra)
  assert.equal((await publico()).email_contacto, 'publico@ejemplo.com')
  assert.equal((await publico()).ubicacion, 'La Plata, Argentina')
  await identidad(lector)
  await guardar('perfilVisible', false)
  await rechaza('ubicacionVisible', true, /privado/)
  await rechaza('contacto', { email:'publico@ejemplo.com', telefono:'', visible:true }, /privado/)
  assert.equal((await primera('SELECT perfil_publico FROM lector_escritor WHERE id_usuario=$1', [lector])).perfil_publico, false)
  assert.equal((await propio()).contacto_visible, false)
  await identidad(otra)
  assert.equal(await publico(), null)
})

test('CU02 mantiene cuentas institucionales sin nombres personales y valida campos por tipo', async () => {
  await alta(institucion, { tipo_usuario:'editorial', razon_social:'Razon Legal SA', nombre_fantasia:'Tinta', cuit:'20123456789' })
  await db.query("UPDATE usuario SET estado='activo' WHERE id_usuario=$1", [institucion])
  await identidad(institucion)
  await guardar('generos', ['Artículos y papers científicos'])
  await guardar('biografia', 'e'.repeat(600))
  await rechaza('intereses', [], /no admite/)
  await rechaza('horariosAtencion', 'Lunes', /no admite/)
  const visible = await publico(institucion)
  assert.equal(visible.nombre_publico, 'Tinta')
  assert.equal(JSON.stringify(visible).includes('Razon Legal SA'), false)
  await identidad(null, 'postgres')
  assert.deepEqual(await primera('SELECT nombre,apellido FROM usuario WHERE id_usuario=$1', [institucion]), {nombre:null,apellido:null})
})

test('CU02 rechaza mutaciones de cuentas suspendidas y no publica sus perfiles o imagenes', async () => {
  await db.query("UPDATE usuario SET estado='suspendido' WHERE id_usuario=$1", [lector])
  await identidad(lector)
  await rechaza('biografia', 'Presentación', /no está habilitada/)
  await identidad(otra)
  assert.equal(await publico(), null)
})

test('CU02 valida enlaces y tipos JSON en servidor y preserva otros campos', async () => {
  await identidad(lector)
  await guardar('biografia', 'Mi biografía')
  await guardar('enlacesExternos', [{etiqueta:'Sitio',url:'https://ejemplo.com/a?b=1'}])
  await rechaza('enlacesExternos', [{etiqueta:'Ataque',url:'javascript:alert(1)'}], /http/)
  await rechaza('enlacesExternos', [{etiqueta:'Sitio',url:'https://usuario:clave@ejemplo.com'}], /http/)
  await rechaza('perfilVisible', 'false', /visibilidad/)
  await rechaza('biografia', 'x'.repeat(401), /longitud/)
  assert.equal((await propio()).biografia, 'Mi biografía')
})

test('CU02 imagen privada solo admite escritura propia y lectura publica de la imagen actual', async () => {
  const ruta = `${lector}/11111111-1111-4111-8111-111111111111.png`
  await identidad(lector)
  await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ('imagenes-perfil',$1)", [ruta])
  await guardar('imagen', ruta)
  await identidad(otra)
  assert.equal((await primera("SELECT count(*)::int AS n FROM storage.objects WHERE bucket_id='imagenes-perfil'")).n, 1)
  await rechaza('imagen', ruta, /no pertenece/)
  await db.exec('SAVEPOINT ajena')
  await assert.rejects(db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ('imagenes-perfil',$1)", [`${lector}/22222222-2222-4222-8222-222222222222.png`]), /row-level security/)
  await db.exec('ROLLBACK TO SAVEPOINT ajena')
  await identidad(lector)
  await guardar('perfilVisible', false)
  await identidad(null, 'anon')
  assert.equal((await primera("SELECT count(*)::int AS n FROM storage.objects WHERE bucket_id='imagenes-perfil'")).n, 0)
  await identidad(lector)
  assert.equal((await primera("SELECT count(*)::int AS n FROM storage.objects WHERE bucket_id='imagenes-perfil'")).n, 1)
  await guardar('imagen', null)
  assert.equal((await propio()).imagen_ruta, null)
})

test('CU02 obtiene obras publicadas reales y excluye borradores u obras ajenas', async () => {
  for (const [autor, estado, titulo] of [[lector,'publicada','Mi obra'],[lector,'borrador','Borrador privado'],[otra,'publicada','Otra obra']]) {
    const obra = await primera('INSERT INTO obra(titulo,estado) VALUES ($1,$2) RETURNING id_obra', [titulo,estado])
    await db.query('INSERT INTO escrito(id_obra,id_autor) VALUES ($1,$2)', [obra.id_obra,autor])
  }
  await identidad(lector)
  assert.deepEqual((await propio()).obras_publicadas.map((obra) => obra.titulo), ['Mi obra'])
})

const basico = (campo, extra = {}) => {
  const datos = { nombre:'Nombre nuevo', apellido:'Apellido nuevo', telefono:'+54 1112345678', pais:'Argentina', provincia:'Buenos Aires', localidad:'La Plata', apodo:'aliasnuevo', direccion:'Calle nueva 123', fantasia:'Otro sello', sitio:'https://ejemplo.com', ...extra }
  return db.query('SELECT fn_actualizar_perfil_basico($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [campo,datos.nombre,datos.apellido,datos.telefono,datos.pais,datos.provincia,datos.localidad,datos.apodo,datos.direccion,datos.fantasia,datos.sitio])
}

test('CU02 basico cambia solo el campo elegido y conserva la unicidad del alias', async () => {
  await identidad(lector)
  await basico('nombre')
  assert.deepEqual(await primera('SELECT nombre,apellido FROM usuario WHERE id_usuario=$1',[lector]),{nombre:'Nombre nuevo',apellido:'Lopez'})
  await db.exec('SAVEPOINT alias')
  await assert.rejects(basico('apodo',{apodo:' ALIAS2 '}), /duplicate key/)
  await db.exec('ROLLBACK TO SAVEPOINT alias')
  assert.equal((await primera('SELECT apodo FROM lector_escritor WHERE id_usuario=$1',[lector])).apodo,'alias1')
})

test('CU02 editorial edita nombre comercial sin modificar razon social ni identidad personal', async () => {
  await alta(institucion,{tipo_usuario:'editorial',razon_social:'Legal SA',nombre_fantasia:'Sello original',cuit:'20123456789'})
  await db.query("UPDATE usuario SET estado='activo' WHERE id_usuario=$1",[institucion])
  await identidad(institucion)
  await basico('nombreFantasia')
  assert.equal((await publico(institucion)).nombre_publico,'Otro sello')
  await db.exec('SAVEPOINT nombre_personal')
  await assert.rejects(basico('nombre'), /no admite edicion/)
  await db.exec('ROLLBACK TO SAVEPOINT nombre_personal')
  assert.equal((await primera('SELECT razon_social FROM editorial WHERE id_usuario=$1',[institucion])).razon_social,'Legal SA')
})

test('CU02 sincroniza solo el correo confirmado por Auth y conserva el anterior mientras esta pendiente', async () => {
  await db.exec('ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_change text')
  await db.query('UPDATE auth.users SET email_change=$1 WHERE id=$2',['nuevo@ejemplo.com',lector])
  assert.equal((await primera('SELECT email FROM usuario WHERE id_usuario=$1',[lector])).email,`${lector}@ejemplo.com`)
  await db.query('UPDATE auth.users SET email=$1 WHERE id=$2',['nuevo@ejemplo.com',lector])
  assert.equal((await primera('SELECT email FROM usuario WHERE id_usuario=$1',[lector])).email,'nuevo@ejemplo.com')
  await identidad(lector)
  await assert.rejects(db.exec("UPDATE usuario SET email='otra@ejemplo.com'"),/permission denied/)
})

test('CU02 conflicto de correo revierte Auth y perfil en una sola transaccion', async () => {
  await db.exec('SAVEPOINT correo_duplicado')
  await assert.rejects(db.query('UPDATE auth.users SET email=$1 WHERE id=$2',[`${otra}@ejemplo.com`,lector]), /duplicate key/)
  await db.exec('ROLLBACK TO SAVEPOINT correo_duplicado')
  assert.equal((await primera('SELECT email FROM auth.users WHERE id=$1',[lector])).email,`${lector}@ejemplo.com`)
})
