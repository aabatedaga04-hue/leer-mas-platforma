/**
 * Mis escritos (/mis-escritos): las obras que publicó el usuario, con
 * acciones para verlas, editarlas o eliminarlas, y el acceso a "Publicar nueva
 * obra". Solo cuentas lector_escritor activas (ver AccesoEscritor).
 */

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, Loader2, Pencil, Plus, PenLine, Trash2 } from 'lucide-react'

import AccesoEscritor, { AvisoCentrado } from './AccesoEscritor'
import { eliminarEscrito, obtenerMisEscritos } from './escritosApi'
import { formatearFecha } from './piezasObra'
import {
  CLASES_BOTON_PELIGRO,
  CLASES_BOTON_PRIMARIO,
  CLASES_BOTON_SECUNDARIO,
  CLASES_FOCO,
  Dialogo,
} from './piezasListas'

const ESTADOS = {
  publicada: null, // lo normal: no se marca
  oculta: 'Oculta',
  borrador: 'Borrador',
}

export default function MisEscritos() {
  return (
    <div className="space-y-6 py-4">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-(--color-brand-secondary)/25 pb-5">
        <div className="space-y-1.5">
          <h1 className="font-serif text-3xl text-(--color-brand-cream)">Mis escritos</h1>
          <p className="text-sm text-slate-400">Publicá tus textos y gestioná los que ya están en LEER+.</p>
        </div>
      </header>
      <AccesoEscritor>{(idUsuario) => <PanelEscritos idUsuario={idUsuario} />}</AccesoEscritor>
    </div>
  )
}

function PanelEscritos({ idUsuario }) {
  const [escritos, setEscritos] = useState(null)
  const [error, setError] = useState(null)
  const [intento, setIntento] = useState(0)
  const [aEliminar, setAEliminar] = useState(null)
  const [aviso, setAviso] = useState('')

  useEffect(() => {
    const controlador = new AbortController()
    setError(null)
    obtenerMisEscritos(idUsuario, { signal: controlador.signal })
      .then((datos) => !controlador.signal.aborted && setEscritos(datos))
      .catch((fallo) => {
        if (fallo.name === 'AbortError') return
        setError(fallo)
      })
    return () => controlador.abort()
  }, [idUsuario, intento])

  const alEliminar = useCallback((escrito) => {
    setEscritos((previos) => previos?.filter((e) => e.id !== escrito.id) ?? previos)
    setAEliminar(null)
    setAviso(`Se eliminó «${escrito.titulo}».`)
  }, [])

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/mis-escritos/nuevo" className={CLASES_BOTON_PRIMARIO}>
          <Plus aria-hidden="true" className="size-4" />
          Publicar nueva obra
        </Link>
        {/* Confirmaciones para lectores de pantalla (y a la vista). */}
        <p role="status" aria-live="polite" className="min-h-5 text-sm text-(--color-brand-mint)">
          {aviso}
        </p>
      </div>

      {error ? (
        <div role="alert" className="space-y-3 rounded-lg border border-red-900/60 bg-red-950/30 p-6 text-sm text-red-200">
          <p>{error.message}</p>
          <button type="button" onClick={() => setIntento((n) => n + 1)} className={CLASES_BOTON_SECUNDARIO}>
            Reintentar
          </button>
        </div>
      ) : escritos === null ? (
        <p role="status" className="flex items-center gap-2 py-10 text-sm text-slate-400">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          Cargando tus escritos…
        </p>
      ) : escritos.length === 0 ? (
        <AvisoCentrado icono={PenLine} titulo="Todavía no publicaste nada">
          <p>Cuando publiques una obra, va a aparecer acá y en el catálogo.</p>
        </AvisoCentrado>
      ) : (
        <ul className="divide-y divide-slate-800 border-y border-slate-800">
          {escritos.map((escrito) => (
            <li key={escrito.id} className="flex flex-wrap items-center gap-4 py-4">
              <div className="min-w-0 flex-1">
                <Link
                  to={`/obra/${escrito.id}`}
                  className={`rounded-sm font-serif text-lg text-slate-100 hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
                >
                  {escrito.titulo}
                </Link>
                <p className="mt-0.5 text-xs text-slate-500">
                  {[escrito.genero, formatearFecha(escrito.fechaPublicacion), ESTADOS[escrito.estado]]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Link to={`/mis-escritos/${escrito.id}/editar`} className={CLASES_BOTON_SECUNDARIO}>
                  <Pencil aria-hidden="true" className="size-4" />
                  Editar<span className="sr-only"> «{escrito.titulo}»</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setAviso('')
                    setAEliminar(escrito)
                  }}
                  className={CLASES_BOTON_SECUNDARIO}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                  Eliminar<span className="sr-only"> «{escrito.titulo}»</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {aEliminar && (
        <DialogoEliminar escrito={aEliminar} onCerrar={() => setAEliminar(null)} onEliminado={alEliminar} />
      )}
    </div>
  )
}

function DialogoEliminar({ escrito, onCerrar, onEliminado }) {
  const [eliminando, setEliminando] = useState(false)
  const [error, setError] = useState(null)

  const confirmar = async () => {
    if (eliminando) return
    setEliminando(true)
    setError(null)
    try {
      await eliminarEscrito(escrito.id)
      onEliminado(escrito)
    } catch (fallo) {
      setError(fallo.message)
      setEliminando(false)
    }
  }

  return (
    <Dialogo
      titulo="¿Eliminar este escrito?"
      descripcion={`«${escrito.titulo}» deja de estar en el catálogo, junto con sus reseñas y su lugar en las listas de otros lectores. No se puede deshacer.`}
      onCerrar={onCerrar}
      bloqueado={eliminando}
    >
      {error && (
        <p role="alert" className="mb-4 flex items-start gap-2 text-sm text-red-300">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" onClick={onCerrar} disabled={eliminando} className={CLASES_BOTON_SECUNDARIO} data-autofocus>
          Cancelar
        </button>
        <button type="button" onClick={confirmar} disabled={eliminando} className={CLASES_BOTON_PELIGRO}>
          {eliminando ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Trash2 aria-hidden="true" className="size-4" />}
          {eliminando ? 'Eliminando…' : 'Eliminar'}
        </button>
      </div>
    </Dialogo>
  )
}
