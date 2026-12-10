import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crearServicioPerfilPublico } from './perfilPublicoServicio.js'
import { datosPublicosDesdePerfil } from './perfilPublicoValidation.js'

const id = '00000000-0000-4000-8000-000000000001'
const anterior = `${id}/11111111-1111-4111-8111-111111111111.png`
function escenario({ falloCarga, falloRpc, falloBorrado, sinSesion = false } = {}) {
  const llamadas = []
  const cliente = {
    auth: { getUser: async () => ({ data: { user: sinSesion ? null : { id } } }) },
    rpc: async (nombre, parametros) => {
      llamadas.push({ nombre, parametros })
      return nombre === 'fn_obtener_mi_perfil_publico'
        ? { data: { imagen_ruta: anterior } }
        : { data: null, error: falloRpc }
    },
    storage: { from: (bucket) => ({
      upload: async (ruta, blob, opciones) => { llamadas.push({ subir: ruta, bucket, opciones, tipo: blob.type }); return { error: falloCarga } },
      remove: async (rutas) => { llamadas.push({ borrar: rutas }); return { error: falloBorrado } },
      download: async (ruta) => { llamadas.push({ descargar: ruta }); return { data: new Blob(['png'], { type: 'image/png' }) } },
    }) },
  }
  const servicio = crearServicioPerfilPublico(cliente, async (imagen) => imagen)
  return { cliente, servicio, llamadas }
}
test('CU02 cliente guarda solo el campo seleccionado y no envia datos privados', async () => {
  const { servicio, llamadas } = escenario()
  const datos = { ...datosPublicosDesdePerfil({}), biografia: ' Mi presentación ', enlacesExternos: [{ url:'incorrecta' }] }
  await servicio.guardar(datos, 'lector_escritor', 'biografia')
  assert.deepEqual(llamadas, [{ nombre:'fn_actualizar_perfil_publico', parametros:{ p_campo:'biografia',p_valor:'Mi presentación' } }])
  await assert.rejects(servicio.guardar(datos, 'lector_escritor', 'estado'), /no admite/)
  assert.equal(llamadas.length, 1)
})
test('CU02 no consulta ni revela perfiles para identificadores invalidos', async () => {
  const { servicio, llamadas } = escenario()
  assert.equal(await servicio.obtenerPublico('otra-ruta'), null)
  assert.equal(llamadas.length, 0)
})
test('CU02 explica despliegue pendiente y fallos de red en español', async () => {
  const { servicio, cliente } = escenario()
  cliente.rpc = async () => ({ error:{ code:'PGRST202',message:'Could not find function' } })
  await assert.rejects(servicio.obtenerPropio(), /todavía no está habilitada/)
  cliente.rpc = async () => { throw new Error('Failed to fetch') }
  await assert.rejects(servicio.obtenerPropio(), /conexión/)
})
test('CU02 imagen se agrega sin sobrescribir y se desvincula antes de borrar la anterior', async () => {
  const { servicio, llamadas } = escenario()
  const resultado = await servicio.cambiarImagen(new Blob(['imagen'],{type:'image/png'}))
  const carga = llamadas.find((llamada) => llamada.subir)
  assert.match(carga.subir, new RegExp(`^${id}/[0-9a-f-]{36}\\.png$`))
  assert.equal(carga.opciones.upsert, false)
  assert.equal(carga.bucket, 'imagenes-perfil')
  assert.deepEqual(llamadas.at(-1), { borrar:[anterior] })
  assert.equal(resultado.limpiezaPendiente, false)
  const baja = escenario()
  await baja.servicio.cambiarImagen(null)
  assert.deepEqual(baja.llamadas[1], { nombre:'fn_actualizar_perfil_publico',parametros:{p_campo:'imagen',p_valor:null} })
  assert.deepEqual(baja.llamadas[2], {borrar:[anterior]})
})
test('CU02 no elimina imagenes ante fallo de carga o resultado de confirmacion incierto', async () => {
  for (const opciones of [{ falloCarga:{message:'red'} },{ falloRpc:{message:'connection lost'} }]) {
    const { servicio, llamadas } = escenario(opciones)
    await assert.rejects(servicio.cambiarImagen(new Blob(['imagen'],{type:'image/png'})))
    assert.equal(llamadas.some((llamada) => llamada.borrar), false)
    if (opciones.falloCarga) assert.equal(llamadas.some((llamada) => llamada.nombre === 'fn_actualizar_perfil_publico'), false)
  }
})
test('CU02 distingue un cambio guardado de limpieza pendiente y exige sesion para subir', async () => {
  const parcial = escenario({ falloBorrado:{ message:'red' } })
  assert.equal((await parcial.servicio.cambiarImagen(null)).limpiezaPendiente, true)
  const sinSesion = escenario({ sinSesion:true })
  await assert.rejects(sinSesion.servicio.cambiarImagen(new Blob(['imagen'],{type:'image/png'})), /Volvé a ingresar/)
  assert.equal(sinSesion.llamadas.length, 0)
})
