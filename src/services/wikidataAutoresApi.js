/**
 * Wikidata para el perfil de autor: los títulos de las obras de una persona.
 *
 * Sirve para no mezclar homónimos. Buscar en Google Books por nombre trae
 * libros de cualquier persona que se llame igual; Wikidata, en cambio, sabe
 * qué obras escribió *esta* persona (propiedad P50, "autor", apuntando a su
 * identificador). El perfil acepta un resultado de Google solo si su título
 * es uno de estos.
 *
 * Se toman los títulos en castellano, en inglés y el título original (P1476),
 * porque Google puede traer cualquiera de las ediciones.
 *
 * Los resultados se guardan en sessionStorage. Sin clave, CORS abierto.
 */

const ENDPOINT = 'https://query.wikidata.org/sparql'
const CLAVE_CACHE = 'leermas:wikidata-obras-autor:v1:'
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
 * Títulos de las obras de la persona (sin normalizar; quien llama los compara
 * a su manera). Lista vacía si Wikidata no tiene obras registradas para ella.
 * Lanza WikidataNoDisponible si la fuente no respondió (y no se guarda en caché).
 *
 * @returns {Promise<string[]>}
 */
export async function obtenerTitulosDeObras(wikidataId, { signal } = {}) {
  if (!FORMATO_QID.test(wikidataId ?? '')) return []

  const enCache = leerCache(wikidataId)
  if (enCache !== undefined) return enCache

  // wikidataId ya pasó la validación de formato: es seguro interpolarlo.
  const consulta = `
SELECT DISTINCT ?titulo WHERE {
  ?obra wdt:P50 wd:${wikidataId}.
  { ?obra rdfs:label ?titulo. FILTER(LANG(?titulo) IN ("es", "en")) }
  UNION
  { ?obra wdt:P1476 ?titulo. }
}
LIMIT 2000`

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

  const titulos = [...new Set((datos?.results?.bindings ?? []).map((fila) => fila.titulo?.value).filter(Boolean))]
  guardarCache(wikidataId, titulos)
  return titulos
}
