/**
 * Perfil de autor: datos y obras.
 *
 * Hay dos tipos de autor y se identifican distinto:
 *   - Autor de libros del catálogo: no es un usuario, es el texto
 *     libro.autor_texto (en la vista, la columna `autor`). Se lo busca por
 *     nombre. Foto y descripción vienen de Wikipedia (ver
 *     services/wikipediaAutoresApi.js), nunca de la base.
 *   - Autor de la plataforma: un lector_escritor que publicó escritos. Se lo
 *     identifica por su id de usuario. La base solo tiene su apodo: no hay
 *     foto ni biografía, y no se inventan.
 *
 * Se lee de vista_obra_busqueda, la misma vista que usa el catálogo.
 */

import { supabase } from '../../supabaseClient'
import { CatalogoError, TIPO_OBRA, normalizarObra, obraDesdeVolumen } from './catalogoApi'
import { buscarVolumenes, esMismaObra, tituloBaseDeObra } from '../../services/googleBooksApi'
import { palabrasDelNombre } from '../../services/wikipediaAutoresApi'
import { WikidataNoDisponible, obtenerObrasDelAutor } from '../../services/wikidataAutoresApi'

const VISTA = 'vista_obra_busqueda'
// Lo que necesita el perfil: tarjeta de obra (portada, título, género,
// valoración) y los datos de autoría.
const CAMPOS_OBRA =
  'id_obra, titulo, genero, promedio_calificacion, portada_url, tipo, autor, id_autor, perfil_publico, estado, fecha_publicacion, fecha_publicacion_original'

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** La consulta se canceló porque el componente se desmontó o cambió de autor. */
function errorDeCancelacion() {
  return new DOMException('Consulta cancelada', 'AbortError')
}

function fueCancelada(error, signal) {
  return signal?.aborted || error?.name === 'AbortError' || /abort/i.test(error?.message ?? '')
}

function errorDeConsulta(error, accion) {
  return new CatalogoError(`No pudimos ${accion}. Intentá de nuevo en un momento.`, { cause: error })
}

/** Escapa los comodines de LIKE para que un nombre con % o _ no barra todo. */
function escaparLike(texto) {
  return texto.replace(/[\\%_]/g, '\\$&')
}

/**
 * Los nombres que figuran en autor_texto, uno por autor. Google Books los
 * guarda separados por coma ("Julio Cortázar, Julio Ortega, Saúl Yurkiévich").
 */
export function separarAutores(autorTexto) {
  return (autorTexto ?? '')
    .split(',')
    .map((nombre) => nombre.trim())
    .filter(Boolean)
}

/** Enlace al perfil de un autor de libros. */
export function rutaAutorDeLibro(nombre) {
  return `/autor/libro/${encodeURIComponent(nombre)}`
}

/**
 * Autor de la plataforma por id. Devuelve null si no existe o si tiene el
 * perfil privado: en los dos casos la UI muestra "perfil no disponible".
 *
 * @returns {Promise<{id: string, apodo: string}|null>}
 */
export async function obtenerAutorDePlataforma(idAutor, { signal } = {}) {
  // Un id mal formado haría fallar la consulta (22P02): es un perfil que no existe.
  if (!FORMATO_UUID.test(idAutor ?? '')) return null

  let consulta = supabase
    .from('lector_escritor')
    .select('id_usuario, apodo, perfil_publico')
    .eq('id_usuario', idAutor)
  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta.maybeSingle()
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw errorDeConsulta(error, 'cargar el perfil')
  }
  if (!data || !data.perfil_publico) return null
  return { id: data.id_usuario, apodo: data.apodo }
}

/** Escritos publicados de un autor de la plataforma. */
export async function obtenerObrasDeAutorDePlataforma(idAutor, { signal } = {}) {
  let consulta = supabase
    .from(VISTA)
    .select(CAMPOS_OBRA)
    .eq('id_autor', idAutor)
    .eq('tipo', TIPO_OBRA.ESCRITO)
    // La RLS deja ver al autor sus propios borradores: el perfil muestra solo
    // lo publicado, que es lo que ve cualquiera.
    .eq('estado', 'publicada')
    .order('titulo')
  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw errorDeConsulta(error, 'cargar las obras del autor')
  }
  return (data ?? []).map(normalizarObra)
}

/**
 * Libros del catálogo de un autor, por nombre. autor_texto puede tener varios
 * autores separados por coma, así que se busca el nombre dentro del texto y
 * después se confirma que sea uno de los autores (y no parte de otro nombre:
 * "Julio" no debe traer a "Julio Cortázar").
 */
export async function obtenerObrasDeAutorDeLibros(nombre, { signal } = {}) {
  const buscado = nombre.trim()
  if (!buscado) return []

  let consulta = supabase
    .from(VISTA)
    .select(CAMPOS_OBRA)
    .eq('tipo', TIPO_OBRA.LIBRO)
    .ilike('autor', `%${escaparLike(buscado)}%`)
    .order('titulo')
  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw errorDeConsulta(error, 'cargar las obras del autor')
  }

  const comparable = buscado.toLocaleLowerCase('es')
  return (data ?? [])
    .filter((fila) => separarAutores(fila.autor).some((autor) => autor.toLocaleLowerCase('es') === comparable))
    .map(normalizarObra)
}

/** ¿Es la misma persona por nombre? Mismas palabras, sin tildes, iniciales ni partículas. */
function mismoNombre(a, b) {
  const palabrasA = palabrasDelNombre(a)
  const palabrasB = new Set(palabrasDelNombre(b))
  return palabrasA.length > 0 && palabrasA.length === palabrasB.size && palabrasA.every((p) => palabrasB.has(p))
}

/**
 * Obras de un autor de libros que todavía no están en el catálogo, buscadas
 * en Google Books como lo hace el catálogo.
 *
 * Para no mezclar homónimos, la autoría se confirma con Wikidata:
 *   - uno de los autores del volumen tiene que llamarse exactamente así (sin
 *     contar tildes ni iniciales), y
 *   - el título tiene que ser una de las obras que Wikidata registra para esa
 *     persona. Es la única forma de separar a dos personas con el mismo nombre.
 * Si no se puede confirmar (la persona no está en Wikidata, no tiene obras
 * registradas o Wikidata no responde) no se muestra ninguna obra externa: el
 * perfil se queda con las del catálogo. Ni siquiera se consulta Google.
 * Las que ya están en el catálogo y las que no tienen portada se descartan.
 *
 * @param {object[]} obrasLocales  las del catálogo, para no repetirlas
 * @param {string|null} wikidataId identidad del autor (del perfil de Wikipedia)
 * @returns {Promise<{obras: object[], verificadas: boolean}>} verificadas es
 *   false cuando no se pudo confirmar la autoría (y obras viene vacío).
 */
export async function buscarObrasExternasDeAutor(nombre, { obrasLocales = [], wikidataId = null, signal } = {}) {
  const palabras = palabrasDelNombre(nombre)
  if (palabras.length === 0) return { obras: [], verificadas: false }

  // Obras confirmadas por Wikidata. Sin ellas no hay cómo descartar
  // homónimos, así que no se muestra nada de afuera.
  let obrasConfirmadas = []
  try {
    obrasConfirmadas = await obtenerObrasDelAutor(wikidataId, { signal })
  } catch (error) {
    if (!(error instanceof WikidataNoDisponible)) throw error
  }
  // Cualquier título de la obra (castellano, original o inglés) lleva a ella.
  const obraPorTitulo = new Map()
  for (const obra of obrasConfirmadas) {
    for (const titulo of obra.titulos) {
      const base = tituloBaseDeObra(titulo)
      if (base && !obraPorTitulo.has(base)) obraPorTitulo.set(base, obra)
    }
  }
  if (obraPorTitulo.size === 0) return { obras: [], verificadas: false }

  // Nombre sin iniciales: Google no encuentra "Ernesto R. Sábato" entre comillas
  // si la edición dice "Ernesto Sabato".
  const nombreParaBuscar = nombre
    .split(/\s+/)
    .filter((parte) => !/^\p{L}\.?$/u.test(parte))
    .join(' ')

  const { resultados } = await buscarVolumenes(`inauthor:"${nombreParaBuscar}"`, {
    maxResultados: 40,
    signal,
  })

  // Una entrada por obra, aunque Google traiga ediciones en varios idiomas
  // ("Lituma en los Andes" y "Death in the Andes"). Se prefiere la edición en
  // castellano; si no hay, la primera por relevancia. El título que se ve es
  // siempre el de la obra en castellano, el mismo que muestra su ficha.
  const elegidas = new Map()
  for (const volumen of resultados) {
    if (!volumen.portadaUrl) continue
    if (!volumen.autores.some((autor) => mismoNombre(autor, nombre))) continue
    const obra = obraPorTitulo.get(tituloBaseDeObra(volumen.titulo))
    if (!obra) continue
    const yaElegida = elegidas.get(obra.id)
    if (!yaElegida || (yaElegida.volumen.idioma !== 'es' && volumen.idioma === 'es')) {
      elegidas.set(obra.id, { obra, volumen })
    }
  }

  // Las que ya están en el catálogo se muestran desde ahí, no se repiten.
  const yaCatalogada = (obra) =>
    obrasLocales.some(
      (local) =>
        (local.wikidataId && local.wikidataId === obra.id) ||
        obra.titulos.some((titulo) => esMismaObra({ titulo: local.titulo, autor: local.autor }, { titulo, autor: nombre })),
    )

  return {
    verificadas: true,
    obras: [...elegidas.values()]
      .filter(({ obra }) => !yaCatalogada(obra))
      // Se conserva el volumen: la ficha externa lo recibe por el state del
      // enlace y no tiene que volver a pedirlo (igual que en el catálogo).
      .map(({ obra, volumen }) => ({ ...obraDesdeVolumen(volumen), titulo: obra.titulo, volumen })),
  }
}

/**
 * Valoración promedio general del autor: el promedio de los promedios de sus
 * obras calificadas. Las obras sin calificaciones no cuentan (si no, una obra
 * nueva bajaría el promedio a cero). null si ninguna tiene calificaciones.
 *
 * TODO: ponderar por cantidad de reseñas. Hoy la vista no expone ese conteo;
 * haría falta sumarle una columna (count de resena por obra) o una función.
 */
export function valoracionPromedio(obras) {
  const calificadas = obras.filter((obra) => obra.promedioCalificacion > 0)
  if (calificadas.length === 0) return null
  return calificadas.reduce((suma, obra) => suma + obra.promedioCalificacion, 0) / calificadas.length
}
