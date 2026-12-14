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
    'cu02_perfil_publico.sql','cu02_catalogo_preferencias.sql','cu02_sincronizar_correo.sql','cu02_gestion_cuenta.sql','cu02_recomendaciones_editorial.sql',
    'cu02_quitar_imagen_null.sql']) await db.exec(await sql(archivo))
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

test('CU02 quitar imagen admite NULL SQL de RPC y null JSON sin modificar otra cuenta', async () => {
  const ruta = `${lector}/11111111-1111-4111-8111-111111111111.png`
  const rutaAjena = `${otra}/22222222-2222-4222-8222-222222222222.png`
  await identidad(otra)
  await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ('imagenes-perfil',$1)", [rutaAjena])
  await guardar('imagen', rutaAjena)
  await identidad(lector)
  await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ('imagenes-perfil',$1)", [ruta])
  await guardar('biografia', 'Conservar mi presentación')
  for (const valorNulo of [null, 'null']) {
    await guardar('imagen', ruta)
    // No usar guardar(): JSON.stringify(null) ocultaba el NULL SQL que envía RPC.
    await db.query('SELECT public.fn_actualizar_perfil_publico($1,$2::jsonb)', ['imagen', valorNulo])
    assert.equal((await propio()).imagen_ruta, null)
    assert.equal((await propio()).biografia, 'Conservar mi presentación')
    // La RPC desvincula; Storage se limpia después, desde el servicio existente.
    assert.equal((await primera("SELECT count(*)::int AS n FROM storage.objects WHERE name=$1", [ruta])).n, 1)
  }
  for (const invalido of ['null', '', false, 0, {}, []]) {
    await rechaza('imagen', invalido, /imagen/)
  }
  await identidad(otra)
  assert.equal((await propio()).imagen_ruta, rutaAjena)
  const seguridad = () => primera("SELECT proacl::text AS permisos, proowner, prosecdef, proconfig, md5(pg_get_functiondef(oid)) AS huella FROM pg_proc WHERE oid='public.fn_actualizar_perfil_publico(text,jsonb)'::regprocedure")
  const antes = await seguridad()
  await identidad(null, 'postgres')
  await db.exec((await sql('cu02_quitar_imagen_null.sql')).replace(/^\s*(BEGIN|COMMIT);\s*$/gm, ''))
  assert.deepEqual(await seguridad(), antes)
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

const desactivar = () => db.query('SELECT fn_cu02_desactivar_personal($1) AS resultado',[lector])
const solicitar = (tipo='modificacion_institucional',datos={nombre_verificado:'Nueva institución',cuit:'20987654321'}) => db.query('SELECT fn_cu02_solicitar_gestion($1,$2,$3,$4) AS id',[institucion,tipo,JSON.stringify(datos),'Cambio solicitado'])
async function bibliotecaActiva() {
  await alta(institucion,{tipo_usuario:'biblioteca',nombre_institucion:'Biblioteca original',cuit:'20123456789',direccion:'Calle 1'})
  await db.query("UPDATE usuario SET estado='activo' WHERE id_usuario=$1",[institucion])
}
async function prestamoAbierto() {
  const obra=await primera("INSERT INTO obra(titulo) VALUES ('Obra de prueba') RETURNING id_obra")
  await db.query("INSERT INTO libro(id_obra,google_books_id) VALUES ($1,'cu02-prueba')",[obra.id_obra])
  const ejemplar=await primera("INSERT INTO ejemplar(id_biblioteca,id_libro,codigo_interno) VALUES ($1,$2,'E-1') RETURNING id_ejemplar",[institucion,obra.id_obra])
  const prestamo=await primera('INSERT INTO prestamo(id_ejemplar,id_lector,fecha_devolucion_estimada) VALUES ($1,$2,CURRENT_DATE+7) RETURNING id_prestamo',[ejemplar.id_ejemplar,lector])
  return {...ejemplar,...prestamo}
}
test('CU02 solicitud institucional registra datos nuevos y notifica sin cambiar los verificados',async () => {
  await bibliotecaActiva()
  const admin='00000000-0000-4000-8000-000000000004'
  await alta(admin)
  await db.query("UPDATE usuario SET tipo_usuario='administrador' WHERE id_usuario=$1",[admin])
  await identidad(null,'service_role')
  const solicitud=(await solicitar()).rows[0]
  await identidad(institucion)
  const datos=(await primera('SELECT fn_cu02_estado_gestion() AS datos')).datos
  assert.equal(datos.solicitudes[0].estado,'pendiente')
  assert.equal(datos.solicitudes[0].id_solicitud,solicitud.id)
  assert.equal((await primera('SELECT nombre FROM biblioteca WHERE id_usuario=$1',[institucion])).nombre,'Biblioteca original')
  await identidad(admin)
  assert.equal((await primera('SELECT count(*)::integer AS n FROM solicitud_gestion_cuenta')).n,1)
  assert.equal((await primera("SELECT count(*)::integer AS n FROM notificacion WHERE tipo='general' AND referencia_id=$1",[solicitud.id])).n,1)
})
test('CU02 solicitudes evitan duplicados y no admiten escrituras directas ni identidades ajenas',async () => {
  await bibliotecaActiva()
  await identidad(null,'service_role')
  await solicitar()
  await db.exec('SAVEPOINT duplicada')
  await assert.rejects(solicitar(),/pendiente de revisión/)
  await db.exec('ROLLBACK TO SAVEPOINT duplicada')
  await identidad(otra)
  assert.equal((await primera('SELECT count(*)::integer AS n FROM solicitud_gestion_cuenta')).n,0)
  await db.exec('SAVEPOINT privada')
  await assert.rejects(solicitar(),/permission denied/)
  await db.exec('ROLLBACK TO SAVEPOINT privada')
  await db.exec('SAVEPOINT editar')
  await assert.rejects(db.exec("UPDATE solicitud_gestion_cuenta SET estado='aprobada'"),/permission denied/)
  await db.exec('ROLLBACK TO SAVEPOINT editar')
})
test('CU02 solicitud de baja institucional mantiene la cuenta activa y conserva su historial',async () => {
  await bibliotecaActiva()
  await identidad(null,'service_role')
  await solicitar('desactivacion_institucional',{})
  await identidad(institucion)
  assert.equal((await primera('SELECT estado FROM usuario WHERE id_usuario=$1',[institucion])).estado,'activo')
  assert.equal((await primera('SELECT fn_cu02_estado_gestion() AS datos')).datos.solicitudes[0].tipo,'desactivacion_institucional')
})
test('CU02 baja personal es logica, idempotente y oculta el perfil sin borrar obras',async () => {
  await identidad(lector)
  await guardar('biografia','Mi biografía')
  await identidad(null,'postgres')
  const obra=await primera("INSERT INTO obra(titulo) VALUES ('Mi publicación') RETURNING id_obra")
  await db.query('INSERT INTO escrito(id_obra,id_autor) VALUES ($1,$2)',[obra.id_obra,lector])
  await identidad(null,'service_role')
  assert.equal((await desactivar()).rows[0].resultado.cuenta_desactivada,true)
  assert.equal((await desactivar()).rows[0].resultado.ya_desactivada,true)
  await identidad(null,'postgres')
  assert.equal((await primera('SELECT estado FROM usuario WHERE id_usuario=$1',[lector])).estado,'baja')
  assert.equal((await primera('SELECT count(*)::integer AS n FROM escrito WHERE id_autor=$1',[lector])).n,1)
  assert.equal((await primera('SELECT count(*)::integer AS n FROM auth.users WHERE id=$1',[lector])).n,1)
  await identidad(otra)
  assert.equal(await publico(),null)
})
test('CU02 prestamos pendientes bloquean baja personal y solicitud de baja de la biblioteca',async () => {
  await bibliotecaActiva()
  const prestamo=await prestamoAbierto()
  await identidad(lector)
  assert.equal((await primera('SELECT fn_cu02_estado_gestion() AS datos')).datos.obligaciones.total_prestamos,1)
  await identidad(null,'service_role')
  await db.exec('SAVEPOINT baja')
  await assert.rejects(desactivar(),/obligaciones pendientes/)
  await db.exec('ROLLBACK TO SAVEPOINT baja')
  await db.exec('SAVEPOINT institucional')
  await assert.rejects(solicitar('desactivacion_institucional',{}),/obligaciones pendientes/)
  await db.exec('ROLLBACK TO SAVEPOINT institucional')
  await identidad(null,'postgres')
  await db.query("UPDATE prestamo SET estado='devuelto',fecha_devolucion_real=CURRENT_DATE WHERE id_prestamo=$1",[prestamo.id_prestamo])
  await identidad(null,'service_role')
  assert.equal((await desactivar()).rows[0].resultado.cuenta_desactivada,true)
})
test('CU02 sancion vigente impide baja y el helper conserva lecturas frescas tras bloqueos',async () => {
  await db.exec('CREATE TABLE sancion(id_lector uuid,fecha_fin date)')
  await db.query('INSERT INTO sancion VALUES ($1,CURRENT_DATE+3)',[lector])
  await identidad(null,'service_role')
  await db.exec('SAVEPOINT sancion_vigente')
  await assert.rejects(desactivar(),/obligaciones pendientes/)
  await db.exec('ROLLBACK TO SAVEPOINT sancion_vigente')
  await identidad(null,'postgres')
  assert.equal((await primera("SELECT provolatile FROM pg_proc WHERE oid='fn_cu02_obligaciones_internas(uuid)'::regprocedure")).provolatile,'v')
})
test('CU02 guardia de prestamos rechaza cuentas dadas de baja sin cambiar la RPC de Bibliotecas',async () => {
  await bibliotecaActiva()
  const prestamo=await prestamoAbierto()
  await db.query("UPDATE prestamo SET estado='devuelto',fecha_devolucion_real=CURRENT_DATE WHERE id_prestamo=$1",[prestamo.id_prestamo])
  await identidad(null,'service_role')
  await desactivar()
  await identidad(null,'postgres')
  await assert.rejects(db.query('INSERT INTO prestamo(id_ejemplar,id_lector,fecha_devolucion_estimada) VALUES ($1,$2,CURRENT_DATE+7)',[prestamo.id_ejemplar,lector]),/cuentas activas/)
})

test('CU02 datos profesionales se guardan por campo, respetan limites y desaparecen al privatizar',async()=>{
  await identidad(lector)
  await guardar('resumenProfesional','Experiencia en escritura y edición')
  await guardar('distinciones','Premio de ejemplo, 2026')
  await rechaza('resumenProfesional','x'.repeat(1001),/longitud/)
  await identidad(otra)
  assert.equal((await publico()).resumen_profesional,'Experiencia en escritura y edición')
  await identidad(lector)
  await guardar('perfilVisible',false)
  await identidad(otra)
  assert.equal(await publico(),null)
})
test('CU02 editorial selecciona obras publicadas, mantiene orden y no expone ocultas',async()=>{
  await alta(institucion,{tipo_usuario:'editorial',razon_social:'Legal SA',nombre_fantasia:'Sello',cuit:'20123456789'})
  await db.query("UPDATE usuario SET estado='activo' WHERE id_usuario=$1",[institucion])
  const a=await primera("INSERT INTO obra(titulo,genero) VALUES ('Primera obra','Cuento') RETURNING id_obra")
  const b=await primera("INSERT INTO obra(titulo,genero) VALUES ('Segunda obra','Novela') RETURNING id_obra")
  const oculta=await primera("INSERT INTO obra(titulo,estado) VALUES ('Título privado','oculta') RETURNING id_obra")
  await identidad(institucion)
  const guardarIds=ids=>db.query('SELECT fn_cu02_guardar_recomendaciones($1::integer[])',[ids])
  await guardarIds([b.id_obra,a.id_obra])
  assert.deepEqual((await primera('SELECT fn_cu02_listar_recomendaciones() AS lista')).lista.map(o=>o.id),[b.id_obra,a.id_obra])
  await db.exec('SAVEPOINT oculta')
  await assert.rejects(guardarIds([oculta.id_obra]),/no está disponible/)
  await db.exec('ROLLBACK TO SAVEPOINT oculta')
  await db.exec('SAVEPOINT repetida')
  await assert.rejects(guardarIds([a.id_obra,a.id_obra]),/repetidas/)
  await db.exec('ROLLBACK TO SAVEPOINT repetida')
  await identidad(null,'postgres')
  await db.query("UPDATE obra SET estado='oculta' WHERE id_obra=$1",[b.id_obra])
  await identidad(institucion)
  assert.equal((await primera('SELECT fn_cu02_listar_recomendaciones() AS lista')).lista[0].titulo,'Obra no disponible')
  await identidad(null,'anon')
  assert.deepEqual((await publico(institucion)).recomendaciones.map(o=>o.id),[a.id_obra])
})
test('CU02 busqueda de recomendaciones respeta publicacion, acentos y rol editorial',async()=>{
  await alta(institucion,{tipo_usuario:'editorial',razon_social:'Legal SA',nombre_fantasia:'Sello',cuit:'20123456789'})
  await db.query("UPDATE usuario SET estado='activo' WHERE id_usuario=$1",[institucion])
  await db.exec("INSERT INTO obra(titulo,estado) VALUES ('Educación y ciencia','publicada'),('Educación oculta','oculta')")
  await identidad(institucion)
  const datos=(await primera("SELECT fn_cu02_buscar_recomendables('educacion',0) AS datos")).datos
  assert.deepEqual(datos.obras.map(o=>o.titulo),['Educación y ciencia'])
  await identidad(lector)
  await assert.rejects(db.exec('SELECT fn_cu02_guardar_recomendaciones(ARRAY[]::integer[])'),/editorial activa/)
})
