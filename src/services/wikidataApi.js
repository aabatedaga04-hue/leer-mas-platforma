/**
 * Cliente de Wikidata, usado para los datos de la OBRA (no de una edición):
 * año de primera publicación (P577) e idioma original (P407 -> código ISO
 * 639-1 de la lengua, P218), y el título de su artículo en Wikipedia en
 * castellano, para la sinopsis de respaldo (ver wikipediaApi.js).
 *
 * Por qué Wikidata antes que Open Library: Open Library suele registrar las
 * traducciones como obras separadas, así que una búsqueda en castellano
 * encuentra la edición española y devuelve su año. Con "El Conde de
 * Montecristo" devolvía 2024. Wikidata tiene una sola entidad por obra, con la
 * etiqueta en cada idioma y la fecha de la publicación original (1844).
 *
 * Una sola consulta SPARQL por obra (búsqueda por etiqueta en castellano +
 * filtro de tipo + fecha + autores). Con la API de MediaWiki hacían falta tres
 * pedidos por obra, y Wikimedia corta con 429 enseguida cuando el catálogo
 * resuelve varios resultados seguidos.
 *
 * La búsqueda devuelve también películas, series y estudios con el mismo
 * título, así que solo se aceptan entidades de tipo obra escrita, con autor y
 * fecha, cuyo título y autor coincidan con los que pide quien llama.
 *
 * No necesita API key y responde con `access-control-allow-origin: *`.
 */

import { esMismaObra } from './googleBooksApi'

const ENDPOINT = 'https://query.wikidata.org/sparql'

/**
 * Tipos (P31) que cuentan como obra escrita. Sin este filtro "El conde de
 * Montecristo" también trae las películas de 1942, 1953 y 2002.
 */
const TIPOS_OBRA = [
  'Q7725634', // obra literaria
  'Q47461344', // obra escrita
  'Q8261', // novela
  'Q1279564', // colección de cuentos
  'Q49084', // cuento
  'Q25379', // obra de teatro
  'Q5185279', // poema
]

/** La fuente no respondió (red, 429 por límite de tasa, 5xx): no es "no encontrado". */
export class WikidataNoDisponible extends Error {
  constructor(message) {
    super(message)
    this.name = 'WikidataNoDisponible'
  }
}

// El servicio SPARQL limita los pedidos simultáneos por IP. El catálogo
// resuelve varios resultados a la vez, así que las consultas salen de a una.
let cola = Promise.resolve()

function encolar(tarea) {
  const pedido = cola.then(tarea)
  // Un pedido fallido o cancelado no debe trabar a los siguientes.
  cola = pedido.catch(() => {})
  return pedido
}

/** Lo que se busca: sin subtítulo ni aclaraciones de edición. */
function terminoDeBusqueda(titulo) {
  return (titulo ?? '').split(/\s+[-–—]\s+/)[0].split(/\s*[:([/;]/)[0].trim()
}

/** Literal de cadena SPARQL seguro: sin saltos de línea y con \ y " escapados. */
function literalSparql(texto) {
  return `"${texto.replace(/[\r\n]+/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function armarConsulta(termino) {
  return `
SELECT ?obra ?titulo ?fecha (GROUP_CONCAT(DISTINCT ?nombreAutor; separator=", ") AS ?autores) (SAMPLE(?codigoIdioma) AS ?idioma) (SAMPLE(?nombreArticulo) AS ?articulo) (SAMPLE(?original) AS ?tituloOriginal) (SAMPLE(?etiquetaEn) AS ?tituloEn) WHERE {
  SERVICE wikibase:mwapi {
    bd:serviceParam wikibase:api "EntitySearch"; wikibase:endpoint "www.wikidata.org";
                    mwapi:search ${literalSparql(termino)}; mwapi:language "es"; mwapi:limit "7".
    ?obra wikibase:apiOutputItem mwapi:item.
    ?orden wikibase:apiOrdinal true.
  }
  ?obra wdt:P31 ?tipo. VALUES ?tipo { ${TIPOS_OBRA.map((id) => `wd:${id}`).join(' ')} }
  ?obra wdt:P577 ?fecha; wdt:P50 ?autor.
  ?autor rdfs:label ?nombreAutor. FILTER(LANG(?nombreAutor) IN ("es", "en"))
  OPTIONAL { ?obra rdfs:label ?titulo. FILTER(LANG(?titulo) = "es") }
  OPTIONAL { ?obra wdt:P1476 ?original. }
  OPTIONAL { ?obra rdfs:label ?etiquetaEn. FILTER(LANG(?etiquetaEn) = "en") }
  OPTIONAL { ?obra wdt:P407 ?lengua. ?lengua wdt:P218 ?codigoIdioma. }
  OPTIONAL { ?enlace schema:about ?obra; schema:isPartOf <https://es.wikipedia.org/>; schema:name ?nombreArticulo. }
}
GROUP BY ?obra ?titulo ?fecha ?orden
ORDER BY ?orden`
}

/**
 * Año de una fecha de Wikidata ("1844-01-01T00:00:00Z" -> 1844). Las fechas
 * antes de Cristo ("-0800-...") se descartan: la columna guarda un año de
 * calendario.
 */
function anioDeFecha(fecha) {
  const anio = Number(/^(\d{1,4})-/.exec(fecha ?? '')?.[1])
  return anio > 0 ? anio : null
}

/**
 * Busca la obra y devuelve su año de primera publicación, o null si no hay un
 * candidato que coincida en título y autor.
 *
 * Si la fuente no responde lanza WikidataNoDisponible, para que quien llama
 * no confunda "no está" con "no se pudo consultar" (y no guarde en caché un
 * año de respaldo como si fuera definitivo).
 *
 * `id` es el identificador de la obra en Wikidata (Q191838): es la identidad
 * con la que la base agrupa sus ediciones (obra.wikidata_id).
 *
 * `idioma` es el idioma original de la obra (código ISO 639-1: 'fr'), o null.
 * `articulo` es el título del artículo en es.wikipedia ("El túnel (novela)"), o null.
 *
 * `titulo` es el de la obra en castellano. `tituloOriginal` es el de la
 * publicación original ("Le Comte de Monte-Cristo") y `tituloEn`, el inglés.
 * Se acepta la obra si el título pedido coincide con cualquiera de los tres:
 * así una traducción ("Death in the Andes") encuentra su obra ("Lituma en los
 * Andes"). La búsqueda de Wikidata ya mira las etiquetas en otros idiomas.
 *
 * @returns {Promise<{id: string, anio: string, titulo: string, tituloOriginal: string|null, tituloEn: string|null, autor: string, idioma: string|null, articulo: string|null}|null>}
 */
export async function buscarObraEnWikidata({ titulo, autor }, { signal } = {}) {
  const termino = terminoDeBusqueda(titulo)
  if (!termino) return null

  // La ficha, las ediciones y el alta preguntan por la misma obra: se guarda
  // la respuesta (también "no está"). Un fallo de la fuente no se guarda.
  const clave = `${termino.toLowerCase()}|${(autor ?? '').toLowerCase()}`
  if (resueltas.has(clave)) return resueltas.get(clave)
  const resultado = await consultarObra({ titulo, autor }, termino, signal)
  resueltas.set(clave, resultado)
  return resultado
}

const resueltas = new Map()

async function consultarObra({ titulo, autor }, termino, signal) {

  const url = new URL(ENDPOINT)
  url.searchParams.set('query', armarConsulta(termino))
  url.searchParams.set('format', 'json')

  const datos = await encolar(async () => {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    let respuesta
    try {
      respuesta = await fetch(url, { signal })
    } catch (error) {
      if (error.name === 'AbortError') throw error
      throw new WikidataNoDisponible('Wikidata no respondió')
    }
    if (!respuesta.ok) throw new WikidataNoDisponible(`Wikidata respondió ${respuesta.status}`)
    try {
      return await respuesta.json()
    } catch {
      throw new WikidataNoDisponible('Wikidata devolvió una respuesta ilegible')
    }
  })

  // Una fila por obra y fecha (una obra en varias partes trae varias fechas,
  // como el Quijote: 1605 y 1615). Se agrupan por obra, respetando el orden de
  // relevancia de la búsqueda, y se toma la fecha más antigua.
  const porObra = new Map()
  for (const fila of datos?.results?.bindings ?? []) {
    const id = fila.obra?.value
    const anio = anioDeFecha(fila.fecha?.value)
    if (!id || !anio) continue
    const actual = porObra.get(id)
    if (actual) {
      actual.anio = Math.min(actual.anio, anio)
    } else {
      porObra.set(id, {
        // "http://www.wikidata.org/entity/Q191838" -> "Q191838"
        id: id.split('/').pop(),
        anio,
        titulo: fila.titulo?.value ?? null,
        tituloOriginal: fila.tituloOriginal?.value ?? null,
        tituloEn: fila.tituloEn?.value ?? null,
        autor: fila.autores?.value ?? null,
        idioma: fila.idioma?.value ?? null,
        articulo: fila.articulo?.value ?? null,
      })
    }
  }

  for (const candidato of porObra.values()) {
    // Sin título o autor del lado de Wikidata no hay con qué confirmar: se
    // descarta, porque esMismaObra daría por bueno un autor vacío.
    if (!candidato.titulo || !candidato.autor) continue
    const titulos = [candidato.titulo, candidato.tituloOriginal, candidato.tituloEn].filter(Boolean)
    if (titulos.some((delCandidato) => esMismaObra({ titulo, autor }, { titulo: delCandidato, autor: candidato.autor }))) {
      return { ...candidato, anio: String(candidato.anio) }
    }
  }
  return null
}
