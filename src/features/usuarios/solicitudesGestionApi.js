import { supabase } from '../../supabaseClient.js'

export async function listarGestiones(estado='pendiente',desde=0){
  if(![null,'pendiente','aprobada','rechazada'].includes(estado)||!Number.isInteger(desde)||desde<0)throw new Error('El filtro de solicitudes no es válido.')
  let resultado
  try{resultado=await supabase.rpc('fn_cu02_listar_gestiones',{p_estado:estado,p_desde:desde})}catch{throw new Error('No pudimos consultar las solicitudes. Revisá la conexión.')}
  if(resultado.error)throw new Error('No pudimos consultar las solicitudes. Comprobá tu sesión y tus permisos de Administración.')
  if(!Array.isArray(resultado.data?.solicitudes)||typeof resultado.data.hay_mas!=='boolean'
    ||!resultado.data.solicitudes.every(p=>Number.isInteger(p?.id_solicitud)&&p.id_solicitud>0&&['pendiente','aprobada','rechazada'].includes(p.estado)
      &&['modificacion_institucional','desactivacion_institucional'].includes(p.tipo)&&Number.isFinite(Date.parse(p.fecha_solicitud))
      &&typeof p.datos_actuales==='object'&&p.datos_actuales!==null))throw new Error('El listado de solicitudes no tiene el formato esperado.')
  return resultado.data
}

export async function resolverGestion(idSolicitud,aprobar,comentario){
  if(!Number.isInteger(idSolicitud)||idSolicitud<1||typeof aprobar!=='boolean'||typeof comentario!=='string'||comentario.length>1000)throw new Error('La resolución no es válida.')
  let resultado
  try{resultado=await supabase.functions.invoke('resolver-gestion-cuenta',{body:{idSolicitud,aprobar,comentario,confirmacion:'RESOLVER'}})}catch{throw new Error('No pudimos conectarnos. Actualizá la lista antes de repetir la resolución.')}
  if(resultado.error){
    let detalle;try{detalle=await resultado.error.context?.json()}catch{/* Respuesta no JSON. */}
    throw new Error(detalle?.error||'No pudimos resolver la solicitud. Consultá su estado antes de repetirla.')
  }
  if(resultado.data?.resuelta!==true||resultado.data.id_solicitud!==idSolicitud||resultado.data.estado!==(aprobar?'aprobada':'rechazada')
    ||![null,true,false].includes(resultado.data.acceso_bloqueado))throw new Error('No pudimos comprobar la resolución. Actualizá el listado antes de repetirla.')
  return resultado.data
}
