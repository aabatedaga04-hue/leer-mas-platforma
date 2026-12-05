import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crearManejadorRegistro } from '../../../supabase/functions/registro-institucional/handler.js'
import { CASOS_CONTRASENA } from './fixtures/contrasenas.js'

function escenario({ fallaCarga = false, fallaRpc = false, confirmada = false, fallaLimpieza = false } = {}) {
  const llamadas = []
  const admin = {
    from(tabla) {
      llamadas.push(['tabla', tabla])
      const consulta = {
        select: () => consulta, eq: () => consulta,
        maybeSingle: async () => ({ data: tabla === 'solicitud_rol' && confirmada ? { id_solicitud: 7 } : null, error: null }),
      }
      return consulta
    },
    storage: { from: () => ({
      upload: async (ruta) => { llamadas.push(['carga', ruta]); return { error: fallaCarga ? new Error('fallo') : null } },
      remove: async (rutas) => { llamadas.push(['limpieza', rutas]); return { error: fallaLimpieza ? new Error('fallo') : null } },
    }) },
    rpc: async (nombre, parametros) => {
      llamadas.push(['rpc', nombre, parametros])
      return { data: fallaRpc ? null : 7, error: fallaRpc ? new Error('fallo') : null }
    },
    auth: { admin: { deleteUser: async (id) => { llamadas.push(['baja', id]); return { error: fallaLimpieza ? new Error('fallo') : null } } } },
  }
  const publico = { auth: { signUp: async (entrada) => {
    llamadas.push(['alta', entrada])
    return { data: { user: { id: 'institucion-1', identities: [{}] } }, error: null }
  } } }
  const handler = crearManejadorRegistro({
    createClient: (_url, clave) => clave === 'secreta-test' ? admin : publico,
    supabaseUrl: 'https://ejemplo.supabase.co', clavePublica: 'publica-test', claveSecreta: 'secreta-test',
    origenesPermitidos: ['http://localhost:5173'],
  })
  return { handler, llamadas }
}

function peticion({ tipo = 'biblioteca', cuantos = 2, firma = '%PDF-', origen = 'http://localhost:5173', datosCrudos, password = 'Lecturas1!' } = {}) {
  const datos = { email: 'biblioteca@ejemplo.com', password, metadata: {
    tipo_usuario: tipo, telefono: '+54 1112345678', pais: 'Argentina', provincia: 'Buenos Aires', localidad: 'La Plata',
    politicas_aceptadas: 'true', terminos_version: 'MVP-1', privacidad_version: 'MVP-1',
    cuit: '20123456789', nombre_institucion: 'Biblioteca Sur', direccion: 'Calle 1',
    nombre_fantasia: 'Editorial Sur', razon_social: 'Editorial SA', nombre: 'No conservar', apellido: 'No conservar',
    estado: 'activo', es_admin: true,
  } }
  const formulario = new FormData()
  formulario.set('datos', datosCrudos ?? JSON.stringify(datos))
  for (let n = 0; n < cuantos; n++) formulario.append('documentos', new File([`${firma}1.7 ejemplo`], `${n}.pdf`, { type: 'application/pdf' }))
  return new Request('https://ejemplo.supabase.co/functions/v1/registro-institucional', { method: 'POST', headers: { origin: origen }, body: formulario })
}

test('registro institucional carga ambos archivos y finaliza con una unica RPC atomica', async () => {
  const { handler, llamadas } = escenario()
  const respuesta = await handler(peticion())
  assert.equal(respuesta.status, 201)
  assert.equal(respuesta.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  assert.equal(llamadas.filter(([nombre]) => nombre === 'carga').length, 2)
  const [, nombre, parametros] = llamadas.find(([nombre]) => nombre === 'rpc')
  assert.equal(nombre, 'fn_finalizar_registro_institucional')
  assert.equal(parametros.p_documentos.length, 2)
  const metadata = llamadas.find(([nombre]) => nombre === 'alta')[1].options.data
  for (const campo of ['nombre', 'apellido', 'estado', 'es_admin']) assert.equal(metadata[campo], undefined)
})

test('editorial usa identidad comercial sin datos de una persona', async () => {
  const { handler, llamadas } = escenario()
  assert.equal((await handler(peticion({ tipo: 'editorial' }))).status, 201)
  assert.equal(llamadas.find(([nombre]) => nombre === 'alta')[1].options.data.nombre_fantasia, 'Editorial Sur')
})

test('rechaza tipo administrador, numero de documentos, contenido falso y JSON nulo antes del alta', async () => {
  for (const invalida of [{ tipo: 'administrador' }, { cuantos: 1 }, { firma: 'FALSO' }, { datosCrudos: 'null' }, { datosCrudos: '{' }]) {
    const { handler, llamadas } = escenario()
    assert.equal((await handler(peticion(invalida))).status, 400)
    assert.equal(llamadas.filter(([nombre]) => nombre === 'alta').length, 0)
  }
})

test('rechaza origen ajeno y metodos no permitidos', async () => {
  const { handler } = escenario()
  assert.equal((await handler(peticion({ origen: 'https://ajeno.ejemplo' }))).status, 403)
  assert.equal((await handler(new Request('https://ejemplo.supabase.co'))).status, 405)
})

test('una carga fallida elimina la cuenta recien creada y no crea solicitud', async () => {
  const { handler, llamadas } = escenario({ fallaCarga: true })
  assert.equal((await handler(peticion())).status, 500)
  assert.equal(llamadas.filter(([nombre]) => nombre === 'rpc').length, 0)
  assert.equal(llamadas.filter(([nombre]) => nombre === 'baja').length, 1)
})

test('un fallo en la transaccion limpia archivos cargados y cuenta', async () => {
  const { handler, llamadas } = escenario({ fallaRpc: true })
  assert.equal((await handler(peticion())).status, 500)
  assert.equal(llamadas.find(([nombre]) => nombre === 'limpieza')[1].length, 2)
  assert.equal(llamadas.filter(([nombre]) => nombre === 'baja').length, 1)
})

test('respuesta perdida despues de confirmar la transaccion no elimina un registro valido', async () => {
  const { handler, llamadas } = escenario({ fallaRpc: true, confirmada: true })
  assert.equal((await handler(peticion())).status, 201)
  assert.equal(llamadas.filter(([nombre]) => ['limpieza', 'baja'].includes(nombre)).length, 0)
})

test('fallo de limpieza no promete que no quedaron datos parciales', async () => {
  const { handler } = escenario({ fallaCarga: true, fallaLimpieza: true })
  const respuesta = await handler(peticion())
  assert.match((await respuesta.json()).error, /administración/)
})

test('rechaza un PDF mayor de 10 MB antes de crear la cuenta', async () => {
  const original = peticion()
  const formulario = await original.formData()
  formulario.delete('documentos')
  formulario.append('documentos', new File([new Uint8Array(10485761)], 'grande.pdf', { type: 'application/pdf' }))
  formulario.append('documentos', new File(['%PDF-1.7'], 'otro.pdf', { type: 'application/pdf' }))
  const { handler, llamadas } = escenario()
  assert.equal((await handler(new Request(original.url, { method: 'POST', headers: { origin: 'http://localhost:5173' }, body: formulario }))).status, 400)
  assert.equal(llamadas.filter(([nombre]) => nombre === 'alta').length, 0)
})

test('limita el cuerpo total aunque el cliente omita Content-Length', async () => {
  const { handler, llamadas } = escenario()
  const respuesta = await handler(new Request('https://ejemplo.supabase.co', {
    method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'multipart/form-data; boundary=test' },
    body: new Uint8Array(2 * 10485760 + 65537),
  }))
  assert.equal(respuesta.status, 413)
  assert.equal(llamadas.filter(([nombre]) => nombre === 'alta').length, 0)
})

test('función institucional aplica los mismos casos de contraseña que la web antes de crear una cuenta', async () => {
  for (const { nombre, valor, valida } of CASOS_CONTRASENA) {
    const { handler, llamadas } = escenario()
    assert.equal((await handler(peticion({ password: valor }))).status, valida ? 201 : 400, nombre)
    if (!valida) assert.equal(llamadas.filter(([accion]) => accion === 'alta').length, 0, nombre)
  }
})
