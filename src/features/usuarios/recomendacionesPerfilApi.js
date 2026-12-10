import { supabase } from '../../supabaseClient.js'
import { AuthError } from './authApi.js'

async function llamar(nombre,parametros) {
  let resultado
  try { resultado=await supabase.rpc(nombre,parametros) } catch { throw new AuthError('No pudimos conectarnos con el catálogo. Intentá nuevamente.') }
  if(resultado.error) throw new AuthError(resultado.error.code==='P0001'?resultado.error.message:'No pudimos completar la gestión de recomendaciones. Intentá nuevamente.')
  return resultado.data
}
export async function listarRecomendaciones() {
  const datos=await llamar('fn_cu02_listar_recomendaciones')
  if(!Array.isArray(datos))throw new AuthError('No pudimos cargar las recomendaciones. Intentá nuevamente.')
  return datos
}
export async function buscarRecomendables(consulta,desde=0) {
  const datos=await llamar('fn_cu02_buscar_recomendables',{p_consulta:consulta.trim(),p_desde:desde})
  if(!Array.isArray(datos?.obras)||typeof datos.hay_mas!=='boolean')throw new AuthError('No pudimos cargar los resultados. Intentá nuevamente.')
  return datos
}
export function guardarRecomendaciones(obras) {
  const ids=obras.map(obra=>obra.id)
  if(ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==ids.length) throw new AuthError('Seleccioná obras distintas del catálogo.')
  return llamar('fn_cu02_guardar_recomendaciones',{p_obras:ids})
}
