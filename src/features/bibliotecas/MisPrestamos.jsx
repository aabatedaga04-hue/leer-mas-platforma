/**
 * CU10 — Consultar Préstamos (actor: Lector-Escritor).
 *
 * 1. Lista de préstamos activos (obra, biblioteca, fecha límite).
 * 2. Al elegir uno se despliega su ficha con el detalle.
 * 1.a Sin préstamos activos: mensaje y acceso al buscador del catálogo.
 * 1.b Pestaña "Historial de préstamos" con los ya devueltos.
 * Además avisa si el lector tiene una sanción vigente (CU09 2.a).
 * La RLS de prestamo y sancion ya limita a los datos propios.
 */

import { useCallback, useMemo, useState } from 'react'
import { AlertTriangle, CalendarClock, ChevronDown, MapPin, Search } from 'lucide-react'
import { Link } from 'react-router-dom'

import {
  ESTADO_PRESTAMO,
  estadoEfectivo,
  fechaISO,
  formatearFecha,
  listarMisPrestamos,
  obtenerMiSancionVigente,
} from './bibliotecasApi'
import { Aviso, CLASES_BOTON_PRIMARIO, CLASES_FOCO, Cargando, Encabezado, EstadoBadge, Portada, Tarjeta, Vacio } from './piezasBibliotecas'
import { useCargaDatos } from './useCargaDatos'

const MS_POR_DIA = 24 * 60 * 60 * 1000

/** Días entre hoy y la fecha (YYYY-MM-DD); negativo si ya pasó. */
function diasHasta(fecha, hoy) {
  return Math.round((new Date(`${fecha}T00:00:00`) - new Date(`${hoy}T00:00:00`)) / MS_POR_DIA)
}

function textoVencimiento(prestamo, hoy) {
  const dias = diasHasta(prestamo.fechaDevolucionEstimada, hoy)
  if (dias < 0) return `Atrasado ${-dias} ${-dias === 1 ? 'día' : 'días'}`
  if (dias === 0) return 'Vence hoy'
  if (dias === 1) return 'Vence mañana'
  return `Vence en ${dias} días`
}

function Dato({ etiqueta, children }) {
  if (!children) return null
  return (
    <>
      <dt className="text-slate-500">{etiqueta}</dt>
      <dd className="text-slate-200">{children}</dd>
    </>
  )
}

function TarjetaPrestamo({ prestamo, hoy, abierto, onAlternar }) {
  const estado = estadoEfectivo(prestamo, hoy)
  const enCurso = estado !== ESTADO_PRESTAMO.DEVUELTO
  const biblioteca = prestamo.ejemplar?.biblioteca
  const libro = prestamo.ejemplar?.libro
  const idFicha = `ficha-prestamo-${prestamo.id}`

  return (
    <li>
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={abierto}
        aria-controls={idFicha}
        className={`flex w-full gap-4 py-4 text-left cursor-pointer hover:bg-slate-800/30 ${CLASES_FOCO}`}
      >
        <Portada url={libro?.portadaUrl} titulo={libro?.titulo} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-slate-100">{libro?.titulo}</p>
            <EstadoBadge estado={estado} />
          </div>
          {biblioteca && (
            <p className="flex items-center gap-1.5 text-xs text-slate-400">
              <MapPin aria-hidden="true" className="size-3.5" />
              {biblioteca.nombre}
            </p>
          )}
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <CalendarClock aria-hidden="true" className="size-3.5" />
            {enCurso
              ? `Fecha límite: ${formatearFecha(prestamo.fechaDevolucionEstimada)}`
              : `Devuelto el ${formatearFecha(prestamo.fechaDevolucionReal)}`}
          </p>
          {enCurso && (
            <p
              className={`text-sm font-semibold ${
                estado === ESTADO_PRESTAMO.ATRASADO ? 'text-red-300' : 'text-(--color-brand-mint)'
              }`}
            >
              {textoVencimiento(prestamo, hoy)}
            </p>
          )}
        </div>
        <ChevronDown
          aria-hidden="true"
          className={`size-5 shrink-0 self-center text-slate-500 transition-transform ${abierto ? 'rotate-180' : ''}`}
        />
      </button>

      {abierto && (
        <div id={idFicha} className="mb-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <p className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Ficha del préstamo Nº {prestamo.id}</p>
          <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
            <Dato etiqueta="Obra">{libro?.titulo}</Dato>
            <Dato etiqueta="Autor">{libro?.autor}</Dato>
            <Dato etiqueta="ISBN">{libro?.isbn}</Dato>
            <Dato etiqueta="Código del ejemplar">{prestamo.ejemplar?.codigoInterno}</Dato>
            <Dato etiqueta="Biblioteca">{biblioteca?.nombre}</Dato>
            <Dato etiqueta="Dirección">{biblioteca?.direccion}</Dato>
            <Dato etiqueta="Fecha de retiro">{formatearFecha(prestamo.fechaPrestamo)}</Dato>
            <Dato etiqueta="Fecha límite">{formatearFecha(prestamo.fechaDevolucionEstimada)}</Dato>
            <Dato etiqueta="Fecha de devolución">
              {prestamo.fechaDevolucionReal && formatearFecha(prestamo.fechaDevolucionReal)}
            </Dato>
            <Dato etiqueta="Estado">
              <EstadoBadge estado={estado} />
            </Dato>
          </dl>
        </div>
      )}
    </li>
  )
}

const PESTANAS = [
  { id: 'activos', etiqueta: 'Préstamos activos' },
  { id: 'historial', etiqueta: 'Historial de préstamos' },
]

export default function MisPrestamos() {
  const cargar = useCallback(() => Promise.all([listarMisPrestamos(), obtenerMiSancionVigente()]), [])
  const { datos, cargando, error } = useCargaDatos(cargar)
  const [pestana, setPestana] = useState('activos')
  const [idAbierto, setIdAbierto] = useState(null)
  const hoy = fechaISO()
  const [prestamos, sancion] = datos ?? [[], null]

  const [activos, historial] = useMemo(() => {
    const abiertos = []
    const cerrados = []
    for (const prestamo of prestamos) {
      if (estadoEfectivo(prestamo, hoy) === ESTADO_PRESTAMO.DEVUELTO) cerrados.push(prestamo)
      else abiertos.push(prestamo)
    }
    // Lo que vence antes, primero.
    abiertos.sort((a, b) => a.fechaDevolucionEstimada.localeCompare(b.fechaDevolucionEstimada))
    return [abiertos, cerrados]
  }, [prestamos, hoy])

  const lista = pestana === 'activos' ? activos : historial

  return (
    <div className="space-y-6">
      <Encabezado
        etiqueta="Mis préstamos · CU10"
        titulo="Mis préstamos"
        descripcion="Los libros que retiraste de bibliotecas de la plataforma y cuándo tenés que devolverlos."
      />

      {cargando && <Cargando texto="Cargando tus préstamos…" />}
      {error && <Aviso error={error} />}

      {!cargando && !error && (
        <>
          {sancion && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-200"
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              Tenés una sanción por devolución tardía hasta el {formatearFecha(sancion.hasta)}. Hasta esa fecha no
              podés retirar nuevos préstamos.
            </p>
          )}

          <Tarjeta>
            <div role="tablist" aria-label="Mis préstamos" className="mb-2 flex flex-wrap gap-2">
              {PESTANAS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={pestana === item.id}
                  onClick={() => {
                    setPestana(item.id)
                    setIdAbierto(null)
                  }}
                  className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer ${CLASES_FOCO} ${
                    pestana === item.id
                      ? 'bg-(--color-brand-primary) text-white'
                      : 'border border-slate-700 text-slate-400 hover:text-(--color-brand-cream)'
                  }`}
                >
                  {item.etiqueta} ({item.id === 'activos' ? activos.length : historial.length})
                </button>
              ))}
            </div>

            {lista.length === 0 && pestana === 'activos' && (
              <div className="space-y-4 py-8 text-center">
                <p className="text-sm text-slate-400">No tenés préstamos activos.</p>
                <Link to="/catalogo" className={CLASES_BOTON_PRIMARIO}>
                  <Search aria-hidden="true" className="size-4" />
                  Buscar obras en el catálogo
                </Link>
              </div>
            )}
            {lista.length === 0 && pestana === 'historial' && <Vacio>Todavía no devolviste ningún préstamo.</Vacio>}

            {lista.length > 0 && (
              <ul className="divide-y divide-slate-800">
                {lista.map((prestamo) => (
                  <TarjetaPrestamo
                    key={prestamo.id}
                    prestamo={prestamo}
                    hoy={hoy}
                    abierto={idAbierto === prestamo.id}
                    onAlternar={() => setIdAbierto((actual) => (actual === prestamo.id ? null : prestamo.id))}
                  />
                ))}
              </ul>
            )}
          </Tarjeta>
        </>
      )}
    </div>
  )
}
