/**
 * CU16 — Administrar Solicitudes de Rol (actor: Administrador).
 *
 * Bandeja de las bibliotecas y editoriales que se registraron (CU01) y esperan
 * verificación. El admin revisa datos y los dos PDF y aprueba o rechaza.
 * Al aprobar, el trigger de la base activa la cuenta y le avisa a la institución.
 */

import { useCallback, useState } from 'react'
import { Building2, Check, FileText, Loader2, X } from 'lucide-react'

import { formatearFecha, listarSolicitudesRol, obtenerEnlaceDocumento, resolverSolicitudRol } from './bibliotecasApi'
import {
  Aviso,
  CLASES_BOTON,
  CLASES_BOTON_PRIMARIO,
  CLASES_FOCO,
  Cargando,
  Encabezado,
  EstadoBadge,
  Tarjeta,
  Vacio,
} from './piezasBibliotecas'
import { useCargaDatos } from './useCargaDatos'

const FILTROS = [
  { valor: 'pendiente', etiqueta: 'Pendientes' },
  { valor: 'aprobada', etiqueta: 'Aprobadas' },
  { valor: 'rechazada', etiqueta: 'Rechazadas' },
  { valor: null, etiqueta: 'Todas' },
]

const ETIQUETA_ROL = { biblioteca: 'Biblioteca', editorial: 'Editorial' }

function formatearCuit(cuit) {
  const digitos = String(cuit ?? '').replace(/\D/g, '')
  return digitos.length === 11 ? `${digitos.slice(0, 2)}-${digitos.slice(2, 10)}-${digitos.slice(10)}` : cuit
}

function Dato({ etiqueta, children }) {
  if (!children) return null
  return (
    <div>
      <dt className="text-xs text-slate-500">{etiqueta}</dt>
      <dd className="break-words text-sm text-slate-200">{children}</dd>
    </div>
  )
}

function BotonDocumento({ documento }) {
  const [abriendo, setAbriendo] = useState(false)
  const [error, setError] = useState(null)

  const abrir = async () => {
    setAbriendo(true)
    setError(null)
    // Se abre la pestaña antes del await: si no, el navegador la bloquea como popup.
    // Sin 'noopener' en el open (haría que devuelva null); se corta a mano.
    const pestana = window.open('', '_blank')
    if (pestana) pestana.opener = null
    try {
      const enlace = await obtenerEnlaceDocumento(documento.ruta)
      if (pestana) pestana.location.href = enlace
      else window.open(enlace, '_blank', 'noopener')
    } catch (fallo) {
      pestana?.close()
      setError(fallo.message)
    } finally {
      setAbriendo(false)
    }
  }

  return (
    <span>
      <button type="button" onClick={abrir} disabled={abriendo} className={CLASES_BOTON}>
        {abriendo ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <FileText aria-hidden="true" className="size-4" />}
        {documento.nombre}
      </button>
      {error && <span role="alert" className="ml-2 text-xs text-red-300">{error}</span>}
    </span>
  )
}

function TarjetaSolicitud({ solicitud, onResuelta }) {
  const [enCurso, setEnCurso] = useState(null)
  const [confirmar, setConfirmar] = useState(null)
  const [error, setError] = useState(null)
  const pendiente = solicitud.estado === 'pendiente'

  const resolver = async (aprobar) => {
    setEnCurso(aprobar ? 'aprobar' : 'rechazar')
    setError(null)
    try {
      await resolverSolicitudRol(solicitud.id, aprobar)
      onResuelta(aprobar ? `Se aprobó a ${solicitud.nombre}.` : `Se rechazó a ${solicitud.nombre}.`)
    } catch (fallo) {
      setError(fallo.message)
      setEnCurso(null)
      setConfirmar(null)
    }
  }

  return (
    <li className="rounded-xl border border-slate-800 bg-slate-950/50 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-(--color-brand-primary)/20 text-(--color-brand-cream)">
            <Building2 aria-hidden="true" className="size-5" />
          </div>
          <div>
            <p className="font-semibold text-slate-100">{solicitud.nombre ?? 'Sin nombre'}</p>
            <p className="text-xs text-slate-400">
              {ETIQUETA_ROL[solicitud.tipoRol] ?? solicitud.tipoRol} · solicitada el {formatearFecha(solicitud.fechaSolicitud)}
            </p>
          </div>
        </div>
        <EstadoBadge estado={solicitud.estado} />
      </div>

      <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Dato etiqueta="CUIT">{formatearCuit(solicitud.cuit)}</Dato>
        <Dato etiqueta="Razón social">{solicitud.razonSocial}</Dato>
        <Dato etiqueta="Correo">{solicitud.email}</Dato>
        <Dato etiqueta="Teléfono">{solicitud.telefono}</Dato>
        <Dato etiqueta="Dirección">{solicitud.direccion}</Dato>
        <Dato etiqueta="Sitio web">{solicitud.sitioWeb}</Dato>
        {solicitud.fechaResolucion && <Dato etiqueta="Resuelta el">{formatearFecha(solicitud.fechaResolucion)}</Dato>}
      </dl>

      <div className="mt-4">
        <p className="mb-2 text-xs text-slate-500">Documentación</p>
        {solicitud.documentos.length ? (
          <div className="flex flex-wrap gap-2">
            {solicitud.documentos.map((documento) => (
              <BotonDocumento key={documento.ruta} documento={documento} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-400">No se adjuntaron documentos.</p>
        )}
      </div>

      {pendiente && (
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
          {confirmar ? (
            <>
              <span className="text-sm text-slate-300">
                {confirmar === 'aprobar'
                  ? '¿Aprobar? La cuenta quedará activa de inmediato.'
                  : '¿Rechazar? La institución recibirá un aviso.'}
              </span>
              <button
                type="button"
                onClick={() => resolver(confirmar === 'aprobar')}
                disabled={Boolean(enCurso)}
                className={CLASES_BOTON_PRIMARIO}
              >
                {enCurso && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmar(null)}
                disabled={Boolean(enCurso)}
                className={`text-xs font-semibold text-slate-400 hover:text-white cursor-pointer ${CLASES_FOCO}`}
              >
                Cancelar
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setConfirmar('aprobar')} className={CLASES_BOTON_PRIMARIO}>
                <Check aria-hidden="true" className="size-4" />
                Aprobar
              </button>
              <button type="button" onClick={() => setConfirmar('rechazar')} className={CLASES_BOTON}>
                <X aria-hidden="true" className="size-4" />
                Rechazar
              </button>
            </>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
    </li>
  )
}

export default function SolicitudesRol() {
  const [filtro, setFiltro] = useState('pendiente')
  const [exito, setExito] = useState(null)
  const cargar = useCallback(() => listarSolicitudesRol(filtro), [filtro])
  const { datos: solicitudes, cargando, error, recargar } = useCargaDatos(cargar)

  return (
    <div className="space-y-6">
      <Encabezado
        etiqueta="Administración · CU16"
        titulo="Solicitudes de rol"
        descripcion="Verificá a las bibliotecas y editoriales que pidieron registrarse en la plataforma."
      />

      <Tarjeta>
        <div role="tablist" aria-label="Filtrar solicitudes" className="mb-4 flex flex-wrap gap-2">
          {FILTROS.map((item) => (
            <button
              key={item.etiqueta}
              type="button"
              role="tab"
              aria-selected={filtro === item.valor}
              onClick={() => {
                setFiltro(item.valor)
                setExito(null)
              }}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer ${CLASES_FOCO} ${
                filtro === item.valor
                  ? 'bg-(--color-brand-primary) text-white'
                  : 'border border-slate-700 text-slate-400 hover:text-(--color-brand-cream)'
              }`}
            >
              {item.etiqueta}
            </button>
          ))}
        </div>

        <Aviso exito={exito} />
        {cargando && <Cargando texto="Cargando solicitudes…" />}
        {error && <Aviso error={error} />}
        {!cargando && !error && !solicitudes?.length && <Vacio>No hay solicitudes en esta lista.</Vacio>}
        {!cargando && !error && solicitudes?.length > 0 && (
          <ul className="space-y-4">
            {solicitudes.map((solicitud) => (
              <TarjetaSolicitud
                key={`${solicitud.id}-${solicitud.estado}`}
                solicitud={solicitud}
                onResuelta={(mensaje) => {
                  setExito(mensaje)
                  recargar()
                }}
              />
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  )
}
