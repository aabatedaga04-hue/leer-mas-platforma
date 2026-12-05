/**
 * CU06b — Agregar o quitar una obra de mis listas, desde la Ficha de Obra y
 * desde los resultados del catálogo.
 *
 * Un botón abre un diálogo con las listas propias como casillas: marcada si la
 * obra ya está en esa lista. Marcar agrega, desmarcar quita, y cada cambio se
 * guarda al instante y se confirma por aria-live dentro del diálogo (el fondo
 * queda inerte mientras está abierto, así que una región de afuera no se
 * anunciaría). Si no hay listas, se ofrece crear una ahí mismo, y crearla ya
 * guarda la obra.
 *
 * Favoritos no aparece acá: tiene su propio botón en la ficha y mostrarlo en
 * los dos lugares dejaría desincronizado el corazón.
 *
 * Obra no catalogada (resultado externo del catálogo o ficha
 * /obra/externa/:googleBooksId): lista_obra necesita un id_obra, así que antes
 * del primer guardado se cataloga con `onCatalogar` (fn_catalogar_libro,
 * idempotente: si alguien la catalogó en el medio devuelve el id existente).
 * Catalogar es un detalle interno: el lector no ve ninguna mención al
 * catálogo, solo que la obra quedó en su lista. El diálogo sigue abierto con
 * el id real, para poder marcar varias listas, y al cerrarlo
 * `onCatalogada(id, cantidad)` avisa a quien lo usa (la ficha navega a la
 * ficha real; el catálogo actualiza la fila). Si catalogar falla no se guarda
 * nada; si falla después, la obra queda catalogada y reintentar es seguro.
 *
 * `invitarSinSesion` en false no muestra nada sin sesión (en el catálogo, un
 * enlace de ingreso por fila sería ruido).
 *
 * El usuario sale de useAuth (CU01). Solo las cuentas lector_escritor activas
 * tienen listas (ver listasApi.js).
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AlertCircle, BookmarkPlus, Check, Loader2 } from 'lucide-react'

import { useAuth } from '../usuarios/useAuth'
import { agregarObraALista, crearLista, obtenerListasConObra, quitarObraDeLista } from './listasApi'
import {
  CLASES_BOTON_PRIMARIO,
  CLASES_BOTON_SECUNDARIO,
  CLASES_FOCO,
  Dialogo,
  FormularioNombreLista,
} from './piezasListas'

export default function AgregarALista({ obra, onCatalogar, onCatalogada, invitarSinSesion = true }) {
  const { cargando, estaAutenticado, estaActivo, perfil, usuarioAuth } = useAuth()
  const ubicacion = useLocation()
  const [abierto, setAbierto] = useState(false)
  // Al llegar desde la ficha externa recién catalogada, el estado de la
  // navegación trae en cuántas listas quedó y qué anunciar.
  const [enCuantas, setEnCuantas] = useState(() =>
    obra.id && Number(ubicacion.state?.listasObra) === Number(obra.id) ? (ubicacion.state.enListas ?? null) : null,
  )
  const avisoInicial =
    obra.id && Number(ubicacion.state?.listasObra) === Number(obra.id) ? (ubicacion.state.avisoListas ?? '') : ''
  const [aviso, setAviso] = useState('')

  // Se pone después de montar: una región aria-live que nace con texto no se anuncia.
  useEffect(() => {
    if (!avisoInicial) return
    const temporizador = setTimeout(() => setAviso(avisoInicial), 300)
    const limpieza = setTimeout(() => setAviso(''), 6000)
    return () => {
      clearTimeout(temporizador)
      clearTimeout(limpieza)
    }
  }, [avisoInicial])

  if (cargando) return null

  if (!estaAutenticado) {
    if (!invitarSinSesion) return null
    return (
      <Link to="/ingresar" state={{ desde: ubicacion.pathname }} className={CLASES_BOTON_SECUNDARIO}>
        <BookmarkPlus aria-hidden="true" className="size-4" />
        Iniciá sesión para guardarla en tus listas
      </Link>
    )
  }

  // Otros roles no tienen listas: el botón no se muestra (mismo criterio que
  // el resto de AccionesObra).
  if (!estaActivo || perfil?.tipo_usuario !== 'lector_escritor') return null

  // Sin id y sin forma de catalogarla, lista_obra.id_obra no tiene a qué apuntar.
  if (!obra.id && !onCatalogar) return null

  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {aviso}
      </span>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setAbierto(true)}
        className={`${CLASES_BOTON_SECUNDARIO} ${enCuantas ? 'border-(--color-brand-primary) text-(--color-brand-cream)' : ''}`}
      >
        <BookmarkPlus aria-hidden="true" className="size-4" />
        {enCuantas ? `En ${enCuantas === 1 ? '1 lista' : `${enCuantas} listas`}` : 'Agregar a lista'}
      </button>
      {abierto && (
        <DialogoListasDeObra
          obra={obra}
          idUsuario={usuarioAuth.id}
          onCambio={setEnCuantas}
          onCatalogar={obra.id ? undefined : onCatalogar}
          onCerrar={(idCatalogada, cantidad) => {
            setAbierto(false)
            if (idCatalogada) onCatalogada?.(idCatalogada, cantidad)
          }}
        />
      )}
    </>
  )
}

function DialogoListasDeObra({ obra, idUsuario, onCambio, onCatalogar, onCerrar }) {
  const idLeyenda = useId()
  const [listas, setListas] = useState([])
  const [estado, setEstado] = useState('cargando') // cargando | listo | error
  const [errorCarga, setErrorCarga] = useState(null)
  const [intento, setIntento] = useState(0)
  const [enCurso, setEnCurso] = useState(null)
  const [problema, setProblema] = useState(null) // { texto, tipo: 'error' | 'duplicada' }
  const [aviso, setAviso] = useState('')
  const temporizador = useRef(null)

  const anunciar = useCallback((texto) => {
    clearTimeout(temporizador.current)
    setAviso(texto)
    temporizador.current = setTimeout(() => setAviso(''), 5000)
  }, [])
  useEffect(() => () => clearTimeout(temporizador.current), [])

  useEffect(() => {
    const controlador = new AbortController()
    setEstado('cargando')
    setErrorCarga(null)
    obtenerListasConObra(idUsuario, obra.id, { signal: controlador.signal })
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
  }, [idUsuario, obra.id, intento])

  // El botón de la ficha muestra en cuántas listas está la obra.
  useEffect(() => {
    if (estado === 'listo') onCambio(listas.filter((l) => l.contieneObra).length)
  }, [estado, listas, onCambio])

  const marcar = (idLista, contieneObra) =>
    setListas((actuales) => actuales.map((l) => (l.id === idLista ? { ...l, contieneObra } : l)))

  // Guard con ref y no `disabled`: deshabilitar la casilla con foco haría que
  // el foco se pierda en el body a mitad de la operación.
  const ocupado = useRef(false)

  // Id real de la obra. Arranca null en una obra no catalogada y se completa
  // al catalogarla; es ref para que dos acciones seguidas no cataloguen dos veces.
  const idObra = useRef(obra.id ?? null)
  const catalogadaAca = useRef(false)

  const asegurarIdObra = async () => {
    if (idObra.current) return idObra.current
    let id
    try {
      id = await onCatalogar()
    } catch (fallo) {
      // El mensaje original habla del catálogo, que es interno para el
      // lector: se muestra uno genérico y el original queda en `cause`.
      throw new Error('No pudimos guardar la obra en la lista. Intentá de nuevo en un momento.', {
        cause: fallo,
      })
    }
    idObra.current = id
    catalogadaAca.current = true
    // Si otra persona la había catalogado, la obra podría ya estar en alguna
    // de mis listas (desde otra pestaña): se sincronizan las marcas.
    const sincronizadas = await obtenerListasConObra(idUsuario, id).catch(() => null)
    if (sincronizadas) setListas(sincronizadas)
    return id
  }

  const cerrar = () => {
    onCerrar(catalogadaAca.current ? idObra.current : null, listas.filter((l) => l.contieneObra).length)
  }

  const alternar = async (lista) => {
    if (ocupado.current) return
    ocupado.current = true
    setEnCurso(lista.id)
    setProblema(null)
    try {
      if (lista.contieneObra) {
        await quitarObraDeLista(lista.id, idObra.current)
        marcar(lista.id, false)
        anunciar(`Quitaste "${obra.titulo}" de "${lista.nombre}".`)
      } else {
        const id = await asegurarIdObra()
        await agregarObraALista(lista, id)
        marcar(lista.id, true)
        anunciar(`Agregaste "${obra.titulo}" a "${lista.nombre}".`)
      }
    } catch (fallo) {
      if (fallo.codigo === 'duplicada') {
        // Se agregó en otra pestaña mientras este diálogo estaba abierto: el
        // estado real es "está en la lista", y se avisa sin tratarlo como fallo.
        marcar(lista.id, true)
        setProblema({ texto: fallo.message, tipo: 'duplicada' })
      } else {
        setProblema({ texto: fallo.message, tipo: 'error' })
      }
    } finally {
      ocupado.current = false
      setEnCurso(null)
    }
  }

  const crearYAgregar = async (nombre) => {
    setProblema(null)
    // Se cataloga antes de crear la lista: si catalogar falla, no queda una
    // lista vacía creada a medias.
    const id = await asegurarIdObra()
    const nueva = await crearLista(idUsuario, nombre)
    try {
      await agregarObraALista(nueva, id)
    } catch (fallo) {
      // La lista quedó creada: se muestra igual, sin la obra, y el error dice
      // qué parte falló para que se pueda reintentar marcando la casilla.
      setListas((actuales) => ordenar([...actuales, { ...nueva, contieneObra: false }]))
      throw new Error(`Creamos la lista "${nueva.nombre}", pero no pudimos agregar la obra. ${fallo.message}`)
    }
    setListas((actuales) => ordenar([...actuales, { ...nueva, contieneObra: true }]))
    anunciar(`Creaste la lista "${nueva.nombre}" y guardaste "${obra.titulo}" ahí.`)
  }

  const cantidadConObra = listas.filter((l) => l.contieneObra).length

  return (
    <Dialogo
      titulo="Agregar a una lista"
      descripcion={`Elegí en qué listas guardar "${obra.titulo}". Los cambios se guardan al instante.`}
      onCerrar={cerrar}
    >
      <div className="space-y-5">
        {estado === 'cargando' && (
          <p role="status" className="flex items-center gap-2 text-sm text-slate-400">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Cargando tus listas…
          </p>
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
          <p className="rounded-lg border border-dashed border-slate-700 px-4 py-4 text-sm text-slate-400">
            Todavía no tenés listas. Creá la primera acá abajo y guardamos esta obra en ella.
          </p>
        )}

        {estado === 'listo' && listas.length > 0 && (
          <fieldset aria-busy={enCurso !== null} aria-describedby={problema ? `${idLeyenda}-problema` : undefined}>
            <legend id={idLeyenda} className="mb-2 text-sm text-slate-300">
              Tus listas{' '}
              <span className="text-slate-500">
                · {cantidadConObra === 0
                  ? 'la obra no está en ninguna'
                  : `la obra está en ${cantidadConObra === 1 ? '1' : cantidadConObra}`}
              </span>
            </legend>
            <ul className="max-h-64 space-y-1 overflow-y-auto pr-1">
              {listas.map((lista, indice) => (
                <li key={lista.id}>
                  <label
                    className={`flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-(--color-brand-cream) ${
                      lista.contieneObra
                        ? 'border-(--color-brand-primary)/60 bg-(--color-brand-primary)/10 text-(--color-brand-cream)'
                        : 'border-slate-800 text-slate-300 hover:border-(--color-brand-secondary)/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={lista.contieneObra}
                      onChange={() => alternar(lista)}
                      data-autofocus={indice === 0 ? '' : undefined}
                      className="size-4 shrink-0 accent-(--color-brand-primary) focus-visible:outline-hidden"
                    />
                    <span className="min-w-0 flex-1 truncate">{lista.nombre}</span>
                    {enCurso === lista.id ? (
                      <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin text-slate-400" />
                    ) : (
                      lista.contieneObra && (
                        <span className="flex shrink-0 items-center gap-1 text-xs text-(--color-brand-mint)">
                          <Check aria-hidden="true" className="size-3.5" />
                          Ya está
                        </span>
                      )
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}

        {problema && (
          <p
            id={`${idLeyenda}-problema`}
            role="alert"
            className={`flex items-start gap-2 text-sm ${problema.tipo === 'duplicada' ? 'text-amber-300' : 'text-red-300'}`}
          >
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {problema.texto}
          </p>
        )}

        {/* Siempre montada dentro del diálogo, para que se anuncie. */}
        <p role="status" aria-live="polite" className="min-h-5 text-sm text-(--color-brand-mint)">
          {aviso}
        </p>

        {estado === 'listo' && (
          <div className="border-t border-slate-800 pt-4">
            <FormularioNombreLista
              etiqueta={listas.length === 0 ? 'Nombre de tu primera lista' : 'O creá una lista nueva con esta obra'}
              textoBoton="Crear y agregar"
              textoGuardando="Creando…"
              listasExistentes={listas}
              onGuardar={crearYAgregar}
              enLinea
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
          <Link
            to="/mis-listas"
            className={`rounded-sm text-sm text-slate-400 underline underline-offset-2 hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
          >
            Gestionar mis listas
          </Link>
          <button type="button" onClick={cerrar} className={CLASES_BOTON_PRIMARIO}>
            Listo
          </button>
        </div>
      </div>
    </Dialogo>
  )
}

function ordenar(listas) {
  return [...listas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
}
