/**
 * CU03 — Buscar Obras.
 *
 * Un único buscador sobre dos fuentes: las obras de LEER+ (tabla `obra` con sus
 * subtipos `escrito` / `libro`) y, en la misma lista de resultados, los libros
 * de Google Books que todavía no están catalogados.
 *
 * Que `libro` sea un cache local es un detalle de implementación del schema y
 * no tiene por qué asomar en la interfaz: para quien busca, es un catálogo solo.
 * Los resultados que aún no están en la plataforma se marcan como tales y se
 * pueden incorporar desde ahí mismo.
 *
 * Los filtros viven en la query string, no en useState: así el botón "atrás"
 * deshace una búsqueda, el enlace se puede compartir y volver desde la ficha
 * (CU04) recupera la búsqueda anterior.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BookPlus,
  Check,
  Loader2,
  SearchX,
} from 'lucide-react'

import {
  DIRECCION,
  DIRECCION_POR_DEFECTO,
  ORDEN,
  RESULTADOS_POR_PAGINA,
  TIPO_OBRA,
  buscarCatalogadosPorGoogleIds,
  buscarObras,
  catalogarLibro,
  resolverAnioPublicacion,
} from './catalogoApi'
import AgregarALista from './AgregarALista'
import { GENEROS_FILTRO, resolverFiltroGenero } from './generos'
import { Estrellas, EtiquetaTipo, PortadaObra } from './piezasObra'
import { useDebounce } from './useDebounce'
import { buscarVolumenes, esMismaObra } from '../../services/googleBooksApi'
import { useAuth } from '../usuarios/useAuth'

const TIPOS = [
  { valor: TIPO_OBRA.TODOS, etiqueta: 'Todas' },
  { valor: TIPO_OBRA.ESCRITO, etiqueta: 'Escritos' },
  { valor: TIPO_OBRA.LIBRO, etiqueta: 'Libros' },
]

// Las etiquetas nombran el criterio, no el sentido: con el botón de dirección
// "Más recientes" seria mentira al invertirlo.
const ORDENES = [
  { valor: ORDEN.TITULO, etiqueta: 'Título' },
  { valor: ORDEN.ANIO, etiqueta: 'Año de publicación' },
  { valor: ORDEN.CALIFICACION, etiqueta: 'Calificación' },
]

/** Cómo se lee cada criterio en cada sentido, para el botón que las invierte. */
const SENTIDOS = {
  [ORDEN.TITULO]: { asc: 'de la A a la Z', desc: 'de la Z a la A' },
  [ORDEN.ANIO]: { asc: 'de la más antigua', desc: 'de la más reciente' },
  [ORDEN.CALIFICACION]: { asc: 'de la peor calificada', desc: 'de la mejor calificada' },
}

// Libros de Google que se muestran por tanda. Al llegar al final de la lista
// se suma otra tanda; si no alcanzan los ya traídos, se pide la página
// siguiente a Google (de a 40, el tope de la API).
const SUGERENCIAS_POR_TANDA = 12
const VOLUMENES_POR_PEDIDO = 40

/**
 * Una página de Google Books, ya lista para el catálogo: sin los libros que ya
 * están en `libro` (por id exacto) ni los que no tienen portada.
 * `siguiente` es el startIndex de la página que sigue, o null si no hay más.
 */
async function pedirTandaDeGoogle(consulta, desde, signal) {
  // Sin intitle:/inauthor:: la búsqueda general de Google ya mira título y
  // autor, y admite mezclarlos ("rayuela cortázar").
  const { total, resultados } = await buscarVolumenes(consulta, {
    maxResultados: VOLUMENES_POR_PEDIDO,
    desde,
    signal,
  })
  const yaCatalogados = await buscarCatalogadosPorGoogleIds(
    resultados.map((v) => v.googleBooksId),
    { signal },
  )
  const siguiente = resultados.length > 0 && desde + VOLUMENES_POR_PEDIDO < total ? desde + VOLUMENES_POR_PEDIDO : null
  return {
    // La portada del resultado ya puede venir prestada de otra edición del
    // grupo (ver fusionarEdiciones).
    volumenes: resultados.filter((v) => v.portadaUrl && !yaCatalogados.has(v.googleBooksId)),
    siguiente,
  }
}

const CLASES_FOCO =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--color-brand-cream) focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

const CLASES_CAMPO =
  `w-full rounded-md border border-slate-700 bg-slate-900/80 px-3 py-2 text-sm text-slate-100 ` +
  `placeholder:text-slate-500 transition-colors hover:border-slate-600 ${CLASES_FOCO}`

/** Ventana de páginas alrededor de la actual, con cortes marcados como null. */
function paginasVisibles(actual, totalPaginas) {
  if (totalPaginas <= 7) {
    return Array.from({ length: totalPaginas }, (_, i) => i + 1)
  }

  const paginas = new Set([1, totalPaginas, actual, actual - 1, actual + 1])
  const ordenadas = [...paginas].filter((p) => p >= 1 && p <= totalPaginas).sort((a, b) => a - b)

  return ordenadas.flatMap((pagina, indice) => {
    const anterior = ordenadas[indice - 1]
    return anterior && pagina - anterior > 1 ? [null, pagina] : [pagina]
  })
}

export default function CatalogoBuscador() {
  const [params, setParams] = useSearchParams()

  // Fuente de verdad de los filtros: la URL.
  // Un solo término para título o autor. Los enlaces viejos con ?titulo= o
  // ?autor= (por ejemplo, las etiquetas de la ficha) se leen igual.
  const texto =
    params.get('q') ?? [params.get('titulo'), params.get('autor')].filter(Boolean).join(' ')
  const genero = params.get('genero') ?? ''
  const tipo = params.get('tipo') ?? TIPO_OBRA.TODOS
  const orden = params.get('orden') ?? ORDEN.TITULO
  // Cada criterio arranca con el sentido que se espera al elegirlo; el botón lo invierte.
  const direccion = params.get('dir') ?? DIRECCION_POR_DEFECTO[orden] ?? DIRECCION.ASC
  const pagina = Math.max(1, Number(params.get('pagina') ?? 1) || 1)

  // Los campos de texto se escriben localmente y bajan a la URL con retraso,
  // para no disparar una consulta por cada tecla.
  const [textoTipeado, setTextoTipeado] = useState(texto)
  const textoRetrasado = useDebounce(textoTipeado)

  const [resultado, setResultado] = useState({ obras: [], total: 0 })
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState(null)
  const [intento, setIntento] = useState(0)

  // Sugerencias de Google Books (libros aún no catalogados).
  const [sugerencias, setSugerencias] = useState([])
  const [cargandoSugerencias, setCargandoSugerencias] = useState(false)
  const [errorSugerencias, setErrorSugerencias] = useState(null)
  const [limiteSugerencias, setLimiteSugerencias] = useState(SUGERENCIAS_POR_TANDA)
  // startIndex de la próxima página de Google, o null si no hay más.
  const [siguienteDesde, setSiguienteDesde] = useState(null)
  const [cargandoMas, setCargandoMas] = useState(false)
  // Pedido de "más resultados" en curso: se cancela si cambia la búsqueda.
  const pedidoMas = useRef(null)
  const [reciencatalogados, setRecienCatalogados] = useState(new Map())
  const [enProceso, setEnProceso] = useState(null)
  const [errorAlta, setErrorAlta] = useState(null)

  // Sesión y rol desde CU01. El lector guarda resultados en sus listas (CU06b);
  // el alta al catálogo es una acción interna que solo ven los demás roles.
  const { perfil, estaAutenticado, estaActivo } = useAuth()
  const esLector = estaActivo && perfil?.tipo_usuario === 'lector_escritor'
  const puedeCatalogar = estaAutenticado && Boolean(perfil) && perfil.tipo_usuario !== 'lector_escritor'

  const marcarCatalogado = useCallback((googleBooksId, idObra) => {
    setRecienCatalogados((previos) => new Map(previos).set(googleBooksId, idObra))
  }, [])

  const actualizarFiltro = useCallback(
    (cambios) => {
      setParams(
        (anteriores) => {
          const siguientes = new URLSearchParams(anteriores)
          for (const [clave, valor] of Object.entries(cambios)) {
            if (valor) siguientes.set(clave, String(valor))
            else siguientes.delete(clave)
          }
          // Cualquier cambio de filtro invalida la página actual.
          if (!('pagina' in cambios)) siguientes.delete('pagina')
          return siguientes
        },
        { replace: true },
      )
    },
    [setParams],
  )

  // Texto tipeado -> URL.
  // Al escribir se pasa a ?q= y se descartan los parámetros viejos.
  useEffect(() => {
    if (textoRetrasado !== texto) actualizarFiltro({ q: textoRetrasado, titulo: null, autor: null })
  }, [textoRetrasado, texto, actualizarFiltro])

  // URL -> texto tipeado, para que "atrás" y "limpiar filtros" se reflejen en los inputs.
  useEffect(() => setTextoTipeado((actual) => (actual === texto ? actual : texto)), [texto])

  // ---------- Búsqueda en el catálogo de LEER+ ----------
  useEffect(() => {
    const controlador = new AbortController()
    setCargando(true)
    setError(null)

    buscarObras({ texto, genero, tipo, orden, direccion, pagina, signal: controlador.signal })
      .then((datos) => {
        setResultado(datos)
        setCargando(false)
      })
      .catch((fallo) => {
        if (fallo.name === 'AbortError') return
        setError(fallo)
        setResultado({ obras: [], total: 0 })
        setCargando(false)
      })

    return () => controlador.abort()
  }, [texto, genero, tipo, orden, direccion, pagina, intento])

  // El género viaja a Google como subject:"…" (BISAC, en inglés). Así el filtro
  // sirve también para explorar: sin texto, muestra libros de ese género que
  // todavía no están en el catálogo. Un género fuera de la lista no tiene
  // subject y, como los escritos de la comunidad, se queda solo con lo local.
  const filtroGenero = resolverFiltroGenero(genero)
  const consultaGoogle =
    tipo === TIPO_OBRA.ESCRITO || (genero && !filtroGenero?.subject)
      ? ''
      : [texto.trim(), filtroGenero ? `subject:"${filtroGenero.subject}"` : ''].filter(Boolean).join(' ')
  const consultarGoogle = Boolean(consultaGoogle)

  // ---------- Sugerencias de Google Books ----------
  // Sin `pagina` en las dependencias: se consulta una vez por término y se
  // muestra al final de la última página de resultados locales.
  useEffect(() => {
    pedidoMas.current?.abort()
    setCargandoMas(false)
    setLimiteSugerencias(SUGERENCIAS_POR_TANDA)
    setSiguienteDesde(null)

    if (!consultarGoogle) {
      setSugerencias([])
      setErrorSugerencias(null)
      return
    }

    const controlador = new AbortController()
    setCargandoSugerencias(true)
    setErrorSugerencias(null)

    pedirTandaDeGoogle(consultaGoogle, 0, controlador.signal)
      .then(({ volumenes, siguiente }) => {
        if (controlador.signal.aborted) return
        setSugerencias(volumenes)
        setSiguienteDesde(siguiente)
        setCargandoSugerencias(false)
      })
      .catch((fallo) => {
        if (fallo.name === 'AbortError') return
        setErrorSugerencias(fallo)
        setSugerencias([])
        setCargandoSugerencias(false)
      })

    return () => controlador.abort()
  }, [consultarGoogle, consultaGoogle])

  // Cancela un "más resultados" pendiente al salir de la página.
  useEffect(() => () => pedidoMas.current?.abort(), [])

  const { obras, total } = resultado
  const totalPaginas = Math.max(1, Math.ceil(total / RESULTADOS_POR_PAGINA))
  const esUltimaPagina = pagina >= totalPaginas
  const hayFiltros = Boolean(texto || genero || tipo !== TIPO_OBRA.TODOS)

  // Descarta las ediciones que ya aparecen como obra local. El cruce por id de
  // Google no alcanza: una edición distinta del mismo libro trae otro id, así
  // que se compara título y autor.
  const sugerenciasFiltradas = useMemo(
    () =>
      sugerencias
        .filter(
          (volumen) =>
            !obras.some((obra) =>
              esMismaObra({ titulo: obra.titulo, autor: obra.autor }, {
                titulo: volumen.titulo,
                autor: volumen.autorTexto,
              }),
            ),
        ),
    [sugerencias, obras],
  )

  // Se listan al final de la última página, pero cuentan en el total desde la
  // primera: si no, el recuento cambiaría al pasar de página.
  const sugerenciasVisibles = esUltimaPagina ? sugerenciasFiltradas.slice(0, limiteSugerencias) : []
  const totalEncontrado = total + Math.min(sugerenciasFiltradas.length, limiteSugerencias)
  const hayMasSugerencias = sugerenciasFiltradas.length > limiteSugerencias || siguienteDesde !== null

  // Suma una tanda: primero con lo ya traído; si no alcanza, pide la página
  // siguiente a Google. Los repetidos (otra edición del mismo libro que vino
  // en otra página) se descartan.
  const mostrarMasSugerencias = useCallback(() => {
    if (cargandoSugerencias || cargandoMas) return
    const objetivo = limiteSugerencias + SUGERENCIAS_POR_TANDA
    if (sugerenciasFiltradas.length >= objetivo || siguienteDesde === null) {
      setLimiteSugerencias(objetivo)
      return
    }

    const controlador = new AbortController()
    pedidoMas.current = controlador
    setCargandoMas(true)
    pedirTandaDeGoogle(consultaGoogle, siguienteDesde, controlador.signal)
      .then(({ volumenes, siguiente }) => {
        if (controlador.signal.aborted) return
        setSugerencias((previas) => [
          ...previas,
          ...volumenes.filter(
            (nuevo) =>
              !previas.some(
                (previo) =>
                  previo.googleBooksId === nuevo.googleBooksId ||
                  esMismaObra(
                    { titulo: previo.titulo, autor: previo.autorTexto },
                    { titulo: nuevo.titulo, autor: nuevo.autorTexto },
                  ),
              ),
          ),
        ])
        setSiguienteDesde(siguiente)
        setLimiteSugerencias(objetivo)
        setCargandoMas(false)
      })
      .catch((fallo) => {
        if (fallo.name === 'AbortError') return
        setErrorSugerencias(fallo)
        setSiguienteDesde(null)
        setCargandoMas(false)
      })
  }, [
    cargandoSugerencias,
    cargandoMas,
    limiteSugerencias,
    sugerenciasFiltradas.length,
    siguienteDesde,
    consultaGoogle,
  ])

  // Scroll infinito: cuando el final de la lista entra en pantalla, se suma
  // otra tanda. El botón queda igual, para teclado y lectores de pantalla.
  const finDeLista = useRef(null)
  const puedeMostrarMas = esUltimaPagina && hayMasSugerencias && !cargando
  useEffect(() => {
    const marcador = finDeLista.current
    if (!puedeMostrarMas || !marcador || typeof IntersectionObserver === 'undefined') return
    const observador = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((entrada) => entrada.isIntersecting)) mostrarMasSugerencias()
      },
      { rootMargin: '400px 0px' },
    )
    observador.observe(marcador)
    return () => observador.disconnect()
  }, [puedeMostrarMas, mostrarMasSugerencias])

  // Google solo conoce ediciones: el año que trae suele ser el de una
  // reedición. Se muestra mientras tanto y se refina en segundo plano con el
  // año de primera publicación, el mismo que se guarda al catalogar.
  const [aniosOriginales, setAniosOriginales] = useState(new Map())
  const idsVisibles = sugerenciasVisibles.map((volumen) => volumen.googleBooksId).join('|')
  useEffect(() => {
    if (!idsVisibles) return
    const controlador = new AbortController()
    for (const volumen of sugerenciasVisibles) {
      resolverAnioPublicacion(volumen, { signal: controlador.signal })
        .then((anio) => {
          if (controlador.signal.aborted || !anio) return
          setAniosOriginales((previos) =>
            previos.get(volumen.googleBooksId) === anio
              ? previos
              : new Map(previos).set(volumen.googleBooksId, anio),
          )
        })
        .catch(() => {})
    }
    return () => controlador.abort()
    // Depende de qué volúmenes se ven, no de la identidad del array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsVisibles])

  const agregarAlCatalogo = useCallback(async (volumen) => {
    setEnProceso(volumen.googleBooksId)
    setErrorAlta(null)
    try {
      const idObra = await catalogarLibro(volumen)
      marcarCatalogado(volumen.googleBooksId, idObra)
    } catch (fallo) {
      setErrorAlta({ id: volumen.googleBooksId, mensaje: fallo.message })
    } finally {
      setEnProceso(null)
    }
  }, [marcarCatalogado])

  const limpiarFiltros = () => {
    setTextoTipeado('')
    setParams(new URLSearchParams(), { replace: true })
  }

  const sinNingunResultado =
    !cargando && obras.length === 0 && sugerenciasVisibles.length === 0 && !cargandoSugerencias

  return (
    <div className="space-y-8">
      <header className="border-b border-(--color-brand-secondary)/25 pb-5">
        <h2 className="font-serif text-3xl text-(--color-brand-cream)">Catálogo</h2>
        <p className="mt-1.5 max-w-2xl text-sm text-slate-400">
          Escritos publicados por la comunidad y libros de todo el mundo
        </p>
      </header>

      {/* ---------- FILTROS (CU03) ---------- */}
      <search>
        <form
          role="search"
          aria-label="Buscar obras en el catálogo"
          onSubmit={(evento) => evento.preventDefault()}
          className="grid gap-5 rounded-lg border border-slate-800 bg-slate-900/40 p-5 md:grid-cols-2 lg:grid-cols-4"
        >
          <div className="md:col-span-2">
            <label htmlFor="filtro-texto" className="mb-1.5 block text-sm font-medium text-slate-300">
              Título o autor
            </label>
            <input
              id="filtro-texto"
              type="search"
              value={textoTipeado}
              onChange={(evento) => setTextoTipeado(evento.target.value)}
              placeholder="Ej.: Rayuela, Cortázar o «rayuela cortázar»"
              className={CLASES_CAMPO}
            />
          </div>

          <div>
            <label htmlFor="filtro-genero" className="mb-1.5 block text-sm font-medium text-slate-300">
              Género
            </label>
            <select
              id="filtro-genero"
              value={filtroGenero?.etiqueta ?? ''}
              onChange={(evento) => actualizarFiltro({ genero: evento.target.value })}
              className={CLASES_CAMPO}
            >
              <option value="">Todos los géneros</option>
              {GENEROS_FILTRO.map(({ etiqueta }) => (
                <option key={etiqueta} value={etiqueta}>
                  {etiqueta}
                </option>
              ))}
              {/* Un género guardado que no está en la lista (llega desde la
                  ficha) se agrega para que el selector no quede en blanco. */}
              {filtroGenero && !filtroGenero.subject && (
                <option value={filtroGenero.etiqueta}>{filtroGenero.etiqueta}</option>
              )}
            </select>
          </div>

          <div>
            <label htmlFor="filtro-orden" className="mb-1.5 block text-sm font-medium text-slate-300">
              Ordenar por
            </label>
            <div className="flex gap-2">
              <select
                id="filtro-orden"
                value={orden}
                onChange={(evento) =>
                  // Al cambiar de criterio se vuelve a su sentido natural: la
                  // dirección elegida para "Título" no significa lo mismo en "Año".
                  actualizarFiltro({ orden: evento.target.value, dir: null })
                }
                className={CLASES_CAMPO}
              >
                {ORDENES.map(({ valor, etiqueta }) => (
                  <option key={valor} value={valor}>
                    {etiqueta}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() =>
                  actualizarFiltro({
                    dir: direccion === DIRECCION.ASC ? DIRECCION.DESC : DIRECCION.ASC,
                  })
                }
                // El ícono es decorativo: lo que se anuncia es el sentido actual
                // y el título describe la acción del botón.
                aria-label={`Orden ${SENTIDOS[orden][direccion]}. Invertir.`}
                title={`Ordenado ${SENTIDOS[orden][direccion]}`}
                className={`shrink-0 rounded-md border border-slate-700 px-3 text-slate-300 transition-colors hover:border-(--color-brand-secondary) hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
              >
                {direccion === DIRECCION.ASC ? (
                  <ArrowUpNarrowWide aria-hidden="true" className="size-4" />
                ) : (
                  <ArrowDownWideNarrow aria-hidden="true" className="size-4" />
                )}
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">{SENTIDOS[orden][direccion]}</p>
          </div>

          {/* Radios reales: el navegador ya da navegación con flechas y anuncio de grupo. */}
          <fieldset className="lg:col-span-3">
            <legend className="mb-1.5 text-sm font-medium text-slate-300">Tipo de obra</legend>
            <div className="flex flex-wrap gap-2">
              {TIPOS.map(({ valor, etiqueta }) => {
                const activo = tipo === valor
                return (
                  <label
                    key={valor}
                    className={`cursor-pointer rounded-full border px-4 py-1.5 text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-(--color-brand-cream) has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-slate-950 ${
                      activo
                        ? 'border-(--color-brand-primary) bg-(--color-brand-primary) font-semibold text-white'
                        : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="tipo-obra"
                      value={valor}
                      checked={activo}
                      onChange={() => actualizarFiltro({ tipo: valor })}
                      className="sr-only"
                    />
                    {etiqueta}
                  </label>
                )
              })}
            </div>
          </fieldset>

          <div className="flex items-end">
            <button
              type="button"
              onClick={limpiarFiltros}
              disabled={!hayFiltros}
              className={`rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 transition-colors hover:border-(--color-brand-secondary) hover:text-(--color-brand-cream) disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-700 disabled:hover:text-slate-300 ${CLASES_FOCO}`}
            >
              Limpiar filtros
            </button>
          </div>
        </form>
      </search>

      {/* ---------- ESTADO DE LA BÚSQUEDA ---------- */}
      <section aria-labelledby="titulo-resultados" aria-busy={cargando || cargandoSugerencias}>
        <h3 id="titulo-resultados" className="sr-only">
          Resultados de la búsqueda
        </h3>

        <div className="flex items-center justify-between gap-4 pb-3">
          {/* Región viva: los lectores de pantalla anuncian el recuento al cambiar filtros. */}
          <p role="status" aria-live="polite" className="text-sm text-slate-400">
            {cargando
              ? 'Buscando obras…'
              : error
                ? 'La búsqueda no se pudo completar.'
                : totalEncontrado === 0
                  ? 'Sin resultados.'
                  : [
                      `${totalEncontrado} ${
                        totalEncontrado === 1 ? 'obra encontrada' : 'obras encontradas'
                      }`,
                      totalPaginas > 1 && `página ${pagina} de ${totalPaginas}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
          </p>
          {(cargando || cargandoSugerencias) && (
            <Loader2
              aria-hidden="true"
              className="size-4 shrink-0 animate-spin text-(--color-brand-secondary)"
            />
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-900/60 bg-red-950/30 p-6 text-center"
          >
            <AlertCircle aria-hidden="true" className="mx-auto size-6 text-red-400" />
            <p className="mt-3 font-medium text-red-200">{error.message}</p>
            <p className="mt-1 text-sm text-red-300/70">
              Puede ser un problema de conexión o que el servidor no esté respondiendo.
            </p>
            <button
              type="button"
              onClick={() => setIntento((n) => n + 1)}
              className={`mt-4 rounded-full bg-(--color-brand-primary) px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 ${CLASES_FOCO}`}
            >
              Reintentar
            </button>
          </div>
        )}

        {!error && sinNingunResultado && (
          <div className="rounded-lg border border-dashed border-slate-700 p-10 text-center">
            <SearchX aria-hidden="true" className="mx-auto size-7 text-slate-600" />
            <p className="mt-3 font-medium text-slate-200">
              {hayFiltros
                ? 'Ninguna obra coincide con esos filtros'
                : 'Todavía no hay obras en el catálogo'}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {hayFiltros
                ? 'Probá con menos filtros o revisá la ortografía del título.'
                : 'Buscá por título o autor para encontrar obras.'}
            </p>
            {hayFiltros && (
              <button
                type="button"
                onClick={limpiarFiltros}
                className={`mt-4 rounded-full border border-(--color-brand-secondary) px-5 py-2 text-sm font-medium text-(--color-brand-cream) transition-colors hover:bg-(--color-brand-secondary)/20 ${CLASES_FOCO}`}
              >
                Limpiar filtros
              </button>
            )}
          </div>
        )}

        {/* ---------- RESULTADOS: catalogadas y sin catalogar, en una sola lista ---------- */}
        {(obras.length > 0 || sugerenciasVisibles.length > 0) && (
          <ul
            className={`divide-y divide-slate-800 border-y border-slate-800 transition-opacity ${
              cargando ? 'opacity-50' : 'opacity-100'
            }`}
          >
            {obras.map((obra) => (
              <li
                key={`obra-${obra.id}`}
                className="flex border-l-2 border-transparent transition-colors hover:border-(--color-brand-primary) hover:bg-slate-900/60"
              >
                <Link
                  to={`/obra/${obra.id}`}
                  className={`group flex min-w-0 flex-1 gap-4 py-4 pl-4 pr-2 ${CLASES_FOCO}`}
                >
                  <PortadaObra obra={obra} />

                  <div className="min-w-0 flex-1">
                    <EtiquetaTipo tipo={obra.tipo} />
                    <h4 className="mt-1 truncate font-serif text-lg text-(--color-brand-cream) group-hover:underline">
                      {obra.titulo}
                    </h4>
                    <p className="mt-0.5 text-sm text-slate-400">
                      {obra.autor ?? (
                        <span className="italic text-slate-500">Autoría no disponible</span>
                      )}
                      {/* El año que se muestra es el de la obra, no el del alta
                          en la plataforma. Los escritos no lo llevan: para ellos
                          ambas fechas son la misma. */}
                      {obra.fechaPublicacionOriginal && (
                        <span className="text-slate-500">
                          {' '}
                          · {obra.fechaPublicacionOriginal.slice(0, 4)}
                        </span>
                      )}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                      {obra.genero && (
                        <span className="text-xs uppercase tracking-wider text-slate-500">
                          {obra.genero}
                        </span>
                      )}
                      <Estrellas valor={obra.promedioCalificacion} />
                      {/* Una sola fila por obra: las ediciones se ven en la ficha. */}
                      {obra.cantidadEdiciones > 1 && (
                        <span className="rounded-full border border-slate-700 px-2 py-0.5 text-xs text-slate-400">
                          {obra.cantidadEdiciones} ediciones
                        </span>
                      )}
                    </div>

                    {obra.sinopsis && (
                      <p className="mt-2 line-clamp-2 max-w-2xl text-sm leading-relaxed text-slate-500">
                        {obra.sinopsis}
                      </p>
                    )}
                  </div>
                </Link>

                {/* CU06b: fuera del enlace, un <button> dentro de un <a> es
                    HTML inválido. */}
                {esLector && (
                  <div className="flex shrink-0 items-start py-4 pr-2">
                    <AgregarALista obra={obra} invitarSinSesion={false} />
                  </div>
                )}
              </li>
            ))}

            {/* Mismo listado: los que todavía no están en LEER+ se marcan y se
                pueden incorporar sin salir de la búsqueda. */}
            {sugerenciasVisibles.map((volumen) => {
              const idObra = reciencatalogados.get(volumen.googleBooksId)
              const procesando = enProceso === volumen.googleBooksId
              const falloAlta = errorAlta?.id === volumen.googleBooksId ? errorAlta.mensaje : null

              return (
                <li
                  key={`google-${volumen.googleBooksId}`}
                  className="flex border-l-2 border-transparent transition-colors hover:border-slate-600 hover:bg-slate-900/60"
                >
                  {/* El botón de agregar queda FUERA del enlace: un <button>
                      dentro de un <a> es HTML inválido y rompe el teclado. */}
                  <Link
                    to={
                      idObra ? `/obra/${idObra}` : `/obra/externa/${volumen.googleBooksId}`
                    }
                    // El volumen viaja ya fusionado para que la ficha no pierda
                    // la portada o la sinopsis tomadas de otra edición.
                    state={idObra ? undefined : { volumen }}
                    className={`group flex min-w-0 flex-1 gap-4 py-4 pl-4 pr-2 ${CLASES_FOCO}`}
                  >
                    <PortadaObra
                      obra={{
                        titulo: volumen.titulo,
                        portadaUrl: volumen.portadaUrl,
                        tipo: TIPO_OBRA.LIBRO,
                      }}
                    />

                    <div className="min-w-0 flex-1">
                      <EtiquetaTipo tipo={TIPO_OBRA.LIBRO} />
                      <h4 className="mt-1 font-serif text-lg text-slate-300 group-hover:underline">
                        {volumen.titulo}
                      </h4>
                      <p className="mt-0.5 text-sm text-slate-400">
                        {volumen.autorTexto ?? (
                          <span className="italic text-slate-500">Autoría no informada</span>
                        )}
                        {(aniosOriginales.get(volumen.googleBooksId) ?? volumen.fechaPublicacion) && (
                          <span className="text-slate-500">
                            {' '}
                            ·{' '}
                            {aniosOriginales.get(volumen.googleBooksId) ??
                              volumen.fechaPublicacion.slice(0, 4)}
                          </span>
                        )}
                      </p>
                      {/* Mismo tratamiento que las obras del catálogo: el
                          promedio se muestra siempre, y sin calificaciones lo
                          dice en lugar de omitirse. */}
                      <div className="mt-2">
                        <Estrellas valor={0} />
                      </div>

                      {volumen.sinopsis && (
                        <p className="mt-2 line-clamp-2 max-w-2xl text-sm leading-relaxed text-slate-500">
                          {volumen.sinopsis}
                        </p>
                      )}
                      {falloAlta && (
                        <p role="alert" className="mt-2 text-sm text-red-300">
                          {falloAlta}
                        </p>
                      )}
                    </div>
                  </Link>

                  {/* Lector: "Agregar a lista", que cataloga en silencio al
                      guardar. Otros roles con sesión: alta explícita al
                      catálogo. Sin sesión no se muestra nada: un botón
                      deshabilitado delataría que la obra no está en la base. */}
                  <div className="flex shrink-0 items-start py-4 pr-2">
                    {esLector ? (
                      <AgregarALista
                        obra={{ id: idObra ?? null, titulo: volumen.titulo }}
                        onCatalogar={() => catalogarLibro(volumen)}
                        onCatalogada={(id) => marcarCatalogado(volumen.googleBooksId, id)}
                        invitarSinSesion={false}
                      />
                    ) : idObra ? (
                      <Link
                        to={`/obra/${idObra}`}
                        className={`inline-flex items-center gap-1.5 rounded-full border border-(--color-brand-mint)/50 px-4 py-1.5 text-sm text-(--color-brand-mint) transition-colors hover:bg-(--color-brand-mint)/10 ${CLASES_FOCO}`}
                      >
                        <Check aria-hidden="true" className="size-4" />
                        Ver ficha
                      </Link>
                    ) : puedeCatalogar ? (
                      <button
                        type="button"
                        onClick={() => agregarAlCatalogo(volumen)}
                        disabled={procesando}
                        className={`inline-flex items-center gap-1.5 rounded-full border border-(--color-brand-secondary) px-4 py-1.5 text-sm font-medium text-(--color-brand-cream) transition-colors hover:bg-(--color-brand-secondary)/20 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent ${CLASES_FOCO}`}
                      >
                        {procesando ? (
                          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                        ) : (
                          <BookPlus aria-hidden="true" className="size-4" />
                        )}
                        {procesando ? 'Agregando…' : 'Agregar al catálogo'}
                        <span className="sr-only"> {volumen.titulo}</span>
                      </button>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {puedeMostrarMas && !errorSugerencias && (
          <div ref={finDeLista} className="flex justify-center pt-4">
            <button
              type="button"
              onClick={mostrarMasSugerencias}
              disabled={cargandoMas || cargandoSugerencias}
              className={`inline-flex items-center gap-1.5 rounded-full border border-(--color-brand-secondary) px-4 py-1.5 text-sm text-(--color-brand-cream) transition-colors hover:bg-(--color-brand-secondary)/20 disabled:cursor-wait disabled:opacity-60 ${CLASES_FOCO}`}
            >
              {cargandoMas && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
              {cargandoMas ? 'Buscando más libros…' : 'Mostrar más libros'}
            </button>
          </div>
        )}

        {errorSugerencias && (obras.length > 0 || sugerenciasVisibles.length > 0) && (
          <p className="pt-3 text-sm text-slate-500">
            No se pudieron traer más resultados: {errorSugerencias.message}
          </p>
        )}



        {/* ---------- PAGINACIÓN (solo el catálogo local) ---------- */}
        {totalPaginas > 1 && !error && (
          <nav aria-label="Paginación de resultados" className="flex justify-center pt-6">
            <ul className="flex flex-wrap items-center gap-1.5">
              <li>
                <button
                  type="button"
                  onClick={() => actualizarFiltro({ pagina: pagina - 1 })}
                  disabled={pagina === 1}
                  className={`rounded-md px-3 py-1.5 text-sm text-slate-300 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent ${CLASES_FOCO}`}
                >
                  Anterior
                </button>
              </li>

              {paginasVisibles(pagina, totalPaginas).map((numero, indice) =>
                numero === null ? (
                  <li key={`corte-${indice}`} aria-hidden="true" className="px-1 text-slate-600">
                    …
                  </li>
                ) : (
                  <li key={numero}>
                    <button
                      type="button"
                      onClick={() => actualizarFiltro({ pagina: numero })}
                      aria-current={numero === pagina ? 'page' : undefined}
                      aria-label={`Página ${numero}`}
                      className={`min-w-9 rounded-md px-3 py-1.5 text-sm transition-colors ${
                        numero === pagina
                          ? 'bg-(--color-brand-primary) font-semibold text-white'
                          : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                      } ${CLASES_FOCO}`}
                    >
                      {numero}
                    </button>
                  </li>
                ),
              )}

              <li>
                <button
                  type="button"
                  onClick={() => actualizarFiltro({ pagina: pagina + 1 })}
                  disabled={pagina >= totalPaginas}
                  className={`rounded-md px-3 py-1.5 text-sm text-slate-300 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent ${CLASES_FOCO}`}
                >
                  Siguiente
                </button>
              </li>
            </ul>
          </nav>
        )}
      </section>
    </div>
  )
}
