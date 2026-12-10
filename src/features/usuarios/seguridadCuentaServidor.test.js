import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crearManejadorSeguridad } from '../../../supabase/functions/seguridad-cuenta/handler.js'
import { CASOS_CONTRASENA } from './fixtures/contrasenas.js'

const id = '00000000-0000-4000-8000-000000000001'
const valido = { accion:'cambiar_contrasena', contrasenaActual:'Anterior1!', nuevaContrasena:'NuevaClave1!', confirmacion:'NuevaClave1!' }
function escenario(opciones = {}) {
  const llamadas = []
  const user = { id, email:'titular@ejemplo.com', email_confirmed_at:'2026-12-01' }
  const sesion = {
    auth:{ getUser:async (jwt) => { llamadas.push({verificarJwt:jwt}); return opciones.jwtInvalido ? {error:{code:'bad_jwt'}} : {data:{user}} } },
    from:() => ({ select:() => ({ eq:() => ({ maybeSingle:async () => ({data:{estado:opciones.estado || 'activo',tipo_usuario:opciones.tipo || 'lector_escritor'}}) }) }) }),
  }
  const verificador = { auth:{
    signInWithPassword:async (datos) => {
      llamadas.push({verificarClave:datos.email})
      return opciones.claveIncorrecta ? {error:{code:'invalid_credentials'}} : {data:{user:{id:opciones.idAjeno || id},session:{access_token:'token-solo-prueba'}}}
    },
    updateUser:async (datos, config) => { llamadas.push({actualizar:datos,config}); return opciones.errorCambio ? {error:opciones.errorCambio} : {data:{user}} },
    signOut:async (config) => { llamadas.push({salir:config.scope}); return config.scope === 'global' && opciones.errorSalida ? {error:{code:'red'}} : {} },
  } }
  const createClient = (_url,_key,config) => {
    assert.equal(config.auth.persistSession,false)
    assert.equal(config.auth.autoRefreshToken,false)
    if (_key==='secreta-ficticia') return {rpc:async(nombre,parametros)=>{llamadas.push({rpc:nombre,parametros});return opciones.errorGestion?{error:opciones.errorGestion}:{data:nombre==='fn_cu02_desactivar_personal'?{cuenta_desactivada:true}:12}}}
    return config.global ? sesion : verificador
  }
  const handler = crearManejadorSeguridad({createClient,supabaseUrl:'https://ejemplo.supabase.co',clavePublica:'publica-ficticia',claveSecreta:opciones.gestion?'secreta-ficticia':undefined,origenesPermitidos:['http://127.0.0.1:5173'],cambioCorreoHabilitado:opciones.correoHabilitado ?? true})
  const ejecutar = async (datos=valido, extra={}) => {
    const method = extra.method || 'POST'
    const request = new Request('https://ejemplo.supabase.co/functions/v1/seguridad-cuenta',{
      method, headers:{origin:'http://127.0.0.1:5173',authorization:'Bearer jwt-ficticio','content-type':'application/json',...extra.headers},
      ...(!['GET','OPTIONS'].includes(method) ? {body:typeof datos === 'string' ? datos : JSON.stringify(datos)} : {}),
    })
    const respuesta = await handler(request)
    return {status:respuesta.status,body:await respuesta.json(),cabeceras:respuesta.headers}
  }
  return {ejecutar,llamadas}
}

test('CU02 seguridad verifica JWT, cuenta activa y clave antes de actualizar, sin secretos en respuesta', async () => {
  const {ejecutar,llamadas} = escenario()
  const r = await ejecutar()
  assert.equal(r.status,200)
  assert.deepEqual(r.body,{cambio_guardado:true,sesiones_cerradas:true})
  assert.deepEqual(llamadas.map((v) => Object.keys(v)[0]),['verificarJwt','verificarClave','actualizar','salir','salir'])
  assert.deepEqual(llamadas[2].actualizar,{password:valido.nuevaContrasena,current_password:valido.contrasenaActual})
  assert.equal(llamadas[3].salir,'global')
  assert.equal(llamadas[4].salir,'local')
  assert.equal(JSON.stringify(r.body).includes(valido.contrasenaActual),false)
  assert.equal(r.cabeceras.get('cache-control'),'no-store')
})
test('CU02 seguridad rechaza clave incorrecta, identidad distinta, sesion invalida y cuenta pendiente', async () => {
  for (const opciones of [{claveIncorrecta:true},{idAjeno:'otra'},{jwtInvalido:true},{estado:'pendiente'}]) {
    const {ejecutar,llamadas} = escenario(opciones)
    assert.notEqual((await ejecutar()).status,200)
    assert.equal(llamadas.some((v) => v.actualizar),false)
    assert.equal(llamadas.some((v) => v.salir === 'global'),false)
  }
})
test('CU02 seguridad aplica todos los casos de contraseña acordados antes de escribir', async () => {
  for (const caso of CASOS_CONTRASENA) {
    const {ejecutar,llamadas} = escenario()
    const respuesta = await ejecutar({...valido,nuevaContrasena:caso.valor,confirmacion:caso.valor})
    assert.equal(respuesta.status,caso.valida ? 200 : 400,caso.nombre)
    assert.equal(llamadas.some((v) => v.actualizar),caso.valida,caso.nombre)
  }
})
test('CU02 seguridad no escribe ante confirmacion distinta, operacion arbitraria o cuerpo excesivo', async () => {
  for (const datos of [{...valido,confirmacion:'otra'},{...valido,accion:'asignar_admin'},'x'.repeat(17000),'{invalido']) {
    const {ejecutar,llamadas} = escenario()
    assert.equal((await ejecutar(datos)).status,400)
    assert.equal(llamadas.some((v) => v.actualizar),false)
  }
})
test('CU02 cambio de correo usa email de Auth y callback permitido sin actualizar el perfil directamente', async () => {
  const {ejecutar,llamadas} = escenario()
  const r = await ejecutar({accion:'cambiar_correo',contrasenaActual:'Anterior1!',nuevoCorreo:' NUEVO@ejemplo.com ',id_usuario:'otro'})
  assert.equal(r.status,200)
  assert.deepEqual(r.body,{solicitud_enviada:true})
  assert.deepEqual(llamadas[1],{verificarClave:'titular@ejemplo.com'})
  assert.deepEqual(llamadas[2],{actualizar:{email:'nuevo@ejemplo.com'},config:{emailRedirectTo:'http://127.0.0.1:5173/confirmar-cambio-correo'}})
  assert.equal(llamadas.some((v) => v.salir === 'global'),false)
})
test('CU02 errores nativos se traducen y un cierre parcial nunca se presenta como completo', async () => {
  const correo = escenario({errorCambio:{code:'email_exists',message:'secret English error'}})
  const r = await correo.ejecutar({accion:'cambiar_correo',contrasenaActual:'Anterior1!',nuevoCorreo:'nuevo@ejemplo.com'})
  assert.match(r.body.error,/asociado a otra cuenta/)
  assert.equal(JSON.stringify(r.body).includes('English'),false)
  const parcial = escenario({errorSalida:true})
  assert.deepEqual((await parcial.ejecutar()).body,{cambio_guardado:true,sesiones_cerradas:false})
})
test('CU02 seguridad valida CORS, metodo y Bearer antes de verificar credenciales', async () => {
  for (const [extra,estado] of [[{headers:{origin:'https://ajeno.test'}},403],[{method:'GET'},405],[{headers:{authorization:''}},401]]) {
    const {ejecutar,llamadas} = escenario()
    assert.equal((await ejecutar(valido,extra)).status,estado)
    assert.equal(llamadas.length,0)
  }
  assert.equal((await escenario().ejecutar(null,{method:'OPTIONS'})).status,200)
})

test('CU02 capacidades no crea sesiones y el cambio de correo se bloquea hasta configurarlo', async () => {
  const caso = escenario({correoHabilitado:false})
  assert.deepEqual((await caso.ejecutar({accion:'capacidades'})).body,{cambio_contrasena:true,cambio_correo:false,gestion_cuenta:false})
  const bloqueado = await caso.ejecutar({accion:'cambiar_correo',contrasenaActual:'Anterior1!',nuevoCorreo:'nuevo@ejemplo.com'})
  assert.equal(bloqueado.status,503)
  assert.equal(caso.llamadas.some((v) => v.verificarClave || v.actualizar),false)
})

test('CU02 servidor toma la identidad verificada para solicitudes y no aplica los datos nuevos',async()=>{
  const caso=escenario({gestion:true,tipo:'biblioteca'})
  const respuesta=await caso.ejecutar({accion:'solicitar_modificacion',contrasenaActual:'Anterior1!',id_usuario:'otra',datosInstitucionales:{nombre_verificado:'Nueva biblioteca',cuit:'20123456789'}})
  assert.deepEqual(respuesta.body,{solicitud_registrada:true,id_solicitud:12,pendiente:true})
  assert.equal(caso.llamadas.find(v=>v.rpc).parametros.p_usuario,id)
  assert.equal(caso.llamadas.find(v=>v.rpc).rpc,'fn_cu02_solicitar_gestion')
  assert.equal(caso.llamadas.some(v=>v.actualizar||v.salir==='global'),false)
})
test('CU02 baja personal exige clave y confirmacion; solo despues invoca servidor y cierra sesiones',async()=>{
  for(const extra of [{confirmacion:''},{contrasenaActual:'Incorrecta',confirmacion:'DESACTIVAR',claveIncorrecta:true}]){
    const caso=escenario({gestion:true,claveIncorrecta:extra.claveIncorrecta})
    assert.notEqual((await caso.ejecutar({accion:'desactivar_cuenta',contrasenaActual:'Anterior1!',...extra})).status,200)
    assert.equal(caso.llamadas.some(v=>v.rpc),false)
  }
  const caso=escenario({gestion:true})
  assert.deepEqual((await caso.ejecutar({accion:'desactivar_cuenta',contrasenaActual:'Anterior1!',confirmacion:'DESACTIVAR'})).body,{cuenta_desactivada:true,sesiones_cerradas:true})
  assert.equal(caso.llamadas.find(v=>v.rpc).rpc,'fn_cu02_desactivar_personal')
})
test('CU02 biblioteca y editorial solicitan desactivacion sin ejecutar baja personal',async()=>{
  for(const tipo of ['biblioteca','editorial']){
    const caso=escenario({gestion:true,tipo})
    const r=await caso.ejecutar({accion:'desactivar_cuenta',contrasenaActual:'Anterior1!',confirmacion:'DESACTIVAR'})
    assert.equal(r.body.pendiente,true)
    assert.equal(caso.llamadas.find(v=>v.rpc).parametros.p_tipo,'desactivacion_institucional')
    assert.equal(caso.llamadas.some(v=>v.rpc==='fn_cu02_desactivar_personal'||v.salir==='global'),false)
  }
})
test('CU02 obligaciones rechazadas no cierran la sesion real ni anuncian una baja exitosa',async()=>{
  const caso=escenario({gestion:true,errorGestion:{code:'P0001',message:'Resolvé las obligaciones pendientes.'}})
  const r=await caso.ejecutar({accion:'desactivar_cuenta',contrasenaActual:'Anterior1!',confirmacion:'DESACTIVAR'})
  assert.equal(r.status,400)
  assert.match(r.body.error,/obligaciones pendientes/)
  assert.equal(caso.llamadas.some(v=>v.salir==='global'),false)
})
