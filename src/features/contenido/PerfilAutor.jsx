/**
 * Perfil de autor.
 *
 * Atiende dos rutas, una por tipo de autor:
 *   /autor/libro/:nombre   autor de libros del catálogo. Se identifica por el
 *                          texto de autoría (libro.autor_texto). Foto y
 *                          descripción vienen de Wikipedia.
 *   /autor/:idAutor        autor de la plataforma (lector_escritor que publicó
 *                          escritos). Se identifica por su id. La base solo
 *                          tiene su apodo: no se muestra foto ni biografía.
 *
 * Seguir al autor: BotonSeguir (tabla seguimiento_autor), para los dos tipos.
 *
 * Fuera de alcance por ahora (ver los TODO junto a las métricas): compartir en
 * redes, premios y contacto profesional.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, Check, ExternalLink, Link2, Shuffle, UserX, X } from 'lucide-react'

import {
  buscarObrasExternasDeAutor,
  obtenerAutorDePlataforma,
  obtenerObrasDeAutorDeLibros,
  obtenerObrasDeAutorDePlataforma,
  valoracionPromedio,
} from './autoresApi'
import BotonSeguir from './BotonSeguir'
import { Estrellas, PortadaObra } from './piezasObra'
import { WikipediaNoDisponible, buscarAutorEnWikipedia } from '../../services/wikipediaAutoresApi'

const CLASES_FOCO =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--color-brand-cream) focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

const CLASES_BOTON =
  `inline-flex items-center justify-center gap-2 rounded-full border border-slate-700 px-4 py-2 text-sm ` +
  `text-slate-300 transition-colors hover:border-(--color-brand-secondary) ` +
  `hover:text-(--color-brand-cream) disabled:cursor-not-allowed disabled:opacity-40 ${CLASES_FOCO}`

const CLASES_BOTON_PRIMARIO =
  `inline-flex items-center justify-center gap-2 rounded-full bg-(--color-brand-primary) px-5 py-2 text-sm ` +
  `font-semibold text-white transition-opacity hover:opacity-90 ${CLASES_FOCO}`

/** "Volver": a la pantalla anterior si la hay; si se entró por enlace directo, al catálogo. */
function useVolver() {
  const navegar = useNavigate()
  return useCallback(() => {
    if ((window.history.state?.idx ?? 0) > 0) navegar(-1)
    else navegar('/catalogo')
  }, [navegar])
}

function BotonVolver() {
  const volver = useVolver()
  return (
    <button
      type="button"
      onClick={volver}
      className={`inline-flex items-center gap-1.5 rounded-sm text-sm text-slate-400 transition-colors hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      Volver
    </button>
  )
}

// ---------------------------------------------------------------------------
// Encabezado: nombre, foto y descripción
// ---------------------------------------------------------------------------

/** Información de Wikipedia para un autor de libros, con sus estados. */
function InformacionExterna({ nombre, wiki, onReintentar }) {
  if (wiki.estado === 'cargando') {
    return (
      <div role="status" className="flex gap-5">
        <div aria-hidden="true" className="size-28 shrink-0 animate-pulse rounded-lg bg-slate-800/60" />
        <div className="flex-1 space-y-2 pt-1">
          <span className="sr-only">Buscando información del autor…</span>
          <div aria-hidden="true" className="h-3 w-full animate-pulse rounded-sm bg-slate-800/60" />
          <div aria-hidden="true" className="h-3 w-5/6 animate-pulse rounded-sm bg-slate-800/60" />
          <div aria-hidden="true" className="h-3 w-2/3 animate-pulse rounded-sm bg-slate-800/60" />
        </div>
      </div>
    )
  }

  if (wiki.estado === 'error') {
    return (
      <div className="rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3 text-sm text-slate-400">
        <p>No pudimos consultar la información del autor en este momento.</p>
        <button type="button" onClick={onReintentar} className={`mt-2 ${CLASES_BOTON}`}>
          Reintentar
        </button>
      </div>
    )
  }

  // Sin un resultado confiable no se muestra nada inventado.
  if (wiki.estado === 'sin-info' || !wiki.datos) {
    return (
      <p className="rounded-lg border border-dashed border-slate-800 px-4 py-3 text-sm text-slate-500">
        Sin información disponible sobre este autor.
      </p>
    )
  }

  const { descripcion, fotoUrl, url, idioma } = wiki.datos
  return (
    <div className="flex flex-col gap-5 sm:flex-row">
      {fotoUrl && (
        <img
          src={fotoUrl}
          alt={`Retrato de ${nombre}`}
          className="size-28 shrink-0 rounded-lg object-cover ring-1 ring-slate-700/70"
        />
      )}
      <div className="min-w-0 space-y-2">
        <p className="max-w-2xl leading-relaxed text-slate-300" lang={idioma}>
          {descripcion}
        </p>
        {/* Atribución de la fuente. */}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center gap-1 rounded-sm text-sm text-slate-400 underline decoration-slate-600 underline-offset-2 hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
        >
          Ver en Wikipedia
          <ExternalLink aria-hidden="true" className="size-3.5" />
          <span className="sr-only">(se abre en una pestaña nueva)</span>
        </a>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Métricas
// ---------------------------------------------------------------------------

function Metrica({ etiqueta, children }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3">
      <dt className="text-xs uppercase tracking-wider text-slate-500">{etiqueta}</dt>
      <dd className="mt-1 text-lg text-(--color-brand-cream)">{children}</dd>
    </div>
  )
}

function PanelMetricas({ obras }) {
  const promedio = valoracionPromedio(obras)
  return (
    <section aria-labelledby="titulo-metricas">
      <h2 id="titulo-metricas" className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">
        En LEER+
      </h2>
      <dl className="grid gap-3 sm:grid-cols-3">
        <Metrica etiqueta="Obras publicadas">{obras.length}</Metrica>
        <Metrica etiqueta="Valoración promedio">
          {promedio === null ? (
            <span className="text-sm text-slate-500">Sin calificaciones</span>
          ) : (
            <Estrellas valor={promedio} tamano={14} />
          )}
        </Metrica>
        {/* TODO(lectores mensuales): visualizacion_obra ya registra cada visita
            (id_obra, id_usuario), pero su RLS no deja leerla y no hay un
            agregado. Haría falta una función SECURITY DEFINER que devuelva,
            para las obras del autor, la cantidad de usuarios distintos de los
            últimos 30 días, sin exponer quién leyó. */}
        <Metrica etiqueta="Lectores mensuales">
          <span className="text-sm text-slate-500">No disponible</span>
        </Metrica>
      </dl>
    </section>
  )
}

// TODO(fuera de alcance), qué schema haría falta para cada acción:
//   - Compartir en red social: no requiere schema; falta definir qué redes y
//     el texto. Hoy solo está "Copiar enlace".
//   - Premios: tabla premio_autor (id, autor_texto o id_autor, nombre, anio,
//     fuente). Para autores de libros podría venir de Wikidata (P166).
//   - Contacto profesional: columnas en lector_escritor (email_contacto,
//     sitio_web) con un flag de visibilidad, porque usuario.email es privado.

// ---------------------------------------------------------------------------
// Obras: filtro, recomendación y listado
// ---------------------------------------------------------------------------

/** Identifica una obra del catálogo (id) o de Google Books (googleBooksId). */
function claveObra(obra) {
  return obra.id ?? obra.googleBooksId
}

function TarjetaObra({ obra, destacada = false }) {
  // Una obra que todavía no está en el catálogo abre la ficha externa, con el
  // volumen en el state, igual que desde el catálogo.
  const enCatalogo = obra.id !== null && obra.id !== undefined
  return (
    <Link
      to={enCatalogo ? `/obra/${obra.id}` : `/obra/externa/${obra.googleBooksId}`}
      state={enCatalogo ? undefined : { volumen: obra.volumen }}
      className={`group flex h-full gap-3 rounded-lg border p-3 transition-colors hover:bg-slate-900/60 ${
        destacada
          ? 'border-(--color-brand-primary)/60 bg-(--color-brand-primary)/5'
          : 'border-slate-800 hover:border-(--color-brand-secondary)/50'
      } ${CLASES_FOCO}`}
    >
      <PortadaObra obra={obra} className="h-24 w-16" />
      <div className="min-w-0 flex-1">
        {/* h3 dentro de la sección "Obras" (h2), que cuelga del nombre (h1). */}
        <h3 className="font-serif text-(--color-brand-cream) group-hover:underline">{obra.titulo}</h3>
        <p className="mt-0.5 text-xs uppercase tracking-wider text-slate-500">{obra.genero ?? 'Sin género'}</p>
        <div className="mt-2">
          <Estrellas valor={obra.promedioCalificacion} tamano={12} />
        </div>
      </div>
    </Link>
  )
}

function SeccionObras({ obras, esAutorDeLibros, buscandoMas = false, errorMas = false }) {
  const [genero, setGenero] = useState('')
  const [recomendada, setRecomendada] = useState(null)
  const [avisoRecomendacion, setAvisoRecomendacion] = useState('')

  const generos = useMemo(
    () => [...new Set(obras.map((obra) => obra.genero).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [obras],
  )
  const filtradas = genero ? obras.filter((obra) => obra.genero === genero) : obras

  const cambiarGenero = (valor) => {
    setGenero(valor)
    setRecomendada(null)
    setAvisoRecomendacion('')
  }

  const recomendar = () => {
    if (filtradas.length === 0) {
      setRecomendada(null)
      setAvisoRecomendacion('Ninguna obra coincide con el filtro.')
      return
    }
    // Con más de una opción, se evita repetir la recomendación anterior.
    const opciones =
      filtradas.length > 1 && recomendada ? filtradas.filter((obra) => claveObra(obra) !== claveObra(recomendada)) : filtradas
    const elegida = opciones[Math.floor(Math.random() * opciones.length)]
    setRecomendada(elegida)
    setAvisoRecomendacion(`Te recomendamos ${elegida.titulo}.`)
  }

  // Todavía no hay ninguna, pero se están buscando en Google Books.
  if (obras.length === 0 && buscandoMas) {
    return (
      <section aria-labelledby="titulo-obras">
        <h2 id="titulo-obras" className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">
          Obras
        </h2>
        <p role="status" className="text-sm text-slate-400">
          Buscando obras del autor…
        </p>
      </section>
    )
  }

  // Autor sin obras: se informa y no se muestran filtro ni recomendación.
  if (obras.length === 0) {
    return (
      <section aria-labelledby="titulo-obras">
        <h2 id="titulo-obras" className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">
          Obras
        </h2>
        <p className="rounded-lg border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500">
          {esAutorDeLibros
            ? errorMas
              ? 'No pudimos buscar las obras de este autor. Intentá de nuevo en un momento.'
              : 'No encontramos obras de este autor.'
            : 'Este autor todavía no publicó escritos.'}
        </p>
      </section>
    )
  }

  return (
    <section aria-labelledby="titulo-obras" className="space-y-4">
      <h2 id="titulo-obras" className="text-sm font-semibold uppercase tracking-wider text-slate-500">
        Obras
      </h2>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="filtro-genero-autor" className="mb-1.5 block text-sm font-medium text-slate-300">
            Género
          </label>
          <select
            id="filtro-genero-autor"
            value={genero}
            onChange={(evento) => cambiarGenero(evento.target.value)}
            className={`rounded-md border border-slate-700 bg-slate-900/80 px-3 py-2 text-sm text-slate-100 ${CLASES_FOCO}`}
          >
            <option value="">Todos los géneros</option>
            {generos.map((opcion) => (
              <option key={opcion} value={opcion}>
                {opcion}
              </option>
            ))}
          </select>
        </div>

        {genero && (
          <button type="button" onClick={() => cambiarGenero('')} className={CLASES_BOTON}>
            <X aria-hidden="true" className="size-4" />
            Quitar filtro
          </button>
        )}

        <button type="button" onClick={recomendar} className={CLASES_BOTON_PRIMARIO}>
          <Shuffle aria-hidden="true" className="size-4" />
          Recomendarme una obra
        </button>
      </div>

      {/* Resultado de la recomendación, anunciado a lectores de pantalla. */}
      <p role="status" aria-live="polite" className="sr-only">
        {avisoRecomendacion}
      </p>

      {recomendada && (
        <div className="max-w-md space-y-2">
          <p className="text-sm font-medium text-(--color-brand-mint)">Te recomendamos</p>
          <TarjetaObra obra={recomendada} destacada />
        </div>
      )}

      {filtradas.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-800 px-4 py-8 text-center">
          <p className="text-sm text-slate-400">Ninguna obra de este autor es del género «{genero}».</p>
          <button type="button" onClick={() => cambiarGenero('')} className={`mt-3 ${CLASES_BOTON}`}>
            Quitar filtro
          </button>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtradas.map((obra) => (
            <li key={claveObra(obra)}>
              <TarjetaObra obra={obra} />
            </li>
          ))}
        </ul>
      )}

      {/* Las de Google llegan después de las del catálogo. */}
      {buscandoMas && (
        <p role="status" className="text-sm text-slate-500">
          Buscando más obras del autor…
        </p>
      )}
      {errorMas && !buscandoMas && (
        <p className="text-sm text-slate-500">No pudimos traer más obras de este autor en este momento.</p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

function CopiarEnlace() {
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')
  const temporizador = useRef(null)

  useEffect(() => () => clearTimeout(temporizador.current), [])

  const copiar = async () => {
    const url = window.location.href
    clearTimeout(temporizador.current)
    try {
      await navigator.clipboard.writeText(url)
      setError('')
      setAviso('Enlace copiado.')
      temporizador.current = setTimeout(() => setAviso(''), 4000)
    } catch {
      // Sin HTTPS o sin permiso el portapapeles falla: se muestra la URL.
      setAviso('')
      setError(`No se pudo copiar. El enlace es: ${url}`)
    }
  }

  return (
    <div className="space-y-1">
      <button type="button" onClick={copiar} className={CLASES_BOTON}>
        {aviso ? <Check aria-hidden="true" className="size-4" /> : <Link2 aria-hidden="true" className="size-4" />}
        Copiar enlace
      </button>
      <p role="status" aria-live="polite" className="text-sm text-(--color-brand-mint)">
        {aviso}
      </p>
      {error && (
        <p role="alert" className="text-sm break-all text-red-300">
          {error}
        </p>
      )}
    </div>
  )
}

export default function PerfilAutor() {
  const { idAutor, nombre: nombreCodificado } = useParams()
  const volver = useVolver()

  // React Router ya decodifica el parámetro; el trim cubre espacios sueltos.
  const nombreLibro = nombreCodificado?.trim() ?? ''
  const esAutorDeLibros = Boolean(nombreLibro)

  const [autor, setAutor] = useState(null) // { nombre }
  const [obras, setObras] = useState([])
  const [estado, setEstado] = useState('cargando') // cargando | listo | no-disponible | error
  const [error, setError] = useState(null)
  const [intento, setIntento] = useState(0)

  const [wiki, setWiki] = useState({ estado: 'cargando', datos: null })
  const [intentoWiki, setIntentoWiki] = useState(0)

  // Obras del autor que no están en el catálogo, desde Google Books.
  const [externas, setExternas] = useState({ estado: 'inactivo', obras: [] }) // inactivo | cargando | listo | error

  // Autor y obras.
  useEffect(() => {
    const controlador = new AbortController()
    const { signal } = controlador
    setEstado('cargando')
    setError(null)

    async function cargar() {
      if (esAutorDeLibros) {
        const obrasDelAutor = await obtenerObrasDeAutorDeLibros(nombreLibro, { signal })
        if (signal.aborted) return
        setAutor({ nombre: nombreLibro })
        setObras(obrasDelAutor)
        setEstado('listo')
        return
      }

      const datos = await obtenerAutorDePlataforma(idAutor, { signal })
      if (signal.aborted) return
      if (!datos) {
        setEstado('no-disponible')
        return
      }
      const obrasDelAutor = await obtenerObrasDeAutorDePlataforma(datos.id, { signal })
      if (signal.aborted) return
      setAutor({ nombre: datos.apodo, id: datos.id })
      setObras(obrasDelAutor)
      setEstado('listo')
    }

    cargar().catch((fallo) => {
      if (fallo.name === 'AbortError' || signal.aborted) return
      setError(fallo)
      setEstado('error')
    })
    return () => controlador.abort()
  }, [esAutorDeLibros, nombreLibro, idAutor, intento])

  // Wikipedia: solo para autores de libros, y aparte para no demorar las obras.
  useEffect(() => {
    if (!esAutorDeLibros) return
    const controlador = new AbortController()
    setWiki({ estado: 'cargando', datos: null })
    buscarAutorEnWikipedia(nombreLibro, { signal: controlador.signal })
      .then((datos) => !controlador.signal.aborted && setWiki({ estado: datos ? 'listo' : 'sin-info', datos }))
      .catch((fallo) => {
        if (fallo.name === 'AbortError' || controlador.signal.aborted) return
        setWiki({ estado: fallo instanceof WikipediaNoDisponible ? 'error' : 'sin-info', datos: null })
      })
    return () => controlador.abort()
  }, [esAutorDeLibros, nombreLibro, intentoWiki])

  // Google Books, como en el catálogo. Espera a tener las obras del catálogo
  // (para no repetirlas) y a Wikipedia (su wikidataId separa homónimos).
  const wikiResuelta = wiki.estado !== 'cargando'
  const wikidataId = wiki.datos?.wikidataId ?? null
  useEffect(() => {
    if (!esAutorDeLibros || estado !== 'listo' || !wikiResuelta) {
      setExternas({ estado: 'inactivo', obras: [] })
      return
    }
    const controlador = new AbortController()
    setExternas({ estado: 'cargando', obras: [] })
    buscarObrasExternasDeAutor(nombreLibro, { obrasLocales: obras, wikidataId, signal: controlador.signal })
      .then(({ obras: encontradas }) => {
        if (!controlador.signal.aborted) setExternas({ estado: 'listo', obras: encontradas })
      })
      .catch((fallo) => {
        if (fallo.name === 'AbortError' || controlador.signal.aborted) return
        setExternas({ estado: 'error', obras: [] })
      })
    return () => controlador.abort()
  }, [esAutorDeLibros, estado, wikiResuelta, wikidataId, nombreLibro, obras])

  // Primero las del catálogo (tienen valoraciones), después las de Google.
  const obrasMostradas = useMemo(() => [...obras, ...externas.obras], [obras, externas.obras])

  if (estado === 'cargando') {
    return (
      <div role="status" className="space-y-6 py-4">
        <BotonVolver />
        <p className="text-sm text-slate-400">Cargando el perfil del autor…</p>
        <div aria-hidden="true" className="space-y-3">
          <div className="h-8 w-1/3 animate-pulse rounded-sm bg-slate-800/60" />
          <div className="h-20 w-full animate-pulse rounded-sm bg-slate-800/40" />
        </div>
      </div>
    )
  }

  if (estado === 'no-disponible') {
    return (
      <div className="space-y-6 py-4">
        <BotonVolver />
        <div className="rounded-lg border border-dashed border-slate-700 p-10 text-center">
          <UserX aria-hidden="true" className="mx-auto size-7 text-slate-600" />
          <h1 className="mt-3 font-serif text-xl text-slate-200">Perfil no disponible</h1>
          <p className="mt-1 text-sm text-slate-500">
            El autor no existe o tiene su perfil privado.
          </p>
          <button type="button" onClick={volver} className={`mt-4 ${CLASES_BOTON}`}>
            <ArrowLeft aria-hidden="true" className="size-4" />
            Volver a la pantalla anterior
          </button>
        </div>
      </div>
    )
  }

  if (estado === 'error') {
    return (
      <div className="space-y-6 py-4">
        <BotonVolver />
        <div role="alert" className="rounded-lg border border-red-900/60 bg-red-950/30 p-8 text-center">
          <AlertCircle aria-hidden="true" className="mx-auto size-6 text-red-400" />
          <p className="mt-3 font-medium text-red-200">{error?.message ?? 'No pudimos cargar el perfil.'}</p>
          <button type="button" onClick={() => setIntento((n) => n + 1)} className={`mt-4 ${CLASES_BOTON_PRIMARIO}`}>
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  return (
    <article className="space-y-8 py-4">
      <BotonVolver />

      <header className="space-y-4 border-b border-(--color-brand-secondary)/25 pb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p
              className={`text-[0.65rem] font-semibold uppercase tracking-[0.14em] ${
                esAutorDeLibros ? 'text-(--color-brand-sand)' : 'text-(--color-brand-mint)'
              }`}
            >
              {esAutorDeLibros ? 'Autor' : 'Autor de la comunidad'}
            </p>
            <h1 className="mt-1 font-serif text-3xl leading-tight text-(--color-brand-cream)">{autor.nombre}</h1>
          </div>
          <div className="flex flex-wrap items-start gap-3">
            <BotonSeguir
              autor={
                esAutorDeLibros
                  ? { tipo: 'libro', nombre: autor.nombre, wikidataId }
                  : { tipo: 'plataforma', id: autor.id }
              }
              nombreVisible={autor.nombre}
            />
            <CopiarEnlace />
          </div>
        </div>

        {/* Foto y descripción solo para autores de libros (Wikipedia). De los
            autores de la plataforma la base guarda el apodo y nada más.
            TODO: si se quiere bio o foto propia, haría falta sumar columnas a
            lector_escritor (bio text, foto_url) y un bucket de Storage. */}
        {esAutorDeLibros && (
          <InformacionExterna nombre={autor.nombre} wiki={wiki} onReintentar={() => setIntentoWiki((n) => n + 1)} />
        )}
      </header>

      {/* Cuenta todas las obras que se listan; la valoración sale de las del
          catálogo, que son las únicas con reseñas. */}
      <PanelMetricas obras={obrasMostradas} />

      {/* key: al cambiar de autor, el filtro y la recomendación arrancan de cero. */}
      <SeccionObras
        key={idAutor ?? nombreLibro}
        obras={obrasMostradas}
        esAutorDeLibros={esAutorDeLibros}
        buscandoMas={esAutorDeLibros && (externas.estado === 'cargando' || !wikiResuelta)}
        errorMas={externas.estado === 'error'}
      />
    </article>
  )
}
