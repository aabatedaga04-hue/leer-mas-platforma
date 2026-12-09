/**
 * CU06a — Gestionar mis listas: ver, crear, renombrar y eliminar listas
 * personales, y ver (y depurar) las obras de cada una.
 *
 * El usuario sale de useAuth (CU01), no de una consulta propia. Sin sesión se
 * invita a ingresar en lugar de redirigir, para que quede claro qué es esta
 * pantalla. Solo las cuentas `lector_escritor` activas pueden tener listas:
 * la FK de lista_personal apunta a lector_escritor y la RLS exige cuenta
 * activa (ver listasApi.js).
 *
 * La lista abierta va en la URL (?lista=ID) para que se pueda volver a ella
 * con "atrás" o compartir el enlace propio.
 *
 * TODO(schema): sin columnas de descripción ni visibilidad, la pantalla solo
 * gestiona el nombre y todas las listas son privadas.
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  BookMarked,
  Heart,
  ListPlus,
  Loader2,
  LogIn,
  Pencil,
  Trash2,
  X,
} from 'lucide-react'

import { useAuth } from '../usuarios/useAuth'
import {
  crearLista,
  eliminarLista,
  obtenerMisListas,
  obtenerObrasDeLista,
  quitarObraDeLista,
  renombrarLista,
  textoCantidadObras,
} from './listasApi'
import {
  CLASES_BOTON_PELIGRO,
  CLASES_BOTON_PRIMARIO,
  CLASES_BOTON_SECUNDARIO,
  CLASES_FOCO,
  Dialogo,
  FormularioNombreLista,
} from './piezasListas'
import { PortadaObra, formatearFecha } from './piezasObra'

function ordenarListas(listas) {
  const resto = listas
    .filter((lista) => !lista.esFavoritos)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
  return [...listas.filter((lista) => lista.esFavoritos), ...resto]
}

/** Región viva que se limpia sola. Siempre montada, para que se anuncie. */
function useAviso() {
  const [aviso, setAviso] = useState('')
  const temporizador = useRef(null)
  const anunciar = useCallback((texto) => {
    clearTimeout(temporizador.current)
    setAviso(texto)
    temporizador.current = setTimeout(() => setAviso(''), 5000)
  }, [])
  useEffect(() => () => clearTimeout(temporizador.current), [])
  return [aviso, anunciar]
}

// ---------------------------------------------------------------------------
// Estados previos al panel
// ---------------------------------------------------------------------------

function Encabezado() {
  return (
    <header className="space-y-1 border-b border-(--color-brand-secondary)/25 pb-4">
      <h1 className="font-serif text-3xl text-(--color-brand-cream)">Mis listas</h1>
      <p className="text-sm text-slate-400">
        Armá colecciones de obras para leer, releer o recomendar.
      </p>
    </header>
  )
}

function AvisoCentrado({ icono: Icono, titulo, children }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-700 p-10 text-center">
      <Icono aria-hidden="true" className="mx-auto size-7 text-slate-600" />
      <h2 className="mt-3 font-serif text-xl text-slate-200">{titulo}</h2>
      <div className="mt-2 space-y-4 text-sm text-slate-400">{children}</div>
    </div>
  )
}

export default function MisListas() {
  const { cargando, estaAutenticado, estaActivo, perfil, usuarioAuth, error } = useAuth()

  let contenido
  if (cargando) {
    contenido = (
      <p role="status" className="flex items-center gap-2 py-10 text-sm text-slate-400">
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        Comprobando la sesión…
      </p>
    )
  } else if (!estaAutenticado) {
    contenido = (
      <AvisoCentrado icono={LogIn} titulo="Iniciá sesión para ver tus listas">
        <p>Tus listas son personales: necesitamos saber quién sos para mostrártelas.</p>
        <Link
          to="/ingresar"
          state={{ desde: '/mis-listas' }}
          className={`${CLASES_BOTON_PRIMARIO} inline-flex`}
        >
          Ingresar o registrarme
        </Link>
      </AvisoCentrado>
    )
  } else if (error && !perfil) {
    contenido = (
      <div role="alert" className="rounded-lg border border-red-900/60 bg-red-950/30 p-6 text-sm text-red-200">
        No pudimos cargar tu perfil. {error.message}
      </div>
    )
  } else if (!estaActivo) {
    contenido = (
      <AvisoCentrado icono={AlertCircle} titulo="Tu cuenta todavía no está activa">
        <p>Vas a poder crear listas cuando confirmes tu correo y la cuenta quede activa.</p>
      </AvisoCentrado>
    )
  } else if (perfil?.tipo_usuario !== 'lector_escritor') {
    // TODO(schema): lista_personal.id_usuario referencia lector_escritor. Si
    // CU06 debe valer para bibliotecas, editoriales o administradores, la FK
    // tiene que pasar a usuario (ver GAPS).
    contenido = (
      <AvisoCentrado icono={BookMarked} titulo="Las listas son para lectores y escritores">
        <p>Tu tipo de cuenta no tiene listas personales.</p>
      </AvisoCentrado>
    )
  } else {
    contenido = <PanelListas idUsuario={usuarioAuth.id} />
  }

  return (
    <div className="space-y-6 py-4">
      <Encabezado />
      {contenido}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Panel principal
// ---------------------------------------------------------------------------

function PanelListas({ idUsuario }) {
  const [listas, setListas] = useState([])
  const [estado, setEstado] = useState('cargando') // cargando | listo | error
  const [errorCarga, setErrorCarga] = useState(null)
  const [intento, setIntento] = useState(0)
  const [dialogo, setDialogo] = useState(null) // { tipo: 'renombrar' | 'eliminar', lista }
  const [aviso, anunciar] = useAviso()
  const [parametros, setParametros] = useSearchParams()
  const refTituloDetalle = useRef(null)
  const refTituloListas = useRef(null)
  const idTituloListas = useId()

  const idSeleccionada = Number(parametros.get('lista')) || null
  const seleccionada = listas.find((lista) => lista.id === idSeleccionada) ?? null

  useEffect(() => {
    const controlador = new AbortController()
    setEstado('cargando')
    setErrorCarga(null)
    obtenerMisListas(idUsuario, { signal: controlador.signal })
      .then((datos) => {
        if (controlador.signal.aborted) return
        setListas(datos)
        setEstado('listo')
      })
      .catch((fallo) => {
        if (fallo.name === 'AbortError' || controlador.signal.aborted) return
        setErrorCarga(fallo.message)
        setEstado('error')
      })
    return () => controlador.abort()
  }, [idUsuario, intento])

  const seleccionar = useCallback(
    (idLista, { reemplazar = false } = {}) => {
      setParametros(idLista ? { lista: String(idLista) } : {}, { replace: reemplazar })
    },
    [setParametros],
  )

  const crear = async (nombre) => {
    const nueva = await crearLista(idUsuario, nombre)
    setListas((actuales) => ordenarListas([...actuales, nueva]))
    seleccionar(nueva.id)
    anunciar(`Creaste la lista "${nueva.nombre}". Ya podés agregarle obras desde el catálogo.`)
  }

  const renombrar = async (nombre) => {
    const { lista } = dialogo
    const nuevoNombre = await renombrarLista(lista.id, nombre)
    setListas((actuales) =>
      ordenarListas(actuales.map((l) => (l.id === lista.id ? { ...l, nombre: nuevoNombre } : l))),
    )
    setDialogo(null)
    anunciar(`La lista "${lista.nombre}" ahora se llama "${nuevoNombre}".`)
  }

  const eliminada = (lista) => {
    setListas((actuales) => actuales.filter((l) => l.id !== lista.id))
    setDialogo(null)
    if (idSeleccionada === lista.id) seleccionar(null, { reemplazar: true })
    anunciar(`Eliminaste la lista "${lista.nombre}".`)
    // El elemento con foco desapareció: se lo lleva a un lugar estable.
    requestAnimationFrame(() => refTituloListas.current?.focus())
  }

  const cambiarCantidad = useCallback((idLista, delta) => {
    setListas((actuales) =>
      actuales.map((l) => (l.id === idLista ? { ...l, cantidad: Math.max(0, l.cantidad + delta) } : l)),
    )
  }, [])

  return (
    <div className="space-y-6">
      <section aria-label="Crear una lista" className="max-w-xl">
        <FormularioNombreLista
          etiqueta="Nombre de la nueva lista"
          textoBoton="Crear lista"
          textoGuardando="Creando…"
          listasExistentes={listas}
          onGuardar={crear}
          enLinea
        />
      </section>

      <p role="status" aria-live="polite" className="min-h-5 text-sm text-(--color-brand-mint)">
        {aviso}
      </p>

      {estado === 'cargando' && (
        <div role="status" className="space-y-2">
          <span className="sr-only">Cargando tus listas…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden="true" className="h-12 w-full max-w-xs animate-pulse rounded-md bg-slate-800/60" />
          ))}
        </div>
      )}

      {estado === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-900/60 bg-red-950/30 px-4 py-3">
          <AlertCircle aria-hidden="true" className="size-5 shrink-0 text-red-400" />
          <p className="flex-1 text-sm text-red-200">No pudimos cargar tus listas. {errorCarga}</p>
          <button type="button" onClick={() => setIntento((n) => n + 1)} className={CLASES_BOTON_SECUNDARIO}>
            Reintentar
          </button>
        </div>
      )}

      {estado === 'listo' && listas.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500">
          Todavía no tenés listas. Creá la primera con el formulario de arriba, o desde la ficha
          de cualquier obra con el botón “Agregar a lista”.
        </p>
      )}

      {estado === 'listo' && listas.length > 0 && (
        <div className="grid gap-8 md:grid-cols-[18rem_1fr]">
          <nav aria-labelledby={idTituloListas}>
            <h2
              id={idTituloListas}
              ref={refTituloListas}
              tabIndex={-1}
              className={`mb-2 rounded-sm text-sm font-semibold uppercase tracking-wider text-slate-500 ${CLASES_FOCO}`}
            >
              {listas.length === 1 ? '1 lista' : `${listas.length} listas`}
            </h2>
            <ul className="space-y-1">
              {listas.map((lista) => {
                const activa = lista.id === idSeleccionada
                return (
                  <li key={lista.id}>
                    <button
                      type="button"
                      aria-current={activa ? 'true' : undefined}
                      onClick={() => {
                        seleccionar(lista.id)
                        requestAnimationFrame(() => refTituloDetalle.current?.focus())
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-left text-sm transition-colors ${CLASES_FOCO} ${
                        activa
                          ? 'border-(--color-brand-primary)/70 bg-(--color-brand-primary)/15 text-(--color-brand-cream)'
                          : 'border-slate-800 text-slate-300 hover:border-(--color-brand-secondary)/50 hover:bg-slate-900/60'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {lista.esFavoritos && (
                          <Heart aria-hidden="true" className="size-4 shrink-0 fill-(--color-brand-primary) text-(--color-brand-primary)" />
                        )}
                        <span className="truncate">{lista.nombre}</span>
                      </span>
                      <span className="shrink-0 text-xs text-slate-500">
                        {textoCantidadObras(lista.cantidad)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </nav>

          <div className="min-w-0">
            {seleccionada ? (
              <DetalleLista
                key={seleccionada.id}
                lista={seleccionada}
                refTitulo={refTituloDetalle}
                onRenombrar={() => setDialogo({ tipo: 'renombrar', lista: seleccionada })}
                onEliminar={() => setDialogo({ tipo: 'eliminar', lista: seleccionada })}
                onCantidadCambiada={cambiarCantidad}
                anunciar={anunciar}
              />
            ) : (
              <p className="rounded-lg border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500">
                {idSeleccionada
                  ? 'Esa lista ya no existe. Elegí otra de la columna.'
                  : 'Elegí una lista para ver sus obras.'}
              </p>
            )}
          </div>
        </div>
      )}

      {dialogo?.tipo === 'renombrar' && (
        <Dialogo titulo="Renombrar lista" onCerrar={() => setDialogo(null)}>
          <FormularioNombreLista
            etiqueta="Nuevo nombre"
            textoBoton="Guardar nombre"
            textoGuardando="Guardando…"
            inicial={dialogo.lista.nombre}
            listasExistentes={listas}
            idExcluido={dialogo.lista.id}
            onGuardar={renombrar}
            onCancelar={() => setDialogo(null)}
            autoFoco
            limpiarAlGuardar={false}
          />
        </Dialogo>
      )}

      {dialogo?.tipo === 'eliminar' && (
        <DialogoEliminar
          lista={dialogo.lista}
          onCancelar={() => setDialogo(null)}
          onEliminada={eliminada}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Confirmación de borrado
// ---------------------------------------------------------------------------

function DialogoEliminar({ lista, onCancelar, onEliminada }) {
  const [borrando, setBorrando] = useState(false)
  const [error, setError] = useState(null)

  const confirmar = async () => {
    setBorrando(true)
    setError(null)
    try {
      await eliminarLista(lista.id)
      onEliminada(lista)
    } catch (fallo) {
      setError(fallo.message)
      setBorrando(false)
    }
  }

  return (
    <Dialogo
      titulo={`¿Eliminar "${lista.nombre}"?`}
      descripcion={
        lista.cantidad > 0
          ? `También se quitan las ${textoCantidadObras(lista.cantidad)} que tiene guardadas. Las obras siguen en el catálogo. Esta acción no se puede deshacer.`
          : 'La lista está vacía. Esta acción no se puede deshacer.'
      }
      onCerrar={onCancelar}
      bloqueado={borrando}
    >
      {error && (
        <p role="alert" className="mb-4 flex items-start gap-2 text-sm text-red-300">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {/* El foco inicial va a la opción segura. */}
        <button type="button" data-autofocus onClick={onCancelar} disabled={borrando} className={CLASES_BOTON_SECUNDARIO}>
          Cancelar
        </button>
        <button type="button" onClick={confirmar} disabled={borrando} className={CLASES_BOTON_PELIGRO}>
          {borrando ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Trash2 aria-hidden="true" className="size-4" />}
          {borrando ? 'Eliminando…' : 'Sí, eliminar'}
        </button>
      </div>
    </Dialogo>
  )
}

// ---------------------------------------------------------------------------
// Contenido de una lista
// ---------------------------------------------------------------------------

function DetalleLista({ lista, refTitulo, onRenombrar, onEliminar, onCantidadCambiada, anunciar }) {
  const idTitulo = useId()
  const [items, setItems] = useState([])
  const [estado, setEstado] = useState('cargando') // cargando | listo | error
  const [error, setError] = useState(null)
  const [intento, setIntento] = useState(0)
  const [quitando, setQuitando] = useState(null)
  const [errorQuitar, setErrorQuitar] = useState(null)

  useEffect(() => {
    const controlador = new AbortController()
    setEstado('cargando')
    setError(null)
    obtenerObrasDeLista(lista.id, { signal: controlador.signal })
      .then((datos) => {
        if (controlador.signal.aborted) return
        setItems(datos)
        setEstado('listo')
      })
      .catch((fallo) => {
        if (fallo.name === 'AbortError' || controlador.signal.aborted) return
        setError(fallo.message)
        setEstado('error')
      })
    return () => controlador.abort()
  }, [lista.id, intento])

  const quitar = async (item) => {
    const titulo = item.obra?.titulo ?? 'la obra'
    setQuitando(item.idObra)
    setErrorQuitar(null)
    try {
      await quitarObraDeLista(lista.id, item.idObra)
      setItems((actuales) => actuales.filter((i) => i.idObra !== item.idObra))
      onCantidadCambiada(lista.id, -1)
      anunciar(`Quitaste "${titulo}" de "${lista.nombre}".`)
      // El botón con foco desapareció: el foco vuelve al título de la lista.
      requestAnimationFrame(() => refTitulo.current?.focus())
    } catch (fallo) {
      setErrorQuitar(fallo.message)
    } finally {
      setQuitando(null)
    }
  }

  return (
    <section aria-labelledby={idTitulo} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-(--color-brand-secondary)/25 pb-3">
        <div className="min-w-0">
          <h2
            id={idTitulo}
            ref={refTitulo}
            tabIndex={-1}
            className={`wrap-break-word rounded-sm font-serif text-2xl text-(--color-brand-cream) ${CLASES_FOCO}`}
          >
            {lista.nombre}
          </h2>
          <p className="text-sm text-slate-500">{textoCantidadObras(lista.cantidad)}</p>
        </div>

        {lista.esFavoritos ? (
          <p className="max-w-xs text-xs text-slate-500">
            Esta lista se completa con el botón “Agregar a favoritos” de cada obra. No se puede
            renombrar ni eliminar.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onRenombrar} className={CLASES_BOTON_SECUNDARIO}>
              <Pencil aria-hidden="true" className="size-4" />
              Renombrar
            </button>
            <button type="button" onClick={onEliminar} className={CLASES_BOTON_SECUNDARIO}>
              <Trash2 aria-hidden="true" className="size-4" />
              Eliminar
            </button>
          </div>
        )}
      </div>

      {estado === 'cargando' && (
        <div role="status" className="space-y-3">
          <span className="sr-only">Cargando las obras de la lista…</span>
          {[0, 1].map((i) => (
            <div key={i} aria-hidden="true" className="flex animate-pulse gap-4">
              <div className="h-20 w-14 rounded-sm bg-slate-800/60" />
              <div className="flex-1 space-y-2 pt-2">
                <div className="h-4 w-1/2 rounded-sm bg-slate-800/60" />
                <div className="h-3 w-1/3 rounded-sm bg-slate-800/40" />
              </div>
            </div>
          ))}
        </div>
      )}

      {estado === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-900/60 bg-red-950/30 px-4 py-3">
          <AlertCircle aria-hidden="true" className="size-5 shrink-0 text-red-400" />
          <p className="flex-1 text-sm text-red-200">{error}</p>
          <button type="button" onClick={() => setIntento((n) => n + 1)} className={CLASES_BOTON_SECUNDARIO}>
            Reintentar
          </button>
        </div>
      )}

      {estado === 'listo' && items.length === 0 && (
        <div className="rounded-lg border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500">
          <ListPlus aria-hidden="true" className="mx-auto mb-2 size-6 text-slate-600" />
          Esta lista está vacía. Buscá obras en el{' '}
          <Link to="/catalogo" className={`rounded-sm text-(--color-brand-cream) underline underline-offset-2 ${CLASES_FOCO}`}>
            catálogo
          </Link>{' '}
          y usá {lista.esFavoritos ? '“Agregar a favoritos”' : '“Agregar a lista”'} en su ficha.
        </div>
      )}

      {errorQuitar && (
        <p role="alert" className="text-sm text-red-300">
          {errorQuitar}
        </p>
      )}

      {estado === 'listo' && items.length > 0 && (
        <ul className="divide-y divide-slate-800">
          {items.map((item) => {
            const { obra } = item
            const titulo = obra?.titulo ?? 'Obra no disponible'
            const fecha = formatearFecha(item.fechaAgregado)
            return (
              <li key={item.idObra} className="flex items-start gap-4 py-4">
                {obra ? (
                  <PortadaObra obra={obra} className="h-20 w-14" />
                ) : (
                  <div aria-hidden="true" className="h-20 w-14 shrink-0 rounded-sm bg-slate-800/60 ring-1 ring-slate-700/70" />
                )}
                <div className="min-w-0 flex-1">
                  {obra ? (
                    <Link
                      to={`/obra/${obra.id}`}
                      className={`rounded-sm font-serif text-lg text-(--color-brand-cream) hover:underline ${CLASES_FOCO}`}
                    >
                      {obra.titulo}
                    </Link>
                  ) : (
                    <p className="font-serif text-lg text-slate-500">{titulo}</p>
                  )}
                  <p className="text-sm text-slate-400">
                    {obra
                      ? (obra.autor ?? 'Autoría no disponible')
                      : 'La obra fue retirada del catálogo o dejó de estar publicada.'}
                  </p>
                  {fecha && (
                    <p className="mt-1 text-xs text-slate-600">
                      Agregada el <time dateTime={item.fechaAgregado}>{fecha}</time>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => quitar(item)}
                  disabled={quitando !== null}
                  aria-label={`Quitar "${titulo}" de la lista`}
                  className={CLASES_BOTON_SECUNDARIO}
                >
                  {quitando === item.idObra ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <X aria-hidden="true" className="size-4" />
                  )}
                  <span className="hidden sm:inline">{quitando === item.idObra ? 'Quitando…' : 'Quitar'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
