/**
 * Seguir autores desde su perfil (tabla seguimiento_autor).
 *
 * Dos tipos de autor:
 *   { tipo: 'plataforma', id }            lector_escritor que publica escritos
 *   { tipo: 'libro', nombre, wikidataId } autor de libros del catálogo
 *
 * La base garantiza que un lector no siga dos veces al mismo autor: la UNIQUE
 * (id_seguidor, autor_clave). Si igual se intenta, se toma como "ya lo seguía".
 *
 * TODO(schema): la tabla la crea database/seguimiento_autor.sql. Mientras no
 * exista, obtenerSeguimiento devuelve { disponible: false } y el perfil no
 * muestra el botón.
 *
 * TODO(recomendaciones): la relación todavía no se usa para recomendar.
 */

import { supabase } from '../../supabaseClient'
import { errorDeCancelacion, fueCancelada, traducirErrorSupabase } from './catalogoApi'

const TABLA = 'seguimiento_autor'

/**
 * Igual que la columna autor_clave de la base: 'u:<uuid>' o 'n:<nombre>' sin
 * tildes, en minúsculas y con los espacios colapsados.
 */
export function claveDeAutor(autor) {
  if (autor.tipo === 'plataforma') return `u:${autor.id}`
  const nombre = autor.nombre.trim().replace(/\s+/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  return `n:${nombre}`
}

/** La tabla todavía no existe: el SQL no se aplicó. */
function faltaLaTabla(error) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

/**
 * ¿El usuario sigue a este autor?
 * @returns {Promise<{disponible: boolean, siguiendo: boolean}>}
 */
export async function obtenerSeguimiento(autor, { signal } = {}) {
  let consulta = supabase.from(TABLA).select('id_seguimiento').eq('autor_clave', claveDeAutor(autor)).limit(1)
  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    if (faltaLaTabla(error)) return { disponible: false, siguiendo: false }
    throw traducirErrorSupabase(error, 'consultar si seguís a este autor')
  }
  // La RLS solo devuelve los seguimientos propios: no hace falta filtrar por seguidor.
  return { disponible: true, siguiendo: (data ?? []).length > 0 }
}

/**
 * Empieza a seguir al autor. Devuelve false si ya lo seguía (la base lo
 * rechazó por repetido), true si es nuevo.
 */
export async function seguirAutor(idSeguidor, autor) {
  const fila =
    autor.tipo === 'plataforma'
      ? { id_seguidor: idSeguidor, id_autor: autor.id }
      : {
          id_seguidor: idSeguidor,
          autor_nombre: autor.nombre.trim().slice(0, 255),
          autor_wikidata_id: /^Q[0-9]+$/.test(autor.wikidataId ?? '') ? autor.wikidataId : null,
        }

  const { error } = await supabase.from(TABLA).insert(fila)
  if (!error) return true
  if (error.code === '23505') return false
  if (error.code === '42501') {
    throw new Error('Tu cuenta no puede seguir autores. Solo las cuentas de lector activas pueden hacerlo.')
  }
  throw traducirErrorSupabase(error, 'seguir al autor')
}

export async function dejarDeSeguirAutor(autor) {
  // La RLS limita el borrado a los seguimientos propios.
  const { error } = await supabase.from(TABLA).delete().eq('autor_clave', claveDeAutor(autor))
  if (error) throw traducirErrorSupabase(error, 'dejar de seguir al autor')
}
