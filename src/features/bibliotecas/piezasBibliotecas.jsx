/**
 * Piezas visuales compartidas por las pantallas del módulo Bibliotecas, para
 * que las cinco se vean como parte de la misma aplicación.
 */

import { useEffect, useState } from 'react'
import { BookOpen, Loader2, Search } from 'lucide-react'

import { useDebounce } from '../contenido/useDebounce'

import { ETIQUETA_ESTADO_EJEMPLAR, ETIQUETA_ESTADO_PRESTAMO } from './bibliotecasApi'

export const CLASES_FOCO =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--color-brand-cream) focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

export const CLASES_CAMPO =
  `w-full rounded-md border border-slate-700 bg-slate-900/80 px-3 py-2 text-sm text-slate-100 ` +
  `placeholder:text-slate-500 ${CLASES_FOCO}`

export const CLASES_BOTON =
  `inline-flex items-center justify-center gap-2 rounded-full border border-slate-700 px-4 py-2 text-sm ` +
  `text-slate-300 transition-colors hover:border-(--color-brand-secondary) ` +
  `hover:text-(--color-brand-cream) disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${CLASES_FOCO}`

export const CLASES_BOTON_PRIMARIO =
  `inline-flex items-center justify-center gap-2 rounded-full bg-(--color-brand-primary) px-5 py-2 text-sm ` +
  `font-semibold text-white shadow-md transition-all hover:opacity-90 active:scale-95 ` +
  `disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${CLASES_FOCO}`

export function Encabezado({ etiqueta, titulo, descripcion }) {
  return (
    <header className="border-b border-slate-800 pb-5">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-(--color-brand-secondary)">{etiqueta}</p>
      <h1 className="mt-2 font-serif text-3xl text-(--color-brand-cream)">{titulo}</h1>
      {descripcion && <p className="mt-2 text-sm text-slate-400">{descripcion}</p>}
    </header>
  )
}

export function Tarjeta({ titulo, children, className = '' }) {
  return (
    <section className={`rounded-2xl border border-slate-800 bg-slate-900/60 p-5 ${className}`}>
      {titulo && <h2 className="mb-4 text-lg font-semibold text-white">{titulo}</h2>}
      {children}
    </section>
  )
}

export function Cargando({ texto = 'Cargando…' }) {
  return (
    <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400">
      <Loader2 aria-hidden="true" className="size-4 animate-spin" />
      {texto}
    </p>
  )
}

/** Mensaje de éxito (verde) o de error (rojo). */
export function Aviso({ exito, error }) {
  return (
    <>
      <p role="status" aria-live="polite" className="text-sm text-(--color-brand-mint)">
        {exito}
      </p>
      {error && (
        <p role="alert" className="rounded-md border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}
    </>
  )
}

export function Vacio({ children }) {
  return <p className="py-8 text-center text-sm text-slate-500">{children}</p>
}

const COLORES_ESTADO = {
  disponible: 'border-(--color-brand-mint)/40 bg-(--color-brand-mint)/15 text-(--color-brand-mint)',
  activo: 'border-(--color-brand-mint)/40 bg-(--color-brand-mint)/15 text-(--color-brand-mint)',
  aprobada: 'border-(--color-brand-mint)/40 bg-(--color-brand-mint)/15 text-(--color-brand-mint)',
  prestado: 'border-(--color-brand-sand)/40 bg-(--color-brand-sand)/15 text-(--color-brand-sand)',
  pendiente: 'border-(--color-brand-sand)/40 bg-(--color-brand-sand)/15 text-(--color-brand-sand)',
  en_reparacion: 'border-slate-600 bg-slate-800 text-slate-300',
  deteriorado: 'border-orange-800/60 bg-orange-950/50 text-orange-300',
  baja: 'border-slate-700 bg-slate-900 text-slate-500',
  devuelto: 'border-slate-600 bg-slate-800 text-slate-300',
  atrasado: 'border-red-800/60 bg-red-950/50 text-red-300',
  rechazada: 'border-red-800/60 bg-red-950/50 text-red-300',
}

const ETIQUETAS = {
  ...ETIQUETA_ESTADO_EJEMPLAR,
  ...ETIQUETA_ESTADO_PRESTAMO,
  pendiente: 'Pendiente',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
  baja: 'Dado de baja',
}

export function EstadoBadge({ estado }) {
  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${COLORES_ESTADO[estado] ?? COLORES_ESTADO.devuelto}`}
    >
      {ETIQUETAS[estado] ?? estado}
    </span>
  )
}

export function Portada({ url, titulo }) {
  if (!url) {
    return (
      <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded bg-slate-800 text-slate-500">
        <BookOpen aria-hidden="true" className="size-4" />
      </div>
    )
  }
  return <img src={url} alt={`Portada de ${titulo}`} className="h-14 w-10 shrink-0 rounded object-cover" />
}

/**
 * Campo de búsqueda con lista de resultados para elegir uno (libro, lector…).
 * `buscar(texto)` devuelve una promesa con `[{ id, ... }]`; `renderOpcion`
 * dibuja cada resultado.
 */
export function SelectorBusqueda({ id, etiqueta, placeholder, buscar, renderOpcion, seleccionado, onSeleccionar }) {
  const [texto, setTexto] = useState('')
  const textoRetrasado = useDebounce(texto)
  const [opciones, setOpciones] = useState([])
  const [buscando, setBuscando] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let vigente = true
    if (textoRetrasado.trim().length < 2) {
      setOpciones([])
      return undefined
    }
    setBuscando(true)
    setError(null)
    buscar(textoRetrasado)
      .then((resultado) => vigente && setOpciones(resultado))
      .catch((fallo) => vigente && setError(fallo.message))
      .finally(() => vigente && setBuscando(false))
    return () => {
      vigente = false
    }
  }, [textoRetrasado, buscar])

  if (seleccionado) {
    return (
      <div>
        <p className="mb-1 block text-xs text-slate-500">{etiqueta}</p>
        <div className="flex items-center justify-between gap-3 rounded-md border border-(--color-brand-mint)/40 bg-slate-900/80 px-3 py-2">
          <div className="min-w-0 text-sm text-slate-100">{renderOpcion(seleccionado)}</div>
          <button
            type="button"
            onClick={() => onSeleccionar(null)}
            className={`shrink-0 text-xs font-semibold text-slate-400 hover:text-white cursor-pointer ${CLASES_FOCO}`}
          >
            Cambiar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-slate-500">
        {etiqueta}
      </label>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
        <input
          id={id}
          value={texto}
          onChange={(evento) => setTexto(evento.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          className={`${CLASES_CAMPO} pl-9`}
        />
      </div>
      {buscando && <p className="mt-2 text-xs text-slate-500">Buscando…</p>}
      {error && <p role="alert" className="mt-2 text-xs text-red-300">{error}</p>}
      {!buscando && textoRetrasado.trim().length >= 2 && opciones.length === 0 && !error && (
        <p className="mt-2 text-xs text-slate-500">Sin resultados.</p>
      )}
      {opciones.length > 0 && (
        <ul className="mt-2 max-h-64 divide-y divide-slate-800 overflow-y-auto rounded-md border border-slate-800">
          {opciones.map((opcion) => (
            <li key={opcion.id}>
              <button
                type="button"
                onClick={() => {
                  onSeleccionar(opcion)
                  setTexto('')
                }}
                className={`w-full px-3 py-2 text-left text-sm text-slate-200 hover:bg-slate-800 cursor-pointer ${CLASES_FOCO}`}
              >
                {renderOpcion(opcion)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
