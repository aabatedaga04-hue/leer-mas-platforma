import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crearManejadorResolucion } from '../../../supabase/functions/resolver-gestion-cuenta/handler.js'
const admin='00000000-0000-4000-8000-000000000001'
const institucion='00000000-0000-4000-8000-000000000002'
const valido={idSolicitud:12,aprobar:true,comentario:'Revisado',confirmacion:'RESOLVER'}
function escenario(opciones={}){
  const llamadas=[]
  const createClient=(_url,key)=>{
    if(key==='secreta'){llamadas.push({servidor:true});return {
      rpc:async(nombre,parametros)=>{llamadas.push({nombre,parametros});return opciones.errorRpc?{error:opciones.errorRpc}:{data:{resuelta:true,id_solicitud:12,id_usuario:institucion,estado:'aprobada',desactivar_auth:Boolean(opciones.baja),...opciones.respuesta}}},
      auth:{admin:{updateUserById:async(id,datos)=>{llamadas.push({bloquear:id,datos});return opciones.fallaAuth?{error:{code:'red'}}:{data:{user:{id}}}}}},
    }}
    return {auth:{getUser:async()=>opciones.jwtInvalido?{error:{code:'bad_jwt'}}:{data:{user:{id:admin,email_confirmed_at:'2026-12-01'}}}},
      from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{tipo_usuario:opciones.rol??'administrador',estado:opciones.estado??'activo'}})})})})}
  }
  const handler=crearManejadorResolucion({createClient,supabaseUrl:'https://ejemplo.supabase.co',clavePublica:'publica',claveSecreta:'secreta',origenesPermitidos:['http://127.0.0.1:5173']})
  const ejecutar=async(datos=valido,extra={})=>{
    const method=extra.method??'POST'
    const r=await handler(new Request('https://ejemplo.supabase.co/functions/v1/resolver-gestion-cuenta',{method,
      headers:{origin:'http://127.0.0.1:5173',authorization:'Bearer jwt-ficticio','content-type':'application/json',...extra.headers},
      ...(!['GET','OPTIONS'].includes(method)?{body:typeof datos==='string'?datos:JSON.stringify(datos)}:{})}))
    return {status:r.status,body:await r.json()}
  }
  return {ejecutar,llamadas}
}
test('CU02 resolucion verifica JWT y administrador activo antes de crear cliente privilegiado',async()=>{
  for(const opciones of [{jwtInvalido:true},{rol:'lector_escritor'},{estado:'suspendido'}]){
    const caso=escenario(opciones)
    assert.ok([401,403].includes((await caso.ejecutar()).status))
    assert.equal(caso.llamadas.length,0)
  }
})
test('CU02 resolucion toma administrador de Auth y no permite elegir actor o destinatario desde navegador',async()=>{
  const caso=escenario()
  assert.deepEqual((await caso.ejecutar({...valido,id_usuario:'ajeno',id_administrador:'otro'})).body,{resuelta:true,id_solicitud:12,estado:'aprobada',acceso_bloqueado:null})
  assert.equal(caso.llamadas.find(l=>l.parametros).parametros.p_administrador,admin)
  assert.equal(caso.llamadas.some(l=>l.bloquear),false)
})
test('CU02 resolucion de baja bloquea Auth por ID de base y conserva resultado parcial si falla',async()=>{
  const caso=escenario({baja:true})
  assert.equal((await caso.ejecutar()).body.acceso_bloqueado,true)
  assert.deepEqual(caso.llamadas.find(l=>l.bloquear),{bloquear:institucion,datos:{ban_duration:'876000h'}})
  const parcial=escenario({baja:true,fallaAuth:true})
  assert.deepEqual((await parcial.ejecutar()).body,{resuelta:true,id_solicitud:12,estado:'aprobada',acceso_bloqueado:false})
})
test('CU02 resolucion rechazada nunca bloquea Auth y error de obligaciones conserva resolucion pendiente',async()=>{
  const rechazo=escenario({respuesta:{estado:'rechazada'}})
  assert.equal((await rechazo.ejecutar({...valido,aprobar:false})).body.estado,'rechazada')
  assert.equal(rechazo.llamadas.some(l=>l.bloquear),false)
  const bloqueado=escenario({errorRpc:{code:'P0001',message:'La institución tiene obligaciones pendientes.'}})
  assert.equal((await bloqueado.ejecutar()).status,400)
  assert.equal(bloqueado.llamadas.some(l=>l.bloquear),false)
})
test('CU02 resolucion no ejecuta bloqueo ante respuesta incompleta o incoherente',async()=>{
  for(const respuesta of [{id_usuario:'otro'},{estado:'rechazada'},{id_solicitud:99},{resuelta:false}]){
    const caso=escenario({baja:true,respuesta})
    assert.equal((await caso.ejecutar()).status,502)
    assert.equal(caso.llamadas.some(l=>l.bloquear),false)
  }
})
test('CU02 resolucion limita cuerpo, confirmacion, formato, CORS y metodo antes de usar servidor',async()=>{
  for(const [datos,extra,esperado] of [[{...valido,confirmacion:''},{},400],[{...valido,idSolicitud:2147483648},{},400],['x'.repeat(9000),{},400],['{',{},400],[valido,{headers:{origin:'https://ajeno.invalid'}},403],[valido,{headers:{authorization:''}},401],[valido,{method:'GET'},405]]){
    const caso=escenario()
    assert.equal((await caso.ejecutar(datos,extra)).status,esperado)
    assert.equal(caso.llamadas.length,0)
  }
  assert.equal((await escenario().ejecutar(null,{method:'OPTIONS'})).status,200)
})
