/**
 * Cliente de la Google Books API v1.
 *
 * Aislado del resto de la app para que lo puedan reutilizar CU03/CU04
 * (catálogo y ficha), PerfilAutor y el alta de libros al cache local.
 *
 * La API no exige key por contrato, pero en la práctica hace falta: las
 * consultas anónimas se atribuyen a un proyecto compartido de Google que suele
 * tener cuota diaria 0 y responde 429 desde la primera llamada. Definí
 * VITE_GOOGLE_BOOKS_API_KEY en el .env.local.
 */

const BASE_URL = 'https://www.googleapis.com/books/v1/volumes'
const API_KEY = import.meta.env.VITE_GOOGLE_BOOKS_API_KEY

/** Error tipado para poder distinguir fallos de red de respuestas HTTP con estado. */
export class GoogleBooksError extends Error {
  constructor(message, { status = null, cause = null } = {}) {
    super(message)
    this.name = 'GoogleBooksError'
    this.status = status
    this.cause = cause
  }
}

function construirUrl(path, params = {}) {
  const url = new URL(`${BASE_URL}${path}`)
  for (const [clave, valor] of Object.entries(params)) {
    if (valor !== undefined && valor !== null && valor !== '') {
      url.searchParams.set(clave, valor)
    }
  }
  if (API_KEY) url.searchParams.set('key', API_KEY)
  return url.toString()
}

async function pedir(url, signal) {
  let respuesta
  try {
    respuesta = await fetch(url, { signal })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new GoogleBooksError('No se pudo conectar con Google Books.', { cause: error })
  }

  if (!respuesta.ok) {
    const detalle =
      respuesta.status === 429
        ? 'Se alcanzó el límite de consultas a Google Books. Probá de nuevo en unos minutos.'
        : `Google Books respondió con estado ${respuesta.status}.`
    throw new GoogleBooksError(detalle, { status: respuesta.status })
  }

  return respuesta.json()
}

/**
 * Las miniaturas vienen por http y con curl de página. Forzamos https (si no,
 * el navegador bloquea contenido mixto) y subimos un escalón de resolución.
 */
function normalizarPortada(imageLinks) {
  const cruda =
    imageLinks?.extraLarge ||
    imageLinks?.large ||
    imageLinks?.medium ||
    imageLinks?.thumbnail ||
    imageLinks?.smallThumbnail

  if (!cruda) return null
  return cruda.replace(/^http:/, 'https:').replace('&edge=curl', '')
}

function extraerIsbn(identifiers = []) {
  const isbn13 = identifiers.find((i) => i.type === 'ISBN_13')
  const isbn10 = identifiers.find((i) => i.type === 'ISBN_10')
  return isbn13?.identifier || isbn10?.identifier || null
}

// ---------------------------------------------------------------------------
// Sinopsis
// ---------------------------------------------------------------------------

const ENTIDADES = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ',
  laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’',
  mdash: '—', ndash: '–', hellip: '…', iexcl: '¡', iquest: '¿',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', uuml: 'ü', ntilde: 'ñ',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Uuml: 'Ü', Ntilde: 'Ñ',
}

/** Google a veces manda la descripción con HTML (<p>, <br>, <b>, &quot;). */
function quitarHtml(texto) {
  return texto
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entidad, codigo) => {
      if (codigo[0] === '#') {
        const numero = codigo[1].toLowerCase() === 'x' ? parseInt(codigo.slice(2), 16) : parseInt(codigo.slice(1), 10)
        return Number.isFinite(numero) ? String.fromCodePoint(numero) : entidad
      }
      // Distingue mayúsculas: &Aacute; es Á y &aacute; es á.
      return ENTIDADES[codigo] ?? ENTIDADES[codigo.toLowerCase()] ?? entidad
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Repara el "mojibake" de UTF-8 leído como Latin-1 ("pÃ¡gina" -> "página").
 * Es reversible: si el texto entero vuelve a decodificar como UTF-8 válido,
 * era eso. Si no, se deja como estaba.
 */
function repararMojibake(texto) {
  if (!/[ÃÂ][\u0080-¿]/.test(texto)) return texto
  const codigos = Array.from(texto, (c) => c.charCodeAt(0))
  if (codigos.some((c) => c > 0xff)) return texto
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(codigos))
  } catch {
    return texto
  }
}

// Palabras frecuentes y propias de cada idioma. Las que comparten el
// castellano y otra lengua romance ("la", "un", "con", "del", "se") no se
// cuentan: no ayudan a distinguir y hacían pasar un texto italiano.
const PALABRAS = {
  es: 'el los las y que por para su sus como más pero fue este esta porque entre cuando muy sin sobre también hasta hay donde quien desde todo nos durante ni contra ese eso ante ellos esto antes algunos qué unos yo otro otras otra él tanto esa estos mucho quienes nada muchos cual poco ella estar estas algunas algo nosotros novela historia cuenta obra',
  it: 'il di che è per non sono della delle degli dei nel nella nei gli questo questa anche più alla alle hanno essere suo sua loro dopo ancora molto tutto quando dove perché ed lui lei romanzo storia racconta opera',
  pt: 'não uma com os das dos ao pelo pela seu você também mais muito foi são ele ela isso do da em na à romance história conta',
  fr: 'le les des est et une dans pour pas qui sur au avec ce il elle sont ses mais du où leur cette sa été être roman histoire raconte',
  en: 'the and of to in is that it for was on are as with his they be at one have this from or had by but not what all were we when your can said there an which she do their if will up other about out many then them these so some her would make like him into time has look two more write go see number way could people my than first been who its now find long down day did get come made may part novel story life',
}
const CONJUNTOS = Object.fromEntries(Object.entries(PALABRAS).map(([idioma, lista]) => [idioma, new Set(lista.split(' '))]))

// Letras que delatan un idioma: la ñ y los signos de apertura al castellano,
// la ã/õ al portugués, la ê/â/ô al francés, las vocales con acento grave al
// italiano (que casi no usa el agudo).
const SENALES = [
  ['es', /[ñ¿¡]/i, 3],
  ['es', /[áíú]/i, 1],
  ['pt', /[ãõ]/i, 3],
  ['fr', /[êâôûœ]/i, 2],
  ['it', /[àèìòù]/i, 2],
]

/**
 * ¿El texto está en castellano? Cuenta palabras propias de cada idioma y lo
 * acepta si el castellano gana a todos (inglés, italiano, portugués, francés).
 * El campo `language` de Google es de la edición y no garantiza nada: una
 * edición marcada "es" puede traer la descripción en otro idioma.
 */
export function pareceCastellano(texto) {
  const puntos = Object.fromEntries(Object.keys(CONJUNTOS).map((idioma) => [idioma, 0]))
  for (const palabra of texto.toLowerCase().match(/\p{L}+/gu) ?? []) {
    for (const [idioma, conjunto] of Object.entries(CONJUNTOS)) {
      if (conjunto.has(palabra)) puntos[idioma] += 1
    }
  }
  for (const [idioma, patron, valor] of SENALES) {
    if (patron.test(texto)) puntos[idioma] += valor
  }
  const { es, ...otros } = puntos
  return es > 0 && es > Math.max(...Object.values(otros))
}

/**
 * Sinopsis presentable o null. Se descarta la que:
 *   - trae caracteres de reemplazo (�): la fuente perdió las tildes y no hay
 *     forma segura de recuperarlas ("Garc�a" puede ser cualquier cosa);
 *   - no está en castellano: la plataforma es en castellano.
 * Null hace que se use la de otra edición o que la ficha diga que no tiene.
 */
export function limpiarSinopsis(texto) {
  if (!texto) return null
  const limpio = repararMojibake(quitarHtml(String(texto)))
  if (!limpio || limpio.includes('�') || /[ÃÂ][\u0080-¿]/.test(limpio)) return null
  return pareceCastellano(limpio) ? limpio : null
}

/**
 * Aplana un volumen de Google Books a la forma que usa la app.
 *
 * Las claves de salida están alineadas con las columnas de la tabla `libro`
 * (google_books_id, autor_texto, isbn, portada_url) y de `obra` (titulo,
 * sinopsis, genero) para que insertar al cache local sea un mapeo directo.
 */
export function normalizarVolumen(volumen) {
  if (!volumen) return null
  const info = volumen.volumeInfo ?? {}

  return {
    googleBooksId: volumen.id,
    titulo: info.title ?? 'Sin título',
    subtitulo: info.subtitle ?? null,
    autores: info.authors ?? [],
    autorTexto: info.authors?.length ? info.authors.join(', ') : null,
    // Limpia, en castellano y sin tildes rotas; si no, null (ver limpiarSinopsis).
    sinopsis: limpiarSinopsis(info.description),
    portadaUrl: normalizarPortada(info.imageLinks),
    isbn: extraerIsbn(info.industryIdentifiers),
    editorial: info.publisher ?? null,
    fechaPublicacion: info.publishedDate ?? null,
    cantidadPaginas: info.pageCount ?? null,
    categorias: info.categories ?? [],
    idioma: info.language ?? null,
    enlaceVistaPrevia: info.previewLink ?? null,
  }
}

/**
 * Trae un volumen puntual por su id de Google Books.
 * Devuelve null si el volumen ya no existe (404), porque para la ficha de obra
 * un libro borrado en Google no debería romper la vista: el cache local alcanza.
 */
export async function obtenerVolumenPorId(googleBooksId, { signal } = {}) {
  if (!googleBooksId) return null

  try {
    const datos = await pedir(construirUrl(`/${encodeURIComponent(googleBooksId)}`), signal)
    return normalizarVolumen(datos)
  } catch (error) {
    if (error instanceof GoogleBooksError && error.status === 404) return null
    throw error
  }
}

/** Quita acentos y puntuación para poder comparar títulos y autores. */
function aplanarTexto(texto) {
  return (texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // marcas diacriticas
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Núcleo del título, sin subtítulo ni ruido de edición.
 *
 * Google Books no agrupa ediciones: devuelve una entrada por cada reimpresión,
 * traducción y edición conmemorativa. Los separadores incluyen "/" porque las
 * ediciones bilingües llegan como "Rayuela / Hopscotch".
 *
 * Exportada para cruzar resultados de Google contra obras ya catalogadas.
 */
export function tituloBaseDeObra(titulo) {
  const recortado = (titulo ?? '')
    // El guion solo corta cuando va suelto ("Rayuela - edicion critica"). Pegado
    // es parte de la palabra: "Monte-Cristo" no debe truncarse en "Monte".
    .split(/\s+[-–—]\s+/)[0]
    .split(/\s*[:([/,;]/)[0]

  return (
    aplanarTexto(recortado)
      // "Rayuela Edicion conmemorativa 50 aniversario" -> "rayuela"
      .replace(/\b(edicion|edition|ed|volumen|tomo|antologia)\b.*$/, '')
      // Se colapsan los espacios: "Monte Cristo" (del guion) y "Montecristo"
      // son el mismo titulo escrito de dos maneras.
      .replace(/\s+/g, '')
  )
}

/**
 * Apellidos utilizables del autor. Se descartan las palabras cortas (nombres de
 * pila abreviados, preposiciones) porque lo que identifica es el apellido.
 */
function tokensDeAutor(autor) {
  return new Set(aplanarTexto(autor).split(' ').filter((palabra) => palabra.length > 3))
}

/**
 * ¿Dos fichas son el mismo libro? Igual núcleo de título y, además, algún
 * apellido en común.
 *
 * La comparación de autor no puede ser por igualdad: la misma obra llega como
 * "Gabriel García Márquez", "Gabriel Márquez" o directamente sin autor. Basta
 * con que compartan un apellido, y si a alguno de los dos le falta el autor se
 * lo considera compatible.
 */
export function esMismaObra(a, b) {
  if (!a || !b) return false
  const tituloA = tituloBaseDeObra(a.titulo)
  if (!tituloA || tituloA !== tituloBaseDeObra(b.titulo)) return false

  const autoresA = tokensDeAutor(a.autor)
  const autoresB = tokensDeAutor(b.autor)
  if (autoresA.size === 0 || autoresB.size === 0) return true

  return [...autoresA].some((apellido) => autoresB.has(apellido))
}

/** Qué tan completa está una ficha, para elegir de dónde tomar los datos faltantes. */
export function puntajeDeVolumen(volumen) {
  return (
    (volumen.portadaUrl ? 8 : 0) +
    (volumen.sinopsis ? 4 : 0) +
    (volumen.isbn ? 2 : 0) +
    (volumen.cantidadPaginas ? 1 : 0)
  )
}

/** Año de publicación como número. Sin fecha va último, no primero. */
function anioDeVolumen(volumen) {
  const anio = Number.parseInt(volumen.fechaPublicacion?.slice(0, 4) ?? '', 10)
  return Number.isFinite(anio) ? anio : Number.POSITIVE_INFINITY
}

/**
 * Funde las ediciones de un mismo libro en una ficha sola.
 *
 * Manda la edición más antigua, que es la obra original: no tiene sentido
 * mostrar "El conde de Montecristo (2023)" como si fuese una obra distinta de
 * la de 1846. Pero las ediciones viejas suelen ser registros escaneados sin
 * portada ni sinopsis, así que los huecos se rellenan con la edición más
 * completa del grupo. Queda el año correcto y los mejores datos disponibles.
 *
 * La ficha fundida es para mostrar. Las ediciones tal como vinieron viajan en
 * `ediciones`: al catalogar se guardan esas, nunca la mezcla (un ISBN tomado
 * de una edición y una editorial de otra no describen ninguna edición real).
 */
function fusionarEdiciones(ediciones, idiomaPreferido) {
  const masAntigua = ediciones.reduce((a, b) => (anioDeVolumen(b) < anioDeVolumen(a) ? b : a))
  const masCompleta = ediciones.reduce((a, b) => (puntajeDeVolumen(b) > puntajeDeVolumen(a) ? b : a))

  // La edición más antigua es la obra original, pero puede estar en otro idioma:
  // la de 1846 de El conde de Montecristo es francesa. Para la sinopsis se
  // prefiere una edición en el idioma pedido, sin tocar el año ni la identidad.
  const enIdioma = idiomaPreferido
    ? ediciones.find((e) => e.idioma === idiomaPreferido && e.sinopsis)
    : null

  // Las sinopsis ya vienen filtradas (castellano, sin tildes rotas). Si la de
  // las ediciones preferidas no pasó el filtro, cualquier otra del grupo sirve:
  // es la misma obra.
  const sinopsis =
    enIdioma?.sinopsis ??
    masAntigua.sinopsis ??
    masCompleta.sinopsis ??
    ediciones.find((e) => e.sinopsis)?.sinopsis ??
    null

  if (masAntigua === masCompleta && sinopsis === masAntigua.sinopsis) return { ...masAntigua, ediciones }

  return {
    ...masAntigua,
    ediciones,
    sinopsis,
    portadaUrl: masAntigua.portadaUrl ?? masCompleta.portadaUrl,
    isbn: masAntigua.isbn ?? masCompleta.isbn,
    editorial: masAntigua.editorial ?? masCompleta.editorial,
    cantidadPaginas: masAntigua.cantidadPaginas ?? masCompleta.cantidadPaginas,
    categorias: masAntigua.categorias?.length ? masAntigua.categorias : masCompleta.categorias,
  }
}

/**
 * Colapsa las múltiples ediciones de un mismo libro en una sola. Preserva el
 * orden de relevancia de Google: el grupo queda donde aparecía su primer
 * integrante.
 */
export function agruparEdiciones(volumenes, { idiomaPreferido = null } = {}) {
  // Lista y no Map: la pertenencia al grupo depende de compartir un apellido con
  // los autores ya vistos, no de una clave exacta. Con el tope de 40 volúmenes
  // de la API, el costo cuadrático es irrelevante.
  const grupos = []

  for (const volumen of volumenes) {
    const ficha = { titulo: volumen.titulo, autor: volumen.autores?.[0] ?? volumen.autorTexto }
    const grupo = grupos.find((g) => esMismaObra(g.ficha, ficha))

    if (!grupo) {
      grupos.push({ ficha, ediciones: [volumen] })
      continue
    }

    // El grupo acumula los apellidos vistos, así una edición sin autor tiende un
    // puente entre dos variantes que de otro modo no se habrían tocado.
    for (const apellido of tokensDeAutor(ficha.autor)) {
      grupo.ficha.autor = `${grupo.ficha.autor ?? ''} ${apellido}`
    }

    grupo.ediciones.push(volumen)
  }

  return grupos.map((g) => fusionarEdiciones(g.ediciones, idiomaPreferido))
}

/**
 * Búsqueda de volúmenes. `termino` acepta la sintaxis de Google Books
 * (intitle:, inauthor:, isbn:).
 *
 * Por defecto agrupa ediciones. Como el agrupado reduce la cantidad, se pide a
 * la API bastante más de lo que se quiere mostrar.
 */
export async function buscarVolumenes(
  termino,
  { maxResultados = 10, desde = 0, agrupar = true, idioma = 'es', signal } = {},
) {
  const consulta = termino?.trim()
  if (!consulta) return { total: 0, resultados: [] }

  const pedidos = agrupar ? 40 : Math.min(maxResultados, 40) // 40 es el tope de la API

  const datos = await pedir(
    construirUrl('', {
      q: consulta,
      maxResults: pedidos,
      startIndex: desde,
      printType: 'books',
      orderBy: 'relevance',
      // Prioriza ediciones en castellano, que son las que traen la sinopsis en
      // castellano. No es una garantía: si de un libro no hay edición en ese
      // idioma, Google devuelve igual las que tenga.
      langRestrict: idioma,
    }),
    signal,
  )

  const normalizados = (datos.items ?? []).map(normalizarVolumen).filter(Boolean)
  const resultados = agrupar
    ? agruparEdiciones(normalizados, { idiomaPreferido: idioma })
    : normalizados

  return {
    total: datos.totalItems ?? 0,
    resultados: resultados.slice(0, maxResultados),
  }
}
