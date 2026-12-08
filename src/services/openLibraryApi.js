/**
 * Cliente de Open Library, usado para una sola cosa: el año de primera
 * publicación de una obra. Es la segunda fuente, después de Wikidata (ver
 * wikidataApi.js y resolverAnioPublicacion en catalogoApi.js).
 *
 * Por qué otra fuente además de Google Books: Google no modela la "obra", solo
 * ediciones sueltas, así que lo más antiguo que devuelve suele ser una
 * reedición. Open Library sí separa la obra de sus ediciones y expone
 * `first_publish_year`.
 *
 * Límite conocido: suele registrar las traducciones como obras aparte. Por eso
 * no alcanza con el primer resultado ("El Conde de Montecristo Tomo I", 2024,
 * salía antes que la obra): se devuelven varios candidatos y quien llama
 * filtra los que coinciden y toma el año más antiguo.
 *
 * No necesita API key y responde con `access-control-allow-origin: *`.
 * Google Books sigue siendo la fuente de portada, sinopsis y metadatos.
 */

const BASE_URL = 'https://openlibrary.org/search.json'
const CANDIDATOS_POR_CONSULTA = 10

/**
 * Busca la obra por ISBN (si hay) y por título y autor, y devuelve todos los
 * candidatos con año, sin validar que correspondan: esa decisión queda en
 * quien llama, que conoce el título y el autor con los que está comparando.
 * `porIsbn` marca los que salieron de la búsqueda exacta por ISBN.
 *
 * @returns {Promise<Array<{anio: string, titulo: string, autor: string|null, porIsbn: boolean}>>}
 */
export async function buscarPublicaciones({ titulo, autor, isbn }, { signal } = {}) {
  const consultas = [
    isbn && { q: `isbn:${isbn}`, porIsbn: true },
    { q: [titulo, autor].filter(Boolean).join(' '), porIsbn: false },
  ].filter((consulta) => consulta?.q)

  const candidatos = []
  for (const { q, porIsbn } of consultas) {
    const url = new URL(BASE_URL)
    url.searchParams.set('q', q)
    url.searchParams.set('fields', 'title,author_name,first_publish_year')
    url.searchParams.set('limit', String(CANDIDATOS_POR_CONSULTA))

    let respuesta
    try {
      respuesta = await fetch(url, { signal })
    } catch (error) {
      if (error.name === 'AbortError') throw error
      break // el año es un dato accesorio: si la fuente no responde, se sigue
    }
    if (!respuesta.ok) continue

    const datos = await respuesta.json()
    for (const doc of datos.docs ?? []) {
      if (!doc.first_publish_year) continue
      candidatos.push({
        anio: String(doc.first_publish_year),
        titulo: doc.title ?? '',
        autor: doc.author_name?.join(', ') ?? null,
        porIsbn,
      })
    }
  }

  return candidatos
}
