import assert from 'node:assert/strict'
import { test } from 'node:test'
import { leerEnlaceVerificacion, MENSAJE_ENLACE_USADO } from './enlaceVerificacion.js'

test('otp_expired no se presenta exclusivamente como un vencimiento de tiempo', () => {
  for (const ubicacion of [
    { hash: '#error=access_denied&error_code=otp_expired&error_description=texto-no-confiable' },
    { search: '?error_code=otp_expired' },
  ]) {
    assert.deepEqual(leerEnlaceVerificacion(ubicacion), { tokenHash: null, error: MENSAJE_ENLACE_USADO })
  }
})

test('un error del proveedor tiene prioridad sobre un token en la URL y no refleja texto ajeno', () => {
  const resultado = leerEnlaceVerificacion({ search: '?token_hash=ejemplo&type=email&error=denied&error_description=contenido-ajeno' })
  assert.equal(resultado.tokenHash, null)
  assert.ok(resultado.error)
  assert.ok(!resultado.error.includes('contenido-ajeno'))
})

test('la verificacion por hash solo admite el flujo de correo y no recuperacion o invitaciones', () => {
  assert.deepEqual(leerEnlaceVerificacion({ search: '?token_hash=ejemplo&type=email' }), { tokenHash: 'ejemplo', error: null })
  for (const search of ['?token_hash=ejemplo&type=recovery', '?token_hash=ejemplo&type=invite', '?token_hash=ejemplo', '?token_hash=&type=email']) {
    const resultado = leerEnlaceVerificacion({ search })
    assert.equal(resultado.tokenHash, null)
    assert.ok(resultado.error)
  }
})

test('abrir la pagina sin enlace no inventa un error y el callback implicito queda a cargo de Auth', () => {
  assert.deepEqual(leerEnlaceVerificacion({}), { tokenHash: null, error: null })
  assert.deepEqual(leerEnlaceVerificacion({ hash: '#access_token=ficticio&refresh_token=ficticio&type=signup' }), { tokenHash: null, error: null })
})
