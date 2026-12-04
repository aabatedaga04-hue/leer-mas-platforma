/**
 * Piezas compartidas por CU06a (MisListas) y CU06b (AgregarALista).
 */

import { useEffect, useId, useRef, useState } from 'react'
import { AlertCircle, Loader2, X } from 'lucide-react'

import { LARGO_MAXIMO_NOMBRE_LISTA, validarNombreLista } from './listasApi'

export const CLASES_FOCO =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--color-brand-cream) focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

export const CLASES_BOTON_PRIMARIO =
  `inline-flex items-center justify-center gap-2 rounded-full bg-(--color-brand-primary) px-5 py-2 text-sm ` +
  `font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed ` +
  `disabled:opacity-40 ${CLASES_FOCO}`

export const CLASES_BOTON_SECUNDARIO =
  `inline-flex items-center justify-center gap-2 rounded-full border border-slate-700 px-4 py-2 text-sm ` +
  `text-slate-300 transition-colors hover:border-(--color-brand-secondary) ` +
  `hover:text-(--color-brand-cream) disabled:cursor-not-allowed disabled:opacity-40 ${CLASES_FOCO}`

export const CLASES_BOTON_PELIGRO =
  `inline-flex items-center justify-center gap-2 rounded-full bg-red-700 px-4 py-2 text-sm font-semibold ` +
  `text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${CLASES_FOCO}`

export const CLASES_CAMPO =
  `w-full rounded-md border border-slate-700 bg-slate-900/80 px-3 py-2 text-sm text-slate-100 ` +
  `placeholder:text-slate-600 aria-invalid:border-red-500/70 ${CLASES_FOCO}`

/**
 * Diálogo modal sobre <dialog> nativo: showModal() deja el fondo inerte,
 * mantiene el foco adentro y Escape dispara `cancel`. Al cerrarse devuelve el
 * foco al elemento que lo abrió.
 *
 * El foco inicial va al primer elemento marcado con `data-autofocus` (el
 * `autoFocus` de React corre antes de showModal, cuando el diálogo todavía no
 * es visible, y no tiene efecto).
 *
 * Se monta solo mientras está abierto: cerrar es desmontar.
 */
export function Dialogo({ titulo, descripcion, onCerrar, bloqueado = false, children }) {
  const refDialogo = useRef(null)
  const idTitulo = useId()
  const idDescripcion = useId()

  useEffect(() => {
    const dialogo = refDialogo.current
    const previo = document.activeElement
    if (!dialogo.open) dialogo.showModal()
    const inicial = dialogo.querySelector('[data-autofocus]')
    if (inicial) inicial.focus()

    return () => {
      if (dialogo.open) dialogo.close()
      if (previo instanceof HTMLElement && previo.isConnected) previo.focus()
    }
  }, [])

  const pedirCierre = () => {
    if (!bloqueado) onCerrar()
  }

  return (
    <dialog
      ref={refDialogo}
      aria-labelledby={idTitulo}
      aria-describedby={descripcion ? idDescripcion : undefined}
      onCancel={(evento) => {
        // Escape: se cierra desde React para mantener el estado sincronizado.
        evento.preventDefault()
        pedirCierre()
      }}
      onClick={(evento) => {
        // Click en el fondo: el target es el propio <dialog>, porque todo el
        // contenido está dentro del div interno.
        if (evento.target === refDialogo.current) pedirCierre()
      }}
      className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-slate-950/85 backdrop:backdrop-blur-sm"
    >
      <div className="relative p-6">
        <button
          type="button"
          onClick={pedirCierre}
          disabled={bloqueado}
          aria-label="Cerrar"
          className={`absolute right-4 top-4 grid size-9 place-items-center rounded-full text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:opacity-40 ${CLASES_FOCO}`}
        >
          <X aria-hidden="true" className="size-5" />
        </button>
        <h2 id={idTitulo} className="pr-12 font-serif text-2xl text-(--color-brand-cream)">
          {titulo}
        </h2>
        {descripcion && (
          <p id={idDescripcion} className="mt-2 pr-6 text-sm text-slate-400">
            {descripcion}
          </p>
        )}
        <div className="mt-5">{children}</div>
      </div>
    </dialog>
  )
}

/**
 * Formulario de un solo campo para crear o renombrar una lista. Valida antes
 * de enviar (vacío, largo, nombre reservado, repetido) y muestra el error de
 * la base si igual falla.
 */
export function FormularioNombreLista({
  etiqueta,
  textoBoton,
  textoGuardando,
  inicial = '',
  listasExistentes,
  idExcluido = null,
  onGuardar,
  onCancelar,
  autoFoco = false,
  enLinea = false,
  limpiarAlGuardar = true,
}) {
  const idCampo = useId()
  const idError = useId()
  const idAyuda = useId()
  const [nombre, setNombre] = useState(inicial)
  const [error, setError] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const refCampo = useRef(null)

  const enviar = async (evento) => {
    evento.preventDefault()
    const problema = validarNombreLista(nombre, listasExistentes, idExcluido)
    if (problema) {
      setError(problema)
      refCampo.current?.focus()
      return
    }
    setGuardando(true)
    setError(null)
    try {
      await onGuardar(nombre)
      // El formulario de alta queda montado: se limpia para la próxima. El de
      // renombrar se desmonta al cerrar el diálogo y conserva el texto.
      if (limpiarAlGuardar) setNombre('')
    } catch (fallo) {
      setError(fallo.message)
      refCampo.current?.focus()
    } finally {
      setGuardando(false)
    }
  }

  const restantes = LARGO_MAXIMO_NOMBRE_LISTA - nombre.length

  return (
    <form onSubmit={enviar} noValidate className="space-y-2">
      <label htmlFor={idCampo} className="block text-sm text-slate-300">
        {etiqueta}
      </label>
      <div className={enLinea ? 'flex flex-wrap gap-2' : 'space-y-3'}>
        <input
          ref={refCampo}
          id={idCampo}
          type="text"
          value={nombre}
          onChange={(evento) => {
            setNombre(evento.target.value)
            if (error) setError(null)
          }}
          maxLength={LARGO_MAXIMO_NOMBRE_LISTA}
          disabled={guardando}
          autoComplete="off"
          placeholder="Por ejemplo: Para leer en vacaciones"
          aria-invalid={error ? true : undefined}
          aria-describedby={`${idAyuda}${error ? ` ${idError}` : ''}`}
          data-autofocus={autoFoco ? '' : undefined}
          className={`${CLASES_CAMPO} ${enLinea ? 'min-w-0 flex-1 basis-56' : ''}`}
        />
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={guardando} className={CLASES_BOTON_PRIMARIO}>
            {guardando && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
            {guardando ? textoGuardando : textoBoton}
          </button>
          {onCancelar && (
            <button
              type="button"
              onClick={onCancelar}
              disabled={guardando}
              className={CLASES_BOTON_SECUNDARIO}
            >
              Cancelar
            </button>
          )}
        </div>
      </div>
      <p
        id={idAyuda}
        className={`text-xs ${restantes < 15 ? 'text-amber-300/90' : 'text-slate-600'}`}
      >
        Hasta {LARGO_MAXIMO_NOMBRE_LISTA} caracteres ({restantes} disponibles).
      </p>
      {error && (
        <p id={idError} role="alert" className="flex items-start gap-2 text-sm text-red-300">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
    </form>
  )
}
