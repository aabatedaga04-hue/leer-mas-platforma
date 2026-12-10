import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

// PostgreSQL real en WASM. Solo auth/storage son fixtures del proveedor;
// se ejecutan el esquema del equipo y los tres scripts CU01 sin reescribirlos.
const db = new PGlite()
const idLector = '00000000-0000-4000-8000-000000000001'
const idOtra = '00000000-0000-4000-8000-000000000002'
const idAdmin = '00000000-0000-4000-8000-000000000003'
const datos = (extra = {}) => ({
  tipo_usuario: 'lector_escritor', nombre: 'Alex', apellido: 'Lopez', apodo: 'alex',
  telefono: '+54 1112345678', pais: 'Argentina', provincia: 'Buenos Aires', localidad: 'La Plata',
  politicas_aceptadas: 'true', terminos_version: 'MVP-1', privacidad_version: 'MVP-1', ...extra,
})
const alta = (id, metadata = datos(), confirmado = null) => db.query(
  'INSERT INTO auth.users (id,email,raw_user_meta_data,email_confirmed_at) VALUES ($1,$2,$3,$4)',
  [id, `${id}@ejemplo.com`, JSON.stringify(metadata), confirmado],
)
const identidad = async (id, rol = 'authenticated') => {
  await db.exec('RESET ROLE')
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id ?? ''])
  await db.exec(`SET ROLE ${rol}`)
}
const primera = async (sql, parametros = []) => (await db.query(sql, parametros)).rows[0]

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
  // gen_random_uuid() es nativa en este motor; pgcrypto no esta empaquetada.
  const base = await readFile(new URL('../../../database/schema_LEER_supabase.sql', import.meta.url), 'utf8')
  await db.exec(base.replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";[^\n]*/, ''))
  for (const archivo of ['vista_obra_busqueda.sql', 'fn_catalogar_libro.sql', 'fecha_publicacion_original.sql', 'orden_por_anio.sql', 'ficha_obra_completa.sql']) {
    await db.exec(await readFile(new URL(`../../../database/${archivo}`, import.meta.url), 'utf8'))
  }
  for (const archivo of ['cu01_autenticacion_registro.sql', 'cu01_politicas_transversales.sql', 'cu01_cierre_seguridad.sql']) {
    await db.exec(await readFile(new URL(`../../../database/${archivo}`, import.meta.url), 'utf8'))
  }
  await db.exec(await readFile(new URL('../../../database/cu01_verificar_despliegue.sql', import.meta.url), 'utf8'))
})
beforeEach(async () => { await db.exec('BEGIN') })
afterEach(async () => { await db.exec('ROLLBACK; RESET ROLE') })
after(async () => { await db.close() })

// Ejecuta las RPC existentes de CU16 como contrato, sin agregarlas al despliegue CU01.
const permisosSolicitudes = async () => {
  const sql = await readFile(new URL('../../../database/cu01_permisos_solicitudes.sql', import.meta.url), 'utf8')
  await db.exec(sql.replace(/^\s*(BEGIN|COMMIT);\s*$/gm, ''))
}
const contratoCu16 = async () => {
  // Git para Windows puede escribir CRLF; la fuente remota auditada usa LF.
  // Normalizar solo el fixture conserva la comparacion real de las huellas SQL.
  await db.exec((await readFile(new URL('./fixtures/cu16-contrato-remoto.sql', import.meta.url), 'utf8')).replace(/\r\n/g, '\n'))
}

test('ajuste de permisos es opcional si CU16 no esta instalado', async () => {
  await permisosSolicitudes()
  assert.equal((await primera("SELECT to_regprocedure('public.fn_resolver_solicitud_rol(integer,boolean)') AS funcion")).funcion, null)
})

test('las RPC administrativas conservan acceso autenticado y rechazan anon por privilegios', async () => {
  await contratoCu16()
  await permisosSolicitudes()
  await permisosSolicitudes()
  for (const firma of ['fn_listar_solicitudes_rol(estado_solicitud_enum)', 'fn_resolver_solicitud_rol(integer,boolean)']) {
    assert.deepEqual(await primera('SELECT has_function_privilege(\'anon\',$1,\'EXECUTE\') AS anon, has_function_privilege(\'authenticated\',$1,\'EXECUTE\') AS autenticado', [firma]), { anon: false, autenticado: true })
  }
  await identidad(null, 'anon')
  await assert.rejects(db.exec('SELECT * FROM fn_listar_solicitudes_rol(NULL)'), { code: '42501' })
})

test('el ajuste se detiene si CU16 cambio su implementacion despues de la auditoria', async () => {
  await contratoCu16()
  await db.exec("CREATE OR REPLACE FUNCTION public.fn_resolver_solicitud_rol(p_id_solicitud integer,p_aprobar boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END; $$")
  await assert.rejects(permisosSolicitudes(), /cambio desde la auditoria/)
})

test('lector autenticado no puede listar ni resolver solicitudes aunque la RPC sea invocable', async () => {
  await contratoCu16()
  await permisosSolicitudes()
  await alta(idLector)
  await identidad(idLector)
  await db.exec('SAVEPOINT antes_listado')
  await assert.rejects(db.exec('SELECT * FROM fn_listar_solicitudes_rol(NULL)'), { code: '42501' })
  await db.exec('ROLLBACK TO SAVEPOINT antes_listado; SAVEPOINT antes_resolver')
  await assert.rejects(db.exec('SELECT fn_resolver_solicitud_rol(-1,true)'), { code: '42501' })
  await db.exec('ROLLBACK TO SAVEPOINT antes_resolver')
})

test('contrato administrativo lista y resuelve una editorial sin perder identidad institucional', async () => {
  await contratoCu16()
  await permisosSolicitudes()
  await alta(idAdmin, datos({ apodo: 'admin' }))
  await db.query("UPDATE usuario SET tipo_usuario='administrador',estado='activo' WHERE id_usuario=$1", [idAdmin])
  await alta(idOtra, datos({ tipo_usuario: 'editorial', cuit: '20123456789', razon_social: 'Sur SA', nombre_fantasia: 'Ediciones Sur' }))
  await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [idOtra])
  const solicitud = await primera("INSERT INTO solicitud_rol(id_usuario,tipo_rol) VALUES ($1,'editorial') RETURNING id_solicitud", [idOtra])
  for (const n of [1, 2]) await db.query("INSERT INTO documento_solicitud_rol(id_solicitud,id_usuario,ruta_storage,nombre_original,tamano_bytes) VALUES ($1,$2,$3,'prueba.pdf',20)", [solicitud.id_solicitud, idOtra, `${idOtra}/${n}.pdf`])
  await identidad(idAdmin)
  const pendiente = await primera("SELECT nombre,razon_social,jsonb_array_length(documentos) AS documentos FROM fn_listar_solicitudes_rol('pendiente')")
  assert.deepEqual(pendiente, { nombre: 'Ediciones Sur', razon_social: 'Sur SA', documentos: 2 })
  await db.query('SELECT fn_resolver_solicitud_rol($1,true)', [solicitud.id_solicitud])
  await db.exec('RESET ROLE')
  assert.equal((await primera('SELECT estado FROM usuario WHERE id_usuario=$1', [idOtra])).estado, 'activo')
  assert.equal((await primera('SELECT count(*)::int AS total FROM notificacion WHERE id_usuario_destino=$1', [idOtra])).total, 1)
})

test('actualizacion de version previa valida su huella y conserva cuentas existentes', async () => {
  await alta(idLector)
  // La huella auditada se calculo con LF; Git para Windows puede escribir CRLF.
  const previo = await readFile(new URL('./fixtures/cu01-perfil-previo.sql', import.meta.url), 'utf8')
  await db.exec(previo.replace(/\r\n/g, '\n'))
  const actualizacion = await readFile(new URL('../../../database/cu01_actualizacion_version_previa.sql', import.meta.url), 'utf8')
  await db.exec(actualizacion.replace(/^\s*(BEGIN|COMMIT);\s*$/gm, ''))
  assert.equal((await primera('SELECT count(*)::int AS total FROM usuario')).total, 1)
})

test('actualizacion se detiene si otro integrante cambio la funcion despues de auditarla', async () => {
  const actualizacion = await readFile(new URL('../../../database/cu01_actualizacion_version_previa.sql', import.meta.url), 'utf8')
  await assert.rejects(db.exec(actualizacion.replace(/^\s*(BEGIN|COMMIT);\s*$/gm, '')), /cambio desde la auditoria/)
})

test('alta personal crea perfil y alias; verificar correo activa solo al lector', async () => {
  await alta(idLector)
  assert.equal((await primera('SELECT estado FROM usuario')).estado, 'pendiente')
  await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [idLector])
  assert.equal((await primera('SELECT estado FROM usuario')).estado, 'activo')
  assert.equal((await primera('SELECT apodo FROM lector_escritor')).apodo, 'alex')
})

test('alta no permite elegir administrador desde metadatos del navegador', async () => {
  await assert.rejects(alta(idLector, datos({ tipo_usuario: 'administrador' })), /Tipo de usuario no permitido/)
})

test('alta rechaza cuenta personal incompleta', async () => {
  await assert.rejects(alta(idLector, datos({ apellido: '' })), /nombre y el apellido/)
})

test('alta exige aceptacion y version vigente de politicas', async () => {
  await assert.rejects(alta(idLector, datos({ politicas_aceptadas: 'false' })), /aceptar los terminos/)
})

test('alta exige ubicacion y telefono tambien al invocar Auth directamente', async () => {
  await assert.rejects(alta(idLector, datos({ provincia: '' })), /telefono y ubicacion/)
})

test('alias es unico sin distinguir mayusculas ni espacios', async () => {
  await alta(idLector)
  await assert.rejects(alta(idOtra, datos({ apodo: ' ALEX ' })), /duplicate key/)
})

test('biblioteca representa exclusivamente a la institucion y queda pendiente tras verificar correo', async () => {
  await alta(idLector, datos({ tipo_usuario: 'biblioteca', cuit: '20123456789', nombre_institucion: 'Biblioteca Sur', direccion: 'Calle 1' }))
  await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [idLector])
  assert.deepEqual(await primera('SELECT estado,nombre,apellido FROM usuario'), { estado: 'pendiente', nombre: null, apellido: null })
  assert.equal((await primera('SELECT nombre FROM biblioteca')).nombre, 'Biblioteca Sur')
})

test('CUIT no se repite entre biblioteca y editorial', async () => {
  await alta(idLector, datos({ tipo_usuario: 'biblioteca', cuit: '20123456789', nombre_institucion: 'Sur', direccion: 'Calle 1' }))
  await assert.rejects(alta(idOtra, datos({ tipo_usuario: 'editorial', cuit: '20-12345678-9', razon_social: 'Sur SA', nombre_fantasia: 'Sur' })), /duplicate key/)
})

test('sesion propia no puede cambiar estado ni rol', async () => {
  await alta(idLector)
  await identidad(idLector)
  await assert.rejects(db.exec("UPDATE usuario SET estado='activo'"), /permission denied/)
})

test('cuenta activa no puede modificar puntos directamente', async () => {
  await alta(idLector)
  await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [idLector])
  await identidad(idLector)
  await assert.rejects(db.exec('UPDATE lector_escritor SET puntos_desafio=999'), /permission denied/)
})

test('perfiles privados no son legibles desde otra cuenta', async () => {
  await alta(idLector)
  await alta(idOtra, datos({ apodo: 'otra' }))
  await identidad(idLector)
  const { rows } = await db.query('SELECT id_usuario FROM usuario')
  assert.deepEqual(rows, [{ id_usuario: idLector }])
})

test('pendiente no puede crear su propia solicitud desde el navegador', async () => {
  await alta(idLector)
  await identidad(idLector)
  assert.equal((await primera('SELECT public.fn_usuario_activo() AS activo')).activo, false)
  await assert.rejects(db.exec("INSERT INTO solicitud_rol(id_usuario,tipo_rol) VALUES (auth.uid(),'biblioteca')"), /permission denied/)
})

test('pendiente no puede crear reseñas mediante acceso directo a la tabla', async () => {
  await alta(idLector)
  const obra = await primera("INSERT INTO obra(titulo) VALUES ('Obra de prueba') RETURNING id_obra")
  await identidad(idLector)
  await assert.rejects(db.query('INSERT INTO resena(id_usuario,id_obra,calificacion) VALUES ($1,$2,5)', [idLector, obra.id_obra]), /row-level security/)
})

test('RPC de catalogo de main no permite eludir el bloqueo de cuentas pendientes', async () => {
  await alta(idLector)
  await identidad(idLector)
  await assert.rejects(db.exec("SELECT fn_catalogar_libro('google-test','Libro de prueba',null,null,null,null,null,null,null,null,null)"), /no esta habilitada/)
})

test('cuenta activa conserva la catalogacion existente en main', async () => {
  await alta(idLector)
  await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [idLector])
  await identidad(idLector)
  assert.ok((await primera("SELECT fn_catalogar_libro('google-test','Libro de prueba',null,null,null,null,null,null,null,null,null) AS id")).id)
})

test('documentos privados solo se leen por solicitante y administrador', async () => {
  await alta(idLector, datos({ tipo_usuario: 'biblioteca', cuit: '20123456789', nombre_institucion: 'Sur', direccion: 'Calle 1' }))
  await alta(idOtra, datos({ apodo: 'otra' }))
  await alta(idAdmin, datos({ apodo: 'admin' }))
  await db.query("UPDATE usuario SET tipo_usuario='administrador',estado='activo' WHERE id_usuario=$1", [idAdmin])
  const solicitud = await primera("INSERT INTO solicitud_rol(id_usuario,tipo_rol) VALUES ($1,'biblioteca') RETURNING id_solicitud", [idLector])
  await db.query("INSERT INTO documento_solicitud_rol(id_solicitud,id_usuario,ruta_storage,nombre_original,tamano_bytes) VALUES ($1,$2,$3,'doc.pdf',20)", [solicitud.id_solicitud, idLector, `${idLector}/doc.pdf`])
  await identidad(idOtra)
  assert.equal((await primera('SELECT count(*)::int AS total FROM documento_solicitud_rol')).total, 0)
  await identidad(idLector)
  assert.equal((await primera('SELECT count(*)::int AS total FROM documento_solicitud_rol')).total, 1)
  await identidad(idAdmin)
  assert.equal((await primera('SELECT count(*)::int AS total FROM documento_solicitud_rol')).total, 1)
})

test('administracion no puede aprobar una institucion sin dos documentos y correo verificado', async () => {
  await alta(idLector, datos({ tipo_usuario: 'biblioteca', cuit: '20123456789', nombre_institucion: 'Sur', direccion: 'Calle 1' }))
  await db.query("INSERT INTO solicitud_rol(id_usuario,tipo_rol) VALUES ($1,'biblioteca')", [idLector])
  await assert.rejects(db.exec("UPDATE solicitud_rol SET estado='aprobada'"), /correo verificado y dos documentos/)
})

test('resolucion completa activa la institucion y genera notificacion', async () => {
  await alta(idAdmin, datos({ apodo: 'admin' }))
  await db.query("UPDATE usuario SET tipo_usuario='administrador',estado='activo' WHERE id_usuario=$1", [idAdmin])
  await alta(idLector, datos({ tipo_usuario: 'editorial', cuit: '20123456789', razon_social: 'Sur SA', nombre_fantasia: 'Sur' }))
  await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [idLector])
  const solicitud = await primera("INSERT INTO solicitud_rol(id_usuario,tipo_rol) VALUES ($1,'editorial') RETURNING id_solicitud", [idLector])
  for (const n of [1, 2]) {
    await db.query("INSERT INTO documento_solicitud_rol(id_solicitud,id_usuario,ruta_storage,nombre_original,tamano_bytes) VALUES ($1,$2,$3,'doc.pdf',20)", [solicitud.id_solicitud, idLector, `${idLector}/${n}.pdf`])
  }
  await identidad(idAdmin)
  await db.exec("UPDATE solicitud_rol SET estado='aprobada'")
  await db.exec('RESET ROLE')
  assert.equal((await primera('SELECT estado FROM usuario WHERE id_usuario=$1', [idLector])).estado, 'activo')
  assert.equal((await primera('SELECT count(*)::int AS total FROM notificacion WHERE id_usuario_destino=$1', [idLector])).total, 1)
  assert.equal((await primera('SELECT id_admin_resuelve FROM solicitud_rol')).id_admin_resuelve, idAdmin)
})

test('bucket es privado, solo PDF y limite de 10 MB', async () => {
  assert.deepEqual(await primera("SELECT public,file_size_limit::int,allowed_mime_types FROM storage.buckets WHERE id='documentacion-institucional'"),
    { public: false, file_size_limit: 10485760, allowed_mime_types: ['application/pdf'] })
})

test('solicitud y dos documentos se guardan juntos mediante RPC del servidor', async () => {
  await alta(idLector, datos({ tipo_usuario: 'biblioteca', cuit: '20123456789', nombre_institucion: 'Sur', direccion: 'Calle 1' }))
  const documentos = []
  for (const n of [1, 2]) {
    const ruta = `${idLector}/${n}.pdf`
    await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ('documentacion-institucional',$1)", [ruta])
    documentos.push({ ruta_storage: ruta, nombre_original: `${n}.pdf`, mime_type: 'application/pdf', tamano_bytes: 20 })
  }
  await identidad(null, 'service_role')
  const solicitud = await primera('SELECT public.fn_finalizar_registro_institucional($1,$2) AS id', [idLector, JSON.stringify(documentos)])
  await db.exec('RESET ROLE')
  assert.equal((await primera('SELECT count(*)::int AS total FROM documento_solicitud_rol WHERE id_solicitud=$1', [solicitud.id])).total, 2)
})

test('RPC rechaza documento ajeno y revierte tambien la solicitud', async () => {
  await alta(idLector, datos({ tipo_usuario: 'biblioteca', cuit: '20123456789', nombre_institucion: 'Sur', direccion: 'Calle 1' }))
  await db.exec('SAVEPOINT antes_rpc')
  const documento = { ruta_storage: `${idOtra}/doc.pdf`, mime_type: 'application/pdf', tamano_bytes: 20 }
  await assert.rejects(db.query('SELECT public.fn_finalizar_registro_institucional($1,$2)', [idLector, JSON.stringify([documento, documento])]), /documentos no es valido/)
  await db.exec('ROLLBACK TO SAVEPOINT antes_rpc')
  assert.equal((await primera('SELECT count(*)::int AS total FROM solicitud_rol')).total, 0)
})

test('cliente autenticado no puede invocar la RPC administrativa', async () => {
  await alta(idLector)
  await identidad(idLector)
  await assert.rejects(db.query('SELECT public.fn_finalizar_registro_institucional($1,$2)', [idLector, '[]']), /permission denied/)
})

test('lectura de archivos aplica propiedad del usuario y no solo una URL dificil de adivinar', async () => {
  await alta(idLector)
  await alta(idOtra, datos({ apodo: 'otra' }))
  await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ('documentacion-institucional',$1)", [`${idLector}/privado.pdf`])
  await identidad(idOtra)
  assert.equal((await primera('SELECT count(*)::int AS total FROM storage.objects')).total, 0)
  await identidad(idLector)
  assert.equal((await primera('SELECT count(*)::int AS total FROM storage.objects')).total, 1)
})
