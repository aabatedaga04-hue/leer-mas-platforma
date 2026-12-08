import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { CASOS_CONTRASENA } from './fixtures/contrasenas.js'

const cliente = { auth: {}, functions: {}, rpc: mock.fn() }
mock.module('../../supabaseClient.js', { exports: { supabase: cliente } })
const api = await import('./authApi.js')
globalThis.window = { location: { origin: 'http://localhost:5173' } }

const personales = () => ({
  tipoUsuario: 'lector_escritor', email: ' Lector@ejemplo.com ',
  contrasena: 'Lecturas1!', confirmacion: 'Lecturas1!', aceptaPoliticas: true,
  nombre: 'Alex', apellido: 'Lopez', apodo: 'alex',
  codigoPais: '+54', telefono: '1112345678', pais: 'Argentina', provincia: 'Buenos Aires', localidad: 'La Plata',
})
beforeEach(() => {
  cliente.auth = {
    signUp: mock.fn(async () => ({ data: { user: { id: 'nuevo', identities: [{}] } }, error: null })),
    signInWithPassword: mock.fn(async () => ({ data: { session: { user: { id: 'usuario' } } }, error: null })),
    resetPasswordForEmail: mock.fn(async () => ({ error: null })),
    verifyOtp: mock.fn(async () => ({ data: { session: { user: { id: 'usuario' } } }, error: null })),
    resend: mock.fn(async () => ({ error: null })),
    updateUser: mock.fn(async () => ({ error: null })),
    signOut: mock.fn(async () => ({ error: null })),
  }
  cliente.functions = { invoke: mock.fn(async () => ({ data: { ok: true }, error: null })) }
  cliente.rpc = mock.fn(async () => ({ data: false, error: null }))
})

test('registro personal normaliza correo, usa el perfil unico y redirige a verificacion', async () => {
  await api.registrarUsuario(personales())
  const [peticion] = cliente.auth.signUp.mock.calls[0].arguments
  assert.equal(peticion.email, 'lector@ejemplo.com')
  assert.equal(peticion.options.data.tipo_usuario, 'lector_escritor')
  assert.equal(peticion.options.emailRedirectTo, 'http://localhost:5173/verificar-correo')
  assert.equal(peticion.options.data.politicas_aceptadas, 'true')
})

test('no envia registro con contraseña debil, confirmacion distinta o sin politicas', async () => {
  for (const invalido of [
    { contrasena: 'abc' }, { confirmacion: 'Otra!' }, { aceptaPoliticas: false },
  ]) await assert.rejects(api.registrarUsuario({ ...personales(), ...invalido }), api.AuthError)
  assert.equal(cliente.auth.signUp.mock.callCount(), 0)
})

test('una respuesta ofuscada por correo duplicado no se presenta como registro exitoso', async () => {
  cliente.auth.signUp = mock.fn(async () => ({ data: { user: { identities: [] } }, error: null }))
  await assert.rejects(api.registrarUsuario(personales()), /Ya existe una cuenta/)
})

test('biblioteca registra la institucion y ambos PDF mediante la funcion de servidor', async () => {
  const archivos = [1, 2].map((n) => new File(['%PDF-1.7 ejemplo'], `respaldo${n}.pdf`, { type: 'application/pdf' }))
  await api.registrarUsuario({ ...personales(), tipoUsuario: 'biblioteca', cuit: '20123456789', nombreInstitucion: 'Biblioteca', direccion: 'Calle 1' }, archivos)
  const [nombre, { body }] = cliente.functions.invoke.mock.calls[0].arguments
  const { metadata } = JSON.parse(body.get('datos'))
  assert.equal(nombre, 'registro-institucional')
  assert.equal(body.getAll('documentos').length, 2)
  assert.equal(metadata.nombre_institucion, 'Biblioteca')
  assert.equal(metadata.nombre, undefined)
  assert.equal(metadata.apellido, undefined)
  assert.equal(cliente.auth.signUp.mock.callCount(), 0)
})

test('login distingue correo no registrado y clave incorrecta en español', async () => {
  cliente.auth.signInWithPassword = mock.fn(async () => ({ error: { message: 'Invalid login credentials' } }))
  await assert.rejects(api.iniciarSesion({ email: 'x@ejemplo.com', contrasena: 'incorrecta' }), { code: 'usuario_no_registrado' })
  cliente.rpc = mock.fn(async () => ({ data: true, error: null }))
  await assert.rejects(api.iniciarSesion({ email: 'x@ejemplo.com', contrasena: 'incorrecta' }), { code: 'contrasena_incorrecta' })
})

test('fallo de consulta de correo conserva un error generico y no inventa un registro inexistente', async () => {
  cliente.auth.signInWithPassword = mock.fn(async () => ({ error: { message: 'Invalid login credentials' } }))
  cliente.rpc = mock.fn(async () => ({ error: { message: 'Network error' } }))
  await assert.rejects(api.iniciarSesion({ email: 'x@ejemplo.com', contrasena: 'incorrecta' }), /correo o la contraseña/)
})

test('errores de verificacion, limite y red se traducen', async () => {
  for (const [message, patron] of [['Email not confirmed', /verificar tu correo/], ['Too many requests', /demasiados intentos/], ['Failed to fetch', /conectarnos/]]) {
    cliente.auth.signInWithPassword = mock.fn(async () => ({ error: { message } }))
    await assert.rejects(api.iniciarSesion({ email: 'x@ejemplo.com', contrasena: 'clave' }), patron)
  }
})

test('recuperacion usa el correo normalizado y la ruta de nueva contraseña', async () => {
  await api.solicitarRecuperacion(' Alex@ejemplo.com ')
  assert.deepEqual(cliente.auth.resetPasswordForEmail.mock.calls[0].arguments,
    ['alex@ejemplo.com', { redirectTo: 'http://localhost:5173/restablecer-contrasena' }])
})

test('recuperacion exitosa revoca refresh tokens de todas las sesiones', async () => {
  await api.actualizarContrasena('Lecturas1!')
  assert.deepEqual(cliente.auth.updateUser.mock.calls[0].arguments, [{ password: 'Lecturas1!' }])
  assert.deepEqual(cliente.auth.signOut.mock.calls[0].arguments, [{ scope: 'global' }])
})

test('actualizacion fallida no cierra la sesion ni informa exito', async () => {
  cliente.auth.updateUser = mock.fn(async () => ({ error: { message: 'Weak password' } }))
  await assert.rejects(api.actualizarContrasena('Lecturas1!'), /requisitos/)
  assert.equal(cliente.auth.signOut.mock.callCount(), 0)
})

test('si cambia la contraseña pero falla el cierre global, informa ambas cosas sin prometer éxito completo', async () => {
  cliente.auth.signOut = mock.fn(async () => ({ error: { message: 'Network error' } }))
  await assert.rejects(api.actualizarContrasena('Lecturas1!'), /fue actualizada, pero no pudimos cerrar las sesiones/)
  assert.equal(cliente.auth.updateUser.mock.callCount(), 1)
  assert.deepEqual(cliente.auth.signOut.mock.calls[0].arguments, [{ scope: 'global' }])
})

test('solo admite exactamente dos PDF no vacios de hasta 10 MB', () => {
  const pdf = { type: 'application/pdf', size: 1024 }
  assert.equal(api.validarDocumentos([pdf, pdf]), null)
  for (const archivos of [[pdf], [pdf, pdf, pdf], [pdf, { ...pdf, size: 0 }], [pdf, { ...pdf, size: 10485761 }], [pdf, { ...pdf, type: 'image/png' }]]) {
    assert.equal(typeof api.validarDocumentos(archivos), 'string')
  }
})

test('confirmacion usa verifyOtp con tipo email fijo y rechaza tokens vacios antes de llamar al servidor', async () => {
  for (const token of [null, '', '  ', 'a'.repeat(2049)]) await assert.rejects(api.confirmarCorreo(token), api.AuthError)
  assert.equal(cliente.auth.verifyOtp.mock.callCount(), 0)
  await api.confirmarCorreo('hash-de-prueba')
  assert.deepEqual(cliente.auth.verifyOtp.mock.calls[0].arguments, [{ token_hash: 'hash-de-prueba', type: 'email' }])
})

test('confirmacion no anuncia exito sin sesion y explica en español un enlace ya usado', async () => {
  cliente.auth.verifyOtp = mock.fn(async () => ({ data: {}, error: null }))
  await assert.rejects(api.confirmarCorreo('ejemplo'), /Intentá ingresar/)
  cliente.auth.verifyOtp = mock.fn(async () => ({ error: { code: 'otp_expired', message: 'Token has expired or is invalid' } }))
  await assert.rejects(api.confirmarCorreo('ejemplo'), { code: 'otp_expired', message: /ya se utilizó/ })
})

test('reenvio normaliza correo, conserva la ruta y traduce destinatarios no habilitados', async () => {
  await api.reenviarVerificacion(' Alex@ejemplo.com ')
  assert.deepEqual(cliente.auth.resend.mock.calls[0].arguments, [{ type: 'signup', email: 'alex@ejemplo.com', options: { emailRedirectTo: 'http://localhost:5173/verificar-correo' } }])
  cliente.auth.resend = mock.fn(async () => ({ error: { code: 'email_address_not_authorized', message: 'Email address not authorized' } }))
  await assert.rejects(api.reenviarVerificacion('alex@ejemplo.com'), /Contactá a la administración/)
})

test('regla de contraseña coincide con el preset nativo en longitud, clases, Unicode y límite de bytes', () => {
  for (const { nombre, valor, valida } of CASOS_CONTRASENA) {
    assert.equal(api.validarContrasena(valor).length === 0, valida, nombre)
  }
})

test('registro y nueva contraseña rechazan la regla antigua sin número antes de llamar a Auth', async () => {
  await assert.rejects(api.registrarUsuario({ ...personales(), contrasena: 'Lecturas!', confirmacion: 'Lecturas!' }), /requisitos/)
  await assert.rejects(api.actualizarContrasena('Lecturas!'), /requisitos/)
  assert.equal(cliente.auth.signUp.mock.callCount(), 0)
  assert.equal(cliente.auth.updateUser.mock.callCount(), 0)
})

test('el rechazo nativo por composición se traduce usando el código de Auth', async () => {
  cliente.auth.signUp = mock.fn(async () => ({ error: { code: 'weak_password', message: 'Password should contain at least one character of each: abc, ABC, 012, !' } }))
  await assert.rejects(api.registrarUsuario(personales()), { code: 'weak_password', message: 'La contraseña no cumple los requisitos de seguridad.' })
})
