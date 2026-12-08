/**
 * CU06a / CU06b — Listas personales de obras.
 *
 * Modelo real de la base (consultado en Supabase, no en los .sql del repo):
 *   lista_personal (id_lista serial PK, id_usuario uuid FK -> lector_escritor,
 *                   nombre varchar(100) NOT NULL)
 *   lista_obra     (id_lista FK ON DELETE CASCADE, id_obra FK -> obra,
 *                   fecha_agregado timestamp, PK (id_lista, id_obra))
 *
 * Consecuencias que este módulo refleja:
 *   - Solo un `lector_escritor` puede tener listas: la FK apunta a
 *     lector_escritor y las cuentas de biblioteca, editorial o administrador no
 *     tienen fila ahí (el INSERT falla con 23503).
 *   - Una obra no se repite en una lista: la PK compuesta devuelve 23505.
 *   - Borrar una lista borra sus ítems (cascada), no hace falta limpiarlos.
 *   - La RLS (lista_personal_propia, lista_obra_propia) solo deja ver y tocar
 *     las listas propias, y solo con la cuenta activa. Un UPDATE o DELETE sobre
 *     una lista ajena no da error: afecta 0 filas. Por eso las mutaciones piden
 *     `.select()` y verifican que volvió la fila.
 *   - "Favoritos" es una lista_personal con nombre reservado (ver
 *     alternarFavorito en catalogoApi.js). La base no lo protege: lo hace el
 *     cliente, que no deja crear ni renombrar otra lista con ese nombre, ni
 *     renombrar o borrar la de favoritos.
 *
 * TODO(schema): no hay descripción ni visibilidad (todas las listas son
 * privadas por RLS), ni UNIQUE (id_usuario, nombre), ni CHECK de nombre no
 * vacío. Mientras no existan, la unicidad y el nombre en blanco se validan acá.
 */

import { supabase } from '../../supabaseClient'
import {
  CAMPOS_VISTA,
  CatalogoError,
  LISTA_FAVORITOS,
  VISTA,
  errorDeCancelacion,
  fueCancelada,
  normalizarObra,
  traducirErrorSupabase,
} from './catalogoApi'

/** Coincide con varchar(100) de lista_personal.nombre. */
export const LARGO_MAXIMO_NOMBRE_LISTA = 100

export function textoCantidadObras(cantidad) {
  return cantidad === 1 ? '1 obra' : `${cantidad} obras`
}

function normalizarNombre(nombre) {
  return String(nombre ?? '').trim().replace(/\s+/g, ' ')
}

function mismoNombre(a, b) {
  return normalizarNombre(a).toLocaleLowerCase('es') === normalizarNombre(b).toLocaleLowerCase('es')
}

export function esListaFavoritos(lista) {
  return mismoNombre(lista?.nombre, LISTA_FAVORITOS)
}

/**
 * Valida un nombre de lista antes de mandarlo. Devuelve el mensaje de error o
 * null si es válido. `idExcluido` es la lista que se está renombrando, que no
 * cuenta como duplicado de sí misma.
 */
export function validarNombreLista(nombre, listasExistentes = [], idExcluido = null) {
  const limpio = normalizarNombre(nombre)
  if (!limpio) return 'Escribí un nombre para la lista.'
  if (limpio.length > LARGO_MAXIMO_NOMBRE_LISTA) {
    return `El nombre no puede superar los ${LARGO_MAXIMO_NOMBRE_LISTA} caracteres.`
  }
  if (mismoNombre(limpio, LISTA_FAVORITOS)) {
    return `"${LISTA_FAVORITOS}" está reservado para tus obras favoritas. Elegí otro nombre.`
  }
  // TODO(schema): con UNIQUE (id_usuario, lower(nombre)) esto lo garantiza la
  // base; hoy dos pestañas abiertas podrían crear el mismo nombre a la vez.
  const repetida = listasExistentes.find(
    (lista) => lista.id !== idExcluido && mismoNombre(lista.nombre, limpio),
  )
  if (repetida) return `Ya tenés una lista llamada "${repetida.nombre}".`
  return null
}

/**
 * Traduce los errores propios de listas a mensajes para el usuario. Lo que no
 * es específico de listas lo resuelve traducirErrorSupabase.
 */
function traducirErrorLista(error, accion, { duplicado } = {}) {
  if (error?.code === '23505') {
    return new CatalogoError(duplicado ?? 'Ese elemento ya existe.', { cause: error })
  }
  if (error?.code === '23503') {
    // La FK que falla dice qué pasó: la lista ya no existe, la obra no existe,
    // o la cuenta no es lector_escritor.
    const detalle = `${error.message ?? ''} ${error.details ?? ''}`
    if (/lista_personal_id_usuario_fkey/.test(detalle)) {
      return new CatalogoError(
        'Las listas son para cuentas de lector o escritor. Tu cuenta no tiene ese perfil.',
        { cause: error },
      )
    }
    if (/lista_obra_id_obra_fkey/.test(detalle)) {
      return new CatalogoError('Esta obra ya no está en el catálogo.', { cause: error })
    }
    return new CatalogoError('Esa lista ya no existe. Puede que la hayas borrado en otra pestaña.', {
      cause: error,
    })
  }
  if (error?.code === '42501' || /row-level security/i.test(error?.message ?? '')) {
    return new CatalogoError(
      'No tenés permiso para modificar esta lista. Revisá que tu sesión siga activa.',
      { cause: error },
    )
  }
  return traducirErrorSupabase(error, accion)
}

function normalizarLista(fila) {
  const lista = {
    id: fila.id_lista,
    nombre: fila.nombre,
    // lista_obra(count) llega como [{ count: n }].
    cantidad: Array.isArray(fila.lista_obra) ? (fila.lista_obra[0]?.count ?? 0) : 0,
  }
  return { ...lista, esFavoritos: esListaFavoritos(lista) }
}

/** Listas propias con su cantidad de obras. Favoritos primero, el resto por nombre. */
export async function obtenerMisListas(idUsuario, { signal } = {}) {
  let consulta = supabase
    .from('lista_personal')
    .select('id_lista, nombre, lista_obra(count)')
    .eq('id_usuario', idUsuario)
    .order('nombre')

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorLista(error, 'cargar tus listas')
  }

  const listas = (data ?? []).map(normalizarLista)
  return [...listas.filter((l) => l.esFavoritos), ...listas.filter((l) => !l.esFavoritos)]
}

export async function crearLista(idUsuario, nombre) {
  const { data, error } = await supabase
    .from('lista_personal')
    .insert({ id_usuario: idUsuario, nombre: normalizarNombre(nombre) })
    .select('id_lista, nombre')
    .single()

  if (error) {
    throw traducirErrorLista(error, 'crear la lista', {
      duplicado: 'Ya tenés una lista con ese nombre.',
    })
  }
  return { ...normalizarLista(data), cantidad: 0 }
}

export async function renombrarLista(idLista, nombre) {
  const { data, error } = await supabase
    .from('lista_personal')
    .update({ nombre: normalizarNombre(nombre) })
    .eq('id_lista', idLista)
    .select('id_lista, nombre')
    .maybeSingle()

  if (error) {
    throw traducirErrorLista(error, 'renombrar la lista', {
      duplicado: 'Ya tenés una lista con ese nombre.',
    })
  }
  if (!data) {
    throw new CatalogoError('No encontramos esa lista. Puede que la hayas borrado en otra pestaña.')
  }
  return data.nombre
}

/** Borra la lista; sus ítems se van por ON DELETE CASCADE. */
export async function eliminarLista(idLista) {
  const { data, error } = await supabase
    .from('lista_personal')
    .delete()
    .eq('id_lista', idLista)
    .select('id_lista')

  if (error) throw traducirErrorLista(error, 'eliminar la lista')
  if (!data?.length) {
    throw new CatalogoError('No encontramos esa lista. Puede que ya estuviera borrada.')
  }
}

/**
 * Obras de una lista, de la más reciente a la más vieja.
 *
 * Dos pasos: los ids desde lista_obra y los datos desde la vista del catálogo,
 * para reusar normalizarObra. La vista es security_invoker, así que respeta la
 * RLS de obra: una obra que dejó de estar publicada no vuelve, y se informa
 * como "no disponible" para que se pueda quitar igual.
 */
export async function obtenerObrasDeLista(idLista, { signal } = {}) {
  let consultaItems = supabase
    .from('lista_obra')
    .select('id_obra, fecha_agregado')
    .eq('id_lista', idLista)
    .order('fecha_agregado', { ascending: false })

  if (signal) consultaItems = consultaItems.abortSignal(signal)

  const { data: items, error } = await consultaItems
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorLista(error, 'cargar las obras de la lista')
  }
  if (!items?.length) return []

  let consultaObras = supabase
    .from(VISTA)
    .select(CAMPOS_VISTA)
    .in(
      'id_obra',
      items.map((item) => item.id_obra),
    )

  if (signal) consultaObras = consultaObras.abortSignal(signal)

  const { data: filas, error: errorObras } = await consultaObras
  if (errorObras) {
    if (fueCancelada(errorObras, signal)) throw errorDeCancelacion()
    throw traducirErrorLista(errorObras, 'cargar las obras de la lista')
  }

  const porId = new Map((filas ?? []).map((fila) => [fila.id_obra, normalizarObra(fila)]))
  return items.map((item) => ({
    idObra: item.id_obra,
    fechaAgregado: item.fecha_agregado,
    obra: porId.get(item.id_obra) ?? null,
  }))
}

/**
 * Listas propias (sin Favoritos, que tiene su propio botón en la ficha) con un
 * indicador de si la obra ya está en cada una.
 *
 * El filtro sobre la relación embebida no descarta listas: solo deja en
 * `lista_obra` la fila de esta obra, si existe.
 *
 * Con `idObra` null (obra todavía no catalogada) no puede estar en ninguna
 * lista: se traen solo las listas, todas sin marcar.
 */
export async function obtenerListasConObra(idUsuario, idObra, { signal } = {}) {
  let consulta = supabase
    .from('lista_personal')
    .select(idObra ? 'id_lista, nombre, lista_obra(id_obra)' : 'id_lista, nombre')
    .eq('id_usuario', idUsuario)
    .order('nombre')

  if (idObra) consulta = consulta.eq('lista_obra.id_obra', idObra)

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorLista(error, 'cargar tus listas')
  }

  return (data ?? [])
    .map((fila) => ({
      id: fila.id_lista,
      nombre: fila.nombre,
      contieneObra: (fila.lista_obra ?? []).length > 0,
    }))
    .filter((lista) => !esListaFavoritos(lista))
}

/**
 * Agrega la obra a la lista. A diferencia de Favoritos, el duplicado NO se
 * traga: quien llama recibe un error con `codigo === 'duplicada'` y un mensaje
 * claro, y decide cómo mostrarlo.
 */
export async function agregarObraALista(lista, idObra) {
  const { error } = await supabase
    .from('lista_obra')
    .insert({ id_lista: lista.id, id_obra: idObra })

  if (error) {
    const traducido = traducirErrorLista(error, 'agregar la obra a la lista', {
      duplicado: `Esta obra ya estaba en "${lista.nombre}". No se agregó de nuevo.`,
    })
    if (error.code === '23505') traducido.codigo = 'duplicada'
    throw traducido
  }
}

export async function quitarObraDeLista(idLista, idObra) {
  const { error } = await supabase
    .from('lista_obra')
    .delete()
    .eq('id_lista', idLista)
    .eq('id_obra', idObra)

  if (error) throw traducirErrorLista(error, 'quitar la obra de la lista')
}
