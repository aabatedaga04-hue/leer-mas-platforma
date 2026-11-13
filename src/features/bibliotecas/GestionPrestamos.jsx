/**
 * CU09 — Realizar Préstamo y Registrar Devolución (actor: Biblioteca).
 *
 * Préstamo: la biblioteca ingresa el código del ejemplar y el lector; el
 * sistema valida que el lector esté habilitado (activo, sin sanciones ni
 * préstamos vencidos) y que el ejemplar esté disponible, registra la fecha
 * límite y genera el comprobante.
 * Devolución: se ingresa el código del ejemplar, se confirma y, si hubo
 * atraso, se aplica la sanción por días de mora.
 * Las validaciones fuertes viven en las funciones SQL fn_registrar_prestamo y
 * fn_registrar_devolucion (database/bibliotecas_cu08_cu16.sql).
 */

import { useCallback, useMemo, useState } from 'react'
import { ArrowLeftRight, CornerDownLeft, Loader2, Printer } from 'lucide-react'

import {
  DIAS_PRESTAMO_POR_DEFECTO,
  ESTADO_EJEMPLAR,
  ESTADO_PRESTAMO,
  ETIQUETA_ESTADO_EJEMPLAR,
  buscarLectores,
  describirDevolucion,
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

const mismoCodigo = (a, b) => a?.trim().toLowerCase() === b?.trim().toLowerCase()

function OpcionLector(lector) {
  return <span className="font-medium">@{lector.apodo}</span>
}

function escaparHtml(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

/** Abre el comprobante en una pestaña nueva, listo para imprimir o guardar como PDF. */
function imprimirComprobante(prestamo) {
  const ventana = window.open('', '_blank')
  if (!ventana) return
  ventana.opener = null
  const biblioteca = prestamo.ejemplar?.biblioteca
  const filas = [
    ['Biblioteca', biblioteca ? `${biblioteca.nombre}${biblioteca.direccion ? ` — ${biblioteca.direccion}` : ''}` : ''],
    ['Obra', prestamo.ejemplar?.libro.titulo],
    ['Autor', prestamo.ejemplar?.libro.autor],
    ['Código del ejemplar', prestamo.ejemplar?.codigoInterno],
    ['Lector', `@${prestamo.lector?.apodo ?? ''}`],
    ['Fecha del préstamo', formatearFecha(prestamo.fechaPrestamo)],
    ['Fecha límite de devolución', formatearFecha(prestamo.fechaDevolucionEstimada)],
  ]
  ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>Comprobante de préstamo Nº ${prestamo.id}</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 520px; margin: 40px auto; color: #111; }
  h1 { font-size: 20px; margin: 0 0 4px; } p { margin: 0 0 20px; color: #555; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: left; padding: 8px 4px; border-bottom: 1px solid #ddd; vertical-align: top; }
  th { width: 45%; color: #555; font-weight: 600; }
  footer { margin-top: 24px; font-size: 12px; color: #777; }
</style></head><body>
<h1>LEER+ · Comprobante de préstamo Nº ${prestamo.id}</h1>
<p>Emitido el ${escaparHtml(formatearFecha(fechaISO()))}</p>
<table>${filas
    .filter(([, valor]) => valor)
    .map(([campo, valor]) => `<tr><th>${escaparHtml(campo)}</th><td>${escaparHtml(valor)}</td></tr>`)
    .join('')}</table>
<footer>Si el ejemplar se devuelve después de la fecha límite, se aplica una sanción por días de mora.</footer>
<script>window.onload = () => window.print()</script>
</body></html>`)
  ventana.document.close()
}

function Comprobante({ prestamo, onCerrar }) {
  return (
    <div className="space-y-3 rounded-xl border border-(--color-brand-mint)/40 bg-slate-950/60 p-4">
      <p className="font-semibold text-(--color-brand-mint)">Comprobante de préstamo Nº {prestamo.id}</p>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-slate-500">Obra</dt>
        <dd className="text-slate-100">{prestamo.ejemplar?.libro.titulo}</dd>
        <dt className="text-slate-500">Ejemplar</dt>
        <dd className="font-mono text-slate-100">{prestamo.ejemplar?.codigoInterno}</dd>
        <dt className="text-slate-500">Lector</dt>
        <dd className="text-slate-100">@{prestamo.lector?.apodo}</dd>
        <dt className="text-slate-500">Fecha límite</dt>
        <dd className="text-slate-100">{formatearFecha(prestamo.fechaDevolucionEstimada)}</dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => imprimirComprobante(prestamo)} className={CLASES_BOTON_PRIMARIO}>
          <Printer aria-hidden="true" className="size-4" />
          Imprimir comprobante
        </button>
        <button type="button" onClick={onCerrar} className={CLASES_BOTON}>
          Nuevo préstamo
        </button>
      </div>
    </div>
  )
}

function FormularioPrestamo({ ejemplares, prestamos, onRegistrado }) {
  const [codigo, setCodigo] = useState('')
  const [lector, setLector] = useState(null)
  const [fecha, setFecha] = useState(() => fechaISO(sumarDias(DIAS_PRESTAMO_POR_DEFECTO)))
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(null)
  const [idComprobante, setIdComprobante] = useState(null)

  const ejemplar = codigo.trim() ? ejemplares.find((item) => mismoCodigo(item.codigoInterno, codigo)) : null
  const comprobante = idComprobante ? prestamos.find((item) => item.id === idComprobante) : null

  const enviar = async (evento) => {
    evento.preventDefault()
    setError(null)
    // 2.b — ejemplar inexistente o no disponible: se avisa y el formulario queda como está.
    if (!ejemplar) {
      setError(`No hay ningún ejemplar con el código ${codigo.trim()} en tu biblioteca. Ingresá otro código.`)
      return
    }
    if (ejemplar.estado !== ESTADO_EJEMPLAR.DISPONIBLE) {
      setError(
        `El ejemplar ${ejemplar.codigoInterno} no está disponible ` +
          `(estado actual: ${ETIQUETA_ESTADO_EJEMPLAR[ejemplar.estado] ?? ejemplar.estado}). Ingresá otro código.`,
      )
      return
    }
    setGuardando(true)
    try {
      // 2.a — si el lector está inhabilitado, la función SQL rechaza el préstamo con el motivo.
      const idPrestamo = await registrarPrestamo({
        idEjemplar: ejemplar.id,
        idLector: lector?.id,
        fechaDevolucionEstimada: fecha,
      })
      setIdComprobante(idPrestamo)
      setCodigo('')
      setLector(null)
      setFecha(fechaISO(sumarDias(DIAS_PRESTAMO_POR_DEFECTO)))
      onRegistrado()
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      setGuardando(false)
    }
  }

  if (idComprobante) {
    return (
      <Tarjeta titulo="Préstamo registrado">
        {comprobante ? (
          <Comprobante prestamo={comprobante} onCerrar={() => setIdComprobante(null)} />
        ) : (
          <Cargando texto="Generando comprobante…" />
        )}
      </Tarjeta>
    )
  }

  return (
    <Tarjeta titulo="Realizar un préstamo">
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prestamo-codigo" className="mb-1 block text-xs text-slate-500">
              Código del ejemplar *
            </label>
            <input
              id="prestamo-codigo"
              value={codigo}
              onChange={(evento) => {
                setCodigo(evento.target.value)
                setError(null)
              }}
              required
              autoComplete="off"
              placeholder="Ej.: BIB-000123"
              className={`${CLASES_CAMPO} font-mono`}
            />
            {ejemplar && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                {ejemplar.libro.titulo}
                <EstadoBadge estado={ejemplar.estado} />
              </p>
            )}
          </div>

          <SelectorBusqueda
            id="prestamo-lector"
            etiqueta="Lector (alias) *"
            placeholder="Buscá por alias (mínimo 2 letras)"
            buscar={buscarLectores}
            renderOpcion={OpcionLector}
            seleccionado={lector}
            onSeleccionar={(valor) => {
              setLector(valor)
              setError(null)
            }}
          />
        </div>

        <div className="sm:w-60">
          <label htmlFor="prestamo-fecha" className="mb-1 block text-xs text-slate-500">
            Fecha límite de devolución *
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

        <button type="submit" disabled={guardando || !codigo.trim() || !lector} className={CLASES_BOTON_PRIMARIO}>
          {guardando ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <ArrowLeftRight aria-hidden="true" className="size-4" />
          )}
          Registrar préstamo
        </button>
        <Aviso error={error} />
      </form>
    </Tarjeta>
  )
}

function FormularioDevolucion({ prestamos, onDevuelto }) {
  const [codigo, setCodigo] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [exito, setExito] = useState(null)
  const [error, setError] = useState(null)

  const prestamo = codigo.trim()
    ? prestamos.find(
        (item) =>
          item.estado !== ESTADO_PRESTAMO.DEVUELTO && mismoCodigo(item.ejemplar?.codigoInterno, codigo),
      )
    : null

  const confirmar = async () => {
    setGuardando(true)
    setError(null)
    try {
      const resultado = await registrarDevolucion(prestamo.id)
      setExito(describirDevolucion(prestamo.ejemplar?.libro.titulo, resultado))
      setCodigo('')
      onDevuelto()
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Tarjeta titulo="Registrar una devolución">
      <div className="space-y-4">
        <div className="sm:w-80">
          <label htmlFor="devolucion-codigo" className="mb-1 block text-xs text-slate-500">
            Código del ejemplar devuelto
          </label>
          <input
            id="devolucion-codigo"
            value={codigo}
            onChange={(evento) => {
              setCodigo(evento.target.value)
              setExito(null)
              setError(null)
            }}
            autoComplete="off"
            placeholder="Ej.: BIB-000123"
            className={`${CLASES_CAMPO} font-mono`}
          />
        </div>

        {codigo.trim() && !prestamo && (
          <p className="text-sm text-slate-400">No hay un préstamo en curso para ese código.</p>
        )}

        {prestamo && (
          <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-950/60 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-slate-100">{prestamo.ejemplar?.libro.titulo}</p>
              <EstadoBadge estado={estadoEfectivo(prestamo)} />
            </div>
            <p className="text-sm text-slate-400">
              Prestado a @{prestamo.lector?.apodo} el {formatearFecha(prestamo.fechaPrestamo)} · fecha límite{' '}
              {formatearFecha(prestamo.fechaDevolucionEstimada)}
            </p>
            <button type="button" onClick={confirmar} disabled={guardando} className={CLASES_BOTON_PRIMARIO}>
              {guardando ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <CornerDownLeft aria-hidden="true" className="size-4" />
              )}
              Confirmar devolución
            </button>
          </div>
        )}
        <Aviso exito={exito} error={error} />
      </div>
    </Tarjeta>
  )
}

function FilaPrestamo({ prestamo }) {
  const estado = estadoEfectivo(prestamo)

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Portada url={prestamo.ejemplar?.libro.portadaUrl} titulo={prestamo.ejemplar?.libro.titulo} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-100">
            <span className="text-slate-500">Nº {prestamo.id} · </span>
            {prestamo.ejemplar?.libro.titulo}
          </p>
          <p className="text-xs text-slate-400">
            @{prestamo.lector?.apodo ?? 'lector'} · código{' '}
            <span className="font-mono text-slate-300">{prestamo.ejemplar?.codigoInterno}</span>
          </p>
          <p className="text-xs text-slate-500">
            Prestado el {formatearFecha(prestamo.fechaPrestamo)} · fecha límite{' '}
            {formatearFecha(prestamo.fechaDevolucionEstimada)}
            {prestamo.fechaDevolucionReal && <> · devuelto el {formatearFecha(prestamo.fechaDevolucionReal)}</>}
          </p>
        </div>
        <EstadoBadge estado={estado} />
        <button
          type="button"
          onClick={() => imprimirComprobante(prestamo)}
          aria-label={`Imprimir comprobante del préstamo ${prestamo.id}`}
          title="Imprimir comprobante"
          className={`rounded-full p-2 text-slate-400 hover:text-white cursor-pointer ${CLASES_FOCO}`}
        >
          <Printer aria-hidden="true" className="size-4" />
        </button>
      </div>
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
        descripcion="Prestá ejemplares a lectores de la plataforma y registrá las devoluciones con el código del ejemplar."
      />

      {cargando && !datos ? (
        <Cargando />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <FormularioPrestamo ejemplares={ejemplares} prestamos={prestamos} onRegistrado={recargar} />
          <FormularioDevolucion prestamos={prestamos} onDevuelto={recargar} />
        </div>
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
              <FilaPrestamo key={`${prestamo.id}-${prestamo.estado}`} prestamo={prestamo} />
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  )
}
