import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { crearPruebasHttp, ErrorPrueba } from './comprobaciones/pruebasHttp.js'

const blob = new Blob(['%PDF-1.7 prueba'], { type: 'application/pdf' })
const documentos = [1, 2].map((n) => ({ ruta_storage: `institucion/${n}-privado.pdf`, tamano_bytes: blob.size, mime_type: blob.type }))
function cliente({ id = 'institucion', errorIngreso = null, errorRenovacion = null,
  errorDescarga = null, tamanoIncorrecto = false, tipo = 'biblioteca', filas = documentos } = {}) {
  return {
    auth: {
      signInWithPassword: mock.fn(async () => ({ data: errorIngreso ? null : { user: { id }, session: { access_token: 'credencial-ficticia', refresh_token: 'renovacion-ficticia' } }, error: errorIngreso })),
      signOut: mock.fn(async () => ({ error: null })),
      getUser: mock.fn(async () => ({ data: { user: { id } }, error: null })),
      refreshSession: mock.fn(async () => ({ data: errorRenovacion ? null : { session: {} }, error: errorRenovacion })),
    },
    storage: { from: () => ({ download: mock.fn(async () => ({ data: errorDescarga ? null : tamanoIncorrecto ? new Blob(['otro'], { type: 'application/pdf' }) : blob, error: errorDescarga })) }) },
    from(tabla) {
      const valor = () => ({ data: tabla === 'usuario' ? { tipo_usuario: tipo } : filas, error: null })
      const consulta = { select: () => consulta, eq: () => consulta,
        single: async () => valor(), then: (resolve, reject) => Promise.resolve(valor()).then(resolve, reject) }
      return consulta
    },
  }
}

test('la comprobacion propia descarga dos PDF y el resumen no exporta datos privados', async () => {
  const pruebas = crearPruebasHttp(() => cliente())
  const ingreso = await pruebas.ingresar(' Persona@ejemplo.test ', 'clave-ficticia')
  const descarga = await pruebas.descargarPropios()
  assert.equal(descarga.estado, 'aprobado')
  const resumen = JSON.stringify([ingreso, descarga])
  for (const privado of ['persona@ejemplo.test', 'clave-ficticia', 'credencial-ficticia', 'renovacion-ficticia', '1-privado.pdf']) assert.equal(resumen.includes(privado), false)
})

test('un PDF de tamaño incorrecto no se presenta como descarga propia aprobada', async () => {
  const pruebas = crearPruebasHttp(() => cliente({ tamanoIncorrecto: true }))
  await pruebas.ingresar('x@ejemplo.test', 'clave-ficticia')
  await assert.rejects(pruebas.descargarPropios(), ErrorPrueba)
})

test('solo un rechazo verificable del servidor aprueba revocacion; errores de red quedan inconclusos', async () => {
  for (const [errorRenovacion, esperado] of [
    [{ code: 'refresh_token_not_found' }, 'aprobado'],
    [{ code: 'session_not_found' }, 'aprobado'],
    [{ message: 'Failed to fetch' }, 'inconcluso'],
    [{ code: 'refresh_token_already_used' }, 'inconcluso'],
    [null, 'fallo'],
  ]) {
    const pruebas = crearPruebasHttp(() => cliente({ errorRenovacion }))
    await pruebas.ingresar('x@ejemplo.test', 'clave-ficticia')
    assert.equal((await pruebas.comprobarRevocacion()).estado, esperado)
  }
})

test('la clave anterior requiere la cuenta preparada y un rechazo real de credenciales', async () => {
  const clientes = [cliente(), cliente({ errorIngreso: { code: 'invalid_credentials' } })]
  const pruebas = crearPruebasHttp(() => clientes.shift())
  await assert.rejects(pruebas.ingresar('x@ejemplo.test', 'ficticia', 'anterior'), ErrorPrueba)
  await pruebas.ingresar('x@ejemplo.test', 'ficticia')
  await assert.rejects(pruebas.ingresar('otro@ejemplo.test', 'ficticia', 'anterior'), ErrorPrueba)
  assert.equal((await pruebas.ingresar('x@ejemplo.test', 'anterior-ficticia', 'anterior')).estado, 'aprobado')
})

test('una clave anterior todavia valida se marca como fallo y cierra solo la sesión de prueba', async () => {
  const inicial = cliente()
  const intento = cliente()
  const clientes = [inicial, intento]
  const pruebas = crearPruebasHttp(() => clientes.shift())
  await pruebas.ingresar('x@ejemplo.test', 'ficticia')
  assert.equal((await pruebas.ingresar('x@ejemplo.test', 'anterior-ficticia', 'anterior')).estado, 'fallo')
  assert.deepEqual(intento.auth.signOut.mock.calls[0].arguments, [{ scope: 'local' }])
  assert.equal(inicial.auth.signOut.mock.callCount(), 0)
})

test('aislamiento distingue acceso ajeno, rechazo y error de red sin contar admin como intruso', async () => {
  for (const [opciones, esperado] of [
    [{ filas: [], errorDescarga: { statusCode: 400 } }, 'aprobado'],
    [{ filas: [], errorDescarga: { status: 403 } }, 'aprobado'],
    [{ filas: [], errorDescarga: { status: 401 } }, 'inconcluso'],
    [{ filas: [], errorDescarga: { message: 'Failed to fetch' } }, 'inconcluso'],
    [{ filas: [] }, 'fallo'],
    [{ filas: documentos }, 'fallo'],
  ]) {
    const propio = cliente()
    const clientes = [propio, cliente({ id: 'otra-cuenta', tipo: 'lector_escritor', ...opciones })]
    const pruebas = crearPruebasHttp(() => clientes.shift())
    await pruebas.ingresar('x@ejemplo.test', 'ficticia')
    await pruebas.descargarPropios()
    await pruebas.ingresar('otra@ejemplo.test', 'ficticia', 'otra')
    assert.deepEqual(propio.auth.signOut.mock.calls[0].arguments, [{ scope: 'local' }])
    assert.equal((await pruebas.comprobarAjeno()).estado, esperado)
  }
  const clientes = [cliente(), cliente({ id: 'admin', tipo: 'administrador' })]
  const pruebas = crearPruebasHttp(() => clientes.shift())
  await pruebas.ingresar('x@ejemplo.test', 'ficticia')
  await pruebas.descargarPropios()
  await pruebas.ingresar('admin@ejemplo.test', 'ficticia', 'otra')
  await assert.rejects(pruebas.comprobarAjeno(), /sin rol administrador/)
})
