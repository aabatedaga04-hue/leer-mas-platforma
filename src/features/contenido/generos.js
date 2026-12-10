/**
 * Vocabulario de géneros de LEER+ y traducción desde las categorías externas.
 *
 * Google Books clasifica con BISAC, un vocabulario en inglés: devuelve "Fiction"
 * o "Juvenile Fiction / Fantasy & Magic" incluso para libros en castellano, y no
 * expone ningún endpoint para listar las categorías. La única forma de tener el
 * selector en español es mantener este mapeo nosotros.
 *
 * Se aplica al catalogar, no al mostrar: `obra.genero` guarda siempre el término
 * en español, así el filtro del catálogo lee un vocabulario consistente sin
 * traducir en cada render.
 */

/** Categorías BISAC de primer nivel. Es una lista cerrada y estable. */
const BISAC = {
  'antiques & collectibles': 'Antigüedades y coleccionismo',
  architecture: 'Arquitectura',
  art: 'Arte',
  bibles: 'Textos bíblicos',
  'biography & autobiography': 'Biografía',
  'body mind & spirit': 'Cuerpo y espiritualidad',
  'business & economics': 'Economía y negocios',
  'comics & graphic novels': 'Historieta y novela gráfica',
  computers: 'Informática',
  cooking: 'Cocina',
  'crafts & hobbies': 'Manualidades y pasatiempos',
  design: 'Diseño',
  drama: 'Teatro',
  education: 'Educación',
  'family & relationships': 'Familia y relaciones',
  fiction: 'Ficción',
  'foreign language study': 'Idiomas',
  'games & activities': 'Juegos y actividades',
  gardening: 'Jardinería',
  'health & fitness': 'Salud y bienestar',
  history: 'Historia',
  'house & home': 'Hogar',
  humor: 'Humor',
  'juvenile fiction': 'Literatura infantil y juvenil',
  'juvenile nonfiction': 'Divulgación infantil y juvenil',
  'language arts & disciplines': 'Lengua y literatura',
  law: 'Derecho',
  'literary collections': 'Antologías literarias',
  'literary criticism': 'Crítica literaria',
  mathematics: 'Matemática',
  medical: 'Medicina',
  music: 'Música',
  nature: 'Naturaleza',
  'performing arts': 'Artes escénicas',
  pets: 'Mascotas',
  philosophy: 'Filosofía',
  photography: 'Fotografía',
  poetry: 'Poesía',
  'political science': 'Ciencia política',
  psychology: 'Psicología',
  reference: 'Obras de referencia',
  religion: 'Religión',
  science: 'Ciencia',
  'self-help': 'Autoayuda',
  'social science': 'Ciencias sociales',
  'sports & recreation': 'Deportes y recreación',
  'study aids': 'Material de estudio',
  'technology & engineering': 'Tecnología e ingeniería',
  transportation: 'Transporte',
  travel: 'Viajes',
  'true crime': 'Crónica policial',
  'young adult fiction': 'Ficción juvenil',
  'young adult nonfiction': 'Divulgación juvenil',
}

/**
 * Google mezcla BISAC con encabezados de materia de biblioteca, que no siguen
 * ese vocabulario. Estos son los que aparecen con frecuencia en el catálogo en
 * castellano; algunos ya vienen en español y solo hay que unificarlos.
 */
const MATERIAS = {
  'argentine fiction': 'Ficción',
  'spanish fiction': 'Ficción',
  'latin american fiction': 'Ficción',
  'short stories': 'Cuento',
  'detective and mystery stories': 'Policial',
  mystery: 'Policial',
  'science fiction': 'Ciencia ficción',
  'historical fiction': 'Novela histórica',
  'love stories': 'Novela romántica',
  romance: 'Novela romántica',
  fantasy: 'Fantasía',
  'fantasy fiction': 'Fantasía',
  horror: 'Terror',
  'horror tales': 'Terror',
  'magic realism': 'Realismo mágico',
  'psychological fiction': 'Novela psicológica',
  essays: 'Ensayo',
  'cuentos argentinos': 'Cuento',
  'cuentos espanoles': 'Cuento',
  'novela argentina': 'Novela',
  'novela espanola': 'Novela',
  ensayo: 'Ensayo',
  'realismo magico': 'Realismo mágico',
  'novela psicologica': 'Novela psicológica',
  novela: 'Novela',
  cuento: 'Cuento',
  poesia: 'Poesía',
  teatro: 'Teatro',
}

/**
 * Subcategorías BISAC de "Fiction": "Fiction / Science Fiction / General" es
 * ciencia ficción, no ficción a secas. Las que no están (Literary, General)
 * se quedan en "Ficción".
 */
const SUBGENEROS_FICCION = {
  'science fiction': 'Ciencia ficción',
  fantasy: 'Fantasía',
  horror: 'Terror',
  'mystery & detective': 'Policial',
  thrillers: 'Policial',
  romance: 'Novela romántica',
  historical: 'Novela histórica',
  'magical realism': 'Realismo mágico',
  psychological: 'Novela psicológica',
  'short stories': 'Cuento',
}

/**
 * Último recurso, por palabra clave. Google devuelve encabezados de materia
 * libres ("Spanish literature", "Italian drama (Comedy)") que no están en
 * ninguna lista cerrada. El orden importa: se evalúa de más específico a más
 * general, así "historical fiction" no cae en "fiction".
 */
const PALABRAS_CLAVE = [
  [/ciencia ficcion|science fiction/, 'Ciencia ficción'],
  [/historical fiction|novela historica/, 'Novela histórica'],
  [/realismo magico|magic(al)? realism/, 'Realismo mágico'],
  [/psychological fiction|novela psicologica/, 'Novela psicológica'],
  [/fantas/, 'Fantasía'],
  [/horror|terror/, 'Terror'],
  [/mystery|detective|policial/, 'Policial'],
  [/romance|love stor|novela romantica/, 'Novela romántica'],
  [/essays?\b|ensayos?\b/, 'Ensayo'],
  [/short stor|cuentos?\b/, 'Cuento'],
  [/poetry|poesia/, 'Poesía'],
  [/drama|teatro/, 'Teatro'],
  [/biograph|biografia/, 'Biografía'],
  [/fiction|ficcion|novel/, 'Ficción'],
  [/history|historia/, 'Historia'],
  [/literature|literatura/, 'Literatura'],
]

function normalizar(texto) {
  return (texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // marcas diacriticas
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Traduce una categoría externa al vocabulario de la plataforma.
 *
 * Devuelve null si no la reconoce: es preferible dejar el género vacío antes
 * que guardar "Fiction" y ensuciar el selector con dos idiomas mezclados.
 */
export function traducirCategoria(categoria) {
  if (!categoria) return null

  // "Juvenile Fiction / Fantasy & Magic" -> se usa el nivel principal.
  // Se descarta lo que va entre paréntesis: "Italian drama (Comedy)".
  const niveles = String(categoria)
    .split('/')
    .map((nivel) => normalizar(nivel.replace(/\(.*?\)/g, '')))
  const principal = niveles[0]
  if (!principal) return null

  // En "Fiction" manda el segundo nivel, si es un subgénero conocido.
  if (principal === 'fiction' && niveles[1]) {
    const subgenero = Object.entries(SUBGENEROS_FICCION).find(([clave]) => niveles[1].startsWith(clave))
    if (subgenero) return subgenero[1]
  }

  const exacta = BISAC[principal] ?? MATERIAS[principal]
  if (exacta) return exacta

  const porPalabra = PALABRAS_CLAVE.find(([patron]) => patron.test(principal))
  return porPalabra ? porPalabra[1] : null
}

/** Primer género reconocible de la lista de categorías de un volumen. */
export function generoDesdeCategorias(categorias) {
  for (const categoria of categorias ?? []) {
    const traducida = traducirCategoria(categoria)
    if (traducida) return traducida
  }
  return null
}

/**
 * Géneros del filtro del catálogo: lista fija, haya o no obras guardadas de
 * cada uno, para poder explorar más allá de lo ya catalogado.
 *
 *   etiqueta     lo que se ve en el selector y viaja en ?genero=
 *   subject      término para Google Books (q=subject:"…"), en inglés porque
 *                Google clasifica con BISAC
 *   equivalentes valores de obra.genero que cuentan como ese género. Son los
 *                que produce traducirCategoria, más los cargados a mano.
 *                resolverFiltroGenero les suma la etiqueta, que es lo que
 *                guardan los escritos publicados en LEER+.
 */
export const GENEROS_FILTRO = [
  { etiqueta: 'Novela y ficción', subject: 'fiction', equivalentes: ['Ficción', 'Novela', 'Literatura'] },
  { etiqueta: 'Cuento', subject: 'short stories', equivalentes: ['Cuento'] },
  { etiqueta: 'Poesía', subject: 'poetry', equivalentes: ['Poesía'] },
  { etiqueta: 'Teatro', subject: 'drama', equivalentes: ['Teatro'] },
  { etiqueta: 'Ciencia ficción', subject: 'science fiction', equivalentes: ['Ciencia ficción'] },
  { etiqueta: 'Fantasía', subject: 'fantasy', equivalentes: ['Fantasía'] },
  { etiqueta: 'Policial y misterio', subject: 'mystery', equivalentes: ['Policial'] },
  { etiqueta: 'Terror', subject: 'horror', equivalentes: ['Terror'] },
  { etiqueta: 'Novela histórica', subject: 'historical fiction', equivalentes: ['Novela histórica'] },
  { etiqueta: 'Novela romántica', subject: 'romance', equivalentes: ['Novela romántica'] },
  { etiqueta: 'Realismo mágico', subject: 'magic realism', equivalentes: ['Realismo mágico'] },
  { etiqueta: 'Novela psicológica', subject: 'psychological fiction', equivalentes: ['Novela psicológica'] },
  { etiqueta: 'Literatura infantil', subject: 'juvenile fiction', equivalentes: ['Literatura infantil y juvenil'] },
  { etiqueta: 'Ficción juvenil', subject: 'young adult fiction', equivalentes: ['Ficción juvenil'] },
  {
    etiqueta: 'Historieta y novela gráfica',
    subject: 'comics & graphic novels',
    equivalentes: ['Historieta y novela gráfica'],
  },
  { etiqueta: 'Ensayo', subject: 'essays', equivalentes: ['Ensayo'] },
  { etiqueta: 'Biografía', subject: 'biography & autobiography', equivalentes: ['Biografía'] },
  { etiqueta: 'Historia', subject: 'history', equivalentes: ['Historia'] },
  { etiqueta: 'Filosofía', subject: 'philosophy', equivalentes: ['Filosofía'] },
  { etiqueta: 'Ciencia', subject: 'science', equivalentes: ['Ciencia'] },
  { etiqueta: 'Psicología', subject: 'psychology', equivalentes: ['Psicología'] },
  { etiqueta: 'Crítica literaria', subject: 'literary criticism', equivalentes: ['Crítica literaria'] },
  { etiqueta: 'Autoayuda', subject: 'self-help', equivalentes: ['Autoayuda'] },
  { etiqueta: 'Humor', subject: 'humor', equivalentes: ['Humor'] },
  { etiqueta: 'Viajes', subject: 'travel', equivalentes: ['Viajes'] },
]

/**
 * Qué significa un ?genero= de la URL.
 *
 * Acepta la etiqueta del filtro ("Novela y ficción") o un valor guardado en
 * obra.genero ("Ficción"), que es lo que manda el enlace de la ficha. Un valor
 * que no está en la lista filtra solo el catálogo local, sin consultar Google.
 *
 * @returns {{etiqueta: string, subject: string|null, equivalentes: string[]}|null}
 */
export function resolverFiltroGenero(valor) {
  if (!valor) return null
  const buscado = normalizar(valor)
  const filtro =
    GENEROS_FILTRO.find((g) => normalizar(g.etiqueta) === buscado) ??
    GENEROS_FILTRO.find((g) => g.equivalentes.some((e) => normalizar(e) === buscado))
  if (!filtro) return { etiqueta: valor, subject: null, equivalentes: [valor] }
  // La etiqueta también cuenta: los escritos de la comunidad se guardan con
  // ella ("Novela y ficción"), porque el formulario usa esta misma lista.
  return { ...filtro, equivalentes: [filtro.etiqueta, ...filtro.equivalentes] }
}
