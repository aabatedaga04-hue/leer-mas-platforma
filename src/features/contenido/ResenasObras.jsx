/**
 * CU07 — Reseñas de una obra: listar, valorar y comentar.
 *
 * Vive dentro de la Ficha de Obra (CU04) y es dueño de todo lo que tiene que
 * ver con reseñas:
 *   - el resumen (promedio y cantidad exacta de reseñas activas);
 *   - la reseña propia, con edición y borrado (con confirmación), o el
 *     formulario de alta si todavía no reseñó;
 *   - la lista de reseñas de la comunidad, más recientes primero y paginada.
 *
 * CU01 todavía no está conectado a Supabase Auth: sin sesión, `perfil` es null
 * y el componente muestra la lista con una invitación a iniciar sesión.
 *
 * Obra no catalogada (ficha /obra/externa/:googleBooksId): no hay reseñas que
 * listar, pero un lector puede reseñarla igual. Al publicar, primero se
 * cataloga con `onCatalogar` (fn_catalogar_libro, idempotente: si alguien la
 * catalogó en el medio devuelve el id existente), después se inserta la
 * reseña sobre ese id y por último `onCatalogadaConResena(id)` lleva a la
 * ficha real. Si la reseña falla después de catalogar, la obra queda en el
 * catálogo (igual que con el botón "Agregar al catálogo") y reintentar es
 * seguro porque catalogar de nuevo devuelve el mismo id.
 *
 * Reglas de la base que el cliente refleja para no ofrecer acciones que van a
 * fallar: solo reseña una cuenta `lector_escritor` activa, una vez por obra
 * (UNIQUE), nunca sobre un escrito propio ni sobre una obra no publicada
 * (RLS de INSERT), y solo edita reseñas activas (RLS de UPDATE). El promedio
 * lo recalcula el trigger trg_resena_promedio.
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { AlertCircle, Loader2, MessageSquare, Pencil, Star, Trash2 } from 'lucide-react'

import {
  LARGO_MAXIMO_COMENTARIO,
  RESENAS_POR_PAGINA,
  eliminarResena,
  guardarResena,
  obtenerMiResena,
  obtenerPromedioObra,
  obtenerResenasDeObra,
} from './catalogoApi'
import { Estrellas, formatearFecha } from './piezasObra'

const CLASES_FOCO =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--color-brand-cream) focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

const CLASES_BOTON_PRIMARIO =
  `inline-flex items-center gap-2 rounded-full bg-(--color-brand-primary) px-5 py-2 text-sm ` +
  `font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed ` +
  `disabled:opacity-40 ${CLASES_FOCO}`

const CLASES_BOTON_SECUNDARIO =
  `inline-flex items-center gap-2 rounded-full border border-slate-700 px-4 py-2 text-sm ` +
  `text-slate-300 transition-colors hover:border-(--color-brand-secondary) ` +
  `hover:text-(--color-brand-cream) disabled:cursor-not-allowed disabled:opacity-40 ${CLASES_FOCO}`

const ETIQUETAS_NOTA = ['', 'Muy mala', 'Mala', 'Regular', 'Buena', 'Excelente']

const MENSAJE_ESTADO = {
  oculta:
    'Tu reseña fue ocultada por moderación y no es visible para la comunidad. No se puede editar, pero sí eliminar.',
  reportada:
    'Tu reseña fue reportada y está en revisión. Mientras tanto no es visible para la comunidad.',
}

function textoCantidad(total) {
  return total === 1 ? '1 reseña' : `${total} reseñas`
}

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

/**
 * Selector de 1 a 5 estrellas. Es un grupo de radios nativos: se recorre con
 * Tab, se elige con las flechas y el lector de pantalla anuncia cada opción.
 */
function SelectorEstrellas({ valor, onCambio, deshabilitado, idError }) {
  const nombre = useId()
  const [resaltado, setResaltado] = useState(0)
  const mostrado = resaltado || valor

  return (
    <fieldset disabled={deshabilitado} aria-describedby={idError}>
      <legend className="mb-1 text-sm text-slate-300">
        Tu calificación <span className="text-slate-500">(obligatoria)</span>
      </legend>
      <div className="flex items-center gap-3">
        <div className="flex" onMouseLeave={() => setResaltado(0)}>
          {[1, 2, 3, 4, 5].map((nota) => (
            <label
              key={nota}
              onMouseEnter={() => setResaltado(nota)}
              className="cursor-pointer rounded-sm p-0.5 has-focus-visible:ring-2 has-focus-visible:ring-(--color-brand-cream)"
            >
              <input
                type="radio"
                name={nombre}
                value={nota}
                checked={valor === nota}
                onChange={() => onCambio(nota)}
                className="sr-only"
              />
              <span className="sr-only">
                {nota} {nota === 1 ? 'estrella' : 'estrellas'}: {ETIQUETAS_NOTA[nota]}
              </span>
              <Star
                aria-hidden="true"
                size={26}
                className={
                  nota <= mostrado
                    ? 'fill-(--color-brand-cream) text-(--color-brand-cream)'
                    : 'text-slate-600'
                }
              />
            </label>
          ))}
        </div>
        <span aria-hidden="true" className="min-w-20 text-sm text-slate-400">
          {ETIQUETAS_NOTA[mostrado] ?? ''}
        </span>
      </div>
    </fieldset>
  )
}

function FormularioResena({ inicial, onGuardar, onCancelar }) {
  const idComentario = useId()
  const idAyuda = useId()
  const idError = useId()
  const [calificacion, setCalificacion] = useState(inicial?.calificacion ?? 0)
  const [comentario, setComentario] = useState(inicial?.comentario ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(null)

  const restantes = LARGO_MAXIMO_COMENTARIO - comentario.length

  const enviar = async (evento) => {
    evento.preventDefault()
    if (!calificacion) {
      setError('Elegí una calificación de 1 a 5 estrellas antes de publicar.')
      return
    }
    if (comentario.trim().length > LARGO_MAXIMO_COMENTARIO) {
      setError(`El comentario no puede superar los ${LARGO_MAXIMO_COMENTARIO} caracteres.`)
      return
    }
    setGuardando(true)
    setError(null)
    try {
      await onGuardar({ calificacion, comentario })
    } catch (fallo) {
      setError(fallo.message)
      setGuardando(false)
    }
  }

  return (
    <form
      onSubmit={enviar}
      noValidate
      aria-label={inicial ? 'Editar tu reseña' : 'Escribir una reseña'}
      className="space-y-4 border-l-2 border-(--color-brand-primary)/60 pl-4"
    >
      <SelectorEstrellas
        valor={calificacion}
        onCambio={(nota) => {
          setCalificacion(nota)
          setError(null)
        }}
        deshabilitado={guardando}
        idError={error ? idError : undefined}
      />

      <div>
        <label htmlFor={idComentario} className="mb-1 block text-sm text-slate-300">
          Comentario <span className="text-slate-500">(opcional)</span>
        </label>
        <textarea
          id={idComentario}
          value={comentario}
          onChange={(evento) => setComentario(evento.target.value)}
          maxLength={LARGO_MAXIMO_COMENTARIO}
          rows={4}
          disabled={guardando}
          aria-describedby={idAyuda}
          placeholder="¿Qué te pareció la obra?"
          className={`w-full max-w-2xl resize-y rounded-md border border-slate-700 bg-slate-900/80 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 ${CLASES_FOCO}`}
        />
        <p
          id={idAyuda}
          className={`mt-1 text-xs ${restantes < 100 ? 'text-amber-300/90' : 'text-slate-600'}`}
        >
          {restantes} caracteres disponibles de {LARGO_MAXIMO_COMENTARIO}.
        </p>
      </div>

      {error && (
        <p id={idError} role="alert" className="flex items-start gap-2 text-sm text-red-300">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={guardando} className={CLASES_BOTON_PRIMARIO}>
          {guardando && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
          {guardando ? 'Guardando…' : inicial ? 'Guardar cambios' : 'Publicar reseña'}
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
    </form>
  )
}

/** Una reseña de la lista. Fila con divisor, no tarjeta. */
function ItemResena({ resena }) {
  const fecha = formatearFecha(resena.fechaCreacion)
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-medium text-slate-200">
          {resena.autor ?? 'Lector de la comunidad'}
        </span>
        <Estrellas valor={resena.calificacion} tamano={12} mostrarNumero={false} />
        {fecha && (
          <time dateTime={resena.fechaCreacion} className="text-xs text-slate-500">
            {fecha}
          </time>
        )}
        {resena.fechaEdicion && <span className="text-xs text-slate-600">(editada)</span>}
      </div>
      {resena.comentario && (
        <p className="mt-2 max-w-2xl whitespace-pre-line leading-relaxed text-slate-400">
          {resena.comentario}
        </p>
      )}
    </li>
  )
}

function EsqueletoLista() {
  return (
    <div role="status" className="space-y-1">
      <span className="sr-only">Cargando reseñas…</span>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden="true" className="animate-pulse space-y-2 border-b border-slate-800 py-4">
          <div className="h-3.5 w-48 rounded-sm bg-slate-800/70" />
          <div className="h-3 w-full max-w-xl rounded-sm bg-slate-800/40" />
          <div className="h-3 w-2/3 max-w-md rounded-sm bg-slate-800/40" />
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

export default function ResenasObras({
  obra,
  perfil,
  haySesion,
  onPromedioCambiado,
  onCatalogar,
  onCatalogadaConResena,
  avisoInicial = '',
}) {
  const idTitulo = useId()
  const idObra = obra.id
  const estaCatalogada = Boolean(idObra)

  // ---- Lista y resumen ----
  const [resenas, setResenas] = useState([])
  const [total, setTotal] = useState(0)
  const [promedio, setPromedio] = useState(obra.promedioCalificacion ?? 0)
  // Sin catalogar no hay nada que cargar: la lista está vacía por definición.
  const [estadoLista, setEstadoLista] = useState(estaCatalogada ? 'cargando' : 'listo') // cargando | listo | error
  const [errorLista, setErrorLista] = useState(null)
  const [cargandoMas, setCargandoMas] = useState(false)
  const [errorMas, setErrorMas] = useState(null)
  const [intento, setIntento] = useState(0)

  // ---- Reseña propia ----
  const [miResena, setMiResena] = useState(null)
  const [estadoPropia, setEstadoPropia] = useState('inactivo') // inactivo | cargando | listo | error
  const [editando, setEditando] = useState(false)
  const [confirmandoBorrado, setConfirmandoBorrado] = useState(false)
  const [borrando, setBorrando] = useState(false)
  const [errorBorrado, setErrorBorrado] = useState(null)
  const [aviso, setAviso] = useState('')

  const refPropia = useRef(null)
  const refTitulo = useRef(null)

  const esLector = perfil?.tipo === 'lector_escritor'
  const cuentaActiva = perfil?.estado === 'activo'
  const esAutorPropio = Boolean(obra.idAutor) && obra.idAutor === perfil?.id
  // Una obra catalogada tiene que estar publicada (RLS de INSERT). Una no
  // catalogada se puede reseñar si la ficha sabe catalogarla: fn_catalogar_libro
  // la crea como 'publicada'.
  const obraAdmiteResenas = estaCatalogada ? obra.estado === 'publicada' : Boolean(onCatalogar)
  const puedeResenar = esLector && cuentaActiva && !esAutorPropio && obraAdmiteResenas

  useEffect(() => {
    setPromedio(obra.promedioCalificacion ?? 0)
  }, [obra.promedioCalificacion])

  // Aviso que llega desde la ficha externa tras catalogar y reseñar. Se pone
  // después de montar: una región aria-live que nace con texto no se anuncia.
  useEffect(() => {
    if (!avisoInicial) return
    const temporizador = setTimeout(() => setAviso(avisoInicial), 300)
    const limpieza = setTimeout(() => setAviso(''), 6000)
    return () => {
      clearTimeout(temporizador)
      clearTimeout(limpieza)
    }
  }, [avisoInicial])

  // Carga de la primera página. Se repite al reintentar.
  useEffect(() => {
    if (!idObra) return
    const controlador = new AbortController()
    const { signal } = controlador

    setEstadoLista('cargando')
    setErrorLista(null)
    setErrorMas(null)

    obtenerResenasDeObra(idObra, { signal })
      .then(({ resenas: pagina, total: cantidad }) => {
        if (signal.aborted) return
        setResenas(pagina)
        setTotal(cantidad)
        setEstadoLista('listo')
      })
      .catch((fallo) => {
        if (fallo.name === 'AbortError' || signal.aborted) return
        setErrorLista(fallo.message)
        setEstadoLista('error')
      })

    return () => controlador.abort()
  }, [idObra, intento])

  // Llegada desde la ficha externa tras reseñar: el foco va a la reseña
  // recién publicada en cuanto se carga, igual que tras guardar en esta ficha.
  useEffect(() => {
    if (avisoInicial && estadoPropia === 'listo' && miResena) {
      refPropia.current?.focus()
    }
    // Solo en la primera carga de la reseña propia, no en cada edición.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estadoPropia])

  // Reseña propia: solo para lectores. Incluye las moderadas, que la RLS le
  // deja ver a su autor.
  useEffect(() => {
    setMiResena(null)
    setEditando(false)
    setConfirmandoBorrado(false)
    setErrorBorrado(null)
    if (!idObra || !esLector) {
      setEstadoPropia('inactivo')
      return
    }

    const controlador = new AbortController()
    setEstadoPropia('cargando')
    obtenerMiResena(idObra, { signal: controlador.signal })
      .then((datos) => {
        if (controlador.signal.aborted) return
        setMiResena(datos)
        setEstadoPropia('listo')
      })
      .catch((fallo) => {
        if (fallo.name === 'AbortError' || controlador.signal.aborted) return
        setEstadoPropia('error')
      })
    return () => controlador.abort()
  }, [idObra, esLector, intento])

  /** Anuncia por aria-live y lo limpia solo. */
  const anunciar = useCallback((texto) => {
    setAviso(texto)
    setTimeout(() => setAviso(''), 5000)
  }, [])

  /**
   * Después de crear, editar o borrar: vuelve a la primera página y relee el
   * promedio que recalculó el trigger. Si falla, la acción ya se hizo: no se
   * reporta como error de la acción, solo queda la lista anterior.
   */
  const refrescarTrasCambio = useCallback(async () => {
    const [pagina, nuevoPromedio] = await Promise.all([
      obtenerResenasDeObra(idObra).catch(() => null),
      obtenerPromedioObra(idObra).catch(() => null),
    ])
    if (pagina) {
      setResenas(pagina.resenas)
      setTotal(pagina.total)
      setEstadoLista('listo')
    }
    if (nuevoPromedio !== null) {
      setPromedio(nuevoPromedio)
      onPromedioCambiado?.(nuevoPromedio)
    }
  }, [idObra, onPromedioCambiado])

  const guardar = async ({ calificacion, comentario }) => {
    // ---- Obra no catalogada: catalogar y reseñar en un paso ----
    if (!estaCatalogada) {
      const idNuevo = await onCatalogar()
      try {
        await guardarResena({ idObra: idNuevo, calificacion, comentario })
      } catch (fallo) {
        // 23505: ya tenía una reseña sobre esta obra (la catalogó y reseñó en
        // otra pestaña). No hay nada que publicar: se lo lleva a la ficha real,
        // donde la ve y puede editarla.
        if (fallo.cause?.code === '23505') {
          onCatalogadaConResena?.(idNuevo, 'Ya tenías una reseña de esta obra. Podés editarla acá.')
          return
        }
        throw fallo
      }
      onCatalogadaConResena?.(idNuevo, '¡Gracias! Agregamos la obra al catálogo y publicamos tu reseña.')
      return
    }

    const eraEdicion = Boolean(miResena)
    const guardada = await guardarResena({
      idObra,
      idResena: miResena?.id ?? null,
      calificacion,
      comentario,
    })
    setMiResena(guardada)
    setEditando(false)
    anunciar(eraEdicion ? 'Reseña actualizada.' : '¡Gracias! Tu reseña ya está publicada.')
    // El formulario desaparece: el foco pasa a la reseña recién guardada.
    requestAnimationFrame(() => refPropia.current?.focus())
    refrescarTrasCambio()
  }

  const borrar = async () => {
    setBorrando(true)
    setErrorBorrado(null)
    try {
      await eliminarResena(miResena.id)
      setMiResena(null)
      setConfirmandoBorrado(false)
      anunciar('Tu reseña fue eliminada.')
      requestAnimationFrame(() => refTitulo.current?.focus())
      refrescarTrasCambio()
    } catch (fallo) {
      setErrorBorrado(fallo.message)
    } finally {
      setBorrando(false)
    }
  }

  const cargarMas = async () => {
    setCargandoMas(true)
    setErrorMas(null)
    try {
      const { resenas: pagina, total: cantidad } = await obtenerResenasDeObra(idObra, {
        desde: resenas.length,
      })
      // Si entre páginas se publicó una reseña, la primera de esta página puede
      // repetir la última de la anterior: se descartan duplicados por id.
      setResenas((actuales) => {
        const vistos = new Set(actuales.map((r) => r.id))
        return [...actuales, ...pagina.filter((r) => !vistos.has(r.id))]
      })
      setTotal(cantidad)
    } catch (fallo) {
      setErrorMas(fallo.message)
    } finally {
      setCargandoMas(false)
    }
  }

  // La propia se muestra aparte, arriba. El total sí la cuenta si está activa.
  const resenasAjenas = resenas.filter((resena) => resena.idUsuario !== perfil?.id)
  const hayMas = resenas.length < total

  // ---------------------------------------------------------------------------
  // Bloque de participación: invitación, aviso, formulario o reseña propia
  // ---------------------------------------------------------------------------

  function renderParticipacion() {
    if (!haySesion) {
      return (
        <p className="flex items-center gap-2 text-sm text-slate-400">
          <MessageSquare aria-hidden="true" className="size-4 shrink-0 text-slate-500" />
          Iniciá sesión con tu cuenta de lector para calificar y comentar esta obra.
        </p>
      )
    }

    // Sesión iniciada pero el perfil todavía se está resolviendo.
    if (!perfil) return null

    if (!esLector) {
      return (
        <p className="text-sm text-slate-500">
          Las reseñas son para cuentas de lector o escritor.
        </p>
      )
    }

    if (estadoPropia === 'cargando') {
      return (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          Buscando tu reseña…
        </p>
      )
    }

    if (estadoPropia === 'error') {
      return (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-300">
          <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
          No pudimos comprobar si ya reseñaste esta obra.
          <button
            type="button"
            onClick={() => setIntento((n) => n + 1)}
            className={`rounded-sm underline underline-offset-2 hover:text-red-200 ${CLASES_FOCO}`}
          >
            Reintentar
          </button>
        </p>
      )
    }

    if (editando && miResena) {
      return (
        <FormularioResena
          inicial={miResena}
          onGuardar={guardar}
          onCancelar={() => setEditando(false)}
        />
      )
    }

    if (miResena) {
      const editable = miResena.estado === 'activa' && cuentaActiva
      // Borrar no exige reseña activa (resena_delete_propia): una reseña
      // moderada se puede retirar.
      const borrable = cuentaActiva
      const fecha = formatearFecha(miResena.fechaCreacion)

      return (
        <div
          ref={refPropia}
          tabIndex={-1}
          aria-label="Tu reseña"
          className={`border-l-2 border-(--color-brand-secondary)/60 pl-4 ${CLASES_FOCO}`}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-sm font-medium text-(--color-brand-cream)">Tu reseña</span>
            <Estrellas valor={miResena.calificacion} tamano={14} mostrarNumero={false} />
            {fecha && (
              <time dateTime={miResena.fechaCreacion} className="text-xs text-slate-500">
                {fecha}
              </time>
            )}
            {miResena.fechaEdicion && <span className="text-xs text-slate-600">(editada)</span>}
          </div>

          {miResena.comentario ? (
            <p className="mt-2 max-w-2xl whitespace-pre-line leading-relaxed text-slate-300">
              {miResena.comentario}
            </p>
          ) : (
            <p className="mt-2 text-sm italic text-slate-500">Calificaste sin comentario.</p>
          )}

          {MENSAJE_ESTADO[miResena.estado] && (
            <p className="mt-2 text-xs text-amber-300/90">{MENSAJE_ESTADO[miResena.estado]}</p>
          )}

          {!confirmandoBorrado && (editable || borrable) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {editable && (
                <button
                  type="button"
                  onClick={() => setEditando(true)}
                  className={CLASES_BOTON_SECUNDARIO}
                >
                  <Pencil aria-hidden="true" className="size-4" />
                  Editar
                </button>
              )}
              {borrable && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorBorrado(null)
                    setConfirmandoBorrado(true)
                  }}
                  className={CLASES_BOTON_SECUNDARIO}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                  Eliminar
                </button>
              )}
            </div>
          )}

          {/* Confirmación en línea: borrar no se puede deshacer. */}
          {confirmandoBorrado && (
            <div
              role="group"
              aria-label="Confirmar eliminación de tu reseña"
              className="mt-3 flex flex-wrap items-center gap-2"
            >
              <span className="text-sm text-slate-300">
                ¿Eliminar tu reseña? No se puede deshacer.
              </span>
              <button
                type="button"
                onClick={borrar}
                disabled={borrando}
                // El foco cae en "Cancelar" (la opción segura) por autoFocus abajo.
                className={`inline-flex items-center gap-2 rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${CLASES_FOCO}`}
              >
                {borrando && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
                {borrando ? 'Eliminando…' : 'Sí, eliminar'}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmandoBorrado(false)}
                disabled={borrando}
                className={CLASES_BOTON_SECUNDARIO}
              >
                Cancelar
              </button>
            </div>
          )}

          {errorBorrado && (
            <p role="alert" className="mt-2 text-sm text-red-300">
              {errorBorrado}
            </p>
          )}
        </div>
      )
    }

    // Todavía no reseñó.
    if (!puedeResenar) {
      let motivo = 'No podés reseñar esta obra.'
      if (!cuentaActiva) motivo = 'Tu cuenta tiene que estar activa para poder reseñar.'
      else if (esAutorPropio) motivo = 'No podés reseñar una obra de tu autoría.'
      else if (obra.estado !== 'publicada') motivo = 'Esta obra no está publicada y no admite reseñas.'
      return <p className="text-sm text-slate-500">{motivo}</p>
    }

    return <FormularioResena inicial={null} onGuardar={guardar} />
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const encabezado = (
    <h2
      id={idTitulo}
      ref={refTitulo}
      tabIndex={-1}
      className={`text-sm font-semibold uppercase tracking-wider text-slate-500 ${CLASES_FOCO} rounded-sm`}
    >
      Reseñas de la comunidad
    </h2>
  )

  return (
    <section aria-labelledby={idTitulo} className="space-y-5">
      {/* ---- Encabezado con resumen ---- */}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-(--color-brand-secondary)/25 pb-3">
        {encabezado}
        {estadoLista === 'listo' && (
          <p className="flex items-baseline gap-2 text-slate-300">
            {total > 0 ? (
              <>
                <span className="font-serif text-2xl leading-none text-(--color-brand-cream)">
                  {promedio.toFixed(1)}
                </span>
                <span className="sr-only">de 5 estrellas de promedio,</span>
                <Estrellas valor={promedio} tamano={14} mostrarNumero={false} />
                <span className="text-sm text-slate-500">· {textoCantidad(total)}</span>
              </>
            ) : (
              <span className="text-sm text-slate-500">Sin calificaciones todavía</span>
            )}
          </p>
        )}
      </div>

      {/* Obra no catalogada: se avisa qué va a pasar al reseñar, para que
          catalogarla no sea un efecto sorpresa. */}
      {!estaCatalogada && puedeResenar && (
        <p className="text-xs text-slate-500">
          Esta obra todavía no está en el catálogo de LEER+. Al publicar tu reseña la agregamos
          automáticamente.
        </p>
      )}

      {/* ---- Participación del usuario ---- */}
      {renderParticipacion()}

      {/* Región viva: confirma publicar, editar y eliminar. Siempre montada
          para que el lector de pantalla la registre antes del primer aviso. */}
      <p role="status" aria-live="polite" className="text-sm text-(--color-brand-mint)">
        {aviso}
      </p>

      {/* ---- Lista ---- */}
      {estadoLista === 'cargando' && <EsqueletoLista />}

      {estadoLista === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-900/60 bg-red-950/30 px-4 py-3">
          <AlertCircle aria-hidden="true" className="size-5 shrink-0 text-red-400" />
          <p className="flex-1 text-sm text-red-200">
            No pudimos cargar las reseñas. {errorLista}
          </p>
          <button
            type="button"
            onClick={() => setIntento((n) => n + 1)}
            className={CLASES_BOTON_SECUNDARIO}
          >
            Reintentar
          </button>
        </div>
      )}

      {estadoLista === 'listo' && total === 0 && (
        <p className="rounded-lg border border-dashed border-slate-800 px-4 py-6 text-center text-sm text-slate-500">
          Todavía nadie reseñó esta obra.{' '}
          {puedeResenar && !miResena
            ? 'Sé la primera persona en calificarla.'
            : !haySesion
              ? 'Iniciá sesión y sé la primera persona en calificarla.'
              : ''}
        </p>
      )}

      {estadoLista === 'listo' && resenasAjenas.length > 0 && (
        <div>
          {miResena && (
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-slate-600">
              Otras reseñas
            </h3>
          )}
          <ul className="divide-y divide-slate-800 border-t border-slate-800">
            {resenasAjenas.map((resena) => (
              <ItemResena key={resena.id} resena={resena} />
            ))}
          </ul>
        </div>
      )}

      {estadoLista === 'listo' && hayMas && (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">
            Mostrando {resenas.length} de {textoCantidad(total)}.
          </p>
          <button
            type="button"
            onClick={cargarMas}
            disabled={cargandoMas}
            className={CLASES_BOTON_SECUNDARIO}
          >
            {cargandoMas && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
            {cargandoMas
              ? 'Cargando…'
              : `Ver ${textoCantidad(Math.min(RESENAS_POR_PAGINA, total - resenas.length))} más`}
          </button>
          {errorMas && (
            <p role="alert" className="text-sm text-red-300">
              No se pudieron cargar más reseñas. {errorMas}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
