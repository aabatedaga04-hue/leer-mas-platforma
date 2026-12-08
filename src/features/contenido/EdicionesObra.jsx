/**
 * CU04 — Ediciones de un libro.
 *
 * La obra es una sola ("El conde de Montecristo"); cada edición es una
 * publicación concreta (editorial, año, ISBN, idioma). La ficha muestra todas
 * las conocidas, a cualquiera que la mire:
 *   - las del catálogo (tabla edicion), si la obra ya está catalogada;
 *   - si no, las que agrupó el buscador para esa obra;
 *   - más las que aparezcan en Google Books (sin filtro de idioma), que se
 *     buscan solas al abrir la ficha.
 *
 * Sumar una edición al catálogo es interno: el botón "Agregar" lo ven las
 * cuentas institucionales activas en obras ya catalogadas, nunca los lectores.
 */

import { useEffect, useState } from 'react'
import { BookCopy, Loader2, Plus } from 'lucide-react'

import { agregarEdicion, buscarOtrasEdiciones, describirEdicion } from './catalogoApi'

const CLASES_FOCO =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--color-brand-cream) focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

const CLASES_BOTON =
  `inline-flex items-center justify-center gap-2 rounded-full border border-slate-700 px-3 py-1.5 text-xs ` +
  `text-slate-300 transition-colors hover:border-(--color-brand-secondary) ` +
  `hover:text-(--color-brand-cream) disabled:cursor-not-allowed disabled:opacity-40 ${CLASES_FOCO}`

function nombreDeIdioma(codigo) {
  if (!codigo) return null
  try {
    return new Intl.DisplayNames(['es'], { type: 'language' }).of(codigo) ?? codigo
  } catch {
    return codigo
  }
}

/** Año de una edición, venga del catálogo (anio) o de Google (fechaPublicacion). */
function anioDe(edicion) {
  return edicion.anio ?? (Number.parseInt(edicion.fechaPublicacion, 10) || null)
}

/** Portada chica, con un bloque neutro si la edición no tiene. */
function Miniatura({ url }) {
  if (!url) {
    return (
      <div aria-hidden="true" className="flex h-12 w-8 shrink-0 items-center justify-center rounded-sm bg-slate-800/70">
        <BookCopy className="size-3.5 text-slate-600" />
      </div>
    )
  }
  return <img src={url} alt="" loading="lazy" className="h-12 w-8 shrink-0 rounded-sm object-cover" />
}

function FilaEdicion({ edicion, tituloObra, children }) {
  // Todas muestran su título, aunque coincida con el de la obra: así la
  // lista es pareja y se distinguen las traducciones de un vistazo.
  const titulo = edicion.titulo || tituloObra
  const detalle = [
    describirEdicion({ ...edicion, anio: anioDe(edicion) }),
    nombreDeIdioma(edicion.idioma),
    edicion.cantidadPaginas > 0 && `${edicion.cantidadPaginas} p.`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <li className="flex items-center gap-2.5 py-1.5">
      <Miniatura url={edicion.portadaUrl} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-serif text-sm text-(--color-brand-cream)" title={titulo}>
          {titulo}
        </p>
        <p className="truncate text-xs text-slate-400" title={detalle}>
          {detalle}
        </p>
      </div>
      {children}
    </li>
  )
}

/**
 * @param obra             la obra de la ficha (id null si no está catalogada)
 * @param ediciones        ediciones del catálogo (null mientras cargan)
 * @param volumenExterno   volumen de Google de una obra no catalogada
 */
export default function EdicionesObra({ obra, ediciones, volumenExterno, perfil, onEdicionAgregada }) {
  const estaCatalogada = obra.id !== null

  // Las conocidas de entrada. En una obra no catalogada, las que el buscador
  // ya había agrupado (o al menos la del volumen).
  const conocidas = estaCatalogada
    ? ediciones
    : volumenExterno
      ? volumenExterno.ediciones?.length
        ? volumenExterno.ediciones
        : [volumenExterno]
      : null
  // Las ediciones sin portada no se listan. Siguen sirviendo para descartar
  // repetidas en la búsqueda de otras ediciones y, si son del catálogo, para
  // registrar ejemplares (el selector de AccionesObra las muestra todas).
  const base = conocidas?.filter((edicion) => edicion.portadaUrl) ?? null

  const [otras, setOtras] = useState([])
  const [buscando, setBuscando] = useState(false)
  const [agregando, setAgregando] = useState(null) // googleBooksId en curso
  const [aviso, setAviso] = useState('')
  const [errorAlta, setErrorAlta] = useState(null)

  const puedeSumar =
    estaCatalogada && Boolean(perfil?.tipo) && perfil.tipo !== 'lector_escritor' && perfil.estado === 'activo'

  // Se busca una vez por obra, cuando ya se sabe cuáles hay. No depende de
  // `base` en sí (cambia de identidad al sumar una edición) sino de que esté.
  const baseLista = base !== null
  const claveObra = obra.id ?? obra.googleBooksId
  useEffect(() => {
    if (!baseLista) return
    const controlador = new AbortController()
    setBuscando(true)
    buscarOtrasEdiciones(obra, conocidas, { signal: controlador.signal })
      .then((encontradas) => !controlador.signal.aborted && setOtras(encontradas))
      // Sin Google la ficha muestra igual las que ya conoce.
      .catch(() => !controlador.signal.aborted && setOtras([]))
      .finally(() => !controlador.signal.aborted && setBuscando(false))
    return () => controlador.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveObra, baseLista])

  if (base === null) return null

  const sumar = async (volumen) => {
    setAgregando(volumen.googleBooksId)
    setErrorAlta(null)
    setAviso('')
    try {
      await agregarEdicion(obra.id, volumen)
      setOtras((actual) => actual.filter((v) => v.googleBooksId !== volumen.googleBooksId))
      setAviso('Edición agregada al catálogo.')
      onEdicionAgregada?.()
    } catch (fallo) {
      setErrorAlta(fallo.message)
    } finally {
      setAgregando(null)
    }
  }

  // Si una edición se sumó recién, deja de figurar entre las "otras".
  const idsBase = new Set(conocidas.map((e) => e.googleBooksId).filter(Boolean))
  const otrasVisibles = otras.filter((v) => !idsBase.has(v.googleBooksId))
  const total = base.length + otrasVisibles.length

  // Ninguna con portada (y Google ya respondió): la sección no se muestra.
  if (total === 0 && !buscando) return null

  return (
    <section aria-labelledby="titulo-ediciones">
      <h2 id="titulo-ediciones" className="mb-2 text-sm font-semibold uppercase tracking-wider text-slate-500">
        {total === 0 ? 'Ediciones' : total === 1 ? 'Edición' : `${total} ediciones`}
      </h2>

      {/* Altura máxima con barra propia: con muchas ediciones la ficha no se
          estira. tabIndex permite desplazarla con el teclado. */}
      <ul
        tabIndex={0}
        aria-labelledby="titulo-ediciones"
        hidden={total === 0}
        className={`max-h-72 max-w-2xl divide-y divide-slate-800 overflow-y-auto overscroll-contain rounded-lg border border-slate-800 bg-slate-900/40 px-3 [scrollbar-color:var(--color-brand-secondary)_transparent] [scrollbar-width:thin] ${CLASES_FOCO}`}
      >
        {base.map((edicion) => (
          <FilaEdicion key={edicion.id ?? edicion.googleBooksId} edicion={edicion} tituloObra={obra.titulo}>
            {puedeSumar && <span className="text-xs text-(--color-brand-mint)">En el catálogo</span>}
          </FilaEdicion>
        ))}
        {otrasVisibles.map((volumen) => (
          <FilaEdicion key={volumen.googleBooksId} edicion={volumen} tituloObra={obra.titulo}>
            {puedeSumar && (
              <button
                type="button"
                onClick={() => sumar(volumen)}
                disabled={agregando !== null}
                aria-label={`Agregar al catálogo la edición ${describirEdicion({
                  ...volumen,
                  anio: anioDe(volumen),
                })}`}
                className={CLASES_BOTON}
              >
                {agregando === volumen.googleBooksId ? (
                  <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                ) : (
                  <Plus aria-hidden="true" className="size-3.5" />
                )}
                Agregar
              </button>
            )}
          </FilaEdicion>
        ))}
      </ul>

      <div className="mt-2 max-w-2xl space-y-1">
        {buscando && (
          <p role="status" className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
            Buscando más ediciones…
          </p>
        )}
        <p role="status" aria-live="polite" className="text-sm text-(--color-brand-mint)">
          {aviso}
        </p>
        {errorAlta && (
          <p role="alert" className="text-sm text-red-300">
            {errorAlta}
          </p>
        )}
      </div>
    </section>
  )
}
