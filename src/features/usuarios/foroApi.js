import { supabase } from '../../supabaseClient'

const PAGINA = 12

function verificar({ data, error }) {
  if (error) throw error
  return data
}

function mensajeError(error) {
  if (error?.code === '42501') return 'Necesitás una cuenta activa para participar en los foros.'
  if (error?.code === 'P0002') return 'El hilo o la publicación ya no está disponible.'
  if (error?.code === '23505') return 'Esta acción ya se realizó.'
  if (error?.code === '22023' && error?.message) return error.message
  return 'No pudimos completar la acción. Revisá tu conexión e intentá nuevamente.'
}

async function firmasDe(ids) {
  const distintos = [...new Set(ids.filter(Boolean))]
  if (!distintos.length) return {}
  const filas = verificar(await supabase.rpc('fn_cu13_firmas', { p_ids: distintos.slice(0, 100) })) ?? []
  return Object.fromEntries(filas.map((fila) => [fila.id_usuario, fila.nombre]))
}

export const foroApi = {
  mensajeError,

  async listar({ categoria = '', pagina = 0 } = {}) {
    let consulta = supabase.from('foro')
      .select('id_foro,titulo,categoria,id_usuario_creador,fecha_creacion', { count: 'exact' })
      .order('fecha_creacion', { ascending: false })
      .range(pagina * PAGINA, (pagina + 1) * PAGINA - 1)
    if (categoria) consulta = consulta.eq('categoria', categoria)
    const { data, error, count } = await consulta
    if (error) throw error
    const firmas = await firmasDe((data ?? []).map((hilo) => hilo.id_usuario_creador))
    return { hilos: data ?? [], total: count ?? 0, firmas, tamanoPagina: PAGINA }
  },

  async obtener(id, idUsuario) {
    const [hilo, publicaciones, seguimiento] = await Promise.all([
      supabase.from('foro').select('id_foro,titulo,categoria,id_usuario_creador,fecha_creacion').eq('id_foro', id).maybeSingle(),
      supabase.from('publicacion_foro').select('id_publicacion,id_usuario,contenido,fecha_publicacion').eq('id_foro', id).eq('estado', 'activa').order('fecha_publicacion', { ascending: true }),
      supabase.from('seguimiento_foro').select('id_foro').eq('id_foro', id).eq('id_usuario', idUsuario).maybeSingle(),
    ])
    const datos = verificar(hilo)
    const mensajes = verificar(publicaciones) ?? []
    verificar(seguimiento)
    const firmas = await firmasDe([datos?.id_usuario_creador, ...mensajes.map((p) => p.id_usuario)])
    return { hilo: datos, publicaciones: mensajes, siguiendo: Boolean(seguimiento.data), firmas }
  },

  async crear({ titulo, categoria, contenido }) {
    return verificar(await supabase.rpc('fn_cu13_crear_hilo', {
      p_titulo: titulo.trim(), p_categoria: categoria, p_contenido: contenido.trim(),
    }))
  },

  async responder(id, contenido) {
    return verificar(await supabase.rpc('fn_cu13_responder', { p_id_foro: id, p_contenido: contenido.trim() }))
  },

  async seguir(id, idUsuario) {
    verificar(await supabase.from('seguimiento_foro').insert({ id_foro: id, id_usuario: idUsuario }))
  },

  async dejarDeSeguir(id, idUsuario) {
    verificar(await supabase.from('seguimiento_foro').delete().eq('id_foro', id).eq('id_usuario', idUsuario))
  },

  async reportar(idPublicacion, motivo) {
    return verificar(await supabase.rpc('fn_cu13_reportar_publicacion', {
      p_id_publicacion: idPublicacion, p_motivo: motivo.trim(),
    }))
  },

  async listarReportes() {
    const reportes = verificar(await supabase.from('reporte_publicacion_foro')
      .select('id_reporte,id_publicacion,motivo,fecha_creacion')
      .eq('estado', 'pendiente').order('fecha_creacion', { ascending: true }).limit(50)) ?? []
    if (!reportes.length) return []
    const publicaciones = verificar(await supabase.from('publicacion_foro')
      .select('id_publicacion,id_foro,contenido').in('id_publicacion', reportes.map((r) => r.id_publicacion))) ?? []
    const porId = Object.fromEntries(publicaciones.map((p) => [p.id_publicacion, p]))
    return reportes.map((reporte) => ({ ...reporte, publicacion: porId[reporte.id_publicacion] ?? null }))
  },

  async resolverReporte(idReporte, ocultar) {
    return verificar(await supabase.rpc('fn_cu13_resolver_reporte', {
      p_id_reporte: idReporte, p_ocultar: ocultar,
    }))
  },

  async listarAvisos() {
    return verificar(await supabase.from('notificacion')
      .select('id_notificacion,contenido,referencia_id,leida,fecha_creacion')
      .eq('tipo', 'foro').order('fecha_creacion', { ascending: false }).limit(8)) ?? []
  },

  async marcarAvisoLeido(id) {
    verificar(await supabase.from('notificacion').update({ leida: true }).eq('id_notificacion', id))
  },
}
