import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

const cliente = { functions:{invoke:mock.fn()},auth:{verifyOtp:mock.fn(),getUser:mock.fn()} }
mock.module('../../supabaseClient.js',{exports:{supabase:cliente}})
const api = await import('./seguridadCuentaApi.js')
const datos = {accion:'cambiar_contrasena',contrasenaActual:'Anterior1!',nuevaContrasena:'NuevaClave1!',confirmacion:'NuevaClave1!'}
beforeEach(() => {
  cliente.functions.invoke=mock.fn(async () => ({data:{cambio_guardado:true,sesiones_cerradas:true}}))
  cliente.auth.verifyOtp=mock.fn(async () => ({data:{user:{id:'cuenta'}}}))
  cliente.auth.getUser=mock.fn(async () => ({data:{user:{id:'cuenta',email:'nuevo@ejemplo.com'}}}))
})
test('CU02 cliente no invoca servidor para claves invalidas o confirmacion distinta',async () => {
  await assert.rejects(api.cambiarCredenciales({...datos,contrasenaActual:''}),/actual/)
  await assert.rejects(api.cambiarCredenciales({...datos,nuevaContrasena:'debil'}),/requisitos/)
  await assert.rejects(api.cambiarCredenciales({...datos,confirmacion:'otra'}),/coinciden/)
  assert.equal(cliente.functions.invoke.mock.callCount(),0)
})
test('CU02 cliente llama solo a la funcion prevista y no transforma un resultado parcial en cierre completo',async () => {
  await api.cambiarCredenciales(datos)
  assert.equal(cliente.functions.invoke.mock.calls[0].arguments[0],'seguridad-cuenta')
  cliente.functions.invoke=mock.fn(async () => ({data:{cambio_guardado:true,sesiones_cerradas:false}}))
  assert.equal((await api.cambiarCredenciales(datos)).sesiones_cerradas,false)
  cliente.functions.invoke=mock.fn(async () => ({data:{}}))
  await assert.rejects(api.cambiarCredenciales(datos),/comprobar el cambio/)
})
test('CU02 cliente informa error de despliegue y red en español, sin eco de errores internos',async () => {
  cliente.functions.invoke=mock.fn(async () => ({error:{context:new Response('Not found',{status:404})}}))
  await assert.rejects(api.cambiarCredenciales(datos),/todavía no está habilitada/)
  cliente.functions.invoke=mock.fn(async () => {throw new Error('Failed to fetch')})
  await assert.rejects(api.cambiarCredenciales(datos),/conectarnos/)
})
test('CU02 callback fija email_change y no acepta tokens de recuperacion o registro',async () => {
  assert.match(api.leerConfirmacionCambioCorreo({search:'?token_hash=ficticio&type=recovery',hash:''}).error,/no corresponde/)
  assert.match(api.leerConfirmacionCambioCorreo({search:'?token_hash=ficticio&type=email',hash:''}).error,/no corresponde/)
  assert.deepEqual(api.leerConfirmacionCambioCorreo({search:'?token_hash=ficticio&type=email_change',hash:''}),{tokenHash:'ficticio',error:null})
  assert.match(api.leerConfirmacionCambioCorreo({search:'?error_code=otp_expired&token_hash=ficticio&type=email_change',hash:''}).error,/utilizado o venció/)
  await api.confirmarCambioCorreo('ficticio')
  assert.deepEqual(cliente.auth.verifyOtp.mock.calls[0].arguments[0],{token_hash:'ficticio',type:'email_change'})
})
test('CU02 callback distingue primera confirmacion de ambas casillas y consulta el correo real de Auth',async () => {
  cliente.auth.verifyOtp=mock.fn(async () => ({data:{user:null,session:null}}))
  assert.deepEqual(await api.confirmarCambioCorreo('ficticio'),{pendiente:true,email:null})
  assert.equal(cliente.auth.getUser.mock.callCount(),0)
  cliente.auth.getUser=mock.fn(async () => ({data:{user:{email:'actual@ejemplo.com',new_email:'nuevo@ejemplo.com'}}}))
  assert.deepEqual(await api.consultarCorreoVigente(),{pendiente:true,email:'actual@ejemplo.com'})
  cliente.auth.getUser=mock.fn(async () => ({data:{user:{email:'nuevo@ejemplo.com'}}}))
  assert.deepEqual(await api.consultarCorreoVigente(),{pendiente:false,email:'nuevo@ejemplo.com'})
})

test('CU02 callback rechaza tipos contradictorios y credenciales duplicadas o vacias',() => {
  for (const ubicacion of [
    {search:'?token_hash=ficticio&type=email_change',hash:'#type=recovery'},
    {search:'?token_hash=ficticio&type=email_change&type=email',hash:''},
    {search:'?token_hash=uno&token_hash=dos&type=email_change',hash:''},
    {search:'?token_hash=&type=email_change',hash:''},
    {search:'?token_hash=ficticio&type=',hash:''},
  ]) assert.match(api.leerConfirmacionCambioCorreo(ubicacion).error,/no corresponde/)
  assert.match(api.leerConfirmacionCambioCorreo({search:'?error=&error_description=mensaje+ajeno'}).error,/no es válido/)
  assert.deepEqual(api.leerConfirmacionCambioCorreo({hash:'#type=email_change'}),{tokenHash:null,error:null})
})

test('CU02 callback traduce fallos temporales sin indicar que el enlace necesariamente vencio',async () => {
  cliente.auth.verifyOtp=mock.fn(async()=>{throw new Error('Failed to fetch')})
  await assert.rejects(api.confirmarCambioCorreo('ficticio'),{code:'conexion_confirmacion'})
  cliente.auth.verifyOtp=mock.fn(async()=>({error:{status:503,message:'Internal provider error'}}))
  await assert.rejects(api.confirmarCambioCorreo('ficticio'),{code:'conexion_confirmacion'})
  cliente.auth.getUser=mock.fn(async()=>{throw new Error('Failed to fetch')})
  await assert.rejects(api.consultarCorreoVigente(),/No pudimos consultar tu correo/)
  cliente.auth.getUser=mock.fn(async()=>({error:{status:503,message:'Internal provider error'}}))
  await assert.rejects(api.consultarCorreoVigente(),/No pudimos consultar tu correo/)
})

test('CU02 callback distingue token consumido de fallo posterior al consultar correo',async()=>{
  cliente.auth.getUser=mock.fn(async()=>{throw new Error('Failed to fetch')})
  await assert.rejects(api.confirmarCambioCorreo('ficticio'),{code:'consulta_posterior'})
  assert.equal(cliente.auth.verifyOtp.mock.callCount(),1)
  cliente.auth.getUser=mock.fn(async()=>({data:{user:{email:'nuevo@ejemplo.com'}}}))
  assert.deepEqual(await api.consultarCorreoVigente(),{email:'nuevo@ejemplo.com',pendiente:false})
  assert.equal(cliente.auth.verifyOtp.mock.callCount(),1)
})
