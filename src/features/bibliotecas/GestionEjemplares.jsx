/**
 * CU08 — Gestionar Ejemplares (actor: Biblioteca).
 *
 * 1. Alta: obra del catálogo y su edición, código interno (único), ubicación y estado inicial.
 * 1.a Modificación: ubicación o estado (disponible, en reparación, deteriorado).
 * 1.b Eliminación: baja lógica con confirmación; no se permite si está prestado.
 * El estado "prestado" no se elige a mano: lo ponen préstamo y devolución (CU09).
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Library, Loader2, Pencil, Save, Trash2, X } from 'lucide-react'

import {
  ESTADO_EJEMPLAR,
  ESTADOS_ELEGIBLES,
  ETIQUETA_ESTADO_EJEMPLAR,
  actualizarEjemplar,
  buscarLibrosCatalogados,
  darDeBajaEjemplar,
  describirEdicion,
  listarEdiciones,
  listarEjemplaresPropios,
  registrarEjemplar,
} from './bibliotecasApi'
import {
  Aviso,
  CLASES_BOTON,
  CLASES_BOTON_PRIMARIO,
  CLASES_CAMPO,
  CLASES_FOCO,
  Cargando,
  Encabezado,
  EstadoBadge,
  Portada,
  SelectorBusqueda,
  Tarjeta,
  Vacio,
} from './piezasBibliotecas'
import { useCargaDatos } from './useCargaDatos'

function OpcionLibro(libro) {
  return (
    <span className="flex items-center gap-3">
      <Portada url={libro.portadaUrl} titulo={libro.titulo} />
      <span className="min-w-0">
        <span className="block truncate font-medium">{libro.titulo}</span>
        {libro.autor && <span className="block truncate text-xs text-slate-400">{libro.autor}</span>}
      </span>
    </span>
  )
}

function OpcionesEstado() {
  return ESTADOS_ELEGIBLES.map((valor) => (
    <option key={valor} value={valor}>
      {ETIQUETA_ESTADO_EJEMPLAR[valor]}
    </option>
  ))
}

/**
 * Un ejemplar es de una edición concreta. Al elegir el libro se cargan sus
 * ediciones: si hay una sola queda elegida; si hay varias, la biblioteca elige.
 */
function useEdiciones(libro) {
  const [ediciones, setEdiciones] = useState([])
  const [idEdicion, setIdEdicion] = useState('')
  const [error, setError] = useState(null)

  useEffect(() => {
    let vigente = true
    setEdiciones([])
    setIdEdicion('')
    setError(null)
    if (!libro) return undefined
    listarEdiciones(libro.id)
      .then((lista) => {
        if (!vigente) return
        setEdiciones(lista)
        if (lista.length === 1) setIdEdicion(String(lista[0].id))
      })
      .catch((fallo) => vigente && setError(fallo.message))
    return () => {
      vigente = false
    }
  }, [libro])

  return { ediciones, idEdicion, setIdEdicion, error }
}

function FormularioAlta({ onRegistrado }) {
  const [libro, setLibro] = useState(null)
  const { ediciones, idEdicion, setIdEdicion, error: errorEdiciones } = useEdiciones(libro)
  const [codigo, setCodigo] = useState('')
  const [ubicacion, setUbicacion] = useState('')
  const [estadoInicial, setEstadoInicial] = useState(ESTADO_EJEMPLAR.DISPONIBLE)
  const [guardando, setGuardando] = useState(false)
  const [exito, setExito] = useState(null)
  const [error, setError] = useState(null)

  const enviar = async (evento) => {
    evento.preventDefault()
    setGuardando(true)
    setExito(null)
    setError(null)
    try {
      await registrarEjemplar({ idEdicion: Number(idEdicion) || null, codigoInterno: codigo, ubicacion, estado: estadoInicial })
      setExito(`Ejemplar ${codigo.trim()} de "${libro.titulo}" registrado.`)
      setCodigo('')
      setUbicacion('')
      setEstadoInicial(ESTADO_EJEMPLAR.DISPONIBLE)
      setLibro(null)
      onRegistrado()
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Tarjeta titulo="Registrar un ejemplar">
      <form onSubmit={enviar} className="space-y-4">
        <SelectorBusqueda
          id="ejemplar-libro"
          etiqueta="Libro del catálogo"
          placeholder="Buscá por título (mínimo 2 letras)"
          buscar={buscarLibrosCatalogados}
          renderOpcion={OpcionLibro}
          seleccionado={libro}
          onSeleccionar={setLibro}
        />
        <p className="text-xs text-slate-500">
          ¿No aparece? Buscalo en el Catálogo y tocá «Agregar» para incorporarlo.
        </p>

        {libro && ediciones.length > 1 && (
          <div>
            <label htmlFor="ejemplar-edicion" className="mb-1 block text-xs text-slate-500">
              Edición *
            </label>
            <select
              id="ejemplar-edicion"
              value={idEdicion}
              onChange={(evento) => setIdEdicion(evento.target.value)}
              required
              className={CLASES_CAMPO}
            >
              <option value="">Elegí la edición del ejemplar…</option>
              {ediciones.map((edicion) => (
                <option key={edicion.id} value={edicion.id}>
                  {describirEdicion(edicion)}
                </option>
              ))}
            </select>
          </div>
        )}
        {libro && ediciones.length === 1 && (
          <p className="text-xs text-slate-400">Edición: {describirEdicion(ediciones[0])}</p>
        )}
        {errorEdiciones && <Aviso error={errorEdiciones} />}

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="ejemplar-codigo" className="mb-1 block text-xs text-slate-500">
              Código interno *
            </label>
            <input
              id="ejemplar-codigo"
              value={codigo}
              onChange={(evento) => setCodigo(evento.target.value)}
              required
              maxLength={50}
              placeholder="Ej.: BIB-000123"
              className={CLASES_CAMPO}
            />
          </div>
          <div>
            <label htmlFor="ejemplar-ubicacion" className="mb-1 block text-xs text-slate-500">
              Ubicación (opcional)
            </label>
            <input
              id="ejemplar-ubicacion"
              value={ubicacion}
              onChange={(evento) => setUbicacion(evento.target.value)}
              maxLength={150}
              placeholder="Ej.: Estante 4, sala B"
              className={CLASES_CAMPO}
            />
          </div>
          <div>
            <label htmlFor="ejemplar-estado" className="mb-1 block text-xs text-slate-500">
              Estado inicial *
            </label>
            <select
              id="ejemplar-estado"
              value={estadoInicial}
              onChange={(evento) => setEstadoInicial(evento.target.value)}
              className={CLASES_CAMPO}
            >
              <OpcionesEstado />
            </select>
          </div>
        </div>

        <button type="submit" disabled={guardando || !libro || !idEdicion} className={CLASES_BOTON_PRIMARIO}>
          {guardando ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <Library aria-hidden="true" className="size-4" />
          )}
          Registrar ejemplar
        </button>
        <Aviso exito={exito} error={error} />
      </form>
    </Tarjeta>
  )
}

function FilaEjemplar({ ejemplar, onGuardado }) {
  const [editando, setEditando] = useState(false)
  const [confirmandoBaja, setConfirmandoBaja] = useState(false)
  const [ubicacion, setUbicacion] = useState(ejemplar.ubicacion ?? '')
  const [estado, setEstado] = useState(ejemplar.estado)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(null)
  const prestado = ejemplar.estado === ESTADO_EJEMPLAR.PRESTADO

  const darDeBaja = async () => {
    setGuardando(true)
    setError(null)
    try {
      await darDeBajaEjemplar(ejemplar.id)
      onGuardado(`Ejemplar ${ejemplar.codigoInterno} de "${ejemplar.libro.titulo}" dado de baja.`)
    } catch (fallo) {
      setError(fallo.message)
      setConfirmandoBaja(false)
      setGuardando(false)
    }
  }

  const guardar = async () => {
    setGuardando(true)
    setError(null)
    try {
      await actualizarEjemplar(ejemplar.id, { ubicacion, estado })
      setEditando(false)
      onGuardado(`Ejemplar ${ejemplar.codigoInterno} actualizado.`)
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Portada url={ejemplar.libro.portadaUrl} titulo={ejemplar.libro.titulo} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-100">{ejemplar.libro.titulo}</p>
          <p className="text-xs text-slate-400">
            Código <span className="font-mono text-slate-300">{ejemplar.codigoInterno}</span>
            {!editando && ejemplar.ubicacion && <> · {ejemplar.ubicacion}</>}
            {ejemplar.libro.editorial && <> · {ejemplar.libro.editorial}</>}
          </p>
        </div>

        {editando ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Ubicación"
              value={ubicacion}
              onChange={(evento) => setUbicacion(evento.target.value)}
              maxLength={150}
              placeholder="Ubicación"
              className={`${CLASES_CAMPO} w-44`}
            />
            <select
              aria-label="Estado"
              value={estado}
              onChange={(evento) => setEstado(evento.target.value)}
              className={`${CLASES_CAMPO} w-40`}
            >
              <OpcionesEstado />
            </select>
            <button type="button" onClick={guardar} disabled={guardando} className={CLASES_BOTON}>
              {guardando ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Save aria-hidden="true" className="size-4" />}
              Guardar
            </button>
            <button
              type="button"
              onClick={() => {
                setEditando(false)
                setUbicacion(ejemplar.ubicacion ?? '')
                setEstado(ejemplar.estado)
                setError(null)
              }}
              aria-label="Cancelar edición"
              className={`rounded-full p-2 text-slate-400 hover:text-white cursor-pointer ${CLASES_FOCO}`}
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        ) : confirmandoBaja ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-300">¿Dar de baja este ejemplar?</span>
            <button
              type="button"
              onClick={darDeBaja}
              disabled={guardando}
              className={`${CLASES_BOTON_PRIMARIO} bg-red-700`}
            >
              {guardando && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
              Sí, dar de baja
            </button>
            <button
              type="button"
              onClick={() => setConfirmandoBaja(false)}
              disabled={guardando}
              className={`text-xs font-semibold text-slate-400 hover:text-white cursor-pointer ${CLASES_FOCO}`}
            >
              Cancelar
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <EstadoBadge estado={ejemplar.estado} />
            <button
              type="button"
              onClick={() => setEditando(true)}
              disabled={prestado}
              title={prestado ? 'Registrá la devolución para poder editarlo' : 'Editar'}
              className={CLASES_BOTON}
            >
              <Pencil aria-hidden="true" className="size-4" />
              Editar
            </button>
            <button
              type="button"
              onClick={() => {
                if (prestado) {
                  setError('No es posible eliminar un ejemplar que está prestado.')
                  return
                }
                setError(null)
                setConfirmandoBaja(true)
              }}
              className={CLASES_BOTON}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Dar de baja
            </button>
          </div>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
    </li>
  )
}

export default function GestionEjemplares() {
  const cargar = useCallback(() => listarEjemplaresPropios(), [])
  const { datos: ejemplares, cargando, error, recargar } = useCargaDatos(cargar)
  const [filtroTexto, setFiltroTexto] = useState('')
  const [filtroEstado, setFiltroEstado] = useState('')
  const [avisoInventario, setAvisoInventario] = useState(null)

  const alGuardar = (mensaje) => {
    setAvisoInventario(mensaje)
    recargar()
  }

  const visibles = useMemo(() => {
    const texto = filtroTexto.trim().toLowerCase()
    return (ejemplares ?? []).filter(
      (ejemplar) =>
        (!filtroEstado || ejemplar.estado === filtroEstado) &&
        (!texto ||
          ejemplar.libro.titulo.toLowerCase().includes(texto) ||
          ejemplar.codigoInterno.toLowerCase().includes(texto)),
    )
  }, [ejemplares, filtroTexto, filtroEstado])

  return (
    <div className="space-y-6">
      <Encabezado
        etiqueta="Bibliotecas · CU08"
        titulo="Gestionar ejemplares"
        descripcion="Registrá las copias físicas de tu biblioteca, mantené al día su ubicación y estado, o dalas de baja."
      />

      <FormularioAlta onRegistrado={recargar} />

      <Tarjeta titulo={`Inventario${ejemplares ? ` (${ejemplares.length})` : ''}`}>
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto]">
          <input
            aria-label="Filtrar por título o código"
            value={filtroTexto}
            onChange={(evento) => setFiltroTexto(evento.target.value)}
            placeholder="Filtrar por título o código"
            className={CLASES_CAMPO}
          />
          <select
            aria-label="Filtrar por estado"
            value={filtroEstado}
            onChange={(evento) => setFiltroEstado(evento.target.value)}
            className={CLASES_CAMPO}
          >
            <option value="">Todos los estados</option>
            {Object.entries(ETIQUETA_ESTADO_EJEMPLAR).map(([valor, etiqueta]) => (
              <option key={valor} value={valor}>
                {etiqueta}
              </option>
            ))}
          </select>
        </div>

        <Aviso exito={avisoInventario} />
        {cargando && <Cargando texto="Cargando ejemplares…" />}
        {error && <Aviso error={error} />}
        {!cargando && !error && visibles.length === 0 && (
          <Vacio>
            {ejemplares?.length ? 'Ningún ejemplar coincide con el filtro.' : 'Todavía no registraste ejemplares.'}
          </Vacio>
        )}
        {!cargando && !error && visibles.length > 0 && (
          <ul className="divide-y divide-slate-800">
            {visibles.map((ejemplar) => (
              <FilaEjemplar key={`${ejemplar.id}-${ejemplar.estado}-${ejemplar.ubicacion}`} ejemplar={ejemplar} onGuardado={alGuardar} />
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  )
}
