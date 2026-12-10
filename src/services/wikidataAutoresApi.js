/**
 * Wikidata para el perfil de autor: las obras de una persona, con sus títulos.
 *
 * Sirve para no mezclar homónimos. Buscar en Google Books por nombre trae
 * libros de cualquier persona que se llame igual; Wikidata, en cambio, sabe
 * qué obras escribió *esta* persona (propiedad P50, "autor", apuntando a su
 * identificador). El perfil acepta un resultado de Google solo si su título
 * es uno de estos.
 *
 * Se toman los títulos en castellano, en inglés y el título original (P1476),
 * porque Google puede traer cualquiera de las ediciones. Van agrupados por
 * obra: así "Lituma en los Andes" y "Death in the Andes" se reconocen como la
 * misma y el perfil la muestra una sola vez, con el título en castellano.
 *
 * Los resultados se guardan en sessionStorage. Sin clave, CORS abierto.
 */

const ENDPOINT = 'https://query.wikidata.org/sparql'
// v2: se guardan obras agrupadas, no una lista suelta de títulos.
const CLAVE_CACHE = 'leermas:wikidata-obras-autor:v2:'
const FORMATO_QID = /^Q[0-9]+$/

/** La fuente no respondió: no es lo mismo que "no tiene obras registradas". */
export class WikidataNoDisponible extends Error {
  constructor(message) {
    super(message)
    this.name = 'WikidataNoDisponible'
  }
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
    // Sin sessionStorage se sigue sin caché.
  }
}

/**
 * Obras de la persona. Cada una trae:
 *   id       identificador en Wikidata ("Q574753")
 *   titulo   el que se muestra: en castellano si existe, si no el original,
 *            si no el inglés
 *   titulos  todos los conocidos, sin normalizar (quien llama los compara a
 *            su manera)
 * Lista vacía si Wikidata no tiene obras registradas para ella.
 * Lanza WikidataNoDisponible si la fuente no respondió (y no se guarda en caché).
 *
 * @returns {Promise<Array<{id: string, titulo: string, titulos: string[]}>>}
 */
export async function obtenerObrasDelAutor(wikidataId, { signal } = {}) {
  if (!FORMATO_QID.test(wikidataId ?? '')) return []

  const enCache = leerCache(wikidataId)
  if (enCache !== undefined) return enCache

  // wikidataId ya pasó la validación de formato: es seguro interpolarlo.
  const consulta = `
SELECT DISTINCT ?obra ?titulo ?tipo WHERE {
  ?obra wdt:P50 wd:${wikidataId}.
  { ?obra rdfs:label ?titulo. FILTER(LANG(?titulo) = "es") BIND("es" AS ?tipo) }
  UNION
  { ?obra wdt:P1476 ?titulo. BIND("original" AS ?tipo) }
  UNION
  { ?obra rdfs:label ?titulo. FILTER(LANG(?titulo) = "en") BIND("en" AS ?tipo) }
}
LIMIT 3000`

  const url = new URL(ENDPOINT)
  url.searchParams.set('query', consulta)
  url.searchParams.set('format', 'json')

  let datos
  try {
    const respuesta = await fetch(url, { signal, headers: { Accept: 'application/sparql-results+json' } })
    if (!respuesta.ok) throw new WikidataNoDisponible(`Wikidata respondió ${respuesta.status}`)
    datos = await respuesta.json()
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof WikidataNoDisponible) throw error
    throw new WikidataNoDisponible('Wikidata no respondió')
  }

  const porObra = new Map()
  for (const fila of datos?.results?.bindings ?? []) {
    const id = fila.obra?.value?.split('/').pop()
    const titulo = fila.titulo?.value
    if (!id || !titulo) continue
    const obra = porObra.get(id) ?? { id, es: null, original: null, en: null, titulos: new Set() }
    obra[fila.tipo?.value] ??= titulo
    obra.titulos.add(titulo)
    porObra.set(id, obra)
  }

  const obras = [...porObra.values()].map((obra) => ({
    id: obra.id,
    titulo: obra.es ?? obra.original ?? obra.en,
    titulos: [...obra.titulos],
  }))
  guardarCache(wikidataId, obras)
  return obras
}
