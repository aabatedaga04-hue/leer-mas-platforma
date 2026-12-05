/**
 * Wikipedia para el perfil de autores de libros del catálogo: foto y
 * descripción. Sin clave y sin tocar la base.
 *
 * Orden de búsqueda, por idioma (primero es, después en):
 *   1. /api/rest_v1/page/summary/{nombre}: el título exacto.
 *   2. Si no sirve (404, desambiguación o no es un escritor), la API de
 *      búsqueda, y se prueban los mejores resultados con el mismo criterio.
 *
 * Un resultado es confiable solo si:
 *   - no es una página de desambiguación;
 *   - el título contiene las palabras significativas del nombre
 *     ("Ernesto R. Sábato" -> "Ernesto Sabato" sí; "Daniel Ortega" no);
 *   - la descripción o el resumen nombran un oficio literario. Así no se
 *     confunde a un escritor con un homónimo político o deportista.
 * Si ninguno cumple se devuelve null y la UI muestra "Sin información
 * disponible": nunca se inventa.
 *
 * Los resultados (también "sin resultado") se guardan en sessionStorage.
 * Un fallo de red no se guarda, para que un corte pasajero no quede fijo.
 */

const IDIOMAS = ['es', 'en']
// v2: el perfil suma wikidataId. Una clave nueva descarta lo guardado sin él.
const CLAVE_CACHE = 'leermas:wikipedia-autor:v2:'
const RESULTADOS_DE_BUSQUEDA = 5

// Oficios que confirman que la página es de alguien que escribe libros.
const OFICIO_LITERARIO =
  /\b(escritor|escritora|novelista|poeta|poetisa|cuentista|dramaturg[oa]|ensayista|autor|autora|narrador|narradora|cronista|periodista|cr[ií]tic[oa] literari[oa]|traductor|traductora|writer|novelist|poet|author|playwright|essayist|journalist|literary critic|translator)\b/i

/** La fuente no respondió (red caída, 5xx): no es lo mismo que "no hay datos". */
export class WikipediaNoDisponible extends Error {
  constructor(message) {
    super(message)
    this.name = 'WikipediaNoDisponible'
  }
}

/** Minúsculas y sin tildes, para comparar nombres. */
function normalizar(texto) {
  return (texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * Palabras que identifican a la persona: sin iniciales ("R.") ni partículas.
 * La usa también el perfil para comparar autores de Google Books.
 */
export function palabrasDelNombre(nombre) {
  const particulas = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'van', 'von', 'da', 'di', 'le'])
  return normalizar(nombre)
    .split(/[^\p{L}]+/u)
    .filter((palabra) => palabra.length > 1 && !particulas.has(palabra))
}

/** ¿El título de la página corresponde a este nombre? Ignora aclaraciones "(escritor)". */
function tituloCoincide(titulo, nombre) {
  const delTitulo = new Set(palabrasDelNombre(titulo.replace(/\(.*?\)/g, ' ')))
  const buscadas = palabrasDelNombre(nombre)
  return buscadas.length > 0 && buscadas.every((palabra) => delTitulo.has(palabra))
}

function leerCache(clave) {
  try {
    const guardado = sessionStorage.getItem(CLAVE_CACHE + clave)
    return guardado === null ? undefined : JSON.parse(guardado)
  } catch {
    return undefined
  }
}

function guardarCache(clave, valor) {
  try {
    sessionStorage.setItem(CLAVE_CACHE + clave, JSON.stringify(valor))
  } catch {
    // Sin sessionStorage (modo privado lleno, permisos): se sigue sin caché.
  }
}

async function pedirJson(url, signal) {
  let respuesta
  try {
    respuesta = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new WikipediaNoDisponible('Wikipedia no respondió')
  }
  if (respuesta.status === 404) return null
  if (!respuesta.ok) throw new WikipediaNoDisponible(`Wikipedia respondió ${respuesta.status}`)
  try {
    return await respuesta.json()
  } catch {
    throw new WikipediaNoDisponible('Wikipedia devolvió una respuesta ilegible')
  }
}

function urlResumen(idioma, titulo) {
  return `https://${idioma}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titulo.replace(/ /g, '_'))}`
}

/** Convierte un resumen en el perfil que usa la UI, o null si no es confiable. */
function perfilSiEsConfiable(resumen, nombre, idioma) {
  if (!resumen || resumen.type === 'disambiguation' || !resumen.extract) return null
  if (!tituloCoincide(resumen.title ?? '', nombre)) return null
  if (!OFICIO_LITERARIO.test(`${resumen.description ?? ''} ${resumen.extract}`)) return null

  return {
    nombre: resumen.title,
    descripcion: resumen.extract,
    fotoUrl: resumen.thumbnail?.source ?? null,
    url: resumen.content_urls?.desktop?.page ?? `https://${idioma}.wikipedia.org/wiki/${encodeURIComponent(resumen.title)}`,
    idioma,
    // Identidad de la persona en Wikidata (Q174210): con ella el perfil
    // distingue sus obras de las de un homónimo.
    wikidataId: resumen.wikibase_item ?? null,
  }
}

async function buscarEnIdioma(nombre, idioma, signal) {
  // 1. Título exacto.
  const exacto = perfilSiEsConfiable(await pedirJson(urlResumen(idioma, nombre), signal), nombre, idioma)
  if (exacto) return exacto

  // 2. Búsqueda: el título exacto no existe, es una desambiguación o es un
  //    homónimo. Se prueban los mejores resultados en orden.
  const busqueda = new URL(`https://${idioma}.wikipedia.org/w/api.php`)
  busqueda.search = new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: nombre,
    srlimit: String(RESULTADOS_DE_BUSQUEDA),
    srprop: '',
    format: 'json',
    origin: '*',
  }).toString()

  const datos = await pedirJson(busqueda, signal)
  const candidatos = (datos?.query?.search ?? [])
    .map((resultado) => resultado.title)
    // Antes de pedir el resumen se descartan los que ni siquiera se llaman así.
    .filter((titulo) => tituloCoincide(titulo, nombre))

  for (const titulo of candidatos) {
    const perfil = perfilSiEsConfiable(await pedirJson(urlResumen(idioma, titulo), signal), nombre, idioma)
    if (perfil) return perfil
  }
  return null
}

/**
 * Foto y descripción de un autor de libros, o null si Wikipedia no tiene un
 * resultado confiable.
 *
 * Lanza WikipediaNoDisponible si la fuente no respondió (y no se guarda en
 * caché), y AbortError si se cancela.
 *
 * @returns {Promise<{nombre: string, descripcion: string, fotoUrl: string|null, url: string, idioma: string, wikidataId: string|null}|null>}
 */
export async function buscarAutorEnWikipedia(nombre, { signal } = {}) {
  const clave = normalizar(nombre).trim()
  if (!clave) return null

  const enCache = leerCache(clave)
  if (enCache !== undefined) return enCache

  for (const idioma of IDIOMAS) {
    const perfil = await buscarEnIdioma(nombre, idioma, signal)
    if (perfil) {
      guardarCache(clave, perfil)
      return perfil
    }
  }

  guardarCache(clave, null)
  return null
}
