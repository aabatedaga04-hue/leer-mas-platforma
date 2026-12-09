/**
 * Capa de acceso a datos del módulo Bibliotecas.
 *
 *   CU08 Gestionar ejemplares         -> tabla ejemplar
 *   CU09 Préstamos y devoluciones     -> fn_registrar_prestamo / fn_registrar_devolucion, sancion
 *   CU10 Consultar préstamos (lector) -> tabla prestamo
 *   CU11 Métricas                     -> prestamo + ejemplar + metrica_institucion
 *   CU16 Solicitudes de rol           -> fn_listar_solicitudes_rol / fn_resolver_solicitud_rol
 *
 * Las funciones SQL están en database/bibliotecas_cu08_cu16.sql. Los permisos
 * los aplica la RLS: acá no se filtra "por seguridad", solo para la vista.
 */

import { supabase } from '../../supabaseClient'

export const ESTADO_EJEMPLAR = {
  DISPONIBLE: 'disponible',
  PRESTADO: 'prestado',
  EN_REPARACION: 'en_reparacion',
  DETERIORADO: 'deteriorado',
  BAJA: 'baja',
}

/** Estados visibles en el inventario ("baja" es la eliminación lógica del CU08 1.b). */
export const ETIQUETA_ESTADO_EJEMPLAR = {
  disponible: 'Disponible',
  prestado: 'Prestado',
  en_reparacion: 'En reparación',
  deteriorado: 'Deteriorado',
}

/** Estados que la biblioteca puede elegir a mano; "prestado" lo ponen préstamo y devolución. */
export const ESTADOS_ELEGIBLES = [
  ESTADO_EJEMPLAR.DISPONIBLE,
  ESTADO_EJEMPLAR.EN_REPARACION,
  ESTADO_EJEMPLAR.DETERIORADO,
]

export const ESTADO_PRESTAMO = {
  ACTIVO: 'activo',
  ATRASADO: 'atrasado',
  DEVUELTO: 'devuelto',
}

export const ETIQUETA_ESTADO_PRESTAMO = {
  activo: 'Activo',
  atrasado: 'Atrasado',
  devuelto: 'Devuelto',
}

/** Días de préstamo que se proponen por defecto al registrar uno. */
export const DIAS_PRESTAMO_POR_DEFECTO = 14

const BUCKET_DOCUMENTOS = 'documentacion-institucional'

/** Error de dominio: mensaje ya listo para mostrarle al usuario. */
export class BibliotecasError extends Error {
  constructor(message, { cause = null } = {}) {
    super(message)
    this.name = 'BibliotecasError'
    this.cause = cause
  }
}

function traducirError(error, accion) {
  if (!error?.code && /fetch|network/i.test(error?.message ?? '')) {
    return new BibliotecasError(
      'No se pudo conectar con el servidor. Revisá tu conexión e intentá de nuevo.',
      { cause: error },
    )
  }

  // La función no existe: falta correr el script del módulo en Supabase.
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    return new BibliotecasError(
      'La base está desactualizada. Corré database/bibliotecas_cu08_cu16.sql en el SQL Editor.',
      { cause: error },
    )
  }

  if (error?.code === '23505') {
    return new BibliotecasError('Ya tenés un ejemplar con ese código interno.', { cause: error })
  }

  // P0001, 42501 y 22007 los levantan las funciones con un mensaje ya redactado.
  if (['P0001', '42501', '22007'].includes(error?.code) && error?.message) {
    return new BibliotecasError(error.message, { cause: error })
  }

  return new BibliotecasError(`No se pudo ${accion}. ${error?.message ?? ''}`.trim(), {
    cause: error,
  })
}

async function idUsuarioActual() {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new BibliotecasError('Necesitás iniciar sesión.')
  return user.id
}

/** Fecha local en formato YYYY-MM-DD (lo que espera una columna DATE). */
export function fechaISO(fecha = new Date()) {
  const anio = fecha.getFullYear()
  const mes = String(fecha.getMonth() + 1).padStart(2, '0')
  const dia = String(fecha.getDate()).padStart(2, '0')
  return `${anio}-${mes}-${dia}`
}

export function sumarDias(dias, desde = new Date()) {
  const fecha = new Date(desde)
  fecha.setDate(fecha.getDate() + dias)
  return fecha
}

/** "2026-11-12" o un timestamp -> "12/11/2026". */
export function formatearFecha(valor) {
  if (!valor) return '—'
  const [anio, mes, dia] = String(valor).slice(0, 10).split('-')
  return `${dia}/${mes}/${anio}`
}

/** PostgREST devuelve objeto o arreglo según la relación; se normaliza a uno. */
function unoSolo(valor) {
  return Array.isArray(valor) ? (valor[0] ?? null) : (valor ?? null)
}

/**
 * Un préstamo activo con la fecha estimada vencida se muestra como atrasado.
 * No se persiste: así no depende de un proceso programado.
 */
export function estadoEfectivo(prestamo, hoy = fechaISO()) {
  if (prestamo.estado === ESTADO_PRESTAMO.DEVUELTO) return ESTADO_PRESTAMO.DEVUELTO
  if (prestamo.estado === ESTADO_PRESTAMO.ATRASADO) return ESTADO_PRESTAMO.ATRASADO
  return prestamo.fechaDevolucionEstimada < hoy ? ESTADO_PRESTAMO.ATRASADO : ESTADO_PRESTAMO.ACTIVO
}

/**
 * Un ejemplar es la copia física de una EDICIÓN concreta (tabla edicion, ver
 * database/obra_ediciones.sql). La edición cuelga del libro, y el libro de la obra.
 */
const CAMPOS_EDICION =
  'id_edicion, id_obra, titulo, isbn, editorial, anio_edicion, portada_url, libro ( autor_texto, obra ( titulo ) )'

/** Devuelve los datos para mostrar: título y autor de la obra; portada, ISBN y editorial de la edición. */
function normalizarLibro(edicion) {
  const datos = unoSolo(edicion)
  if (!datos) return { id: null, titulo: 'Libro no disponible', autor: null, portadaUrl: null }
  const libro = unoSolo(datos.libro)
  return {
    id: datos.id_obra,
    idEdicion: datos.id_edicion,
    titulo: unoSolo(libro?.obra)?.titulo ?? datos.titulo ?? 'Sin título',
    autor: libro?.autor_texto ?? null,
    portadaUrl: datos.portada_url,
    isbn: datos.isbn,
    editorial: datos.editorial,
    anioEdicion: datos.anio_edicion,
  }
}

// ------------------------------------------------------------------
// CU08 — Ejemplares
// ------------------------------------------------------------------

function normalizarEjemplar(fila) {
  return {
    id: fila.id_ejemplar,
    codigoInterno: fila.codigo_interno,
    ubicacion: fila.ubicacion,
    estado: fila.estado,
    libro: normalizarLibro(fila.edicion),
  }
}

/** Ejemplares de la biblioteca logueada (sin los dados de baja), del más nuevo al más viejo. */
export async function listarEjemplaresPropios() {
  const idBiblioteca = await idUsuarioActual()
  const { data, error } = await supabase
    .from('ejemplar')
    .select(`id_ejemplar, codigo_interno, ubicacion, estado, edicion ( ${CAMPOS_EDICION} )`)
    .eq('id_biblioteca', idBiblioteca)
    .neq('estado', ESTADO_EJEMPLAR.BAJA)
    .order('id_ejemplar', { ascending: false })

  if (error) throw traducirError(error, 'cargar los ejemplares')
  return (data ?? []).map(normalizarEjemplar)
}

/**
 * Busca libros ya catalogados por título. Solo libros: un ejemplar físico no
 * puede colgar de un escrito de la comunidad.
 */
export async function buscarLibrosCatalogados(texto) {
  const termino = texto.trim()
  if (termino.length < 2) return []

  const { data, error } = await supabase
    .from('vista_obra_busqueda')
    .select('id_obra, titulo, autor, portada_url')
    .eq('tipo', 'libro')
    .ilike('titulo', `%${termino}%`)
    .order('titulo')
    .limit(8)

  if (error) throw traducirError(error, 'buscar libros')
  return (data ?? []).map((fila) => ({
    id: fila.id_obra,
    titulo: fila.titulo,
    autor: fila.autor,
    portadaUrl: fila.portada_url,
  }))
}

/** Ediciones de un libro del catálogo, para elegir de cuál es el ejemplar. */
export async function listarEdiciones(idObra) {
  const { data, error } = await supabase
    .from('edicion')
    .select('id_edicion, titulo, isbn, editorial, anio_edicion')
    .eq('id_obra', idObra)
    .order('id_edicion')

  if (error) throw traducirError(error, 'cargar las ediciones')
  return (data ?? []).map((fila) => ({
    id: fila.id_edicion,
    titulo: fila.titulo,
    isbn: fila.isbn,
    editorial: fila.editorial,
    anio: fila.anio_edicion,
  }))
}

/** Texto corto para identificar una edición: "Editorial, 2005 · ISBN 978…". */
export function describirEdicion(edicion) {
  const partes = [[edicion.editorial, edicion.anio ?? edicion.anioEdicion].filter(Boolean).join(', ')]
  if (edicion.isbn) partes.push(`ISBN ${edicion.isbn}`)
  return partes.filter(Boolean).join(' · ') || edicion.titulo || 'Edición sin datos'
}

export async function registrarEjemplar({ idEdicion, codigoInterno, ubicacion, estado = ESTADO_EJEMPLAR.DISPONIBLE }) {
  const idBiblioteca = await idUsuarioActual()
  if (!idEdicion) throw new BibliotecasError('Elegí el libro y su edición.')
  if (!codigoInterno?.trim()) throw new BibliotecasError('El código interno es obligatorio.')
  if (!ESTADOS_ELEGIBLES.includes(estado)) throw new BibliotecasError('Elegí un estado inicial válido.')

  const { error } = await supabase.from('ejemplar').insert({
    id_biblioteca: idBiblioteca,
    id_edicion: idEdicion,
    codigo_interno: codigoInterno.trim(),
    ubicacion: ubicacion?.trim() || null,
    estado,
  })
  if (error) throw traducirError(error, 'registrar el ejemplar')
}

/**
 * Edita ubicación y estado. El paso a/desde "prestado" lo hacen solo
 * préstamo y devolución, para que el estado no contradiga a la tabla prestamo.
 */
export async function actualizarEjemplar(idEjemplar, { ubicacion, estado }) {
  if (!ESTADOS_ELEGIBLES.includes(estado)) {
    throw new BibliotecasError('Un ejemplar pasa a "prestado" solo al registrar un préstamo.')
  }

  const { data, error } = await supabase
    .from('ejemplar')
    .update({ ubicacion: ubicacion?.trim() || null, estado })
    .eq('id_ejemplar', idEjemplar)
    .neq('estado', ESTADO_EJEMPLAR.PRESTADO)
    .select('id_ejemplar')

  if (error) throw traducirError(error, 'actualizar el ejemplar')
  if (!data?.length) {
    throw new BibliotecasError('No se puede editar un ejemplar prestado. Registrá antes la devolución.')
  }
}

/**
 * CU08 1.b — Baja lógica: el ejemplar deja de aparecer en el inventario y en
 * el catálogo público, pero sigue en el historial de préstamos.
 */
export async function darDeBajaEjemplar(idEjemplar) {
  const { data, error } = await supabase
    .from('ejemplar')
    .update({ estado: ESTADO_EJEMPLAR.BAJA })
    .eq('id_ejemplar', idEjemplar)
    .neq('estado', ESTADO_EJEMPLAR.PRESTADO)
    .select('id_ejemplar')

  if (error) throw traducirError(error, 'dar de baja el ejemplar')
  if (!data?.length) {
    throw new BibliotecasError('No es posible eliminar un ejemplar que está prestado.')
  }
}

// ------------------------------------------------------------------
// CU09 — Préstamos (vista de la biblioteca)
// ------------------------------------------------------------------

function normalizarPrestamo(fila) {
  const ejemplar = unoSolo(fila.ejemplar)
  const lector = unoSolo(fila.lector_escritor)
  const biblioteca = unoSolo(ejemplar?.biblioteca)
  return {
    id: fila.id_prestamo,
    fechaPrestamo: fila.fecha_prestamo,
    fechaDevolucionEstimada: fila.fecha_devolucion_estimada,
    fechaDevolucionReal: fila.fecha_devolucion_real,
    estado: fila.estado,
    lector: lector ? { id: lector.id_usuario, apodo: lector.apodo } : null,
    ejemplar: ejemplar
      ? {
          id: ejemplar.id_ejemplar,
          codigoInterno: ejemplar.codigo_interno,
          ubicacion: ejemplar.ubicacion,
          libro: normalizarLibro(ejemplar.edicion),
          biblioteca: biblioteca
            ? { nombre: biblioteca.nombre, direccion: biblioteca.direccion }
            : null,
        }
      : null,
  }
}

const CAMPOS_PRESTAMO =
  'id_prestamo, fecha_prestamo, fecha_devolucion_estimada, fecha_devolucion_real, estado, ' +
  'lector_escritor ( id_usuario, apodo ), ' +
  `ejemplar!inner ( id_ejemplar, id_biblioteca, codigo_interno, ubicacion, biblioteca ( nombre, direccion ), edicion ( ${CAMPOS_EDICION} ) )`

/** Préstamos de los ejemplares de la biblioteca logueada. */
export async function listarPrestamosBiblioteca({ soloAbiertos = false } = {}) {
  const idBiblioteca = await idUsuarioActual()
  let consulta = supabase
    .from('prestamo')
    .select(CAMPOS_PRESTAMO)
    .eq('ejemplar.id_biblioteca', idBiblioteca)
    .order('fecha_prestamo', { ascending: false })

  if (soloAbiertos) consulta = consulta.neq('estado', ESTADO_PRESTAMO.DEVUELTO)

  const { data, error } = await consulta
  if (error) throw traducirError(error, 'cargar los préstamos')
  return (data ?? []).map(normalizarPrestamo)
}

/** Lectores por apodo, para elegir a quién se le presta. */
export async function buscarLectores(texto) {
  const termino = texto.trim()
  if (termino.length < 2) return []

  const { data, error } = await supabase
    .from('lector_escritor')
    .select('id_usuario, apodo')
    .ilike('apodo', `%${termino}%`)
    .order('apodo')
    .limit(8)

  if (error) throw traducirError(error, 'buscar lectores')
  return (data ?? []).map((fila) => ({ id: fila.id_usuario, apodo: fila.apodo }))
}

export async function registrarPrestamo({ idEjemplar, idLector, fechaDevolucionEstimada }) {
  if (!idEjemplar) throw new BibliotecasError('Elegí un ejemplar disponible.')
  if (!idLector) throw new BibliotecasError('Elegí el lector.')
  if (!fechaDevolucionEstimada) throw new BibliotecasError('Indicá la fecha de devolución.')

  const { data, error } = await supabase.rpc('fn_registrar_prestamo', {
    p_id_ejemplar: idEjemplar,
    p_id_lector: idLector,
    p_fecha_devolucion_estimada: fechaDevolucionEstimada,
  })
  if (error) throw traducirError(error, 'registrar el préstamo')
  return data
}

/**
 * Devuelve `{ diasMora, sancionHasta }`: si hubo atraso, la función SQL ya
 * registró la sanción del lector (CU09 1.a.3.a).
 */
export async function registrarDevolucion(idPrestamo) {
  const { data, error } = await supabase.rpc('fn_registrar_devolucion', { p_id_prestamo: idPrestamo })
  if (error) throw traducirError(error, 'registrar la devolución')
  return { diasMora: data?.dias_mora ?? 0, sancionHasta: data?.sancion_hasta ?? null }
}

/** Texto para informar el resultado de una devolución. */
export function describirDevolucion(titulo, { diasMora, sancionHasta }) {
  if (!diasMora) return `Devolución registrada: "${titulo}" vuelve a estar disponible.`
  return (
    `Devolución registrada con ${diasMora} ${diasMora === 1 ? 'día' : 'días'} de atraso. ` +
    `Se aplicó una sanción al lector hasta el ${formatearFecha(sancionHasta)}.`
  )
}

// ------------------------------------------------------------------
// CU10 — Mis préstamos (vista del lector)
// ------------------------------------------------------------------

export async function listarMisPrestamos() {
  const idLector = await idUsuarioActual()
  const { data, error } = await supabase
    .from('prestamo')
    .select(CAMPOS_PRESTAMO)
    .eq('id_lector', idLector)
    .order('fecha_prestamo', { ascending: false })

  if (error) throw traducirError(error, 'cargar tus préstamos')
  return (data ?? []).map(normalizarPrestamo)
}

/** Sanción vigente del lector logueado (la que termina más tarde), o null. */
export async function obtenerMiSancionVigente() {
  const idLector = await idUsuarioActual()
  const { data, error } = await supabase
    .from('sancion')
    .select('fecha_fin, dias_mora')
    .eq('id_lector', idLector)
    .gte('fecha_fin', fechaISO())
    .order('fecha_fin', { ascending: false })
    .limit(1)

  if (error) throw traducirError(error, 'consultar tus sanciones')
  const fila = data?.[0]
  return fila ? { hasta: fila.fecha_fin, diasMora: fila.dias_mora } : null
}

// ------------------------------------------------------------------
// CU11 — Métricas
// ------------------------------------------------------------------

/**
 * Métricas de la biblioteca calculadas en el momento a partir de sus
 * ejemplares y préstamos. `desde` acota los préstamos del período (YYYY-MM-DD).
 */
export async function calcularMetricasBiblioteca({ desde }) {
  const [ejemplares, prestamos] = await Promise.all([
    listarEjemplaresPropios(),
    listarPrestamosBiblioteca(),
  ])

  const hoy = fechaISO()
  const delPeriodo = prestamos.filter((p) => !desde || p.fechaPrestamo.slice(0, 10) >= desde)

  const ejemplaresPorEstado = { disponible: 0, prestado: 0, en_reparacion: 0, deteriorado: 0 }
  for (const ejemplar of ejemplares) {
    ejemplaresPorEstado[ejemplar.estado] = (ejemplaresPorEstado[ejemplar.estado] ?? 0) + 1
  }

  const abiertos = prestamos.filter((p) => estadoEfectivo(p, hoy) !== ESTADO_PRESTAMO.DEVUELTO)
  const atrasados = abiertos.filter((p) => estadoEfectivo(p, hoy) === ESTADO_PRESTAMO.ATRASADO)

  const devueltosPeriodo = delPeriodo.filter((p) => p.estado === ESTADO_PRESTAMO.DEVUELTO)
  const devueltosATiempo = devueltosPeriodo.filter(
    (p) => p.fechaDevolucionReal && p.fechaDevolucionReal <= p.fechaDevolucionEstimada,
  )

  const conteoPorLibro = new Map()
  for (const prestamo of delPeriodo) {
    const libro = prestamo.ejemplar?.libro
    if (!libro?.id) continue
    const entrada = conteoPorLibro.get(libro.id) ?? { ...libro, cantidad: 0 }
    entrada.cantidad += 1
    conteoPorLibro.set(libro.id, entrada)
  }
  const librosMasPrestados = [...conteoPorLibro.values()]
    .sort((a, b) => b.cantidad - a.cantidad || a.titulo.localeCompare(b.titulo))
    .slice(0, 5)

  const lectoresDistintos = new Set(delPeriodo.map((p) => p.lector?.id).filter(Boolean)).size

  return {
    sinDatos: ejemplares.length === 0 && prestamos.length === 0,
    totalEjemplares: ejemplares.length,
    ejemplaresPorEstado,
    prestamosPeriodo: delPeriodo.length,
    prestamosAbiertos: abiertos.length,
    prestamosAtrasados: atrasados.length,
    devueltosPeriodo: devueltosPeriodo.length,
    porcentajeATiempo: devueltosPeriodo.length
      ? Math.round((devueltosATiempo.length / devueltosPeriodo.length) * 100)
      : null,
    lectoresDistintos,
    librosMasPrestados,
  }
}

/**
 * Valores ya calculados en metrica_institucion (los carga el servidor por
 * período). Para la editorial es la única fuente; para la biblioteca complementa.
 */
export async function listarMetricasGuardadas() {
  const idUsuario = await idUsuarioActual()
  const { data, error } = await supabase
    .from('metrica_institucion')
    .select('id_metrica_institucion, periodo, valor, fecha_calculo, metrica ( nombre, descripcion, unidad )')
    .eq('id_usuario', idUsuario)
    .order('periodo', { ascending: false })
    .limit(50)

  if (error) throw traducirError(error, 'cargar las métricas')
  return (data ?? []).map((fila) => {
    const metrica = unoSolo(fila.metrica)
    return {
      id: fila.id_metrica_institucion,
      periodo: fila.periodo,
      valor: fila.valor,
      fechaCalculo: fila.fecha_calculo,
      nombre: metrica?.nombre,
      descripcion: metrica?.descripcion,
      unidad: metrica?.unidad,
    }
  })
}

/** Obras que recomienda la editorial logueada, con su calificación promedio. */
export async function listarRecomendadasEditorial() {
  const idEditorial = await idUsuarioActual()
  const { data, error } = await supabase
    .from('editorial_obra_recomendada')
    .select('id_obra, obra ( titulo, promedio_calificacion )')
    .eq('id_editorial', idEditorial)
    .order('orden')

  if (error) throw traducirError(error, 'cargar las obras recomendadas')
  return (data ?? []).map((fila) => {
    const obra = unoSolo(fila.obra)
    return {
      id: fila.id_obra,
      titulo: obra?.titulo ?? 'Obra no visible',
      promedio: obra?.promedio_calificacion != null ? Number(obra.promedio_calificacion) : null,
    }
  })
}

// ------------------------------------------------------------------
// CU16 — Solicitudes de rol (administrador)
// ------------------------------------------------------------------

export async function listarSolicitudesRol(estado = null) {
  const { data, error } = await supabase.rpc('fn_listar_solicitudes_rol', { p_estado: estado })
  if (error) throw traducirError(error, 'cargar las solicitudes')
  return (data ?? []).map((fila) => ({
    id: fila.id_solicitud,
    idUsuario: fila.id_usuario,
    tipoRol: fila.tipo_rol,
    estado: fila.estado,
    fechaSolicitud: fila.fecha_solicitud,
    fechaResolucion: fila.fecha_resolucion,
    email: fila.email,
    telefono: fila.telefono,
    nombre: fila.nombre,
    razonSocial: fila.razon_social,
    cuit: fila.cuit,
    direccion: fila.direccion,
    sitioWeb: fila.sitio_web,
    documentos: fila.documentos ?? [],
  }))
}

export async function resolverSolicitudRol(idSolicitud, aprobar) {
  const { error } = await supabase.rpc('fn_resolver_solicitud_rol', {
    p_id_solicitud: idSolicitud,
    p_aprobar: aprobar,
  })
  if (error) throw traducirError(error, 'resolver la solicitud')
}

/** Enlace temporal (5 minutos) para abrir un PDF privado de la solicitud. */
export async function obtenerEnlaceDocumento(ruta) {
  const { data, error } = await supabase.storage.from(BUCKET_DOCUMENTOS).createSignedUrl(ruta, 300)
  if (error) throw traducirError(error, 'abrir el documento')
  return data.signedUrl
}
