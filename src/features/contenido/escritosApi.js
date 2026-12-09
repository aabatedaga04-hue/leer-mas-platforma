/**
 * Escritos de la comunidad: publicar, editar, eliminar y listar los propios.
 *
 * Modelo (supertipo/subtipo, igual que libro):
 *   obra    -> titulo, genero, sinopsis, estado
 *   escrito -> id_obra, id_autor, texto, tipo_escrito
 *
 * Obra y escrito se escriben siempre juntos, por funciones de la base
 * (fn_publicar_escrito, fn_editar_escrito, fn_eliminar_escrito): una sola
 * transacción por operación, así nunca queda una obra sin escrito. La tabla
 * obra no tiene políticas de INSERT/UPDATE/DELETE para el cliente.
 *
 * TODO(schema): las columnas escrito.texto y escrito.tipo_escrito, y las tres
 * funciones, las agrega database/escritos_publicacion.sql, pendiente de
 * aprobación. Hasta que se aplique, el formulario queda listo pero publicar,
 * editar y eliminar responden "todavía no está habilitado" y no se guarda
 * ningún texto.
 *
 * TODO(archivos): la subida de archivos (PDF u otros) queda fuera por ahora.
 * El autor pega el texto; contenido_url no se usa.
 */

import { supabase } from '../../supabaseClient'
import {
  CatalogoError,
  CAMPOS_VISTA,
  TIPO_OBRA,
  VISTA,
  errorDeCancelacion,
  fueCancelada,
  normalizarObra,
  traducirErrorSupabase,
} from './catalogoApi'
import { GENEROS_FILTRO } from './generos'

// Los mismos límites que valida la base (fn_escrito_validar y el CHECK de
// escrito.texto). Si cambian, cambiar los dos lados.
export const LARGO_MAXIMO_TITULO = 150
export const LARGO_MAXIMO_SINOPSIS = 1000
export const LARGO_MAXIMO_TEXTO = 50000

/** Lista cerrada y obligatoria, independiente del género. El valor es el que guarda la base. */
export const TIPOS_ESCRITO = [
  { valor: 'cuento_corto', etiqueta: 'Cuento corto' },
  { valor: 'fragmento', etiqueta: 'Fragmento', descripcion: 'Una parte de una obra más extensa' },
  { valor: 'poesia', etiqueta: 'Poesía' },
  { valor: 'ensayo', etiqueta: 'Ensayo' },
]

export function etiquetaTipoEscrito(valor) {
  return TIPOS_ESCRITO.find((tipo) => tipo.valor === valor)?.etiqueta ?? null
}

/** Mismos géneros que el filtro del catálogo: un escrito se encuentra filtrando por el suyo. */
export const GENEROS_ESCRITO = GENEROS_FILTRO.map((genero) => genero.etiqueta)

/**
 * Caracteres como los cuenta la base (char_length): un emoji vale 1. El
 * .length de JavaScript cuenta unidades UTF-16 y lo contaría doble.
 */
export function contarCaracteres(texto) {
  return [...(texto ?? '')].length
}

/**
 * Errores por campo, en castellano, o un objeto vacío si todo es válido.
 * Es la misma regla que aplica la base; acá sirve para avisar antes de enviar.
 */
export function validarEscrito({ titulo, sinopsis, genero, tipoEscrito, texto }) {
  const errores = {}
  const tituloLimpio = (titulo ?? '').trim()
  if (!tituloLimpio) errores.titulo = 'Escribí un título.'
  else if (contarCaracteres(tituloLimpio) > LARGO_MAXIMO_TITULO) {
    errores.titulo = `El título puede tener hasta ${LARGO_MAXIMO_TITULO} caracteres.`
  }

  if (contarCaracteres((sinopsis ?? '').trim()) > LARGO_MAXIMO_SINOPSIS) {
    errores.sinopsis = `La sinopsis puede tener hasta ${LARGO_MAXIMO_SINOPSIS.toLocaleString('es-AR')} caracteres.`
  }

  if (!genero) errores.genero = 'Elegí un género.'
  else if (!GENEROS_ESCRITO.includes(genero)) errores.genero = 'Elegí un género de la lista.'

  if (!tipoEscrito) errores.tipoEscrito = 'Elegí un tipo de escrito.'
  else if (!TIPOS_ESCRITO.some((tipo) => tipo.valor === tipoEscrito)) {
    errores.tipoEscrito = 'Elegí un tipo de la lista.'
  }

  if (!(texto ?? '').trim()) errores.texto = 'Pegá o escribí el texto de tu obra.'
  else if (contarCaracteres(texto) > LARGO_MAXIMO_TEXTO) {
    errores.texto = `El texto puede tener hasta ${LARGO_MAXIMO_TEXTO.toLocaleString('es-AR')} caracteres.`
  }

  return errores
}

/** La función todavía no existe en la base (PGRST202): el SQL no se aplicó. */
function faltaElCambioDeSchema(error) {
  return error?.code === 'PGRST202' || error?.code === '42883'
}

function errorDeEscritura(error, accion) {
  if (faltaElCambioDeSchema(error)) {
    // TODO(schema): desaparece al aplicar database/escritos_publicacion.sql.
    return new CatalogoError(
      'La publicación de escritos todavía no está habilitada en LEER+. Tu texto no se guardó.',
      { cause: error },
    )
  }
  // Los mensajes de fn_escrito_validar y de los permisos ya vienen en
  // castellano y son para el usuario.
  if (['22023', '22001', '42501', 'P0002', '23503'].includes(error?.code)) {
    return new CatalogoError(error.message, { cause: error })
  }
  if (error?.code === '23514') {
    return new CatalogoError('Algún dato supera el largo permitido. Revisá el formulario.', { cause: error })
  }
  return traducirErrorSupabase(error, accion)
}

function argumentos({ titulo, sinopsis, genero, tipoEscrito, texto }) {
  return {
    p_titulo: titulo.trim(),
    p_sinopsis: sinopsis?.trim() || null,
    p_genero: genero,
    p_tipo_escrito: tipoEscrito,
    // Sin trim: en poesía la sangría y los saltos de línea son parte del texto.
    p_texto: texto,
  }
}

/** Publica un escrito nuevo y devuelve el id de su obra. */
export async function publicarEscrito(datos) {
  const { data, error } = await supabase.rpc('fn_publicar_escrito', argumentos(datos))
  if (error) throw errorDeEscritura(error, 'publicar el escrito')
  return data
}

export async function editarEscrito(idObra, datos) {
  const { error } = await supabase.rpc('fn_editar_escrito', { p_id_obra: idObra, ...argumentos(datos) })
  if (error) throw errorDeEscritura(error, 'guardar los cambios')
}

export async function eliminarEscrito(idObra) {
  const { error } = await supabase.rpc('fn_eliminar_escrito', { p_id_obra: idObra })
  if (error) throw errorDeEscritura(error, 'eliminar el escrito')
}

/**
 * Escritos propios, en cualquier estado (la RLS de obra le deja ver al autor
 * los suyos aunque no estén publicados). Los más nuevos primero.
 */
export async function obtenerMisEscritos(idUsuario, { signal } = {}) {
  let consulta = supabase
    .from(VISTA)
    .select(CAMPOS_VISTA)
    .eq('id_autor', idUsuario)
    .eq('tipo', TIPO_OBRA.ESCRITO)
    .order('fecha_publicacion', { ascending: false })
  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorSupabase(error, 'cargar tus escritos')
  }
  return (data ?? []).map(normalizarObra)
}

/**
 * Texto y tipo de un escrito, o nulls si las columnas todavía no existen
 * (42703: el SQL no se aplicó). Así la ficha muestra el tipo solo si el campo
 * existe, sin romperse antes.
 *
 * @returns {Promise<{texto: string|null, tipoEscrito: string|null, columnasDisponibles: boolean}>}
 */
export async function obtenerDetalleEscrito(idObra, { signal } = {}) {
  // TODO(schema): texto y tipo_escrito los agrega database/escritos_publicacion.sql.
  let consulta = supabase.from('escrito').select('id_autor, texto, tipo_escrito').eq('id_obra', idObra)
  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta.maybeSingle()
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    if (error.code === '42703') return { texto: null, tipoEscrito: null, idAutor: null, columnasDisponibles: false }
    throw traducirErrorSupabase(error, 'cargar el escrito')
  }
  return {
    texto: data?.texto ?? null,
    tipoEscrito: data?.tipo_escrito ?? null,
    idAutor: data?.id_autor ?? null,
    columnasDisponibles: true,
  }
}

/**
 * Datos para el formulario de edición. null si no existe o no es del usuario.
 * Si las columnas nuevas todavía no existen, el texto llega vacío.
 */
export async function obtenerEscritoParaEditar(idObra, idUsuario, { signal } = {}) {
  let consulta = supabase
    .from(VISTA)
    .select(CAMPOS_VISTA)
    .eq('id_obra', idObra)
    .eq('tipo', TIPO_OBRA.ESCRITO)
  if (signal) consulta = consulta.abortSignal(signal)

  const { data, error } = await consulta.maybeSingle()
  if (error) {
    if (fueCancelada(error, signal)) throw errorDeCancelacion()
    throw traducirErrorSupabase(error, 'cargar el escrito')
  }
  if (!data || data.id_autor !== idUsuario) return null

  const obra = normalizarObra(data)
  const detalle = await obtenerDetalleEscrito(idObra, { signal })
  return { ...obra, texto: detalle.texto ?? '', tipoEscrito: detalle.tipoEscrito ?? '', columnasDisponibles: detalle.columnasDisponibles }
}

// Vista previa en la ficha: los primeros ~1.500 caracteres. Un texto de hasta
// 2.000 se muestra entero: cortar para esconder 500 caracteres no ayuda.
export const LARGO_VISTA_PREVIA = 1500
const LARGO_SIN_CORTE = 2000

/**
 * Inicio del texto para la vista previa, o null si conviene mostrarlo entero.
 * Corta al final de un párrafo; si no hay ninguno en un lugar razonable, al
 * final de una oración, y si tampoco, en un espacio. Nunca a mitad de palabra.
 */
export function cortarVistaPrevia(texto) {
  if (!texto || texto.length <= LARGO_SIN_CORTE) return null

  const tramo = texto.slice(0, LARGO_VISTA_PREVIA)
  const minimo = LARGO_VISTA_PREVIA * 0.4 // no cortar demasiado pronto
  const candidatos = [
    tramo.lastIndexOf('\n\n'),
    tramo.lastIndexOf('\n'),
    Math.max(tramo.lastIndexOf('. '), tramo.lastIndexOf('? '), tramo.lastIndexOf('! ')) + 1,
    tramo.lastIndexOf(' '),
  ]
  const corte = candidatos.find((posicion) => posicion >= minimo) ?? LARGO_VISTA_PREVIA
  return texto.slice(0, corte).trimEnd()
}
