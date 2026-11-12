/**
 * CU09 — Realizar Préstamo y Registrar Devolución (actor: Biblioteca).
 *
 * Alta: se elige un ejemplar disponible propio, el lector (por apodo) y la
 * fecha estimada de devolución. Devolución: desde la lista de préstamos
 * abiertos. Las dos operaciones van por funciones SQL que actualizan préstamo
 * y ejemplar juntos (ver database/bibliotecas_cu08_cu16.sql).
 */

import { useCallback, useMemo, useState } from 'react'
import { ArrowLeftRight, CornerDownLeft, Loader2 } from 'lucide-react'

import {
  DIAS_PRESTAMO_POR_DEFECTO,
  ESTADO_EJEMPLAR,
  ESTADO_PRESTAMO,
  buscarLectores,
  estadoEfectivo,
  fechaISO,
  formatearFecha,
  listarEjemplaresPropios,
  listarPrestamosBiblioteca,
  registrarDevolucion,
  registrarPrestamo,
  sumarDias,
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

function OpcionLector(lector) {
  return <span className="font-medium">@{lector.apodo}</span>
}

function FormularioPrestamo({ ejemplares, onRegistrado }) {
  const [idEjemplar, setIdEjemplar] = useState('')
  const [lector, setLector] = useState(null)
  const [fecha, setFecha] = useState(() => fechaISO(sumarDias(DIAS_PRESTAMO_POR_DEFECTO)))
  const [guardando, setGuardando] = useState(false)
  const [exito, setExito] = useState(null)
  const [error, setError] = useState(null)

  const disponibles = ejemplares.filter((ejemplar) => ejemplar.estado === ESTADO_EJEMPLAR.DISPONIBLE)

  const enviar = async (evento) => {
    evento.preventDefault()
    setGuardando(true)
    setExito(null)
    setError(null)
    try {
      await registrarPrestamo({
        idEjemplar: Number(idEjemplar),
        idLector: lector?.id,
        fechaDevolucionEstimada: fecha,
      })
      const ejemplar = disponibles.find((item) => item.id === Number(idEjemplar))
      setExito(`Préstamo registrado: "${ejemplar?.libro.titulo}" a @${lector.apodo} hasta el ${formatearFecha(fecha)}.`)
      setIdEjemplar('')
      setLector(null)
      setFecha(fechaISO(sumarDias(DIAS_PRESTAMO_POR_DEFECTO)))
      onRegistrado()
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Tarjeta titulo="Registrar un préstamo">
      <form onSubmit={enviar} className="space-y-4">
        <div>
          <label htmlFor="prestamo-ejemplar" className="mb-1 block text-xs text-slate-500">
            Ejemplar disponible *
          </label>
          <select
            id="prestamo-ejemplar"
            value={idEjemplar}
            onChange={(evento) => setIdEjemplar(evento.target.value)}
            required
            className={CLASES_CAMPO}
          >
            <option value="">
              {disponibles.length ? 'Elegí un ejemplar…' : 'No hay ejemplares disponibles'}
            </option>
            {disponibles.map((ejemplar) => (
              <option key={ejemplar.id} value={ejemplar.id}>
                {ejemplar.libro.titulo} — {ejemplar.codigoInterno}
                {ejemplar.ubicacion ? ` (${ejemplar.ubicacion})` : ''}
              </option>
            ))}
          </select>
        </div>

        <SelectorBusqueda
          id="prestamo-lector"
          etiqueta="Lector *"
          placeholder="Buscá por apodo (mínimo 2 letras)"
          buscar={buscarLectores}
          renderOpcion={OpcionLector}
          seleccionado={lector}
          onSeleccionar={setLector}
        />

        <div className="sm:w-60">
          <label htmlFor="prestamo-fecha" className="mb-1 block text-xs text-slate-500">
            Devolver antes del *
          </label>
          <input
            id="prestamo-fecha"
            type="date"
            value={fecha}
            min={fechaISO()}
            onChange={(evento) => setFecha(evento.target.value)}
            required
            className={CLASES_CAMPO}
          />
        </div>

        <button type="submit" disabled={guardando || !idEjemplar || !lector} className={CLASES_BOTON_PRIMARIO}>
          {guardando ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <ArrowLeftRight aria-hidden="true" className="size-4" />
          )}
          Registrar préstamo
        </button>
        <Aviso exito={exito} error={error} />
      </form>
    </Tarjeta>
  )
}

function FilaPrestamo({ prestamo, onDevuelto }) {
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(null)
  const estado = estadoEfectivo(prestamo)
  const abierto = estado !== ESTADO_PRESTAMO.DEVUELTO

  const devolver = async () => {
    setGuardando(true)
    setError(null)
    try {
      await registrarDevolucion(prestamo.id)
      onDevuelto()
    } catch (fallo) {
      setError(fallo.message)
      setGuardando(false)
    }
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Portada url={prestamo.ejemplar?.libro.portadaUrl} titulo={prestamo.ejemplar?.libro.titulo} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-100">{prestamo.ejemplar?.libro.titulo}</p>
          <p className="text-xs text-slate-400">
            @{prestamo.lector?.apodo ?? 'lector'} · código{' '}
            <span className="font-mono text-slate-300">{prestamo.ejemplar?.codigoInterno}</span>
          </p>
          <p className="text-xs text-slate-500">
            Prestado el {formatearFecha(prestamo.fechaPrestamo)} · vence el {formatearFecha(prestamo.fechaDevolucionEstimada)}
            {prestamo.fechaDevolucionReal && <> · devuelto el {formatearFecha(prestamo.fechaDevolucionReal)}</>}
          </p>
        </div>
        <EstadoBadge estado={estado} />
        {abierto &&
          (confirmando ? (
            <div className="flex items-center gap-2">
              <button type="button" onClick={devolver} disabled={guardando} className={CLASES_BOTON_PRIMARIO}>
                {guardando && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
                Confirmar devolución
              </button>
              <button
                type="button"
                onClick={() => setConfirmando(false)}
                disabled={guardando}
                className={`text-xs font-semibold text-slate-400 hover:text-white cursor-pointer ${CLASES_FOCO}`}
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmando(true)} className={CLASES_BOTON}>
              <CornerDownLeft aria-hidden="true" className="size-4" />
              Registrar devolución
            </button>
          ))}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
    </li>
  )
}

const PESTANAS = [
  { id: 'abiertos', etiqueta: 'En curso' },
  { id: 'atrasados', etiqueta: 'Atrasados' },
  { id: 'historial', etiqueta: 'Devueltos' },
]

export default function GestionPrestamos() {
  const cargar = useCallback(
    () => Promise.all([listarEjemplaresPropios(), listarPrestamosBiblioteca()]),
    [],
  )
  const { datos, cargando, error, recargar } = useCargaDatos(cargar)
  const [pestana, setPestana] = useState('abiertos')
  const [ejemplares, prestamos] = datos ?? [[], []]

  const visibles = useMemo(() => {
    const hoy = fechaISO()
    return prestamos.filter((prestamo) => {
      const estado = estadoEfectivo(prestamo, hoy)
      if (pestana === 'historial') return estado === ESTADO_PRESTAMO.DEVUELTO
      if (pestana === 'atrasados') return estado === ESTADO_PRESTAMO.ATRASADO
      return estado !== ESTADO_PRESTAMO.DEVUELTO
    })
  }, [prestamos, pestana])

  return (
    <div className="space-y-6">
      <Encabezado
        etiqueta="Bibliotecas · CU09"
        titulo="Préstamos y devoluciones"
        descripcion="Prestá ejemplares disponibles a lectores de la plataforma y registrá cuando los devuelven."
      />

      {cargando && !datos ? (
        <Cargando />
      ) : (
        <FormularioPrestamo ejemplares={ejemplares} onRegistrado={recargar} />
      )}

      <Tarjeta>
        <div role="tablist" aria-label="Filtrar préstamos" className="mb-4 flex flex-wrap gap-2">
          {PESTANAS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={pestana === item.id}
              onClick={() => setPestana(item.id)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer ${CLASES_FOCO} ${
                pestana === item.id
                  ? 'bg-(--color-brand-primary) text-white'
                  : 'border border-slate-700 text-slate-400 hover:text-(--color-brand-cream)'
              }`}
            >
              {item.etiqueta}
            </button>
          ))}
        </div>

        {cargando && <Cargando texto="Cargando préstamos…" />}
        {error && <Aviso error={error} />}
        {!cargando && !error && visibles.length === 0 && <Vacio>No hay préstamos en esta lista.</Vacio>}
        {!cargando && !error && visibles.length > 0 && (
          <ul className="divide-y divide-slate-800">
            {visibles.map((prestamo) => (
              <FilaPrestamo key={`${prestamo.id}-${prestamo.estado}`} prestamo={prestamo} onDevuelto={recargar} />
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  )
}
