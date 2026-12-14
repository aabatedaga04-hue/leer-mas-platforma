import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { setTimeout as pausa } from 'node:timers/promises'
import { before, beforeEach, test } from 'node:test'

// Solo PostgreSQL efimero de CI: nunca apuntar estas pruebas a leer-mas-db.
const conexion=process.env.CU02_POSTGRES_TEST_URL
const lector='00000000-0000-4000-8000-0000000000a1'
const biblioteca='00000000-0000-4000-8000-0000000000b1'
const admin='00000000-0000-4000-8000-0000000000c1'
let idEjemplar
function proceso(sql){
  const hijo=spawn('psql',['-X','-A','-t','-q','-v','ON_ERROR_STOP=1','-d',conexion],{stdio:['pipe','pipe','pipe']})
  let salida='',error='';const pendientes=[]
  const temporizador=setTimeout(()=>hijo.kill(),15000)
  hijo.stdout.on('data',datos=>{salida+=datos;for(const esperar of pendientes)if(salida.includes(esperar.marca))esperar.resolver()})
  hijo.stderr.on('data',datos=>{error+=datos})
  const fin=new Promise(resolve=>{
    hijo.on('error',fallo=>{clearTimeout(temporizador);resolve({codigo:1,salida,error:fallo.message})})
    hijo.on('close',codigo=>{clearTimeout(temporizador);resolve({codigo,salida,error});for(const esperar of pendientes)if(!salida.includes(esperar.marca))esperar.rechazar(new Error('La sesión de preparación no alcanzó el punto de coordinación. '+error))})
  })
  hijo.stdin.on('error',()=>{})
  hijo.stdin.end(sql)
  return {fin,marca:marca=>salida.includes(marca)?Promise.resolve():new Promise((resolver,rechazar)=>pendientes.push({marca,resolver,rechazar}))}
}
async function ejecutar(sql){const r=await proceso(sql).fin;assert.equal(r.codigo,0,r.error);return r.salida.trim()}
const autenticar=(id,rol='authenticated')=>`SELECT set_config('request.jwt.claim.sub','${id}',true); SET LOCAL ROLE ${rol};`
// El id se obtiene de la fixture, no de datos del proyecto compartido.
const sqlPrestamo=()=>`SELECT fn_registrar_prestamo(${idEjemplar},'${lector}',CURRENT_DATE+7);`
async function comprobarEspera(firma){
  // Prueba solapamiento real, no solo dos operaciones ejecutadas en orden.
  for(let intento=0;intento<20;intento++){
    const cantidad=Number(await ejecutar(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND position('${firma}' in query)>0;`))
    if(cantidad>0)return
    await pausa(30)
  }
  assert.fail('No se observó la segunda conexión esperando el bloqueo de la primera')
}

before(async()=>{
  if(!conexion)return
  const destino=new URL(conexion)
  assert.ok(['localhost','127.0.0.1','::1','[::1]'].includes(destino.hostname),'Solo se admite PostgreSQL de CI en loopback')
  assert.equal(destino.pathname,'/cu02_concurrencia','La base debe ser la fixture exclusiva de CI')
  assert.equal(destino.search,'','No se admiten opciones que redirijan la conexión')
  assert.equal(destino.hash,'')
  await ejecutar(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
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
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;`)
  for(const nombre of ['schema_LEER_supabase.sql','vista_obra_busqueda.sql','fn_catalogar_libro.sql','fecha_publicacion_original.sql',
    'orden_por_anio.sql','ficha_obra_completa.sql','cu01_autenticacion_registro.sql','cu01_politicas_transversales.sql','cu01_cierre_seguridad.sql',
    'bibliotecas_cu08_cu16.sql','cu06_listas.sql','obra_ediciones.sql','bibliotecas_cu08_cu16.sql','cu01_permisos_solicitudes.sql',
    'cu02_perfil_basico.sql','cu02_perfil_publico.sql','cu02_catalogo_preferencias.sql','cu02_gestion_cuenta.sql','cu02_resolucion_gestion.sql',
    'cu02_quitar_imagen_null.sql']){
    await ejecutar((await readFile(new URL(`../../../database/${nombre}`,import.meta.url),'utf8')).replace(/\r\n/g,'\n'))
  }
  const comunes={politicas_aceptadas:'true',terminos_version:'MVP-1',privacidad_version:'MVP-1',telefono:'+54 1112345678',pais:'Argentina',provincia:'Buenos Aires',localidad:'La Plata'}
  for(const [id,datos] of [[lector,{tipo_usuario:'lector_escritor',nombre:'Lector',apellido:'QA',apodo:'lector_concurrencia'}],
    [biblioteca,{tipo_usuario:'biblioteca',nombre_institucion:'Biblioteca QA',cuit:'30999999990',direccion:'Calle 1'}],
    [admin,{tipo_usuario:'lector_escritor',nombre:'Admin',apellido:'QA',apodo:'admin_concurrencia'}]]){
    const metadatos=JSON.stringify({...comunes,...datos}).replaceAll("'","''")
    await ejecutar(`INSERT INTO auth.users(id,email,raw_user_meta_data,email_confirmed_at) VALUES('${id}','${id}@example.invalid','${metadatos}',now());`)
  }
  await ejecutar(`UPDATE usuario SET estado='activo'; UPDATE usuario SET tipo_usuario='administrador' WHERE id_usuario='${admin}';
    WITH nueva AS(INSERT INTO obra(titulo) VALUES('Obra QA concurrencia') RETURNING id_obra) INSERT INTO libro(id_obra,autor_texto) SELECT id_obra,'Autor QA' FROM nueva;
    INSERT INTO edicion(id_obra,titulo) SELECT id_obra,'Edición QA' FROM libro;
    INSERT INTO ejemplar(id_biblioteca,id_edicion,codigo_interno) SELECT '${biblioteca}',id_edicion,'QA-CONCURRENCIA' FROM edicion;`)
  idEjemplar=Number(await ejecutar('SELECT id_ejemplar FROM ejemplar;'))
  assert.ok(Number.isSafeInteger(idEjemplar)&&idEjemplar>0)
})
beforeEach(async()=>{
  if(conexion)await ejecutar("DELETE FROM sancion; DELETE FROM prestamo; DELETE FROM solicitud_gestion_cuenta; DELETE FROM notificacion; UPDATE usuario SET estado='activo'; UPDATE ejemplar SET estado='disponible';")
})

test('PostgreSQL CU02: préstamo concurrente confirmado primero impide baja personal',{skip:!conexion,timeout:30000},async()=>{
  const prestamo=proceso(`BEGIN; ${autenticar(biblioteca)} ${sqlPrestamo()} SELECT 'PRESTAMO_LISTO'; SELECT pg_sleep(3); COMMIT;`)
  await prestamo.marca('PRESTAMO_LISTO')
  const baja=proceso(`BEGIN; SET LOCAL ROLE service_role; SELECT fn_cu02_desactivar_personal('${lector}'); COMMIT;`)
  await comprobarEspera('fn_cu02_desactivar_personal(')
  assert.equal((await prestamo.fin).codigo,0)
  const resultado=await baja.fin
  assert.notEqual(resultado.codigo,0)
  assert.match(resultado.error,/obligaciones pendientes/)
  assert.equal(await ejecutar(`SELECT estado FROM usuario WHERE id_usuario='${lector}'; SELECT count(*) FROM prestamo;`),'activo\n1')
})

test('PostgreSQL CU02: baja personal confirmada primero impide préstamo que esperaba bloqueo',{skip:!conexion,timeout:30000},async()=>{
  const baja=proceso(`BEGIN; SET LOCAL ROLE service_role; SELECT fn_cu02_desactivar_personal('${lector}'); SELECT 'BAJA_LISTA'; SELECT pg_sleep(3); COMMIT;`)
  await baja.marca('BAJA_LISTA')
  const prestamo=proceso(`BEGIN; ${autenticar(biblioteca)} ${sqlPrestamo()} COMMIT;`)
  await comprobarEspera('fn_registrar_prestamo(')
  assert.equal((await baja.fin).codigo,0)
  const resultado=await prestamo.fin
  assert.notEqual(resultado.codigo,0)
  assert.match(resultado.error,/cuentas activas|cuenta no está activa/)
  assert.equal(await ejecutar(`SELECT estado FROM usuario WHERE id_usuario='${lector}'; SELECT count(*) FROM prestamo;`),'baja\n0')
})

test('PostgreSQL CU02: aprobación de baja institucional y préstamo no pueden confirmarse juntos',{skip:!conexion,timeout:30000},async()=>{
  const id=Number(await ejecutar(`SELECT fn_cu02_solicitar_gestion('${biblioteca}','desactivacion_institucional','{}','');`))
  const baja=proceso(`BEGIN; SET LOCAL ROLE service_role; SELECT fn_cu02_resolver_gestion('${admin}',${id},true,'Prueba QA'); SELECT 'INSTITUCION_LISTA'; SELECT pg_sleep(3); COMMIT;`)
  await baja.marca('INSTITUCION_LISTA')
  const prestamo=proceso(`BEGIN; ${autenticar(biblioteca)} ${sqlPrestamo()} COMMIT;`)
  await comprobarEspera('fn_registrar_prestamo(')
  assert.equal((await baja.fin).codigo,0)
  const resultado=await prestamo.fin
  assert.notEqual(resultado.codigo,0)
  assert.match(resultado.error,/cuentas activas|biblioteca activa/)
  assert.equal(await ejecutar(`SELECT estado FROM usuario WHERE id_usuario='${biblioteca}'; SELECT count(*) FROM prestamo; SELECT estado FROM solicitud_gestion_cuenta WHERE id_solicitud=${id};`),'baja\n0\naprobada')
})
