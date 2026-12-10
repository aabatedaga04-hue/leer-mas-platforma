import { supabase } from '../../supabaseClient.js'
import { AuthError, validarContrasena } from './authApi.js'

export async function consultarCapacidadesSeguridad() {
  let respuesta
  try { respuesta = await supabase.functions.invoke('seguridad-cuenta', {body:{accion:'capacidades'}}) } catch {
    throw new AuthError('No pudimos cargar las opciones de seguridad. Intentá nuevamente.')
  }
  if (respuesta.error || typeof respuesta.data?.cambio_contrasena !== 'boolean' || typeof respuesta.data?.cambio_correo !== 'boolean') {
    throw new AuthError('No pudimos cargar las opciones de seguridad. Intentá nuevamente.')
  }
  return respuesta.data
}

export async function cambiarCredenciales(datos) {
  if (!datos.contrasenaActual) throw new AuthError('Ingresá tu contraseña actual.')
  if (datos.accion === 'cambiar_contrasena') {
    if (validarContrasena(datos.nuevaContrasena).length) throw new AuthError('La contraseña nueva no cumple los requisitos de seguridad.')
    if (datos.nuevaContrasena !== datos.confirmacion) throw new AuthError('Las contraseñas no coinciden.')
  } else if (datos.accion === 'cambiar_correo') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.nuevoCorreo.trim()) || datos.nuevoCorreo.trim().length > 254) throw new AuthError('Ingresá un correo electrónico válido.')
  } else if (datos.accion === 'solicitar_modificacion') {
    const nuevos = datos.datosInstitucionales
    if (!nuevos || !nuevos.nombre_verificado?.trim() || nuevos.nombre_verificado.trim().length > 150 || !/^[0-9]{11}$/.test((nuevos.cuit || '').replace(/[^0-9]/g,''))) throw new AuthError('Completá el nombre verificado y un CUIT de once dígitos.')
  } else if (datos.accion === 'desactivar_cuenta') {
    if (datos.confirmacion !== 'DESACTIVAR') throw new AuthError('Confirmá la desactivación para continuar.')
  } else throw new AuthError('La operación solicitada no está permitida.')
  if (typeof datos.motivo === 'string' && datos.motivo.length > 1000) throw new AuthError('El motivo no puede superar los 1000 caracteres.')
  let resultado
  try { resultado = await supabase.functions.invoke('seguridad-cuenta', { body: datos }) } catch {
    throw new AuthError('No pudimos conectarnos. Comprobá tu acceso antes de repetir la operación.')
  }
  if (resultado.error) {
    let detalle
    try { detalle = await resultado.error.context?.json() } catch { /* Respuesta no JSON. */ }
    if (resultado.error.context?.status === 404) throw new AuthError('La gestión de seguridad todavía no está habilitada. Intentá nuevamente más adelante.')
    throw new AuthError(detalle?.error || 'No pudimos completar el cambio. Comprobá tu acceso antes de repetirlo.')
  }
  if (datos.accion === 'cambiar_contrasena' && resultado.data?.cambio_guardado !== true) throw new AuthError('No pudimos comprobar el cambio de contraseña. Revisá tu acceso antes de repetirlo.')
  if (datos.accion === 'cambiar_correo' && resultado.data?.solicitud_enviada !== true) throw new AuthError('No pudimos comprobar la solicitud. Revisá tu correo antes de repetirla.')
  if (['solicitar_modificacion','desactivar_cuenta'].includes(datos.accion) && resultado.data?.solicitud_registrada !== true && resultado.data?.cuenta_desactivada !== true) throw new AuthError('No pudimos comprobar la operación. Consultá el estado de tu cuenta antes de repetirla.')
  return resultado.data
}

export function leerConfirmacionCambioCorreo({ search = '', hash = '' } = {}) {
  const consulta = new URLSearchParams(search)
  const fragmento = new URLSearchParams(hash.replace(/^#/, ''))
  if (consulta.has('error') || fragmento.has('error') || consulta.has('error_code') || fragmento.has('error_code')) {
    return { tokenHash: null, error: 'El enlace no es válido, ya fue utilizado o venció. Podés solicitar otro cambio desde Mi perfil.' }
  }
  const hashes = consulta.getAll('token_hash')
  const tipos = [...consulta.getAll('type'), ...fragmento.getAll('type')]
  const tokenHash = hashes[0] ?? null
  if (tipos.some((tipo) => tipo !== 'email_change') || (tokenHash && !tipos.length)
      || hashes.length > 1 || (hashes.length && (!tokenHash || tokenHash.trim() !== tokenHash || tokenHash.length > 2048))) {
    return { tokenHash: null, error: 'Este enlace no corresponde a un cambio de correo.' }
  }
  return { tokenHash, error: null }
}

function falloTemporalAuth(error) {
  return Number(error?.status) >= 500 || Number(error?.status) === 429 || error?.name === 'AuthRetryableFetchError'
}

export async function confirmarCambioCorreo(tokenHash) {
  if (!tokenHash || typeof tokenHash !== 'string') throw new AuthError('El enlace no contiene una confirmación válida.')
  let respuesta
  try { respuesta = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'email_change' }) } catch {
    throw new AuthError('No pudimos comprobar la confirmación. Revisá tu conexión antes de reintentar.', { code: 'conexion_confirmacion' })
  }
  const { data, error } = respuesta
  if (error && falloTemporalAuth(error)) {
    throw new AuthError('El servicio no pudo comprobar la confirmación. Esperá un momento antes de reintentar.', { code: 'conexion_confirmacion' })
  }
  if (error) throw new AuthError('No pudimos confirmar el cambio. El enlace puede haber vencido o ya fue utilizado.')
  // Con confirmacion segura de ambas direcciones el primer enlace puede no
  // entregar sesion. Esto nunca se anuncia como un correo ya reemplazado.
  if (!data?.user) return { pendiente: true, email: null }
  try { return await consultarCorreoVigente() } catch {
    throw new AuthError('La confirmación fue procesada, pero no pudimos consultar el correo vigente. Volvé a consultarlo sin utilizar nuevamente el enlace.', { code: 'consulta_posterior' })
  }
}

export async function consultarCorreoVigente() {
  let respuesta
  try { respuesta = await supabase.auth.getUser() } catch {
    throw new AuthError('No pudimos consultar tu correo vigente. Revisá la conexión e intentá nuevamente.')
  }
  const { data, error } = respuesta
  if (falloTemporalAuth(error)) throw new AuthError('No pudimos consultar tu correo vigente. Esperá un momento e intentá nuevamente.')
  if (error || !data?.user?.email) throw new AuthError('Ingresá nuevamente para consultar tu correo vigente.')
  return { email: data.user.email, pendiente: Boolean(data.user.new_email) }
}
