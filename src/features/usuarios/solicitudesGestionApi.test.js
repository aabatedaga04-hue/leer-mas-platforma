import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
const cliente={rpc:mock.fn(),functions:{invoke:mock.fn()}}
mock.module('../../supabaseClient.js',{namedExports:{supabase:cliente}})
const api=await import('./solicitudesGestionApi.js')
beforeEach(()=>{cliente.rpc=mock.fn(async()=>({data:{solicitudes:[],hay_mas:false}}));cliente.functions.invoke=mock.fn(async()=>({data:{resuelta:true,id_solicitud:12,estado:'aprobada',acceso_bloqueado:null}}))})
test('CU02 bandeja administrativa rechaza filtros y respuestas incompletas sin exponer mensajes técnicos',async()=>{
  await assert.rejects(api.listarGestiones('otro'),/filtro/)
  assert.equal(cliente.rpc.mock.callCount(),0)
  cliente.rpc=mock.fn(async()=>({data:{solicitudes:[{id_solicitud:12}],hay_mas:false}}))
  await assert.rejects(api.listarGestiones(),/formato/)
  cliente.rpc=mock.fn(async()=>({error:{message:'Internal error with sensitive data'}}))
  await assert.rejects(api.listarGestiones(),/Comprobá tu sesión/)
})
test('CU02 bandeja transmite solo resolución confirmada y distingue bloqueo parcial de Auth',async()=>{
  await api.resolverGestion(12,true,'Revisado')
  assert.deepEqual(cliente.functions.invoke.mock.calls[0].arguments,['resolver-gestion-cuenta',{body:{idSolicitud:12,aprobar:true,comentario:'Revisado',confirmacion:'RESOLVER'}}])
  cliente.functions.invoke=mock.fn(async()=>({data:{resuelta:true,id_solicitud:12,estado:'aprobada',acceso_bloqueado:false}}))
  assert.equal((await api.resolverGestion(12,true,'')).acceso_bloqueado,false)
  await assert.rejects(api.resolverGestion(12,false,''),/comprobar/)
})
test('CU02 bandeja informa fallo de red y no anuncia resolución ante respuesta incierta',async()=>{
  cliente.functions.invoke=mock.fn(async()=>{throw new Error('Failed to fetch')})
  await assert.rejects(api.resolverGestion(12,true,''),/Actualizá la lista/)
  cliente.functions.invoke=mock.fn(async()=>({data:{resuelta:true,id_solicitud:99,estado:'aprobada',acceso_bloqueado:null}}))
  await assert.rejects(api.resolverGestion(12,true,''),/comprobar/)
})
