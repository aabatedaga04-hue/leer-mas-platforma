/**
 * CU04 — Ficha de Obra.
 *
 * Atiende dos rutas:
 *   /obra/:idObra              obra ya catalogada en LEER+
 *   /obra/externa/:googleBooksId  obra encontrada en la búsqueda pero todavía
 *                                 no incorporada al catálogo
 *
 * En el primer caso combina Supabase (obra + subtipo, reseñas, ejemplares) con
 * la API externa, que solo se consulta si falta portada o sinopsis en el cache
 * local; los datos locales siempre tienen prioridad y si la API falla la ficha
 * se muestra igual.
 *
 * En el segundo no hay fila en la base, así que se arma con los datos externos
 * y se ofrece incorporarla. No hay reseñas ni ejemplares que mostrar: una obra
 * que no está en el catálogo no puede tener ninguno.
 */

import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, BookPlus, BookX, Library, Loader2, Pencil } from 'lucide-react'

import {
  TIPO_OBRA,
  buscarCatalogadosPorGoogleIds,
  catalogarLibro,
  obtenerDisponibilidad,
  obtenerEdicionesDeObra,
  obtenerObraPorId,
  obtenerObrasRelacionadas,
  obtenerPerfilActual,
  obtenerSinopsisDeRespaldo,
  obraDesdeVolumen,
  registrarVisualizacion,
  resolverObraOriginal,
} from './catalogoApi'
import AccionesObra from './AccionesObra'
import { rutaAutorDeLibro, separarAutores } from './autoresApi'
import EdicionesObra from './EdicionesObra'
import { etiquetaTipoEscrito, obtenerDetalleEscrito } from './escritosApi'
import TextoEscrito from './TextoEscrito'
import ResenasObras from './ResenasObras'
import { Estrellas, EtiquetaTipo, PortadaObra, formatearFecha } from './piezasObra'
import { obtenerVolumenPorId, tituloBaseDeObra } from '../../services/googleBooksApi'
import { supabase } from '../../supabaseClient'

const CLASES_FOCO =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--color-brand-cream) focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

/**
 * Nombre del idioma en castellano. Intl.DisplayNames evita mantener un mapa
 * propio; si el entorno no lo soporta se muestra el codigo tal cual.
 */
function nombreDeIdioma(codigo) {
  if (!codigo) return null
  try {
    return new Intl.DisplayNames(['es'], { type: 'language' }).of(codigo) ?? codigo
  } catch {
    return codigo
  }
}

function EnlaceVolver() {
  return (
    <Link
      to="/catalogo"
      className={`inline-flex items-center gap-1.5 rounded-sm text-sm text-slate-400 transition-colors hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      Volver al catálogo
    </Link>
  )
}

function Dato({ etiqueta, children }) {
  if (!children) return null
  return (
    <div className="flex justify-between gap-4 border-b border-slate-800 py-2 text-sm last:border-b-0">
      <dt className="shrink-0 text-slate-500">{etiqueta}</dt>
      <dd className="text-right text-slate-300">{children}</dd>
    </div>
  )
}

export default function FichaObra() {
  const { idObra, googleBooksId } = useParams()
  const navegar = useNavigate()
  const ubicacion = useLocation()

  // El buscador ya fusionó las ediciones y pudo haber tomado prestada la portada
  // o la sinopsis de una edición hermana. Pedir el volumen otra vez por id
  // devolvería solo esa edición y perdería lo prestado, así que el resultado ya
  // fusionado viaja en el state del enlace. En una recarga o un enlace directo
  // no está, y ahí sí se consulta la API.
  // El `googleBooksId &&` del principio no es redundante: en una obra del
  // catálogo ese parámetro es undefined y, sin esta guarda, la comparación
  // `undefined === undefined` daba verdadera y se terminaba leyendo
  // `ubicacion.state.volumen` sobre un state null.
  const volumenPrecargado =
    googleBooksId && ubicacion.state?.volumen?.googleBooksId === googleBooksId
      ? ubicacion.state.volumen
      : null

  const [obra, setObra] = useState(null)
  const [complemento, setComplemento] = useState(null) // datos traídos de la API externa
  const [disponibilidad, setDisponibilidad] = useState(null)
  // Escrito de la comunidad: texto completo y tipo (null si no aplica o si
  // las columnas todavía no existen en la base).
  const [detalleEscrito, setDetalleEscrito] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState(null)
  const [noEncontrada, setNoEncontrada] = useState(false)
  const [intento, setIntento] = useState(0)
  const [redireccion, setRedireccion] = useState(null)
  const [relacionadas, setRelacionadas] = useState([])
  const [perfil, setPerfil] = useState(null)
  const [refrescos, setRefrescos] = useState(0)
  // Sinopsis de Wikipedia, solo si la obra no tiene una propia.
  const [sinopsisRespaldo, setSinopsisRespaldo] = useState(null)
  const [buscandoSinopsis, setBuscandoSinopsis] = useState(false)
  // Ediciones catalogadas del libro (null mientras carga o si no aplica).
  const [ediciones, setEdiciones] = useState(null)
  const [recargaEdiciones, setRecargaEdiciones] = useState(0)

  // Alta al catálogo, disponible solo en la ficha de una obra no catalogada.
  const [catalogando, setCatalogando] = useState(false)
  const [errorAlta, setErrorAlta] = useState(null)
  const [haySesion, setHaySesion] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setHaySesion(Boolean(data?.session)))
    const { data } = supabase.auth.onAuthStateChange((_evento, sesion) =>
      setHaySesion(Boolean(sesion)),
    )
    return () => data?.subscription?.unsubscribe()
  }, [])

  // El rol decide que acciones se muestran. Sin sesion queda null y no se
  // muestra ninguna accion que requiera identidad.
  useEffect(() => {
    const controlador = new AbortController()
    obtenerPerfilActual({ signal: controlador.signal })
      .then((datos) => !controlador.signal.aborted && setPerfil(datos))
      .catch(() => setPerfil(null))
    return () => controlador.abort()
  }, [haySesion])

  const reintentar = useCallback(() => setIntento((n) => n + 1), [])

  // Si ni el catálogo ni Google tienen una sinopsis en castellano, se busca la
  // introducción del artículo de Wikipedia. En una obra no catalogada parte
  // del volumen (mismos datos que ya usó para el año: la consulta a Wikidata
  // sale de la caché).
  const sinopsisPropia = obra?.sinopsis ?? complemento?.sinopsis ?? null
  const datosParaRespaldo =
    obra && obra.tipo === TIPO_OBRA.LIBRO && !sinopsisPropia ? (obra.id === null ? complemento : obra) : null
  useEffect(() => {
    setSinopsisRespaldo(null)
    if (!datosParaRespaldo) return
    const controlador = new AbortController()
    setBuscandoSinopsis(true)
    obtenerSinopsisDeRespaldo(datosParaRespaldo, { signal: controlador.signal })
      .then((datos) => !controlador.signal.aborted && setSinopsisRespaldo(datos))
      .catch(() => {})
      .finally(() => !controlador.signal.aborted && setBuscandoSinopsis(false))
    return () => controlador.abort()
    // Se busca una vez por obra; datosParaRespaldo cambia de identidad con cada
    // refinamiento (año, idioma) y no amerita otra consulta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datosParaRespaldo?.id, datosParaRespaldo?.googleBooksId, Boolean(datosParaRespaldo)])

  // Se cargan aparte de la ficha: sumar una edición no debe recargar todo.
  const idLibroCatalogado = obra?.id && obra.tipo === TIPO_OBRA.LIBRO ? obra.id : null
  useEffect(() => {
    setEdiciones(null)
    if (!idLibroCatalogado) return
    const controlador = new AbortController()
    obtenerEdicionesDeObra(idLibroCatalogado, { signal: controlador.signal })
      .then((datos) => !controlador.signal.aborted && setEdiciones(datos))
      .catch(() => !controlador.signal.aborted && setEdiciones([]))
    return () => controlador.abort()
  }, [idLibroCatalogado, recargaEdiciones])

  useEffect(() => {
    const controlador = new AbortController()
    const { signal } = controlador

    setCargando(true)
    setError(null)
    setNoEncontrada(false)
    setComplemento(null)
    setDisponibilidad(null)
    setDetalleEscrito(null)
    setRelacionadas([])
    setRedireccion(null)

    async function cargar() {
      // ---- Obra todavía no catalogada ----
      if (googleBooksId) {
        // Pudo haberse catalogado entre la búsqueda y este click: en ese caso
        // la ficha buena es la de la obra real, con sus reseñas.
        const catalogados = await buscarCatalogadosPorGoogleIds([googleBooksId], { signal })
        const idExistente = catalogados.get(googleBooksId)
        if (idExistente) {
          if (!signal.aborted) setRedireccion(`/obra/${idExistente}`)
          return
        }

        const volumen = volumenPrecargado ?? (await obtenerVolumenPorId(googleBooksId, { signal }))
        if (signal.aborted) return

        if (!volumen) {
          setNoEncontrada(true)
          setCargando(false)
          return
        }

        const obraExterna = obraDesdeVolumen(volumen)
        setObra(obraExterna)
        setComplemento(volumen)
        setCargando(false)

        obtenerObrasRelacionadas(obraExterna, { signal })
          .then((datos) => !signal.aborted && setRelacionadas(datos))
          .catch(() => setRelacionadas([]))

        // Año e idioma originales se refinan aparte, sin bloquear la ficha:
        // mientras tanto se muestran los de la edición que trajo la búsqueda.
        // Si la edición es una traducción ("Death in the Andes"), el título
        // pasa a ser el de la obra en castellano, el mismo que se guardaría al
        // catalogarla. El de la edición se sigue viendo en la lista de ediciones.
        resolverObraOriginal(volumen, { signal })
          .then(({ anio, idioma, tituloObra }) => {
            if (signal.aborted) return
            const esTraduccion =
              tituloObra && tituloBaseDeObra(tituloObra) !== tituloBaseDeObra(volumen.titulo)
            setObra((actual) =>
              actual
                ? {
                    ...actual,
                    fechaPublicacionOriginal: anio ?? actual.fechaPublicacionOriginal,
                    idioma: idioma ?? actual.idioma,
                    ...(esTraduccion && { titulo: tituloObra }),
                  }
                : actual,
            )
          })
          .catch(() => {})
        return
      }

      // ---- Obra del catálogo ----
      const datosObra = await obtenerObraPorId(idObra, { signal })

      if (!datosObra) {
        if (!signal.aborted) {
          setNoEncontrada(true)
          setCargando(false)
        }
        return
      }

      if (signal.aborted) return
      setObra(datosObra)
      setCargando(false)

      // Metrica: se registra una vez por visita. No espera respuesta ni la
      // reporta, porque un fallo de metricas no es asunto del usuario.
      registrarVisualizacion(datosObra.id)

      // Las reseñas las carga ResenasObras por su cuenta, con sus propios
      // estados de carga y error, sin bloquear el render de la ficha.

      obtenerObrasRelacionadas(datosObra, { signal })
        .then((datos) => !signal.aborted && setRelacionadas(datos))
        .catch(() => setRelacionadas([]))

      if (datosObra.tipo === TIPO_OBRA.ESCRITO) {
        // TODO(schema): texto y tipo_escrito los agrega
        // database/escritos_publicacion.sql. Sin esas columnas llega todo en
        // null y la ficha se ve como antes.
        obtenerDetalleEscrito(datosObra.id, { signal })
          .then((detalle) => !signal.aborted && setDetalleEscrito(detalle))
          .catch(() => {})
      }

      if (datosObra.tipo === TIPO_OBRA.LIBRO) {
        obtenerDisponibilidad(datosObra.id, { signal })
          .then(setDisponibilidad)
          .catch(() => setDisponibilidad(null))

        // Solo salimos a la API externa si el cache local está incompleto.
        const faltaInfo = !datosObra.portadaUrl || !datosObra.sinopsis
        if (faltaInfo && datosObra.googleBooksId) {
          obtenerVolumenPorId(datosObra.googleBooksId, { signal })
            .then(setComplemento)
            .catch(() => setComplemento(null)) // degradación silenciosa: lo local alcanza
        }
      }
    }

    cargar().catch((fallo) => {
      if (fallo.name === 'AbortError' || signal.aborted) return
      setError(fallo)
      setCargando(false)
    })

    return () => controlador.abort()
  }, [idObra, googleBooksId, volumenPrecargado, intento, refrescos])

  // CU07 — ResenasObras avisa el promedio recalculado por el trigger después
  // de cada alta, edición o baja, para que el encabezado de la ficha no quede
  // desactualizado. No dispara una recarga de la ficha.
  const actualizarPromedio = useCallback((promedio) => {
    setObra((actual) => (actual ? { ...actual, promedioCalificacion: promedio } : actual))
  }, [])

  // CU07 y CU06b sobre una obra no catalogada: ResenasObras y AgregarALista
  // piden catalogarla antes de insertar la reseña o el ítem de lista, y al
  // terminar se pasa a la ficha real. replace por lo mismo que en
  // incorporarAlCatalogo: la ficha externa ya no tiene sentido.
  const catalogarDesdeFicha = useCallback(async () => {
    if (!complemento) throw new Error('No hay datos de la obra para agregarla al catálogo.')
    return catalogarLibro(complemento)
  }, [complemento])

  const irAObraResenada = useCallback(
    (idNuevo, aviso) => navegar(`/obra/${idNuevo}`, { replace: true, state: { avisoResena: aviso } }),
    [navegar],
  )

  // CU06b: al cerrar el diálogo de listas tras catalogar. AgregarALista lee
  // este state en la ficha real para mostrar "En N listas" y anunciarlo.
  const irAObraCatalogadaEnListas = useCallback(
    (idNuevo, cantidad) =>
      navegar(`/obra/${idNuevo}`, {
        replace: true,
        state: {
          listasObra: idNuevo,
          enListas: cantidad || null,
          // Catalogar es interno: al lector solo se le confirma lo que hizo.
          avisoListas: cantidad > 0 ? 'La obra quedó guardada en tus listas.' : '',
        },
      }),
    [navegar],
  )

  const incorporarAlCatalogo = useCallback(async () => {
    if (!complemento) return
    setCatalogando(true)
    setErrorAlta(null)
    try {
      const nuevoId = await catalogarLibro(complemento)
      // replace: la ficha externa deja de tener sentido una vez catalogada, y
      // no queremos que "atrás" vuelva a ella.
      navegar(`/obra/${nuevoId}`, { replace: true })
    } catch (fallo) {
      setErrorAlta(fallo.message)
      setCatalogando(false)
    }
  }, [complemento, navegar])

  if (redireccion) return <Navigate to={redireccion} replace />

  if (cargando) {
    return (
      <div role="status" className="space-y-6 py-4">
        <EnlaceVolver />
        <p className="text-sm text-slate-400">Cargando la ficha de la obra…</p>
        <div aria-hidden="true" className="flex animate-pulse gap-8">
          <div className="h-72 w-48 shrink-0 rounded-sm bg-slate-800/60" />
          <div className="flex-1 space-y-3 pt-2">
            <div className="h-8 w-2/3 rounded-sm bg-slate-800/60" />
            <div className="h-4 w-1/3 rounded-sm bg-slate-800/60" />
            <div className="h-24 w-full rounded-sm bg-slate-800/40" />
          </div>
        </div>
      </div>
    )
  }

  if (noEncontrada) {
    return (
      <div className="space-y-6 py-4">
        <EnlaceVolver />
        <div className="rounded-lg border border-dashed border-slate-700 p-10 text-center">
          <BookX aria-hidden="true" className="mx-auto size-7 text-slate-600" />
          <h2 className="mt-3 font-serif text-xl text-slate-200">Esta obra no existe</h2>
          <p className="mt-1 text-sm text-slate-500">
            Puede que haya sido dada de baja del catálogo o que el enlace esté mal.
          </p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-6 py-4">
        <EnlaceVolver />
        <div role="alert" className="rounded-lg border border-red-900/60 bg-red-950/30 p-8 text-center">
          <AlertCircle aria-hidden="true" className="mx-auto size-6 text-red-400" />
          <p className="mt-3 font-medium text-red-200">{error.message}</p>
          <button
            type="button"
            onClick={reintentar}
            className={`mt-4 rounded-full bg-(--color-brand-primary) px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 ${CLASES_FOCO}`}
          >
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  if (!obra) return null

  // Lo local manda; Google Books solo rellena huecos.
  const portadaUrl = obra.portadaUrl ?? complemento?.portadaUrl ?? null
  const sinopsis = obra.sinopsis ?? complemento?.sinopsis ?? null
  const esLibro = obra.tipo === TIPO_OBRA.LIBRO
  // Sin id no hay fila en la base: la obra todavía no forma parte del catálogo.
  const estaCatalogada = obra.id !== null
  const esAutorDelEscrito = obra.tipo === TIPO_OBRA.ESCRITO && Boolean(perfil?.id) && perfil.id === obra.idAutor

  return (
    <article className="space-y-8 py-4">
      <EnlaceVolver />

      <div className="grid gap-8 md:grid-cols-[12rem_1fr]">
        {/* ---------- COLUMNA IZQUIERDA: PORTADA Y METADATOS ---------- */}
        <div className="space-y-5">
          <PortadaObra obra={{ ...obra, portadaUrl }} className="h-72 w-48" />

          <dl className="rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-2">
            {/* El género abre el catálogo ya filtrado, en vez de ser texto muerto. */}
            <Dato etiqueta="Género">
              {obra.genero && (
                <Link
                  to={`/catalogo?genero=${encodeURIComponent(obra.genero)}`}
                  className={`rounded-sm underline decoration-slate-600 underline-offset-2 hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
                >
                  {obra.genero}
                </Link>
              )}
            </Dato>
            {/* En un libro importa cuándo se publicó la obra, no cuándo entró al
                catálogo. En un escrito de la comunidad es al revés: la fecha de
                publicación en LEER+ es la única que existe. */}
            {esLibro ? (
              <Dato etiqueta="Publicación">
                {formatearFecha(obra.fechaPublicacionOriginal ?? complemento?.fechaPublicacion)}
              </Dato>
            ) : (
              <Dato etiqueta="Publicado">{formatearFecha(obra.fechaPublicacion)}</Dato>
            )}
            {/* Datos de la OBRA. ISBN, editorial y páginas son de cada edición
                y se ven en la sección Ediciones. */}
            {/* Solo si la columna existe y el autor eligió un tipo. */}
            <Dato etiqueta="Tipo de escrito">{etiquetaTipoEscrito(detalleEscrito?.tipoEscrito)}</Dato>
            <Dato etiqueta={esLibro ? 'Idioma original' : 'Idioma'}>
              {nombreDeIdioma(obra.idioma ?? complemento?.idioma)}
            </Dato>
          </dl>

          {esLibro && disponibilidad && disponibilidad.total > 0 && (
            <section
              aria-labelledby="titulo-disponibilidad"
              className="rounded-lg border border-(--color-brand-mint)/30 bg-(--color-brand-mint)/5 px-3 py-2.5"
            >
              <h2
                id="titulo-disponibilidad"
                className="flex items-center gap-2 text-sm font-medium text-(--color-brand-mint)"
              >
                <Library aria-hidden="true" className="size-4 shrink-0" />
                {disponibilidad.disponibles} de {disponibilidad.total}{' '}
                {disponibilidad.total === 1 ? 'ejemplar disponible' : 'ejemplares disponibles'}
              </h2>

              <ul className="mt-2 space-y-2">
                {disponibilidad.bibliotecas.map((biblioteca) => (
                  <li key={biblioteca.id} className="text-sm">
                    <p className="text-slate-200">{biblioteca.nombre}</p>
                    {biblioteca.direccion && (
                      <p className="text-xs text-slate-500">{biblioteca.direccion}</p>
                    )}
                    <p className="text-xs text-slate-400">
                      {biblioteca.disponibles > 0
                        ? `${biblioteca.disponibles} de ${biblioteca.total} disponible${
                            biblioteca.disponibles === 1 ? '' : 's'
                          }`
                        : 'Sin ejemplares disponibles'}
                      {biblioteca.ubicaciones.length > 0 && ` · ${biblioteca.ubicaciones.join(', ')}`}
                    </p>
                    {/* Con una sola edición en el catálogo sería ruido. */}
                    {ediciones?.length > 1 && biblioteca.ediciones.length > 0 && (
                      <p className="text-xs text-slate-500">{biblioteca.ediciones.join(' / ')}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}


          {/* Alta al catálogo: acción interna, no para lectores (ellos la
              catalogan sin saberlo al reseñarla o guardarla en una lista).
              Espera al perfil para no mostrarla un instante a un lector. */}
          {!estaCatalogada && haySesion && perfil && perfil.tipo !== 'lector_escritor' && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={incorporarAlCatalogo}
                disabled={catalogando}
                className={`flex w-full items-center justify-center gap-2 rounded-full bg-(--color-brand-primary) px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${CLASES_FOCO}`}
              >
                {catalogando ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <BookPlus aria-hidden="true" className="size-4" />
                )}
                {catalogando ? 'Agregando…' : 'Agregar al catálogo'}
              </button>

              {errorAlta && (
                <p role="alert" className="text-sm text-red-300">
                  {errorAlta}
                </p>
              )}
            </div>
          )}
        </div>

        {/* ---------- COLUMNA DERECHA: CONTENIDO ---------- */}
        <div className="min-w-0 space-y-8">
          <header className="space-y-2 border-b border-(--color-brand-secondary)/25 pb-5">
            <EtiquetaTipo tipo={obra.tipo} />
            <h1 className="font-serif text-3xl leading-tight text-(--color-brand-cream)">
              {obra.titulo}
            </h1>
            {/* La atribución textual se mantiene siempre.
                - Escrito: enlace al perfil del autor solo si lo tiene público;
                  si lo desactivó, se lee el apodo pero no se navega.
                - Libro: cada autor del texto de autoría enlaza a su perfil
                  (puede haber varios, separados por coma). */}
            <p className="text-slate-400">
              {obra.idAutor && obra.perfilAutorPublico ? (
                <Link
                  to={`/autor/${obra.idAutor}`}
                  className={`rounded-sm underline decoration-slate-600 underline-offset-2 hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
                >
                  {obra.autor}
                </Link>
              ) : obra.tipo === TIPO_OBRA.LIBRO && separarAutores(obra.autor ?? complemento?.autorTexto).length > 0 ? (
                separarAutores(obra.autor ?? complemento?.autorTexto).map((nombre, indice) => (
                  <span key={nombre}>
                    {indice > 0 && ', '}
                    <Link
                      to={rutaAutorDeLibro(nombre)}
                      className={`rounded-sm underline decoration-slate-600 underline-offset-2 hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
                    >
                      {nombre}
                    </Link>
                  </span>
                ))
              ) : (
                (obra.autor ?? complemento?.autorTexto ?? (
                  <span className="italic text-slate-500">Autoría no disponible</span>
                ))
              )}
            </p>

            {/* Etiquetas navegables. El catálogo todavía no filtra por etiqueta,
                así que se busca por texto, que es lo que hay hoy. */}
            {obra.etiquetas?.length > 0 && (
              <ul className="flex flex-wrap gap-1.5 pt-1">
                {obra.etiquetas.map((etiqueta) => (
                  <li key={etiqueta}>
                    <Link
                      to={`/catalogo?q=${encodeURIComponent(etiqueta)}`}
                      className={`inline-block rounded-full border border-slate-700 px-2.5 py-0.5 text-xs text-slate-400 transition-colors hover:border-(--color-brand-secondary) hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
                    >
                      {etiqueta}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {/* Siempre visible: con calificaciones muestra el promedio sobre 5,
                y sin ellas lo dice explícitamente. */}
            <div className="pt-1">
              <Estrellas valor={obra.promedioCalificacion} tamano={16} />
            </div>
          </header>

          <section aria-labelledby="titulo-sinopsis">
            <h2 id="titulo-sinopsis" className="mb-2 text-sm font-semibold uppercase tracking-wider text-slate-500">
              Sinopsis
            </h2>
            {sinopsis ? (
              <p className="max-w-2xl whitespace-pre-line leading-relaxed text-slate-300">
                {sinopsis}
              </p>
            ) : sinopsisRespaldo ? (
              // Sin atribución visible porque el proyecto no se publica. Si algún
              // día se publica, la licencia CC BY-SA exige citar la fuente:
              // sinopsisRespaldo.url tiene el enlace al artículo.
              <p className="max-w-2xl whitespace-pre-line leading-relaxed text-slate-300">
                {sinopsisRespaldo.texto}
              </p>
            ) : buscandoSinopsis ? (
              <p role="status" className="text-sm text-slate-500">
                Buscando una sinopsis…
              </p>
            ) : (
              <p className="text-sm italic text-slate-500">
                Esta obra todavía no tiene una sinopsis cargada.
              </p>
            )}
          </section>

          {/* ---------- ACCIONES SEGÚN ROL ---------- */}
          <AccionesObra
            obra={obra}
            perfil={perfil}
            ediciones={ediciones}
            onCambio={() => setRefrescos((n) => n + 1)}
            onCatalogar={estaCatalogada ? undefined : catalogarDesdeFicha}
            onCatalogadaEnListas={irAObraCatalogadaEnListas}
          />

          {/* ---------- EDICIONES (todos los libros, catalogados o no) ---------- */}
          {esLibro && (
            <EdicionesObra
              key={obra.id ?? obra.googleBooksId}
              obra={obra}
              ediciones={ediciones}
              // Una obra no catalogada no tiene ediciones en la base: se parte
              // de las que agrupó el buscador.
              volumenExterno={estaCatalogada ? null : complemento}
              perfil={perfil}
              onEdicionAgregada={() => setRecargaEdiciones((n) => n + 1)}
            />
          )}

          {/* ---------- TEXTO DEL ESCRITO ---------- */}
          {/* El autor lo publicó en LEER+ para que se lea acá. De un libro, en
              cambio, nunca se expone el texto. */}
          {obra.tipo === TIPO_OBRA.ESCRITO && (detalleEscrito?.texto || esAutorDelEscrito) && (
            <section aria-labelledby="titulo-texto" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="titulo-texto"
                  className="text-sm font-semibold uppercase tracking-wider text-slate-500"
                >
                  Texto
                </h2>
                {esAutorDelEscrito && (
                  <Link
                    to={`/mis-escritos/${obra.id}/editar`}
                    className={`inline-flex items-center gap-1.5 rounded-full border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-(--color-brand-secondary) hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                    Editar escrito
                  </Link>
                )}
              </div>
              {detalleEscrito?.texto && <TextoEscrito key={obra.id} texto={detalleEscrito.texto} />}
            </section>
          )}

          {/* ---------- FRAGMENTO AUTORIZADO ---------- */}
          {/* Escritos sin texto completo (los anteriores a la publicación con
              texto). */}
          {obra.tipo === TIPO_OBRA.ESCRITO && !detalleEscrito?.texto && (
            <section aria-labelledby="titulo-fragmento">
              <h2
                id="titulo-fragmento"
                className="mb-2 text-sm font-semibold uppercase tracking-wider text-slate-500"
              >
                Fragmento
              </h2>
              {obra.fragmento ? (
                <blockquote className="max-w-2xl whitespace-pre-line border-l-2 border-(--color-brand-secondary)/40 pl-4 leading-relaxed text-slate-300">
                  {obra.fragmento}
                </blockquote>
              ) : (
                <p className="text-sm italic text-slate-500">
                  El autor todavía no publicó un fragmento de esta obra.
                </p>
              )}
            </section>
          )}

          {/* ---------- MÁS DEL AUTOR ---------- */}
          {/* Se arman con el catálogo y se completan con obras de afuera, así la
              sección no queda vacía por tener el catálogo chico. Sin autoría
              conocida no hay nada que buscar y la sección no se muestra. */}
          {obra.autor && (
          <section aria-labelledby="titulo-relacionadas">
              <h2
                id="titulo-relacionadas"
                className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500"
              >
                Más del autor
              </h2>

              {relacionadas.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-800 px-4 py-6 text-center text-sm text-slate-500">
                  No encontramos otras obras de esta autoría.
                </p>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {relacionadas.map((otra) => (
                    <li key={otra.id ?? otra.googleBooksId}>
                      <Link
                        to={
                          otra.id
                            ? `/obra/${otra.id}`
                            : `/obra/externa/${otra.googleBooksId}`
                        }
                        state={otra.id ? undefined : { volumen: otra.volumen }}
                        className={`group flex gap-3 rounded-lg border border-slate-800 p-3 transition-colors hover:border-(--color-brand-secondary)/50 hover:bg-slate-900/60 ${CLASES_FOCO}`}
                      >
                        <PortadaObra obra={otra} className="h-20 w-14" />
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate font-serif text-sm text-(--color-brand-cream) group-hover:underline">
                            {otra.titulo}
                          </h3>
                          <p className="mt-0.5 truncate text-xs text-slate-400">
                            {otra.autor ?? 'Autoría no disponible'}
                          </p>
                          <div className="mt-1.5">
                            <Estrellas valor={otra.promedioCalificacion} tamano={11} />
                          </div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* ---------- RESEÑAS ---------- */}
          {/* CU07. Siempre presente, incluso sin reseñas o en una obra no
              catalogada (reseñarla la cataloga). El key lo remonta al cambiar
              de obra, para no mezclar estado entre fichas. */}
          <ResenasObras
            key={obra.id ?? obra.googleBooksId}
            obra={obra}
            perfil={perfil}
            haySesion={haySesion}
            onPromedioCambiado={actualizarPromedio}
            onCatalogar={estaCatalogada ? undefined : catalogarDesdeFicha}
            onCatalogadaConResena={irAObraResenada}
            avisoInicial={estaCatalogada ? (ubicacion.state?.avisoResena ?? '') : ''}
          />
        </div>
      </div>
    </article>
  )
}
