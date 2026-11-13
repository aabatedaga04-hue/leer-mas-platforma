/**
 * CU11 — Consultar Métricas (actores: Biblioteca y Editorial).
 *
 * El usuario entra a la sección "Métricas" y ve un panel según su tipo de
 * institución. Si todavía no hay datos: "No hay información disponible" (1.a).
 * Biblioteca: indicadores calculados en el momento sobre sus ejemplares y
 * préstamos, para el período elegido.
 * Editorial: calificación de las obras que recomienda y las métricas que el
 * servidor haya guardado en metrica_institucion.
 */

import { useCallback, useState } from 'react'

import {
  ETIQUETA_ESTADO_EJEMPLAR,
  calcularMetricasBiblioteca,
  fechaISO,
  formatearFecha,
  listarMetricasGuardadas,
  listarRecomendadasEditorial,
  sumarDias,
} from './bibliotecasApi'
import { Aviso, CLASES_CAMPO, Cargando, Encabezado, Portada, Tarjeta, Vacio } from './piezasBibliotecas'
import { useCargaDatos } from './useCargaDatos'
import { useAuth } from '../usuarios/useAuth'

const PERIODOS = [
  { dias: 7, etiqueta: 'Últimos 7 días' },
  { dias: 30, etiqueta: 'Últimos 30 días' },
  { dias: 90, etiqueta: 'Últimos 90 días' },
  { dias: 365, etiqueta: 'Último año' },
  { dias: null, etiqueta: 'Desde siempre' },
]

function Indicador({ titulo, valor, detalle, alerta = false }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <p className="text-xs uppercase tracking-wider text-slate-500">{titulo}</p>
      <p className={`mt-1 text-3xl font-black ${alerta ? 'text-red-300' : 'text-(--color-brand-cream)'}`}>{valor}</p>
      {detalle && <p className="mt-1 text-xs text-slate-400">{detalle}</p>}
    </div>
  )
}

/** Barra horizontal proporcional; `maximo` es el valor que ocupa el 100 %. */
function Barra({ etiqueta, valor, maximo, color }) {
  const ancho = maximo ? Math.max(4, Math.round((valor / maximo) * 100)) : 0
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-slate-400">
        <span>{etiqueta}</span>
        <span className="font-semibold text-slate-200">{valor}</span>
      </div>
      <div className="h-2 rounded-full bg-slate-800">
        <div className={`h-2 rounded-full ${color}`} style={{ width: `${valor ? ancho : 0}%` }} />
      </div>
    </div>
  )
}

const COLOR_ESTADO = {
  disponible: 'bg-(--color-brand-mint)',
  prestado: 'bg-(--color-brand-sand)',
  en_reparacion: 'bg-slate-500',
  deteriorado: 'bg-orange-400',
}

function SinInformacion({ detalle }) {
  return (
    <Tarjeta>
      <div className="py-8 text-center">
        <p className="font-semibold text-slate-200">No hay información disponible.</p>
        <p className="mt-1 text-sm text-slate-500">{detalle}</p>
      </div>
    </Tarjeta>
  )
}

/** Muestra un valor JSONB de metrica_institucion de forma legible. */
function valorLegible(valor, unidad) {
  if (valor == null) return '—'
  if (typeof valor === 'number') return `${valor}${unidad === '%' ? ' %' : ''}`
  if (typeof valor === 'object' && 'valor' in valor) return valorLegible(valor.valor, unidad)
  if (Array.isArray(valor)) return `${valor.length} elementos`
  return JSON.stringify(valor)
}

function MetricasGuardadas() {
  const cargar = useCallback(() => listarMetricasGuardadas(), [])
  const { datos, cargando, error } = useCargaDatos(cargar)

  return (
    <Tarjeta titulo="Métricas calculadas por la plataforma">
      {cargando && <Cargando />}
      {error && <Aviso error={error} />}
      {!cargando && !error && !datos?.length && <Vacio>Todavía no hay métricas guardadas para tu cuenta.</Vacio>}
      {!cargando && !error && datos?.length > 0 && (
        <ul className="divide-y divide-slate-800">
          {datos.map((metrica) => (
            <li key={metrica.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
              <span className="text-slate-300">
                {metrica.descripcion ?? metrica.nombre}
                <span className="ml-2 text-xs text-slate-500">período {formatearFecha(metrica.periodo)}</span>
              </span>
              <span className="font-semibold text-(--color-brand-cream)">{valorLegible(metrica.valor, metrica.unidad)}</span>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  )
}

function PanelBiblioteca() {
  const [diasPeriodo, setDiasPeriodo] = useState(30)
  const desde = diasPeriodo ? fechaISO(sumarDias(-diasPeriodo)) : null
  const cargar = useCallback(() => calcularMetricasBiblioteca({ desde }), [desde])
  const { datos: m, cargando, error } = useCargaDatos(cargar)

  return (
    <>
      <div className="sm:w-64">
        <label htmlFor="metricas-periodo" className="mb-1 block text-xs text-slate-500">
          Período de préstamos
        </label>
        <select
          id="metricas-periodo"
          value={diasPeriodo ?? ''}
          onChange={(evento) => setDiasPeriodo(evento.target.value ? Number(evento.target.value) : null)}
          className={CLASES_CAMPO}
        >
          {PERIODOS.map((periodo) => (
            <option key={periodo.etiqueta} value={periodo.dias ?? ''}>
              {periodo.etiqueta}
            </option>
          ))}
        </select>
      </div>

      {cargando && <Cargando texto="Calculando métricas…" />}
      {error && <Aviso error={error} />}

      {!cargando && !error && m?.sinDatos && (
        <SinInformacion detalle="Las métricas aparecen cuando registres ejemplares y préstamos." />
      )}

      {!cargando && !error && m && !m.sinDatos && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Indicador titulo="Préstamos del período" valor={m.prestamosPeriodo} detalle={`${m.lectoresDistintos} lectores distintos`} />
            <Indicador titulo="En curso hoy" valor={m.prestamosAbiertos} />
            <Indicador
              titulo="Atrasados hoy"
              valor={m.prestamosAtrasados}
              alerta={m.prestamosAtrasados > 0}
              detalle={m.prestamosAtrasados > 0 ? 'Revisalos en Préstamos' : 'Ninguno'}
            />
            <Indicador
              titulo="Devueltos a tiempo"
              valor={m.porcentajeATiempo == null ? '—' : `${m.porcentajeATiempo} %`}
              detalle={`${m.devueltosPeriodo} devoluciones en el período`}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Tarjeta titulo={`Ejemplares (${m.totalEjemplares})`}>
              {m.totalEjemplares === 0 ? (
                <Vacio>Todavía no registraste ejemplares.</Vacio>
              ) : (
                <div className="space-y-3">
                  {Object.entries(ETIQUETA_ESTADO_EJEMPLAR).map(([estado, etiqueta]) => (
                    <Barra
                      key={estado}
                      etiqueta={etiqueta}
                      valor={m.ejemplaresPorEstado[estado] ?? 0}
                      maximo={m.totalEjemplares}
                      color={COLOR_ESTADO[estado]}
                    />
                  ))}
                </div>
              )}
            </Tarjeta>

            <Tarjeta titulo="Libros más prestados">
              {m.librosMasPrestados.length === 0 ? (
                <Vacio>Sin préstamos en el período.</Vacio>
              ) : (
                <ol className="space-y-3">
                  {m.librosMasPrestados.map((libro, posicion) => (
                    <li key={libro.id} className="flex items-center gap-3">
                      <span className="w-5 text-right text-sm font-bold text-slate-500">{posicion + 1}</span>
                      <Portada url={libro.portadaUrl} titulo={libro.titulo} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-slate-100">{libro.titulo}</span>
                        {libro.autor && <span className="block truncate text-xs text-slate-400">{libro.autor}</span>}
                      </span>
                      <span className="text-sm font-semibold text-(--color-brand-cream)">
                        {libro.cantidad} {libro.cantidad === 1 ? 'préstamo' : 'préstamos'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Tarjeta>
          </div>
        </>
      )}
    </>
  )
}

function PanelEditorial() {
  const cargar = useCallback(() => listarRecomendadasEditorial(), [])
  const { datos: obras, cargando, error } = useCargaDatos(cargar)
  const calificadas = (obras ?? []).filter((obra) => obra.promedio > 0)
  const promedio = calificadas.length
    ? (calificadas.reduce((suma, obra) => suma + obra.promedio, 0) / calificadas.length).toFixed(2)
    : null

  return (
    <>
      {cargando && <Cargando />}
      {error && <Aviso error={error} />}
      {!cargando && !error && !obras?.length && (
        <SinInformacion detalle="Las métricas aparecen cuando recomiendes obras desde su ficha." />
      )}
      {!cargando && !error && obras?.length > 0 && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Indicador titulo="Obras recomendadas" valor={obras?.length ?? 0} />
            <Indicador
              titulo="Calificación promedio"
              valor={promedio ?? '—'}
              detalle={promedio ? `sobre ${calificadas.length} obras calificadas` : 'Ninguna obra calificada aún'}
            />
          </div>
          <Tarjeta titulo="Calificación por obra">
            <div className="space-y-3">
              {obras.map((obra) => (
                <Barra
                  key={obra.id}
                  etiqueta={obra.titulo}
                  valor={obra.promedio ?? 0}
                  maximo={5}
                  color="bg-(--color-brand-secondary)"
                />
              ))}
            </div>
          </Tarjeta>
        </>
      )}
    </>
  )
}

export default function DashboardMetricas() {
  const { perfil } = useAuth()
  const esEditorial = perfil?.tipo_usuario === 'editorial'

  return (
    <div className="space-y-6">
      <Encabezado
        etiqueta={`${esEditorial ? 'Editorial' : 'Bibliotecas'} · CU11`}
        titulo="Métricas"
        descripcion={
          esEditorial
            ? 'Cómo califica la comunidad las obras que recomendás.'
            : 'Cómo se usan tus ejemplares: préstamos, atrasos y los libros más pedidos.'
        }
      />
      {esEditorial ? <PanelEditorial /> : <PanelBiblioteca />}
      <MetricasGuardadas />
    </div>
  )
}
