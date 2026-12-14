import { supabase } from '../../supabaseClient.js'
import { AuthError } from './authApi.js'

export async function obtenerGestionCuenta() {
  let resultado
  try { resultado = await supabase.rpc('fn_cu02_estado_gestion') } catch {
    throw new AuthError('No pudimos consultar tu cuenta. Revisá la conexión e intentá nuevamente.')
  }
  if (resultado.error || !Array.isArray(resultado.data?.obligaciones?.prestamos) || typeof resultado.data.obligaciones.puede_desactivar!=='boolean' || !Array.isArray(resultado.data.solicitudes)) {
    throw new AuthError('No pudimos cargar la gestión de cuenta. Intentá nuevamente más adelante.')
  }
  return resultado.data
}
