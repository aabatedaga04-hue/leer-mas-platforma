import { useEffect, useState } from 'react'
import { FileClock, RefreshCw } from 'lucide-react'
import ConfirmarDescarte from './ConfirmarDescarte'
import { PasswordInput } from './PasswordFields'
import { limpiarValidacion, mostrarValidacionEspanol } from './formValidation'
import { obtenerGestionCuenta } from './gestionCuentaApi'
import { cambiarCredenciales } from './seguridadCuentaApi'
import { useAuth } from './useAuth'

const INPUT = 'block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-(--color-brand-secondary) focus:outline-none'
const TIPOS = { modificacion_institucional:'Cambio de datos verificados', desactivacion_institucional:'Desactivación institucional' }
const ESTADOS = { pendiente:'Pendiente de revisión', aprobada:'Aprobada', rechazada:'Rechazada' }
const VACIO = { obligaciones:{total_prestamos:0,prestamos:[],sanciones_vigentes:0,puede_desactivar:true},solicitudes:[] }

export default function GestionCuenta({ perfil, bloqueado, onEditando, esVistaPrevia = false }) {
  const { cerrarSesion, refrescar } = useAuth()
  const institucional = ['biblioteca','editorial'].includes(perfil.tipo_usuario)
  const nombreActual = perfil.tipo_usuario === 'biblioteca' ? perfil.detalle?.nombre ?? '' : perfil.detalle?.razon_social ?? ''
  const cuitActual = perfil.detalle?.cuit ?? ''
  const [estado,setEstado] = useState(esVistaPrevia ? VACIO : null)
  const [errorCarga,setErrorCarga] = useState(null)
  const [intento,setIntento] = useState(0)
  const [accion,setAccion] = useState(null)
  const [nombre,setNombre] = useState(nombreActual)
  const [cuit,setCuit] = useState(cuitActual)
  const [motivo,setMotivo] = useState('')
  const [contrasena,setContrasena] = useState('')
  const [confirmacion,setConfirmacion] = useState(false)
  const [guardando,setGuardando] = useState(false)
  const [error,setError] = useState(null)
  const [aviso,setAviso] = useState(null)
  const [descarte,setDescarte] = useState(false)
  useEffect(() => { onEditando?.(Boolean(accion) || guardando) },[accion,guardando,onEditando])
  useEffect(() => {
    if (esVistaPrevia) return undefined
    let vigente = true
    obtenerGestionCuenta().then((datos) => { if (vigente) { setEstado(datos); setErrorCarga(null) } })
      .catch((fallo) => { if (vigente) setErrorCarga(fallo.message) })
    return () => { vigente = false }
  },[esVistaPrevia,perfil.id_usuario,intento])
  const limpiar = () => { setAccion(null);setNombre(nombreActual);setCuit(cuitActual);setMotivo('');setContrasena('');setConfirmacion(false);setError(null);setDescarte(false) }
  const abrir = (siguiente) => { limpiar();setAviso(null);setAccion(siguiente) }
  const cancelar = () => {
    if (contrasena || motivo || confirmacion || nombre!==nombreActual || cuit!==cuitActual) setDescarte(true)
    else limpiar()
  }
  const pendiente = (tipo) => estado?.solicitudes.some((solicitud) => solicitud.tipo===tipo && solicitud.estado==='pendiente')
  const guardar = async (evento) => {
    evento.preventDefault()
    if (esVistaPrevia || guardando) return
    setGuardando(true);setError(null);setAviso(null)
    try {
      const datos = accion==='solicitar_modificacion'
        ? {accion,contrasenaActual:contrasena,datosInstitucionales:{nombre_verificado:nombre,cuit},motivo}
        : {accion,contrasenaActual:contrasena,confirmacion:confirmacion?'DESACTIVAR':'',motivo}
      const resultado = await cambiarCredenciales(datos)
      if (resultado.cuenta_desactivada) {
        try { await cerrarSesion({cuentaDesactivada:true}) } catch {
          setAviso('Tu cuenta quedó desactivada. No pudimos confirmar el cierre de esta sesión: usá Salir para finalizar.')
          await refrescar()
        }
      } else {
        limpiar()
        setAviso('Solicitud registrada. La FLC revisará el pedido; los datos y el estado de tu cuenta se mantienen vigentes hasta su resolución.')
        try { setEstado(await obtenerGestionCuenta()) } catch { setErrorCarga('La solicitud se registró, pero no pudimos actualizar su estado. Pulsá Actualizar para consultarlo.') }
      }
    } catch (fallo) { setError(fallo.message || 'No pudimos completar la operación. Consultá su estado antes de repetirla.') }
    finally { setGuardando(false);setContrasena('') }
  }
  return <section aria-labelledby="gestion-cuenta-titulo" className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 id="gestion-cuenta-titulo" className="flex items-center gap-2 font-serif text-xl text-(--color-brand-cream)"><FileClock aria-hidden="true" className="size-5" />Gestión de cuenta</h2>{!esVistaPrevia && <button type="button" disabled={guardando} onClick={() => setIntento((valor)=>valor+1)} className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-(--color-brand-cream)"><RefreshCw aria-hidden="true" className="size-3.5" />Actualizar</button>}</div>
    {esVistaPrevia && <p className="mb-3 text-xs text-slate-400">Podés explorar estas opciones con datos ficticios. Los envíos están deshabilitados en la vista previa.</p>}
    {errorCarga && <p role="alert" className="mb-3 text-sm text-amber-200">{errorCarga}</p>}
    {error && <p role="alert" className="mb-3 text-sm text-red-200">{error}</p>}
    {aviso && <p role="status" className="mb-3 rounded-xl border border-emerald-700/40 bg-emerald-950/20 p-3 text-sm leading-6 text-emerald-100">{aviso}</p>}
    {!estado ? !errorCarga && <p role="status" className="text-sm text-slate-400">Consultando obligaciones y solicitudes…</p> : <>
      {institucional && estado.solicitudes.length>0 && <ul aria-label="Mis solicitudes institucionales" className="mb-4 divide-y divide-slate-800 rounded-xl border border-slate-800 px-4">{estado.solicitudes.map((solicitud)=><li key={solicitud.id_solicitud} className="py-3"><div className="flex flex-wrap justify-between gap-2 text-sm"><p>{TIPOS[solicitud.tipo] ?? 'Solicitud institucional'}</p><span className="text-(--color-brand-cream)">{ESTADOS[solicitud.estado] ?? 'En revisión'}</span></div>{solicitud.comentario_resolucion && <p className="mt-2 text-xs text-slate-400">{solicitud.comentario_resolucion}</p>}</li>)}</ul>}
      {!estado.obligaciones.puede_desactivar && <div role="status" className="mb-4 space-y-2 rounded-xl border border-amber-800/40 bg-amber-950/20 p-4 text-sm text-amber-100"><p>Antes de desactivar, resolvé las obligaciones pendientes.</p><p>{estado.obligaciones.total_prestamos} préstamos sin cerrar · {estado.obligaciones.sanciones_vigentes} sanciones vigentes</p>{estado.obligaciones.prestamos.length>0 && <ul className="space-y-1 text-xs">{estado.obligaciones.prestamos.map((p)=><li key={p.id_prestamo}>Préstamo #{p.id_prestamo} · devolución prevista: {new Date(p.fecha_devolucion_estimada+'T12:00:00').toLocaleDateString('es-AR')}</li>)}</ul>}</div>}
      <fieldset disabled={bloqueado || guardando} aria-busy={guardando} className="min-w-0 disabled:opacity-60"><legend className="sr-only">Solicitudes y desactivación</legend>
        {!accion ? <div className="flex flex-wrap gap-3">{institucional && <button type="button" disabled={pendiente('modificacion_institucional')} onClick={()=>abrir('solicitar_modificacion')} className="rounded-full border border-slate-700 px-4 py-2 text-sm text-slate-200 disabled:opacity-40">Solicitar cambio de datos verificados</button>}<button type="button" disabled={!estado.obligaciones.puede_desactivar || pendiente('desactivacion_institucional')} onClick={()=>abrir('desactivar_cuenta')} className="rounded-full border border-red-900/60 px-4 py-2 text-sm text-red-200 disabled:opacity-40">{institucional?'Solicitar desactivación':'Desactivar cuenta'}</button></div>
        : <form onSubmit={guardar} className="space-y-4 rounded-xl border border-slate-700 bg-slate-950/40 p-4">
          <h3 className="font-semibold text-slate-100">{accion==='solicitar_modificacion'?'Cambio de datos verificados':institucional?'Solicitud de desactivación':'Desactivar mi cuenta'}</h3>
          <p className="text-sm leading-6 text-slate-400">{accion==='solicitar_modificacion'?'Los datos nuevos se envían para revisión. Los actuales siguen vigentes hasta que la FLC apruebe el pedido.':institucional?'La cuenta institucional seguirá activa hasta que la FLC revise y resuelva la solicitud.':'Tu perfil dejará de estar visible y se cerrarán tus sesiones. Se conservan tus obras, reseñas, préstamos y demás historial.'}</p>
          {accion==='solicitar_modificacion' && <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-2 text-sm text-slate-300">{perfil.tipo_usuario==='biblioteca'?'Nombre institucional nuevo':'Razón social nueva'}<input required autoFocus maxLength={150} value={nombre} onChange={(e)=>setNombre(e.target.value)} onInput={limpiarValidacion} onInvalid={mostrarValidacionEspanol} className={INPUT} /></label><label className="space-y-2 text-sm text-slate-300">CUIT nuevo<input required maxLength={20} pattern="[0-9-]{11,20}" value={cuit} onChange={(e)=>setCuit(e.target.value)} onInput={limpiarValidacion} onInvalid={mostrarValidacionEspanol} className={INPUT} /></label></div>}
          {institucional && <label className="block space-y-2 text-sm text-slate-300">Motivo del pedido (opcional)<textarea rows={3} maxLength={1000} value={motivo} onChange={(e)=>setMotivo(e.target.value)} className={INPUT} /></label>}
          <PasswordInput id="cu02-clave-gestion" etiqueta="Contraseña actual" autoComplete="current-password" value={contrasena} onChange={(e)=>setContrasena(e.target.value)} />
          {accion==='desactivar_cuenta' && <label className="flex items-start gap-2 text-sm leading-6 text-slate-300"><input required type="checkbox" checked={confirmacion} onChange={(e)=>setConfirmacion(e.target.checked)} onInput={limpiarValidacion} onInvalid={mostrarValidacionEspanol} className="mt-1" />Confirmo que quiero {institucional?'solicitar la desactivación de la institución':'desactivar mi cuenta y conservar su historial'}.</label>}
          <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={cancelar} className="rounded-lg border border-slate-700 px-3 py-2 text-sm">Cancelar</button><button type="submit" disabled={esVistaPrevia} className="rounded-lg bg-(--color-brand-primary) px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{guardando?'Procesando…':accion==='desactivar_cuenta'&&!institucional?'Confirmar desactivación':'Enviar solicitud'}</button></div>
        </form>}
      </fieldset>
    </>}
    <ConfirmarDescarte abierto={descarte} onVolver={()=>setDescarte(false)} onDescartar={limpiar} />
  </section>
}
