import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

// Integra los SQL reales de main y CU02, incluida la migracion a ediciones.
// Complementa cu02Database.test.js, que conserva el modelo anterior compatible.
const db = new PGlite()
const lector = '00000000-0000-4000-8000-0000000000a1'
const biblioteca = '00000000-0000-4000-8000-0000000000b1'
const admin = '00000000-0000-4000-8000-0000000000c1'
let edicion
const primera = async (sql, valores = []) => (await db.query(sql, valores)).rows[0]
const leer = async (nombre) => (await readFile(new URL(`../../../database/${nombre}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
async function identidad(id, rol = 'authenticated') {
  await db.exec('RESET ROLE')
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [id ?? ''])
  await db.exec(`SET ROLE ${rol}`)
}
const baja = () => db.query('SELECT fn_cu02_desactivar_personal($1) AS resultado', [lector])

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(),bucket_id text,name text,owner_id text,PRIMARY KEY(bucket_id,name));
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
    GRANT USAGE ON SCHEMA public,auth,storage TO anon,authenticated,service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA storage TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
  `)
  await db.exec((await leer('schema_LEER_supabase.sql')).replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";[^\n]*/, ''))
  for (const archivo of ['vista_obra_busqueda.sql','fn_catalogar_libro.sql','fecha_publicacion_original.sql','orden_por_anio.sql',
    'ficha_obra_completa.sql','cu01_autenticacion_registro.sql','cu01_politicas_transversales.sql','cu01_cierre_seguridad.sql',
    'bibliotecas_cu08_cu16.sql','cu06_listas.sql','obra_ediciones.sql','bibliotecas_cu08_cu16.sql','cu01_permisos_solicitudes.sql',
    'cu02_perfil_basico.sql','cu02_perfil_publico.sql','cu02_catalogo_preferencias.sql','cu02_sincronizar_correo.sql','cu02_gestion_cuenta.sql',
    'cu02_recomendaciones_editorial.sql','cu02_resolucion_gestion.sql','cu02_quitar_imagen_null.sql']) await db.exec(await leer(archivo))
  const comunes = {politicas_aceptadas:'true',terminos_version:'MVP-1',privacidad_version:'MVP-1',telefono:'+54 1112345678',pais:'Argentina',provincia:'Buenos Aires',localidad:'La Plata'}
  for (const [id,datos] of [[lector,{tipo_usuario:'lector_escritor',nombre:'Alex',apellido:'Prueba',apodo:'integracion_cu02'}],
    [biblioteca,{tipo_usuario:'biblioteca',nombre_institucion:'Biblioteca de prueba',cuit:'30999999990',direccion:'Calle 1'}],
    [admin,{tipo_usuario:'lector_escritor',nombre:'Admin',apellido:'Prueba',apodo:'admin_cu02'}]]) {
    await db.query('INSERT INTO auth.users(id,email,raw_user_meta_data,email_confirmed_at) VALUES ($1,$2,$3,now())',[id,`${id}@ejemplo.com`,JSON.stringify({...comunes,...datos})])
  }
  await db.query("UPDATE usuario SET estado='activo' WHERE id_usuario=ANY($1)",[[lector,biblioteca]])
  await db.query("UPDATE usuario SET tipo_usuario='administrador',estado='activo' WHERE id_usuario=$1",[admin])
  const obra = await primera("INSERT INTO obra(titulo) VALUES ('Edición compartida de prueba') RETURNING id_obra")
  await db.query("INSERT INTO libro(id_obra,autor_texto) VALUES ($1,'Autor de prueba')",[obra.id_obra])
  edicion = (await primera("INSERT INTO edicion(id_obra,titulo) VALUES ($1,'Edición de prueba') RETURNING id_edicion",[obra.id_obra])).id_edicion
})
beforeEach(async () => { await db.exec('BEGIN') })
afterEach(async () => { await db.exec('ROLLBACK; RESET ROLE') })
after(async () => { await db.close() })

async function ejemplar() {
  await identidad(biblioteca)
  return (await primera("INSERT INTO ejemplar(id_biblioteca,id_edicion,codigo_interno) VALUES ($1,$2,'QA-CU02') RETURNING id_ejemplar",[biblioteca,edicion])).id_ejemplar
}
async function prestar(idEjemplar) {
  return (await primera('SELECT fn_registrar_prestamo($1,$2,CURRENT_DATE+7) AS id',[idEjemplar,lector])).id
}

test('CU02 y CU09: préstamo real por edición bloquea baja; devolución permite baja conservando historial',async () => {
  const idEjemplar = await ejemplar()
  const idPrestamo = await prestar(idEjemplar)
  await identidad(lector)
  assert.equal((await primera('SELECT fn_cu02_estado_gestion() AS datos')).datos.obligaciones.total_prestamos,1)
  await identidad(null,'service_role')
  await db.exec('SAVEPOINT antes_baja')
  await assert.rejects(baja(),/obligaciones pendientes/)
  await db.exec('ROLLBACK TO SAVEPOINT antes_baja')
  await identidad(biblioteca)
  await db.query('SELECT fn_registrar_devolucion($1)',[idPrestamo])
  await identidad(null,'service_role')
  assert.equal((await baja()).rows[0].resultado.cuenta_desactivada,true)
  await identidad(null,'postgres')
  assert.equal((await primera('SELECT estado FROM prestamo WHERE id_prestamo=$1',[idPrestamo])).estado,'devuelto')
  assert.equal((await primera('SELECT count(*)::int AS n FROM auth.users WHERE id=$1',[lector])).n,1)
  assert.equal((await primera('SELECT count(*)::int AS n FROM ejemplar WHERE id_ejemplar=$1',[idEjemplar])).n,1)
})

test('CU02 y CU09: sanción generada al devolver tarde impide baja aunque ya no haya préstamos abiertos',async () => {
  const idPrestamo = await prestar(await ejemplar())
  await identidad(null,'postgres')
  await db.query('UPDATE prestamo SET fecha_devolucion_estimada=CURRENT_DATE-2 WHERE id_prestamo=$1',[idPrestamo])
  await identidad(biblioteca)
  assert.equal((await primera('SELECT fn_registrar_devolucion($1) AS resultado',[idPrestamo])).resultado.dias_mora,2)
  await identidad(lector)
  const obligaciones = (await primera('SELECT fn_cu02_estado_gestion() AS datos')).datos.obligaciones
  assert.equal(obligaciones.total_prestamos,0)
  assert.equal(obligaciones.sanciones_vigentes,1)
  assert.equal(obligaciones.puede_desactivar,false)
  await identidad(null,'service_role')
  await assert.rejects(baja(),/obligaciones pendientes/)
})

test('CU02 y CU09: una baja previa impide nuevos préstamos tanto por RPC como por inserción directa',async () => {
  const idEjemplar = await ejemplar()
  await identidad(null,'service_role')
  await baja()
  await identidad(biblioteca)
  await db.exec('SAVEPOINT rpc_inactiva')
  await assert.rejects(prestar(idEjemplar),/cuenta no está activa/)
  await db.exec('ROLLBACK TO SAVEPOINT rpc_inactiva')
  await identidad(null,'postgres')
  await assert.rejects(db.query('INSERT INTO prestamo(id_ejemplar,id_lector,fecha_devolucion_estimada) VALUES ($1,$2,CURRENT_DATE+7)',[idEjemplar,lector]),/cuentas activas/)
})

async function pedir(tipo='modificacion_institucional') {
  await identidad(null,'service_role')
  const nuevos=tipo==='modificacion_institucional'?{nombre_verificado:'Biblioteca renovada',cuit:'20123456789'}:{}
  return (await primera('SELECT fn_cu02_solicitar_gestion($1,$2,$3,$4) AS id',[biblioteca,tipo,JSON.stringify(nuevos),'Prueba de integración'])).id
}
async function resolver(id,aprobar=true,administrador=admin){
  await identidad(null,'service_role')
  return (await primera('SELECT fn_cu02_resolver_gestion($1,$2,$3,$4) AS resultado',[administrador,id,aprobar,'Comentario para la institución'])).resultado
}

test('CU02 administración: aprueba datos verificados y actualiza registro de CUIT sin tocar altas CU16',async()=>{
  const id=await pedir()
  await identidad(admin)
  const antes=(await primera("SELECT md5(pg_get_functiondef('fn_resolver_solicitud_rol(integer,boolean)'::regprocedure)) AS huella")).huella
  assert.equal((await primera("SELECT fn_cu02_listar_gestiones('pendiente',0) AS lista")).lista.solicitudes[0].id_solicitud,id)
  assert.equal((await resolver(id)).estado,'aprobada')
  await identidad(null,'postgres')
  assert.deepEqual(await primera('SELECT nombre,cuit FROM biblioteca WHERE id_usuario=$1',[biblioteca]),{nombre:'Biblioteca renovada',cuit:'20123456789'})
  assert.equal((await primera('SELECT id_usuario FROM cuit_institucional WHERE cuit_normalizado=$1',['20123456789'])).id_usuario,biblioteca)
  assert.equal((await primera("SELECT md5(pg_get_functiondef('fn_resolver_solicitud_rol(integer,boolean)'::regprocedure)) AS huella")).huella,antes)
  await identidad(biblioteca)
  assert.equal((await primera('SELECT fn_cu02_estado_gestion() AS datos')).datos.solicitudes[0].comentario_resolucion,'Comentario para la institución')
})

test('CU02 administración: aislamiento, permiso de servidor y administrador activo obligatorios',async()=>{
  const id=await pedir()
  await identidad(lector)
  await db.exec('SAVEPOINT listado')
  await assert.rejects(db.exec('SELECT fn_cu02_listar_gestiones()'),/Solo Administración/)
  await db.exec('ROLLBACK TO SAVEPOINT listado; SAVEPOINT resolucion')
  await assert.rejects(db.query("SELECT fn_cu02_resolver_gestion($1,$2,true,'')",[admin,id]),/permission denied/)
  await db.exec('ROLLBACK TO SAVEPOINT resolucion')
  await identidad(null,'service_role')
  await db.exec('SAVEPOINT admin_invalido')
  await assert.rejects(resolver(id,true,lector),/administrador activo/)
  await db.exec('ROLLBACK TO SAVEPOINT admin_invalido')
  await identidad(null,'postgres')
  await db.query("UPDATE usuario SET estado='suspendido' WHERE id_usuario=$1",[admin])
  await assert.rejects(resolver(id),/administrador activo/)
})

test('CU02 administración: rechazo conserva datos y resolución duplicada no se aplica',async()=>{
  const id=await pedir()
  assert.equal((await resolver(id,false)).estado,'rechazada')
  await identidad(null,'postgres')
  assert.equal((await primera('SELECT nombre FROM biblioteca WHERE id_usuario=$1',[biblioteca])).nombre,'Biblioteca de prueba')
  await assert.rejects(resolver(id),/ya fue resuelta/)
})

test('CU02 administración: pedido desactualizado o CUIT ocupado no modifica datos ni resolución',async()=>{
  const id=await pedir()
  await identidad(null,'postgres')
  await db.query("UPDATE biblioteca SET nombre='Otro nombre actual' WHERE id_usuario=$1",[biblioteca])
  await db.exec('SAVEPOINT desactualizado')
  await assert.rejects(resolver(id),/datos verificados cambiaron/)
  await db.exec('ROLLBACK TO SAVEPOINT desactualizado')
  await identidad(null,'postgres')
  await db.query("UPDATE biblioteca SET nombre='Biblioteca de prueba' WHERE id_usuario=$1",[biblioteca])
  const otra='00000000-0000-4000-8000-0000000000d1'
  const metadata={tipo_usuario:'editorial',razon_social:'Otra SA',nombre_fantasia:'Otro sello',cuit:'20123456789',politicas_aceptadas:'true',terminos_version:'MVP-1',privacidad_version:'MVP-1',telefono:'+54 1112345678',pais:'Argentina',provincia:'Buenos Aires',localidad:'La Plata'}
  await db.query('INSERT INTO auth.users(id,email,raw_user_meta_data,email_confirmed_at) VALUES ($1,$2,$3,now())',[otra,`${otra}@ejemplo.com`,JSON.stringify(metadata)])
  await db.exec('SAVEPOINT ocupado')
  await assert.rejects(resolver(id),/CUIT ya está asociado/)
  await db.exec('ROLLBACK TO SAVEPOINT ocupado')
  await identidad(null,'postgres')
  assert.equal((await primera('SELECT estado FROM solicitud_gestion_cuenta WHERE id_solicitud=$1',[id])).estado,'pendiente')
})

test('CU02 administración: obligaciones posteriores bloquean baja y reintento no duplica resolución o aviso',async()=>{
  const id=await pedir('desactivacion_institucional')
  const prestamo=await prestar(await ejemplar())
  await db.exec('SAVEPOINT obligaciones_nuevas')
  await assert.rejects(resolver(id),/obligaciones pendientes/)
  await db.exec('ROLLBACK TO SAVEPOINT obligaciones_nuevas')
  await identidad(biblioteca)
  await db.query('SELECT fn_registrar_devolucion($1)',[prestamo])
  const primeraRespuesta=await resolver(id)
  assert.equal(primeraRespuesta.desactivar_auth,true)
  assert.equal(primeraRespuesta.ya_resuelta,false)
  assert.equal((await resolver(id)).ya_resuelta,true)
  await identidad(null,'postgres')
  assert.equal((await primera('SELECT estado FROM usuario WHERE id_usuario=$1',[biblioteca])).estado,'baja')
  assert.equal((await primera("SELECT count(*)::int AS n FROM notificacion WHERE id_usuario_destino=$1 AND contenido='Administración aprobó tu solicitud de gestión de cuenta.'",[biblioteca])).n,1)
  assert.equal((await primera('SELECT count(*)::int AS n FROM prestamo WHERE id_prestamo=$1',[prestamo])).n,1)
})

test('CU02 administración: actualizar razón social editorial conserva nombre comercial y libera la reserva anterior',async()=>{
  const editorial='00000000-0000-4000-8000-0000000000e1'
  const metadata={tipo_usuario:'editorial',razon_social:'Editorial original SA',nombre_fantasia:'Sello persistente',cuit:'20555555555',politicas_aceptadas:'true',terminos_version:'MVP-1',privacidad_version:'MVP-1',telefono:'+54 1112345678',pais:'Argentina',provincia:'Buenos Aires',localidad:'La Plata'}
  await db.query('INSERT INTO auth.users(id,email,raw_user_meta_data,email_confirmed_at) VALUES ($1,$2,$3,now())',[editorial,`${editorial}@ejemplo.com`,JSON.stringify(metadata)])
  await db.query("UPDATE usuario SET estado='activo' WHERE id_usuario=$1",[editorial])
  await identidad(null,'service_role')
  const id=(await primera("SELECT fn_cu02_solicitar_gestion($1,'modificacion_institucional',$2,'') AS id",[editorial,JSON.stringify({nombre_verificado:'Nueva razón SA',cuit:'20123456789'})])).id
  await resolver(id)
  await identidad(null,'postgres')
  assert.deepEqual(await primera('SELECT razon_social,nombre_fantasia,cuit FROM editorial WHERE id_usuario=$1',[editorial]),{razon_social:'Nueva razón SA',nombre_fantasia:'Sello persistente',cuit:'20123456789'})
  assert.equal((await primera("SELECT count(*)::int AS n FROM cuit_institucional WHERE cuit_normalizado='20555555555'")).n,0)
  assert.equal((await primera("SELECT id_usuario FROM cuit_institucional WHERE cuit_normalizado='20123456789'")).id_usuario,editorial)
})
