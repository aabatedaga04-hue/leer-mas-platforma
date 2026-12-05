/**
 * Cliente de Wikipedia en castellano, usado para una sola cosa: la sinopsis
 * de un libro cuando Google Books no tiene una en castellano y sana.
 *
 * Se usa la introducción del artículo. Si es corta (a veces es una sola
 * oración), se le suma el primer párrafo de la sección de argumento
 * ("Sinopsis", "Argumento", "Trama", "Resumen"), nunca la sección entera,
 * que suele contar el final.
 *
 * El artículo se identifica por el título que da Wikidata para la obra
 * (enlace a es.wikipedia), así no hay que adivinar entre homónimos
 * ("El túnel (novela)").
 *
 * Los textos de Wikipedia tienen licencia CC BY-SA: se muestran con la
 * fuente y un enlace al artículo, y no se guardan en la base.
 *
 * La API de MediaWiki responde con CORS abierto si el pedido lleva origin=*.
 */

const ENDPOINT = 'https://es.wikipedia.org/w/api.php'
const LARGO_MAXIMO = 1200
// Por debajo de esto la introducción se completa con el argumento.
const INTRO_CORTA = 400
// Secciones de argumento aceptadas. "Trama por capítulos" queda afuera a
// propósito: va capítulo por capítulo hasta el final.
const SECCION_ARGUMENTO = /^==\s*(Sinopsis|Argumento|Trama|Resumen|Resumen del argumento)\s*==$/i
const ENCABEZADO_SECCION = /^==[^=].*==$/

/** Quita restos de notas al pie (espacios de ancho cero) y espacios de más. */
function normalizar(texto) {
  return texto
    .replace(/\u200B|\u200C|\u200D|\uFEFF/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +\n/g, '\n')
    .replace(/\n{2,}/g, '\n\n')
    .trim()
}

/** Recorta en un límite de párrafo u oración, nunca a mitad de palabra. */
function recortarTexto(texto) {
  if (texto.length <= LARGO_MAXIMO) return texto
  const corte = texto.slice(0, LARGO_MAXIMO)
  const finParrafo = corte.lastIndexOf('\n')
  if (finParrafo > LARGO_MAXIMO * 0.5) return corte.slice(0, finParrafo).trim()
  const finOracion = corte.lastIndexOf('. ')
  if (finOracion > LARGO_MAXIMO * 0.5) return corte.slice(0, finOracion + 1).trim()
  return `${corte.slice(0, corte.lastIndexOf(' ')).trim()}…`
}

/**
 * Separa el texto plano del artículo (con encabezados "== Título ==") en la
 * introducción y el primer párrafo de la sección de argumento, si la hay.
 */
function separarArticulo(textoCompleto) {
  const lineas = textoCompleto.split('\n')
  const primerEncabezado = lineas.findIndex((linea) => ENCABEZADO_SECCION.test(linea.trim()))
  const intro = normalizar((primerEncabezado < 0 ? lineas : lineas.slice(0, primerEncabezado)).join('\n'))

  let argumento = null
  const inicio = lineas.findIndex((linea) => SECCION_ARGUMENTO.test(linea.trim()))
  if (inicio >= 0) {
    // Primer párrafo con texto, antes de cualquier subsección o sección.
    for (const linea of lineas.slice(inicio + 1)) {
      const limpia = linea.trim()
      if (limpia.startsWith('==')) break
      if (limpia) {
        argumento = normalizar(limpia)
        break
      }
    }
  }
  return { intro, argumento }
}

/**
 * Sinopsis armada con el artículo, en texto plano, o null si no existe.
 * Lanza AbortError si se cancela; cualquier otro fallo devuelve null (la
 * sinopsis es un complemento: sin ella la ficha se muestra igual).
 *
 * @returns {Promise<{texto: string, url: string}|null>}
 */
export async function obtenerIntroduccion(tituloArticulo, { signal } = {}) {
  if (!tituloArticulo) return null

  const url = new URL(ENDPOINT)
  url.search = new URLSearchParams({
    action: 'query',
    prop: 'extracts|info',
    explaintext: '1',
    exsectionformat: 'wiki',
    inprop: 'url',
    redirects: '1',
    titles: tituloArticulo,
    format: 'json',
    origin: '*',
  }).toString()

  let datos
  try {
    const respuesta = await fetch(url, { signal })
    if (!respuesta.ok) return null
    datos = await respuesta.json()
  } catch (error) {
    if (error.name === 'AbortError') throw error
    return null
  }

  const pagina = Object.values(datos?.query?.pages ?? {})[0]
  if (!pagina || 'missing' in pagina) return null

  const { intro, argumento } = separarArticulo(pagina.extract ?? '')
  const texto = intro.length < INTRO_CORTA && argumento ? `${intro}\n\n${argumento}`.trim() : intro

  // Menos que esto no sirve como sinopsis.
  if (texto.length < 80) return null

  return {
    texto: recortarTexto(texto),
    url: pagina.fullurl ?? `https://es.wikipedia.org/wiki/${encodeURIComponent(tituloArticulo.replace(/ /g, '_'))}`,
  }
}
