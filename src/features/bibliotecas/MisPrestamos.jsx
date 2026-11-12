/**
 * CU10 — Consultar Préstamos (actor: Lector-Escritor).
 *
 * El lector ve sus préstamos en curso (con cuántos días le quedan o cuántos
 * lleva de atraso) y su historial. La RLS de prestamo ya limita a los propios.
 */

import { useCallback, useMemo } from 'react'
import { CalendarClock, MapPin } from 'lucide-react'

import { ESTADO_PRESTAMO, estadoEfectivo, fechaISO, formatearFecha, listarMisPrestamos } from './bibliotecasApi'
import { Aviso, Cargando, Encabezado, EstadoBadge, Portada, Tarjeta, Vacio } from './piezasBibliotecas'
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

function TarjetaPrestamo({ prestamo, hoy }) {
  const estado = estadoEfectivo(prestamo, hoy)
  const abierto = estado !== ESTADO_PRESTAMO.DEVUELTO
  const biblioteca = prestamo.ejemplar?.biblioteca

  return (
    <li className="flex gap-4 py-4">
      <Portada url={prestamo.ejemplar?.libro.portadaUrl} titulo={prestamo.ejemplar?.libro.titulo} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium text-slate-100">{prestamo.ejemplar?.libro.titulo}</p>
          <EstadoBadge estado={estado} />
        </div>
        {prestamo.ejemplar?.libro.autor && <p className="text-xs text-slate-400">{prestamo.ejemplar.libro.autor}</p>}
        {biblioteca && (
          <p className="flex items-center gap-1.5 text-xs text-slate-400">
            <MapPin aria-hidden="true" className="size-3.5" />
            {biblioteca.nombre}
            {biblioteca.direccion && <> · {biblioteca.direccion}</>}
          </p>
        )}
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <CalendarClock aria-hidden="true" className="size-3.5" />
          Retirado el {formatearFecha(prestamo.fechaPrestamo)} · devolver antes del{' '}
          {formatearFecha(prestamo.fechaDevolucionEstimada)}
          {prestamo.fechaDevolucionReal && <> · devuelto el {formatearFecha(prestamo.fechaDevolucionReal)}</>}
        </p>
        {abierto && (
          <p
            className={`text-sm font-semibold ${
              estado === ESTADO_PRESTAMO.ATRASADO ? 'text-red-300' : 'text-(--color-brand-mint)'
            }`}
          >
            {textoVencimiento(prestamo, hoy)}
          </p>
        )}
      </div>
    </li>
  )
}

export default function MisPrestamos() {
  const cargar = useCallback(() => listarMisPrestamos(), [])
  const { datos: prestamos, cargando, error } = useCargaDatos(cargar)
  const hoy = fechaISO()

  const [enCurso, historial] = useMemo(() => {
    const abiertos = []
    const cerrados = []
    for (const prestamo of prestamos ?? []) {
      if (estadoEfectivo(prestamo, hoy) === ESTADO_PRESTAMO.DEVUELTO) cerrados.push(prestamo)
      else abiertos.push(prestamo)
    }
    // Lo que vence antes, primero.
    abiertos.sort((a, b) => a.fechaDevolucionEstimada.localeCompare(b.fechaDevolucionEstimada))
    return [abiertos, cerrados]
  }, [prestamos, hoy])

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
          <Tarjeta titulo={`En curso (${enCurso.length})`}>
            {enCurso.length === 0 ? (
              <Vacio>No tenés préstamos en curso.</Vacio>
            ) : (
              <ul className="divide-y divide-slate-800">
                {enCurso.map((prestamo) => (
                  <TarjetaPrestamo key={prestamo.id} prestamo={prestamo} hoy={hoy} />
                ))}
              </ul>
            )}
          </Tarjeta>

          <Tarjeta titulo={`Historial (${historial.length})`}>
            {historial.length === 0 ? (
              <Vacio>Todavía no devolviste ningún préstamo.</Vacio>
            ) : (
              <ul className="divide-y divide-slate-800">
                {historial.map((prestamo) => (
                  <TarjetaPrestamo key={prestamo.id} prestamo={prestamo} hoy={hoy} />
                ))}
              </ul>
            )}
          </Tarjeta>
        </>
      )}
    </div>
  )
}
