/**
 * Capa de acceso a datos del módulo Contenido (CU03 Buscar Obras / CU04 Ficha de Obra).
 *
 * Separada de los componentes para que las consultas se puedan testear y
 * reutilizar sin montar React. Todos los nombres de tabla y columna salen de
 * schema_LEERplus_supabase.sql.
 *
 * Modelo de obras (herencia por tabla):
 *   obra    -> superclase: id_obra, titulo, genero, sinopsis,
 *              fecha_publicacion, promedio_calificacion
 *   escrito -> subtipo autopublicado: id_obra (PK/FK), id_autor, contenido_url
 *   libro   -> subtipo cacheado de Google Books: id_obra (PK/FK),
 *              google_books_id, autor_texto, isbn, portada_url
 *
 * El "tipo de obra" no es una columna: se deduce de qué subtipo tiene fila.
 */

import { supabase } from '../../supabaseClient'
import { generoDesdeCategorias, resolverFiltroGenero } from './generos'
import {
  buscarVolumenes,
  esMismaObra,
  puntajeDeVolumen,
  tituloBaseDeObra,
} from '../../services/googleBooksApi'
import { buscarPublicaciones } from '../../services/openLibraryApi'
import { WikidataNoDisponible, buscarObraEnWikidata } from '../../services/wikidataApi'
import { obtenerIntroduccion } from '../../services/wikipediaApi'

export const TIPO_OBRA = {
  TODOS: 'todos',
  ESCRITO: 'escrito',
  LIBRO: 'libro',
}

export const ORDEN = {
  TITULO: 'titulo',
  ANIO: 'anio',
  CALIFICACION: 'calificacion',
}

export const DIRECCION = { ASC: 'asc', DESC: 'desc' }

/**
 * Dirección con la que arranca cada criterio, que es la que se espera al
 * elegirlo: los títulos de la A a la Z, y los años y las calificaciones de
 * mayor a menor. Desde ahí el usuario la invierte con el botón.
 */
export const DIRECCION_POR_DEFECTO = {
  [ORDEN.TITULO]: DIRECCION.ASC,
  [ORDEN.ANIO]: DIRECCION.DESC,
  [ORDEN.CALIFICACION]: DIRECCION.DESC,
}

export const RESULTADOS_POR_PAGINA = 12

/**
 * Las búsquedas y la ficha se apoyan en `vista_obra_busqueda` (ver
 * database/vista_obra_busqueda.sql), que aplana obra + escrito + libro + autor.
 *
 * El motivo es el filtro por autor: en el modelo normalizado el autor está en
 * libro.autor_texto o en lector_escritor.apodo según el subtipo, y filtrar por
 * ambos a la vez exigiría un OR entre dos tablas embebidas, que PostgREST no
 * expresa. Con la vista, `autor` es una columna común y alcanza un ILIKE.
 */
export const VISTA = 'vista_obra_busqueda'
export const CAMPOS_VISTA =
  'id_obra, titulo, genero, sinopsis, fecha_publicacion, promedio_calificacion, ' +
  'tipo, autor, google_books_id, isbn, portada_url, id_autor, contenido_url, ' +
  'fecha_publicacion_original, estado, idioma, editorial_texto, fragmento, ' +
  'perfil_publico, etiquetas, wikidata_id, cantidad_ediciones'

/** Error de dominio: mensaje ya listo para mostrarle al usuario. */
export class CatalogoError extends Error {
  constructor(message, { cause = null } = {}) {
    super(message)
    this.name = 'CatalogoError'
    this.cause = cause
  }
}

/**
 * ¿La consulta se canceló?
 *
 * supabase-js no repropaga el AbortError del fetch: lo envuelve en un objeto
 * plano `{ message: 'AbortError: signal is aborted without reason', code: '' }`,
 * sin `name` ni código, así que mirar `error.name` no alcanza. Lo confiable es
 * consultar el propio signal; el resto son redes de seguridad.
 *
 * Importa porque React monta los efectos dos veces en desarrollo: la primera
 * consulta siempre se aborta, y si eso se toma por un fallo real el catálogo
 * muestra un error apenas se abre, sin que nadie haya buscado nada.
 */
export function fueCancelada(error, signal) {
  return (
    Boolean(signal?.aborted) ||
    error?.name === 'AbortError' ||
    error?.code === '20' ||
    /abort/i.test(error?.message ?? '')
  )
}

/** Error de cancelación con la forma que espera quien llama (`name === 'AbortError'`). */
export function errorDeCancelacion() {
  const cancelado = new Error('Consulta cancelada')
  cancelado.name = 'AbortError'
  return cancelado
}

export function traducirErrorSupabase(error, accion) {
  // Sin conexión o con las variables VITE_SUPABASE_* mal cargadas, supabase-js
  // devuelve un TypeError de fetch sin código.
  if (!error?.code && /fetch|network/i.test(error?.message ?? '')) {
    return new CatalogoError(
      'No se pudo conectar con el servidor. Revisá tu conexión e intentá de nuevo.',
      { cause: error },
    )
  }

  // 42P01 la vista no existe, PGRST204/205 falta una columna que la app pide:
  // en los dos casos la base está atrasada respecto de las migraciones.
  if (
    error?.code === '42P01' ||
    error?.code === 'PGRST204' ||
    error?.code === 'PGRST205' ||
    new RegExp(VISTA).test(error?.message ?? '') ||
    /does not exist/i.test(error?.message ?? '')
  ) {
    return new CatalogoError(
      'La base está desactualizada. Corré los scripts de database/ en el SQL Editor, ' +
        'en el orden que indica cada encabezado (el último es ficha_obra_completa.sql).',
      { cause: error },
    )
  }

  return new CatalogoError(`No se pudo ${accion}. ${error?.message ?? ''}`.trim(), {
    cause: error,
  })
}

/** Aplana una fila de la vista a la forma que usa la UI. */
export function normalizarObra(fila) {
  if (!fila) return null

  return {
    id: fila.id_obra,
    titulo: fila.titulo,
    genero: fila.genero,
    sinopsis: fila.sinopsis,
    // Dos hechos distintos: el alta en la plataforma (relevante para los
    // escritos) y la publicación de la obra (lo que importa en un libro).
    fechaPublicacion: fila.fecha_publicacion,
    fechaPublicacionOriginal: fila.fecha_publicacion_original ?? null,
    promedioCalificacion: Number(fila.promedio_calificacion ?? 0),
    tipo: fila.tipo ?? null,
    autor: fila.autor ?? null,
    portadaUrl: fila.portada_url ?? null,
    googleBooksId: fila.google_books_id ?? null,
    isbn: fila.isbn ?? null,
    idAutor: fila.id_autor ?? null,
    // La ficha publica nunca expone contenidoUrl: solo el fragmento autorizado.
    contenidoUrl: fila.contenido_url ?? null,
    fragmento: fila.fragmento ?? null,
    estado: fila.estado ?? null,
    idioma: fila.idioma ?? null,
    editorial: fila.editorial_texto ?? null,
    // null para libros: su autoria es texto, no un usuario de la plataforma.
    perfilAutorPublico: fila.perfil_publico ?? null,
    etiquetas: fila.etiquetas ?? [],
    // Identidad de la obra (agrupa sus ediciones) y cuántas tiene el catálogo.
    // isbn, portadaUrl, editorial y googleBooksId son los de la edición
    // principal: la vista elige una (ver database/obra_ediciones.sql).
    wikidataId: fila.wikidata_id ?? null,
    cantidadEdiciones: fila.cantidad_ediciones ?? 0,
  }
}

/**
 * PostgREST devuelve las relaciones uno-a-uno como objeto, pero según cómo
 * infiera la cardinalidad puede mandar un array de un elemento. Normalizamos.
 * (Sigue haciendo falta para el embed de reseñas, que no pasa por la vista.)
 */
function unoSolo(valor) {
  if (Array.isArray(valor)) return valor[0] ?? null
  return valor ?? null
}

/** Escapa los comodines de LIKE para que un `%` tipeado no barra todo el catálogo. */
function escaparLike(texto) {
  return texto.replace(/[\\%_]/g, '\\$&')
}

// Tope de palabras del buscador: cada una suma un filtro a la consulta.
const PALABRAS_MAXIMAS = 6

/**
 * Patrón ilike para un filtro or() de PostgREST. Va entre comillas para que
 * comas, puntos o paréntesis del texto no rompan la sintaxis; el comodín es
 * `*` (equivale a %), así que un asterisco tipeado se descarta.
 */
function patronParaOr(palabra) {
  const escapada = escaparLike(palabra.replace(/\*/g, '')).replace(/["\\]/g, '\\$&')
  return `"*${escapada}*"`
}

function aplicarOrden(consulta, orden, direccion) {
  const ascendente = direccion === DIRECCION.ASC

  switch (orden) {
    case ORDEN.ANIO:
      // `anio_publicacion` unifica el año de la obra (libros) con el del alta
      // en la plataforma (escritos). nullsFirst: false deja las obras sin año
      // al final en las dos direcciones, en vez de encabezar el listado.
      return consulta
        .order('anio_publicacion', { ascending: ascendente, nullsFirst: false })
        .order('titulo', { ascending: true })
    case ORDEN.CALIFICACION:
      return consulta
        .order('promedio_calificacion', { ascending: ascendente })
        .order('titulo', { ascending: true })
    default:
      return consulta.order('titulo', { ascending: ascendente })
  }
}

/**
 * CU03 — Búsqueda paginada con filtros combinados.
 *
 * Paginación por offset (`.range`) en lugar de scroll infinito: Supabase
 * devuelve el total exacto en la misma llamada con { count: 'exact' }, así que
 * sale gratis mostrar "N resultados" y saltar de página sin estado de cursor.
 *
 * El filtro por autor cubre escritos y libros por igual: en la vista `autor` ya
 * resuelve el COALESCE entre libro.autor_texto y lector_escritor.apodo.
 *
 * @returns {Promise<{obras: Array, total: number}>}
 */
export async function buscarObras({
  texto = '',
  genero = '',
  tipo = TIPO_OBRA.TODOS,
  orden = ORDEN.TITULO,
  direccion = DIRECCION.ASC,
  pagina = 1,
  porPagina = RESULTADOS_POR_PAGINA,
  signal,
} = {}) {
  // Buscador único de título o autor: cada palabra tiene que aparecer en uno
  // de los dos ("rayuela cortázar" encuentra Rayuela de Julio Cortázar).
  // Se corta en espacios y signos: "garcía, soledad" o «el "túnel"» buscan
  // las palabras, no la coma ni las comillas.
  const palabras = texto.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, PALABRAS_MAXIMAS)

  const filtros = { palabras, genero, tipo, orden, direccion, pagina, porPagina, signal }
  try {
    return await consultarObras({ ...filtros, sinTildes: true })
  } catch (error) {
    // Las columnas normalizadas las agrega database/busqueda_sin_tildes.sql.
    // Si la base todavía no las tiene (42703), se busca como antes, sensible
    // a tildes, en lugar de dejar el catálogo sin resultados.
    if (error.cause?.code !== '42703') throw error
    return consultarObras({ ...filtros, sinTildes: false })
  }
}

/** Saca las tildes y pasa a minúsculas, igual que fn_normalizar_busqueda. */
function normalizarBusqueda(texto) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

async function consultarObras({ palabras, genero, tipo, orden, direccion, pagina, porPagina, signal, sinTildes }) {
  let consulta = supabase
    .from(VISTA)
    .select(CAMPOS_VISTA, { count: 'exact' })
    // Un libro sin portada no se muestra en el catálogo. Los escritos de la
    // comunidad no tienen portada_url (usan una generada) y siempre se ven.
    // Va en la consulta, no después, para que el total y las páginas cuadren.
    .or('tipo.neq.libro,portada_url.not.is.null')

  // Varios or() se combinan con AND en PostgREST (y con el de la portada).
  // titulo_busqueda y autor_busqueda vienen sin tildes ni mayúsculas: lo
  // tipeado se normaliza igual, así "sabato" encuentra "Sábato".
  const [columnaTitulo, columnaAutor] = sinTildes ? ['titulo_busqueda', 'autor_busqueda'] : ['titulo', 'autor']
  for (const palabra of palabras) {
    const patron = patronParaOr(sinTildes ? normalizarBusqueda(palabra) : palabra)
    consulta = consulta.or(`${columnaTitulo}.ilike.${patron},${columnaAutor}.ilike.${patron}`)
  }

  // Un género del filtro agrupa varios valores guardados: "Novela y ficción"
  // incluye las obras con "Ficción" y con "Novela".
  const filtroGenero = resolverFiltroGenero(genero)
  if (filtroGenero) {
    consulta = consulta.in('genero', filtroGenero.equivalentes)
  }

  if (tipo === TIPO_OBRA.ESCRITO || tipo === TIPO_OBRA.LIBRO) {
    consulta = consulta.eq('tipo', tipo)
  }

  const desde = (pagina - 1) * porPagina
  consulta = aplicarOrden(consulta, orden, direccion).range(desde, desde + porPagina - 1)

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error, count } = await consulta

  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorSupabase(error, 'completar la búsqueda')
  }

  return {
    obras: (data ?? []).map(normalizarObra),
    total: count ?? 0,
  }
}

/** CU04 — Datos locales de una obra puntual. Devuelve null si no existe. */
export async function obtenerObraPorId(idObra, { signal } = {}) {
  let consulta = supabase.from(VISTA).select(CAMPOS_VISTA).eq('id_obra', idObra).maybeSingle()

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorSupabase(error, 'cargar la obra')
  }

  return normalizarObra(data)
}

/** Nombre reservado de la lista que hace de Favoritos (ver ficha_obra_completa.sql). */
export const LISTA_FAVORITOS = 'Favoritos'

/**
 * Perfil del usuario de la sesión: id y rol. Devuelve null si no hay sesión.
 *
 * El rol sale de `usuario.tipo_usuario`, cuya RLS solo permite leer la fila
 * propia — que es exactamente lo que hace falta para decidir qué acciones
 * mostrar en la ficha.
 */
export async function obtenerPerfilActual({ signal } = {}) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  let consulta = supabase
    .from('usuario')
    .select('id_usuario, tipo_usuario, estado')
    .eq('id_usuario', user.id)
    .maybeSingle()

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error || !data) {
    // Sesión sin fila de perfil: se trata como usuario sin rol conocido.
    return { id: user.id, tipo: null, estado: null }
  }
  return { id: data.id_usuario, tipo: data.tipo_usuario, estado: data.estado }
}

// Las listas personales (CU06a y CU06b) viven en listasApi.js.

/**
 * CU04 — Alta de un ejemplar por parte de una biblioteca. El ejemplar es una
 * copia física de una EDICIÓN concreta (ejemplar.id_edicion), no de la obra.
 */
export async function registrarEjemplar({ idEdicion, codigoInterno, ubicacion }) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new CatalogoError('Necesitás iniciar sesión.')

  const { error } = await supabase.from('ejemplar').insert({
    id_biblioteca: user.id,
    id_edicion: idEdicion,
    codigo_interno: codigoInterno.trim(),
    ubicacion: ubicacion?.trim() || null,
  })

  // UNIQUE (id_biblioteca, codigo_interno)
  if (error?.code === '23505') {
    throw new CatalogoError('Ya tenés un ejemplar con ese código interno.')
  }
  if (error?.code === '23503') {
    throw new CatalogoError('Esa edición ya no está en el catálogo. Recargá la página.')
  }
  if (error) throw traducirErrorSupabase(error, 'registrar el ejemplar')
}

/** CU04 — Alta/baja de la obra en las recomendadas de una editorial. */
export async function alternarRecomendada(idObra, estaRecomendada) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new CatalogoError('Necesitás iniciar sesión.')

  if (estaRecomendada) {
    const { error } = await supabase
      .from('editorial_obra_recomendada')
      .delete()
      .eq('id_editorial', user.id)
      .eq('id_obra', idObra)
    if (error) throw traducirErrorSupabase(error, 'quitar de recomendadas')
    return false
  }

  // El PK (id_editorial, id_obra) ya impide duplicados.
  const { error } = await supabase
    .from('editorial_obra_recomendada')
    .insert({ id_editorial: user.id, id_obra: idObra })
  if (error && error.code !== '23505') {
    throw traducirErrorSupabase(error, 'agregar a recomendadas')
  }
  return true
}

/** ¿La editorial de la sesión ya recomienda esta obra? */
export async function estaRecomendadaPorEditorial(idObra, idEditorial, { signal } = {}) {
  if (!idEditorial) return false
  let consulta = supabase
    .from('editorial_obra_recomendada')
    .select('id_obra')
    .eq('id_editorial', idEditorial)
    .eq('id_obra', idObra)
    .maybeSingle()

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) return false
  return Boolean(data)
}

/**
 * Da forma de obra a un volumen externo, para que el resto de la app lo trate
 * igual que a una del catálogo. `id` en null es lo que marca que todavía no
 * tiene fila en la base.
 */
export function obraDesdeVolumen(volumen) {
  return {
    id: null,
    titulo: volumen.titulo,
    // Las categorías externas son BISAC, en inglés: se traducen al vocabulario
    // de la plataforma, igual que al catalogar.
    genero: generoDesdeCategorias(volumen.categorias),
    sinopsis: volumen.sinopsis,
    // Todavía no hay alta en la plataforma; la fecha que existe es la de la obra.
    fechaPublicacion: null,
    fechaPublicacionOriginal: volumen.fechaPublicacion,
    promedioCalificacion: 0,
    tipo: TIPO_OBRA.LIBRO,
    autor: volumen.autorTexto,
    portadaUrl: volumen.portadaUrl,
    googleBooksId: volumen.googleBooksId,
    isbn: volumen.isbn,
    idAutor: null,
    contenidoUrl: null,
    fragmento: null,
    estado: 'publicada',
    idioma: volumen.idioma,
    editorial: volumen.editorial,
    perfilAutorPublico: null,
    // La primera categoría ya se usó como género; el resto son etiquetas.
    etiquetas: (volumen.categorias ?? []).slice(1),
  }
}

/**
 * CU04 — Más del autor.
 *
 * Solo otras obras de la misma autoría. Antes completaba con el mismo género y
 * eso hacía que todas las obras del catálogo aparecieran relacionadas entre sí:
 * con pocas obras cargadas, compartir "Novela" no dice nada.
 *
 * Empieza por el catálogo local y completa con la fuente externa, así el autor
 * tiene obras para mostrar aunque solo una esté catalogada.
 */
export async function obtenerObrasRelacionadas(
  obra,
  { limite = 6, incluirExternas = true, signal } = {},
) {
  if (!obra?.autor) return []

  let consulta = supabase
    .from(VISTA)
    .select(CAMPOS_VISTA)
    .eq('estado', 'publicada')
    .ilike('autor', `%${escaparLike(obra.autor)}%`)
    .limit(limite)

  // Sin id la obra no está en el catálogo: no hay nada que excluir.
  if (obra.id) consulta = consulta.neq('id_obra', obra.id)
  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta

  let locales = []
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    // Sección accesoria: si la consulta falla, se sigue con lo externo.
  } else {
    locales = (data ?? []).map(normalizarObra)
  }

  if (locales.length >= limite || !incluirExternas) return locales

  return [...locales, ...(await relacionadasExternas(obra, locales, limite - locales.length, signal))]
}


/**
 * Completa las recomendaciones con obras que todavía no están en el catálogo.
 *
 * Se buscan por autor y no por género: `inauthor:` da otras obras de la misma
 * persona, que es una recomendación defendible, mientras que las categorías de
 * Google son demasiado amplias ("Fiction") para recomendar algo pertinente.
 *
 * Nunca lanza: es una sección accesoria de la ficha.
 */
async function relacionadasExternas(obra, locales, faltan, signal) {
  if (!obra.autor) return []

  // Solo el primer autor. `autor_texto` suele arrastrar a los editores de la
  // edición ("Julio Cortázar, Julio Ortega, Saúl Yurkiévich"), y buscar por la
  // cadena entera devuelve la obra académica de esos editores en vez de la del
  // autor que se está mirando.
  const autorPrincipal = obra.autor.split(',')[0].trim()
  if (!autorPrincipal) return []

  try {
    const { resultados } = await buscarVolumenes(`inauthor:${autorPrincipal}`, {
      maxResultados: (faltan + locales.length + 2) * 2, // margen para los descartes
      signal,
    })
    if (!resultados.length) return []

    // Descarta las que ya están en el catálogo por id exacto...
    const catalogadas = await buscarCatalogadosPorGoogleIds(
      resultados.map((v) => v.googleBooksId),
      { signal },
    )

    const esRepetida = (volumen) => {
      const ficha = { titulo: volumen.titulo, autor: volumen.autorTexto }
      // ...la obra que se está mirando, y las que ya aparecen más arriba. El
      // cruce por id no alcanza: otra edición del mismo libro trae otro id.
      if (esMismaObra({ titulo: obra.titulo, autor: obra.autor }, ficha)) return true
      return locales.some((l) => esMismaObra({ titulo: l.titulo, autor: l.autor }, ficha))
    }

    return resultados
      // Sin portada no se muestran, igual que en el catálogo.
      .filter((v) => v.portadaUrl && !catalogadas.has(v.googleBooksId) && !esRepetida(v))
      .slice(0, faltan)
      // Se conserva el volumen original: la ficha lo recibe por el state del
      // enlace y no tiene que volver a pedirlo ni perder la fusión de ediciones.
      .map((volumen) => ({ ...obraDesdeVolumen(volumen), volumen }))
  } catch (error) {
    if (error.name === 'AbortError') throw error
    return []
  }
}

/**
 * CU04 — Registro de la visita, para métricas agregadas.
 *
 * Entra por una función SECURITY DEFINER: `visualizacion_obra` no tiene policies
 * y queda cerrada a la API, porque quién miró qué obra es dato sensible. Las
 * visitas anónimas también cuentan.
 *
 * Nunca lanza: una métrica que falla no puede romper la ficha.
 */
export async function registrarVisualizacion(idObra) {
  if (!idObra) return
  try {
    await supabase.rpc('fn_registrar_visualizacion', { p_id_obra: Number(idObra) })
  } catch {
    // sin efecto para el usuario
  }
}

/**
 * CU04 — Favoritos, modelados como una `lista_personal` de nombre reservado.
 *
 * Devuelve si la obra está en favoritos del usuario actual, o null si no hay
 * sesión (la acción no aplica).
 */
export async function estaEnFavoritos(idObra, { signal } = {}) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  let consulta = supabase
    .from('lista_obra')
    .select('id_obra, lista_personal!inner ( id_usuario, nombre )')
    .eq('id_obra', idObra)
    .eq('lista_personal.id_usuario', user.id)
    .eq('lista_personal.nombre', LISTA_FAVORITOS)
    .maybeSingle()

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    return false
  }
  return Boolean(data)
}

/** Crea la lista de favoritos del usuario si todavía no existe, y devuelve su id. */
async function obtenerListaFavoritos(idUsuario) {
  const { data: existente } = await supabase
    .from('lista_personal')
    .select('id_lista')
    .eq('id_usuario', idUsuario)
    .eq('nombre', LISTA_FAVORITOS)
    .maybeSingle()

  if (existente) return existente.id_lista

  const { data, error } = await supabase
    .from('lista_personal')
    .insert({ id_usuario: idUsuario, nombre: LISTA_FAVORITOS })
    .select('id_lista')
    .single()

  if (error) throw traducirErrorSupabase(error, 'crear la lista de favoritos')
  return data.id_lista
}

/**
 * Agrega o quita la obra de favoritos y devuelve el estado resultante.
 * El PK (id_lista, id_obra) de `lista_obra` ya impide duplicados.
 */
export async function alternarFavorito(idObra, estaGuardada) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    throw new CatalogoError('Necesitás iniciar sesión para usar favoritos.')
  }

  const idLista = await obtenerListaFavoritos(user.id)

  if (estaGuardada) {
    const { error } = await supabase
      .from('lista_obra')
      .delete()
      .eq('id_lista', idLista)
      .eq('id_obra', idObra)
    if (error) throw traducirErrorSupabase(error, 'quitar de favoritos')
    return false
  }

  const { error } = await supabase.from('lista_obra').insert({ id_lista: idLista, id_obra: idObra })
  // 23505: ya estaba en la lista. El resultado buscado igual se cumple.
  if (error && error.code !== '23505') {
    throw traducirErrorSupabase(error, 'agregar a favoritos')
  }
  return true
}

export const RESENAS_POR_PAGINA = 20

/**
 * CU04/CU07 — Una página de reseñas visibles de una obra, más recientes primero.
 *
 * Devuelve `{ resenas, total }`. `total` es la cantidad exacta de reseñas
 * activas (count de PostgREST), no el largo de la página: con más reseñas que
 * RESENAS_POR_PAGINA el contador tiene que seguir siendo correcto.
 *
 * La RLS de `resena` ya filtra a estado 'activa' (o las propias), pero lo
 * dejamos explícito para que el total no cuente reseñas propias moderadas.
 * id_resena desempata reseñas con la misma fecha, para que la paginación no
 * repita ni saltee filas.
 */
export async function obtenerResenasDeObra(
  idObra,
  { desde = 0, limite = RESENAS_POR_PAGINA, signal } = {},
) {
  let consulta = supabase
    .from('resena')
    .select(
      'id_resena, id_usuario, calificacion, comentario, fecha_creacion, fecha_edicion, lector_escritor ( apodo )',
      { count: 'exact' },
    )
    .eq('id_obra', idObra)
    .eq('estado', 'activa')
    .order('fecha_creacion', { ascending: false })
    .order('id_resena', { ascending: false })
    .range(desde, desde + limite - 1)

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, count, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorSupabase(error, 'cargar las reseñas')
  }

  return { resenas: (data ?? []).map(normalizarResena), total: count ?? 0 }
}

/**
 * Promedio actual de la obra, leído directo de `obra`. Lo mantiene el trigger
 * trg_resena_promedio; se relee después de crear, editar o borrar una reseña.
 */
export async function obtenerPromedioObra(idObra, { signal } = {}) {
  let consulta = supabase
    .from('obra')
    .select('promedio_calificacion')
    .eq('id_obra', idObra)
    .maybeSingle()

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorSupabase(error, 'cargar el promedio')
  }
  return Number(data?.promedio_calificacion ?? 0)
}

function normalizarResena(fila) {
  return {
    id: fila.id_resena,
    idUsuario: fila.id_usuario,
    calificacion: fila.calificacion,
    comentario: fila.comentario,
    fechaCreacion: fila.fecha_creacion,
    fechaEdicion: fila.fecha_edicion,
    // La RLS de lector_escritor permite leer el apodo a cualquiera
    // (lector_escritor_select_publico). Queda el fallback por si eso cambia.
    autor: unoSolo(fila.lector_escritor)?.apodo ?? null,
  }
}

// ---------------------------------------------------------------------------
// CU07 — Valorar y comentar una obra
// ---------------------------------------------------------------------------

/** Tope del comentario. Coincide con el CHECK resena_comentario_largo de la base. */
export const LARGO_MAXIMO_COMENTARIO = 2000

function normalizarResenaPropia(fila) {
  if (!fila) return null
  return {
    id: fila.id_resena,
    calificacion: fila.calificacion,
    comentario: fila.comentario,
    fechaCreacion: fila.fecha_creacion,
    fechaEdicion: fila.fecha_edicion,
    estado: fila.estado, // 'activa' | 'oculta' | 'reportada'
  }
}

const CAMPOS_RESENA_PROPIA =
  'id_resena, calificacion, comentario, fecha_creacion, fecha_edicion, estado'

/**
 * La reseña del usuario actual sobre una obra, en cualquier estado de
 * moderación: la RLS (resena_select_publica) deja ver las propias aunque estén
 * ocultas o reportadas. Devuelve null si no hay sesión o no reseñó la obra.
 */
export async function obtenerMiResena(idObra, { signal } = {}) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  let consulta = supabase
    .from('resena')
    .select(CAMPOS_RESENA_PROPIA)
    .eq('id_obra', idObra)
    .eq('id_usuario', user.id)
    .maybeSingle()

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorSupabase(error, 'cargar tu reseña')
  }
  return normalizarResenaPropia(data)
}

function traducirErrorResena(error, accion) {
  // UNIQUE (id_usuario, id_obra): ya existe una reseña de este usuario.
  if (error?.code === '23505') {
    return new CatalogoError('Ya reseñaste esta obra. Podés editar tu reseña existente.', {
      cause: error,
    })
  }
  // CHECKs: resena_comentario_largo o calificacion entre 1 y 5.
  if (error?.code === '23514') {
    const porLargo = /comentario_largo/.test(error?.message ?? '')
    return new CatalogoError(
      porLargo
        ? `El comentario no puede superar los ${LARGO_MAXIMO_COMENTARIO} caracteres.`
        : 'La calificación tiene que estar entre 1 y 5 estrellas.',
      { cause: error },
    )
  }
  // FK a lector_escritor: solo ese rol puede reseñar.
  if (error?.code === '23503') {
    return new CatalogoError('Solo las cuentas de lector o escritor pueden reseñar obras.', {
      cause: error,
    })
  }
  // RLS: sesión de otro usuario, cuenta no activa, obra no publicada o escrito
  // propio (resena_insert_propia), o reseña no activa (resena_update_propia).
  if (error?.code === '42501') {
    return new CatalogoError(
      'No tenés permiso para hacer esto. Verificá que tu cuenta esté activa y que ' +
        'la obra admita reseñas (no podés reseñar una obra propia ni una no publicada).',
      { cause: error },
    )
  }
  return traducirErrorSupabase(error, accion)
}

/**
 * Crea la reseña del usuario actual o actualiza la existente.
 *
 * El promedio de la obra lo recalcula la base (trigger trg_resena_promedio,
 * AFTER INSERT/UPDATE/DELETE), así que acá no se toca obra.
 *
 * Solo se envían calificación y comentario: son las únicas columnas con
 * permiso de escritura para `authenticated` (más id_usuario e id_obra en el
 * alta). Estado y fechas los pone la base: fecha_edicion la marca el trigger
 * trg_resena_marca_edicion. Mandar cualquier otra columna da error de permisos.
 */
export async function guardarResena({ idObra, idResena = null, calificacion, comentario }) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new CatalogoError('Necesitás iniciar sesión para reseñar.')

  const nota = Number(calificacion)
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) {
    throw new CatalogoError('Elegí una calificación de 1 a 5 estrellas.')
  }

  // El comentario es opcional: vacío se guarda como null, no como ''.
  const texto = (comentario ?? '').trim() || null
  // La base también lo impone (CHECK); validarlo acá evita el viaje y da un mensaje claro.
  if (texto && texto.length > LARGO_MAXIMO_COMENTARIO) {
    throw new CatalogoError(
      `El comentario no puede superar los ${LARGO_MAXIMO_COMENTARIO} caracteres.`,
    )
  }

  if (idResena) {
    const { data, error } = await supabase
      .from('resena')
      .update({ calificacion: nota, comentario: texto })
      .eq('id_resena', idResena)
      .eq('id_usuario', user.id)
      .select(CAMPOS_RESENA_PROPIA)
      .maybeSingle()

    if (error) throw traducirErrorResena(error, 'actualizar tu reseña')
    // Sin fila devuelta: la RLS filtró el UPDATE (no es tuya, cuenta inactiva o
    // la reseña ya no está activa porque la moderaron).
    if (!data) {
      throw new CatalogoError(
        'No se pudo actualizar la reseña. Puede que haya sido moderada o que tu cuenta no esté activa.',
      )
    }
    return normalizarResenaPropia(data)
  }

  // La RLS de INSERT exige obra publicada y que no sea un escrito propio. El
  // cliente igual oculta el formulario en esos casos para no ofrecer algo que falla.
  const { data, error } = await supabase
    .from('resena')
    .insert({ id_usuario: user.id, id_obra: Number(idObra), calificacion: nota, comentario: texto })
    .select(CAMPOS_RESENA_PROPIA)
    .single()

  if (error) throw traducirErrorResena(error, 'publicar tu reseña')
  return normalizarResenaPropia(data)
}

/**
 * Borra la reseña propia (política resena_delete_propia). El trigger del
 * promedio recalcula la obra también en el DELETE.
 */
export async function eliminarResena(idResena) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new CatalogoError('Necesitás iniciar sesión para eliminar tu reseña.')

  const { data, error } = await supabase
    .from('resena')
    .delete()
    .eq('id_resena', idResena)
    .eq('id_usuario', user.id)
    .select('id_resena')

  if (error) throw traducirErrorResena(error, 'eliminar tu reseña')
  // Un DELETE filtrado por RLS no da error: devuelve 0 filas.
  if (!data?.length) {
    throw new CatalogoError(
      'No se pudo eliminar la reseña. Verificá que tu cuenta esté activa.',
    )
  }
}

/**
 * Dado un lote de ids de Google Books, devuelve un Map googleBooksId -> id_obra
 * con los que ya están catalogados. Sirve para marcar en los resultados de la
 * búsqueda externa cuáles ya existen en LEER+.
 */
export async function buscarCatalogadosPorGoogleIds(googleBooksIds, { signal } = {}) {
  const ids = [...new Set((googleBooksIds ?? []).filter(Boolean))]
  if (ids.length === 0) return new Map()

  // Cada edición guarda su propio id de Google (tabla edicion).
  let consulta = supabase.from('edicion').select('id_obra, google_books_id').in('google_books_id', ids)
  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  // No es crítico: si falla, los resultados se muestran sin la marca.
  if (error) return new Map()

  return new Map((data ?? []).map((fila) => [fila.google_books_id, fila.id_obra]))
}

/** Recorta a los límites VARCHAR del schema para no chocar con un error 22001. */
function recortar(texto, maximo) {
  if (!texto) return null
  const limpio = String(texto).trim()
  if (!limpio) return null
  return limpio.length > maximo ? limpio.slice(0, maximo) : limpio
}

function anioComoNumero(valor) {
  const anio = Number.parseInt(String(valor ?? '').slice(0, 4), 10)
  return Number.isFinite(anio) && anio > 0 ? anio : null
}

/** Resultados ya resueltos en esta sesión: la ficha, el catálogo y el alta piden lo mismo. */
const obrasResueltas = new Map()

/**
 * Datos de la OBRA detrás de un volumen de Google Books:
 *   anio        año de primera publicación, como texto ("1844"), o null
 *   wikidataId  identidad de la obra en Wikidata ("Q191838"), o null
 *   tituloObra  título de la obra en castellano según Wikidata, o null
 *   tituloOriginal  título de la publicación original según Wikidata, o null
 *
 * El año sale de estas fuentes, en orden:
 *
 * Fuentes, en orden:
 *   1. Wikidata: una entidad por obra, con la etiqueta en castellano y la fecha
 *      de la publicación original. Es la única que resuelve bien las obras
 *      traducidas ("El Conde de Montecristo" -> 1844).
 *   2. Open Library: el candidato más relevante que coincide en título y autor
 *      (o que salió por ISBN exacto). No el más antiguo: sus datos tienen
 *      ediciones con años imposibles (el Quijote daba 1600).
 *   3. La edición más antigua que conoce Google Books.
 *
 * Si Wikidata no responde (por ejemplo, 429 por límite de tasa) se usa igual
 * el respaldo, pero no se guarda en caché: el próximo pedido vuelve a probar.
 *
 * Google funciona además como tope de las fuentes 2 y 3: una edición no puede
 * ser anterior a la obra, así que un año posterior a la edición más antigua
 * conocida está mal y se descarta. A Wikidata no se le aplica: cuando discrepa
 * con Google, el dato malo suele ser el de la edición.
 *
 * Siempre devuelve solo el año: la fecha completa de una edición daría una
 * precisión falsa sobre la obra.
 */
export async function resolverObraOriginal(volumen, { signal } = {}) {
  const clave = `${tituloBaseDeObra(volumen.titulo)}|${volumen.autorTexto ?? ''}|${volumen.isbn ?? ''}`
  if (obrasResueltas.has(clave)) return obrasResueltas.get(clave)

  const obra = { titulo: volumen.titulo, autor: volumen.autorTexto }
  const anioGoogle = anioComoNumero(volumen.fechaPublicacion)
  let anio = null
  let wikidata = null
  let definitivo = true

  try {
    try {
      wikidata = await buscarObraEnWikidata(obra, { signal })
      anio = anioComoNumero(wikidata?.anio)
    } catch (error) {
      if (!(error instanceof WikidataNoDisponible)) throw error
      definitivo = false
    }

    if (!anio) {
      const candidatos = await buscarPublicaciones(
        { titulo: volumen.titulo, autor: volumen.autores?.[0] ?? volumen.autorTexto, isbn: volumen.isbn },
        { signal },
      )
      // buscarPublicaciones devuelve primero los de ISBN y después por
      // relevancia: el primero que coincide es el mejor candidato.
      const elegido = candidatos.find(
        (candidato) => candidato.porIsbn || esMismaObra(obra, candidato),
      )
      const anioOpenLibrary = anioComoNumero(elegido?.anio)
      const opciones = [anioOpenLibrary, anioGoogle].filter(Boolean)
      anio = opciones.length ? Math.min(...opciones) : null
    }
  } catch (error) {
    if (error.name === 'AbortError') throw error
    // Dato accesorio: nunca debe impedir catalogar ni mostrar la obra. No se
    // guarda en caché, para que un fallo pasajero no quede fijo en la sesión.
    return {
      anio: anioGoogle ? String(anioGoogle) : null,
      wikidataId: null,
      tituloObra: null,
      tituloOriginal: null,
      idioma: null,
      articuloWikipedia: null,
    }
  }

  const resultado = {
    anio: anio ? String(anio) : null,
    wikidataId: wikidata?.id ?? null,
    tituloObra: wikidata?.titulo ?? null,
    tituloOriginal: wikidata?.tituloOriginal ?? null,
    // Idioma original de la obra; el de la edición puede ser una traducción.
    idioma: wikidata?.idioma ?? null,
    articuloWikipedia: wikidata?.articulo ?? null,
  }
  if (definitivo) obrasResueltas.set(clave, resultado)
  return resultado
}

/**
 * Solo el año de primera publicación (ver resolverObraOriginal). Exportada
 * para mostrar una obra que todavía no está en el catálogo.
 */
export async function resolverAnioPublicacion(volumen, { signal } = {}) {
  return (await resolverObraOriginal(volumen, { signal })).anio
}

/**
 * Sinopsis de respaldo para un libro sin sinopsis en castellano: la
 * introducción de su artículo en Wikipedia, si Wikidata lo enlaza.
 *
 * Recibe un volumen o una obra del catálogo (usa titulo, autor/autorTexto e
 * isbn). Solo para mostrar, con la fuente: no se guarda en la base (licencia
 * CC BY-SA).
 *
 * @returns {Promise<{texto: string, url: string}|null>}
 */
export async function obtenerSinopsisDeRespaldo(obraOVolumen, { signal } = {}) {
  const volumen = {
    titulo: obraOVolumen.titulo,
    autorTexto: obraOVolumen.autorTexto ?? obraOVolumen.autor ?? null,
    autores: obraOVolumen.autores,
    isbn: obraOVolumen.isbn ?? null,
    fechaPublicacion: obraOVolumen.fechaPublicacion ?? null,
  }
  const { articuloWikipedia } = await resolverObraOriginal(volumen, { signal })
  return obtenerIntroduccion(articuloWikipedia, { signal })
}

/** Parámetros de una edición tal como vino de Google, recortados al schema de `edicion`. */
function datosDeEdicion(edicion) {
  return {
    googleBooksId: recortar(edicion.googleBooksId, 50),
    titulo: recortar(edicion.titulo, 255),
    isbn: recortar(edicion.isbn, 20),
    editorial: recortar(edicion.editorial, 150),
    anio: anioComoNumero(edicion.fechaPublicacion),
    idioma: recortar(edicion.idioma, 10),
    portadaUrl: recortar(edicion.portadaUrl, 500),
    cantidadPaginas: edicion.cantidadPaginas > 0 ? edicion.cantidadPaginas : null,
  }
}

/**
 * CU03 — Alta de un Libro al catálogo local desde un volumen de Google Books.
 *
 * Delega en fn_catalogar_libro (ver database/obra_ediciones.sql), que separa
 * la obra de sus ediciones:
 *   - si la edición ya está (id de Google o ISBN) devuelve su obra;
 *   - si la obra ya está (mismo wikidata_id) le suma la edición;
 *   - si no, crea obra + libro + edición.
 *
 * Se guarda una edición real, nunca la ficha fundida del buscador: la más
 * completa del grupo (portada, sinopsis, ISBN). Si el volumen que se ve en
 * pantalla es otra edición, se suma también, para que su id de Google quede
 * en el catálogo y la próxima búsqueda lo reconozca.
 *
 * @returns {Promise<number>} id_obra del libro catalogado (o del ya existente).
 */
export async function catalogarLibro(volumen) {
  const ediciones = volumen.ediciones?.length ? volumen.ediciones : [volumen]
  const principal = ediciones.reduce((a, b) => (puntajeDeVolumen(b) > puntajeDeVolumen(a) ? b : a))
  const delVolumen = ediciones.find((e) => e.googleBooksId === volumen.googleBooksId) ?? principal
  const edicion = datosDeEdicion(principal)
  const obra = await resolverObraOriginal(volumen)

  const { data, error } = await supabase.rpc('fn_catalogar_libro', {
    p_google_books_id: edicion.googleBooksId,
    // Título de la OBRA: el de Wikidata si se encontró ("El conde de
    // Montecristo"), si no el del volumen. El de la edición va aparte.
    p_titulo: recortar(obra.tituloObra ?? volumen.titulo, 255) ?? 'Sin título',
    p_autor_texto: recortar(volumen.autorTexto, 255),
    // Traducido antes de guardar: las categorías externas son BISAC, en inglés.
    // Guardar el valor crudo dejaba géneros "Fiction" conviviendo con "Novela"
    // y el filtro del catálogo mezclando dos idiomas.
    p_genero: recortar(generoDesdeCategorias(volumen.categorias), 100),
    // La sinopsis es de la obra: se usa la mejor del grupo.
    p_sinopsis: volumen.sinopsis ?? null,
    p_isbn: edicion.isbn,
    p_portada_url: edicion.portadaUrl,
    p_fecha_publicacion_original: recortar(obra.anio, 10),
    // Idioma de la OBRA: el original si Wikidata lo sabe; si no, el del
    // volumen (que puede ser el de una traducción). El de la edición va aparte.
    p_idioma: recortar(obra.idioma ?? volumen.idioma, 10),
    p_editorial_texto: edicion.editorial,
    // La primera categoría ya se usó como género; el resto quedan como etiquetas.
    p_etiquetas: (volumen.categorias ?? []).slice(1).map((c) => recortar(c, 60)).filter(Boolean),
    p_wikidata_id: obra.wikidataId,
    p_titulo_edicion: edicion.titulo,
    p_anio_edicion: edicion.anio,
    p_cantidad_paginas: edicion.cantidadPaginas,
  })

  if (!error && delVolumen !== principal) {
    // Accesorio: si falla, la obra ya quedó catalogada con su edición principal.
    await agregarEdicion(data, delVolumen).catch(() => {})
  }

  if (error) {
    // 42501 lo levanta la propia función cuando no hay sesión; 42883 es que
    // todavía no se corrió el script SQL en Supabase.
    if (error.code === '42501') {
      throw new CatalogoError('Necesitás iniciar sesión para agregar libros al catálogo.', {
        cause: error,
      })
    }
    if (error.code === '42883' || /function .*fn_catalogar_libro/i.test(error.message ?? '')) {
      throw new CatalogoError(
        'Falta instalar la función fn_catalogar_libro en Supabase. Corré database/fn_catalogar_libro.sql en el SQL Editor.',
        { cause: error },
      )
    }
    throw traducirErrorSupabase(error, 'agregar el libro al catálogo')
  }

  return data
}

// ---------------------------------------------------------------------------
// Ediciones de una obra (tabla edicion, ver database/obra_ediciones.sql)
// ---------------------------------------------------------------------------

function normalizarEdicion(fila) {
  return {
    id: fila.id_edicion,
    idObra: fila.id_obra,
    googleBooksId: fila.google_books_id ?? null,
    titulo: fila.titulo ?? null,
    isbn: fila.isbn ?? null,
    editorial: fila.editorial ?? null,
    anio: fila.anio_edicion ?? null,
    idioma: fila.idioma ?? null,
    portadaUrl: fila.portada_url ?? null,
    cantidadPaginas: fila.cantidad_paginas ?? null,
  }
}

/** Texto corto que identifica una edición: "Debolsillo, 2007 · ISBN 978…". */
export function describirEdicion(edicion) {
  const partes = [edicion.editorial, edicion.anio].filter(Boolean).join(', ')
  return [partes || 'Edición sin datos de editorial', edicion.isbn && `ISBN ${edicion.isbn}`]
    .filter(Boolean)
    .join(' · ')
}

/** Ediciones catalogadas de una obra, de la más antigua a la más nueva. */
export async function obtenerEdicionesDeObra(idObra, { signal } = {}) {
  let consulta = supabase
    .from('edicion')
    .select(
      'id_edicion, id_obra, google_books_id, titulo, isbn, editorial, anio_edicion, idioma, portada_url, cantidad_paginas',
    )
    .eq('id_obra', idObra)
    .order('anio_edicion', { ascending: true, nullsFirst: false })
    .order('id_edicion')

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorSupabase(error, 'cargar las ediciones')
  }
  return (data ?? []).map(normalizarEdicion)
}

/**
 * Títulos con los que se buscan las ediciones de una obra: el que tiene, más
 * el castellano y el original según Wikidata. Una traducción ("Death in the
 * Andes") no se parece a su título original ("Lituma en los Andes"), así que
 * buscando solo por uno nunca aparecen las ediciones del otro.
 * Si Wikidata no responde o no la conoce, queda el título propio.
 */
async function titulosDeLaObra(obra, signal) {
  const titulos = [obra.titulo]
  try {
    const wikidata = await buscarObraEnWikidata({ titulo: obra.titulo, autor: obra.autor }, { signal })
    titulos.push(wikidata?.titulo, wikidata?.tituloOriginal)
  } catch (error) {
    if (error.name === 'AbortError') throw error
  }
  // Sin repetidos: "El túnel" en castellano y original es una sola búsqueda.
  const vistos = new Set()
  return titulos.filter((titulo) => {
    const base = titulo && tituloBaseDeObra(titulo)
    if (!base || vistos.has(base)) return false
    vistos.add(base)
    return true
  })
}

/**
 * Otras ediciones de la obra en Google Books, que todavía no están en el
 * catálogo. Sin filtro de idioma: las traducciones también son ediciones.
 * Se busca por cada título de la obra (ver titulosDeLaObra), una consulta por
 * título, y se listan primero las ediciones en castellano.
 * Se descartan las que no coinciden en título y autor, y las repetidas por
 * id de Google o ISBN.
 */
export async function buscarOtrasEdiciones(obra, edicionesCatalogadas, { signal } = {}) {
  const autor = obra.autor?.split(',')[0]?.trim()
  const titulos = await titulosDeLaObra(obra, signal)

  // Si una consulta falla se usan las otras; solo se avisa si fallan todas.
  const respuestas = await Promise.allSettled(
    titulos.map((titulo) =>
      buscarVolumenes([`intitle:"${titulo}"`, autor && `inauthor:"${autor}"`].filter(Boolean).join(' '), {
        maxResultados: 40,
        agrupar: false,
        idioma: null,
        signal,
      }),
    ),
  )
  if (signal?.aborted) throw errorDeCancelacion()
  if (respuestas.every((r) => r.status === 'rejected')) throw respuestas[0].reason
  const resultados = respuestas.flatMap((r) => (r.status === 'fulfilled' ? r.value.resultados : []))

  const vistosId = new Set(edicionesCatalogadas.map((e) => e.googleBooksId).filter(Boolean))
  const vistosIsbn = new Set(edicionesCatalogadas.map((e) => e.isbn).filter(Boolean))
  const otras = []
  for (const volumen of resultados) {
    const deEstaObra = titulos.some((titulo) =>
      esMismaObra({ titulo, autor: obra.autor }, { titulo: volumen.titulo, autor: volumen.autorTexto }),
    )
    if (!deEstaObra) continue
    // Sin portada no se listan: no se distinguen de un vistazo.
    if (!volumen.portadaUrl) continue
    if (vistosId.has(volumen.googleBooksId) || (volumen.isbn && vistosIsbn.has(volumen.isbn))) continue
    vistosId.add(volumen.googleBooksId)
    if (volumen.isbn) vistosIsbn.add(volumen.isbn)
    otras.push(volumen)
  }
  // Primero las de castellano y, entre ellas, las más completas: con portada
  // e ISBN son más fáciles de reconocer.
  return otras
    .sort((a, b) => (b.idioma === 'es') - (a.idioma === 'es') || puntajeDeVolumen(b) - puntajeDeVolumen(a))
    .slice(0, 12)
}

/**
 * Suma a un libro catalogado una edición de Google Books (fn_agregar_edicion,
 * idempotente). Devuelve el id_edicion.
 */
export async function agregarEdicion(idObra, volumen) {
  const edicion = datosDeEdicion(volumen)
  const { data, error } = await supabase.rpc('fn_agregar_edicion', {
    p_id_obra: idObra,
    p_google_books_id: edicion.googleBooksId,
    p_titulo: edicion.titulo,
    p_isbn: edicion.isbn,
    p_editorial: edicion.editorial,
    p_anio_edicion: edicion.anio,
    p_idioma: edicion.idioma,
    p_portada_url: edicion.portadaUrl,
    p_cantidad_paginas: edicion.cantidadPaginas,
  })

  if (error) {
    if (error.code === '23505') {
      throw new CatalogoError('Esa edición ya está asociada a otra obra del catálogo.', { cause: error })
    }
    if (error.code === '42501') {
      throw new CatalogoError('Necesitás una cuenta activa para agregar ediciones.', { cause: error })
    }
    throw traducirErrorSupabase(error, 'agregar la edición')
  }
  return data
}

/**
 * CU04 — Disponibilidad en bibliotecas. Solo aplica a Libros: cada ejemplar es
 * de una edición (`ejemplar.id_edicion`), y la ficha suma los de todas las
 * ediciones de la obra. Los Escritos no tienen copias físicas.
 *
 * Trae el nombre de cada biblioteca, no solo el conteo: saber *dónde* hay una
 * copia es el dato útil de la ficha. El join se apoya en la policy
 * `biblioteca_select_publico` del schema; sin ella volvería vacío.
 *
 * @returns {Promise<{total, disponibles, prestados, bibliotecas: Array}>}
 */
export async function obtenerDisponibilidad(idObra, { signal } = {}) {
  let consulta = supabase
    .from('ejemplar')
    .select(
      'id_ejemplar, estado, ubicacion, id_biblioteca, biblioteca ( nombre, direccion ), edicion!inner ( id_obra, editorial, anio_edicion, isbn )',
    )
    .eq('edicion.id_obra', idObra)

  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorSupabase(error, 'cargar la disponibilidad')
  }

  const ejemplares = data ?? []

  // Un mismo libro puede tener varias copias en la misma biblioteca: se agrupa
  // para mostrar una fila por institución, no una por ejemplar.
  const porBiblioteca = new Map()
  for (const ejemplar of ejemplares) {
    const datos = unoSolo(ejemplar.biblioteca)
    const entrada = porBiblioteca.get(ejemplar.id_biblioteca) ?? {
      id: ejemplar.id_biblioteca,
      // La RLS ya permite leer el nombre, pero una biblioteca dada de baja
      // podría no venir: se degrada a un texto neutro en lugar de "null".
      nombre: datos?.nombre ?? 'Biblioteca no identificada',
      direccion: datos?.direccion ?? null,
      total: 0,
      disponibles: 0,
      ubicaciones: [],
      ediciones: [],
    }

    entrada.total += 1
    // Qué ediciones tiene cada biblioteca: útil cuando la obra tiene varias
    // (una traducción, una edición anotada).
    const edicion = unoSolo(ejemplar.edicion)
    if (edicion) {
      const texto = describirEdicion({ editorial: edicion.editorial, anio: edicion.anio_edicion, isbn: edicion.isbn })
      if (!entrada.ediciones.includes(texto)) entrada.ediciones.push(texto)
    }
    if (ejemplar.estado === 'disponible') {
      entrada.disponibles += 1
      if (ejemplar.ubicacion && !entrada.ubicaciones.includes(ejemplar.ubicacion)) {
        entrada.ubicaciones.push(ejemplar.ubicacion)
      }
    }

    porBiblioteca.set(ejemplar.id_biblioteca, entrada)
  }

  return {
    total: ejemplares.length,
    disponibles: ejemplares.filter((e) => e.estado === 'disponible').length,
    prestados: ejemplares.filter((e) => e.estado === 'prestado').length,
    // Primero las que tienen copias libres.
    bibliotecas: [...porBiblioteca.values()].sort(
      (a, b) => b.disponibles - a.disponibles || a.nombre.localeCompare(b.nombre),
    ),
  }
}
