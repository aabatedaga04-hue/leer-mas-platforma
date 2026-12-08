import { KeyRound, Mail, Pencil, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ConfirmarDescarte from './ConfirmarDescarte'
import { PasswordChecklist, PasswordInput, PasswordMatch } from './PasswordFields'
import { limpiarValidacion, mostrarValidacionEspanol } from './formValidation'
import { cambiarCredenciales, consultarCapacidadesSeguridad } from './seguridadCuentaApi'
import { useAuth } from './useAuth'

export default function SeguridadCuenta({ perfil, bloqueado, onEditando, esVistaPrevia = false }) {
  const { cerrarSesion } = useAuth()
  const [accion, setAccion] = useState(null)
  const [contrasenaActual, setContrasenaActual] = useState('')
  const [nuevaContrasena, setNuevaContrasena] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [nuevoCorreo, setNuevoCorreo] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [descartar, setDescartar] = useState(false)
  const [error, setError] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [espera, setEspera] = useState(0)
  const [capacidades, setCapacidades] = useState(null)
  const [errorCapacidades, setErrorCapacidades] = useState(null)
  const [intento, setIntento] = useState(0)
  useEffect(() => {
    if (esVistaPrevia) return undefined
    let vigente = true
    consultarCapacidadesSeguridad().then((valor) => { if (vigente) { setCapacidades(valor); setErrorCapacidades(null) } })
      .catch((fallo) => { if (vigente) setErrorCapacidades(fallo.message) })
    return () => { vigente = false }
  },[esVistaPrevia,perfil.id_usuario,intento])
  useEffect(() => { onEditando?.(Boolean(accion) || guardando) }, [accion, guardando, onEditando])
  useEffect(() => {
    if (!espera) return undefined
    const temporizador = setTimeout(() => setEspera((valor) => valor - 1),1000)
    return () => clearTimeout(temporizador)
  },[espera])
  const limpiar = () => {
    setAccion(null); setContrasenaActual(''); setNuevaContrasena(''); setConfirmacion(''); setNuevoCorreo(''); setError(null); setDescartar(false)
  }
  const cancelar = () => {
    if (contrasenaActual || nuevaContrasena || confirmacion || nuevoCorreo) setDescartar(true)
    else limpiar()
  }
  const guardar = async (evento) => {
    evento.preventDefault()
    if (guardando || esVistaPrevia) return
    setError(null); setAviso(null)
    if (accion === 'cambiar_correo' && nuevoCorreo.trim().toLowerCase() === perfil.email?.toLowerCase()) { setError('Ingresá un correo diferente del actual.'); return }
    setGuardando(true)
    try {
      const datos = accion === 'cambiar_correo' ? { accion,contrasenaActual,nuevoCorreo:nuevoCorreo.trim().toLowerCase() } : { accion,contrasenaActual,nuevaContrasena,confirmacion }
      const resultado = await cambiarCredenciales(datos)
      if (accion === 'cambiar_correo') {
        setAviso('Solicitud enviada. Revisá tu correo y completá las confirmaciones que te solicite el servicio. Tu correo actual seguirá vigente hasta terminar la verificación.')
        setEspera(60); limpiar()
      } else {
        if (!resultado.sesiones_cerradas) {
          limpiar()
          setAviso('La contraseña fue cambiada, pero no pudimos confirmar el cierre de todas las sesiones. Cerrá sesión e ingresá con tu contraseña nueva.')
          return
        }
        try { await cerrarSesion({contrasenaActualizada:true}) } catch {
          limpiar()
          setAviso('La contraseña fue cambiada. No pudimos cerrar esta vista: usá Salir y volvé a ingresar con la contraseña nueva.')
          return
        }
        // RutaProtegida redirige al ingreso. El aviso queda en el proveedor,
        // porque el cierre desmonta este formulario antes de resolver la promesa.
      }
    } catch (fallo) { setError(fallo.message || 'No pudimos completar la operación.') }
    finally { setGuardando(false); setContrasenaActual('') }
  }
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5" aria-labelledby="seguridad-cuenta-titulo">
      <div className="mb-4 flex items-center gap-2"><ShieldCheck aria-hidden="true" className="size-5 text-(--color-brand-secondary)" /><h2 id="seguridad-cuenta-titulo" className="font-serif text-xl text-(--color-brand-cream)">Acceso y seguridad</h2></div>
      {esVistaPrevia && <p className="mb-4 text-xs text-slate-400">Los cambios de acceso se realizan desde una cuenta activa. Esta vista usa datos ficticios.</p>}
      {aviso && <p role="status" className="mb-4 rounded-xl border border-amber-700/40 bg-amber-950/20 p-3 text-sm leading-6 text-amber-100">{aviso}</p>}
      {error && <p role="alert" className="mb-4 rounded-xl border border-red-800/50 bg-red-950/30 p-3 text-sm text-red-200">{error}</p>}
      {errorCapacidades && <div className="mb-4 text-sm text-slate-400"><p role="alert">{errorCapacidades}</p><button type="button" onClick={() => { setErrorCapacidades(null); setIntento((valor) => valor + 1) }} className="mt-2 text-(--color-brand-cream)">Reintentar</button></div>}
      {!esVistaPrevia && !capacidades && !errorCapacidades && <p role="status" className="mb-3 text-sm text-slate-400">Comprobando las opciones de seguridad…</p>}
      <fieldset disabled={bloqueado || guardando || esVistaPrevia || !capacidades} aria-busy={guardando} className="min-w-0 disabled:opacity-60">
        <legend className="sr-only">Administrar credenciales</legend>
        {!accion ? <div className="grid gap-2 min-[520px]:grid-cols-2">
          <div className="flex min-w-0 items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/30 p-4">
            <div className="min-w-0"><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400"><Mail aria-hidden="true" className="size-3.5" />Correo de acceso</p><p className="mt-2 break-words text-sm text-slate-100">{perfil.email}</p><p className="mt-2 text-xs leading-5 text-slate-500">El correo nuevo requiere verificación.</p></div>
            <button type="button" disabled={espera > 0 || !capacidades?.cambio_correo} aria-label="Cambiar correo de acceso" onClick={() => { setAccion('cambiar_correo'); setError(null); setAviso(null) }} className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-700 text-slate-300 hover:text-(--color-brand-cream) disabled:opacity-40"><Pencil aria-hidden="true" className="size-3.5" /></button>
          </div>
          <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/30 p-4"><div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400"><KeyRound aria-hidden="true" className="size-3.5" />Contraseña</p><p className="mt-2 tracking-widest text-slate-100" aria-label="Contraseña protegida">••••••••</p><p className="mt-2 text-xs leading-5 text-slate-500">Para cambiarla verificaremos tu identidad.</p></div><button type="button" aria-label="Cambiar contraseña" onClick={() => { setAccion('cambiar_contrasena'); setError(null); setAviso(null) }} className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-700 text-slate-300 hover:text-(--color-brand-cream)"><Pencil aria-hidden="true" className="size-3.5" /></button></div>
        </div> : <form onSubmit={guardar} className="space-y-4 rounded-xl border border-slate-700 bg-slate-950/40 p-4">
          <h3 className="font-semibold text-slate-100">{accion === 'cambiar_correo' ? 'Cambiar correo de acceso' : 'Cambiar contraseña'}</h3>
          <PasswordInput id="cu02-clave-actual" etiqueta="Contraseña actual" autoComplete="current-password" value={contrasenaActual} onChange={(evento) => setContrasenaActual(evento.target.value)} />
          {accion === 'cambiar_correo' ? <label className="block space-y-2.5 text-sm font-medium text-slate-300">Correo nuevo<input autoFocus type="email" maxLength={254} autoComplete="email" required value={nuevoCorreo} onChange={(evento) => setNuevoCorreo(evento.target.value)} onInput={limpiarValidacion} onInvalid={mostrarValidacionEspanol} className="block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-slate-100" /></label> : <>
            <div className="grid gap-4 sm:grid-cols-2"><PasswordInput id="cu02-clave-nueva" etiqueta="Contraseña nueva" autoComplete="new-password" value={nuevaContrasena} onChange={(evento) => setNuevaContrasena(evento.target.value)} describedBy="cu02-requisitos" /><PasswordInput id="cu02-clave-confirmacion" etiqueta="Confirmar contraseña nueva" autoComplete="new-password" value={confirmacion} onChange={(evento) => setConfirmacion(evento.target.value)} describedBy="cu02-coincidencia" invalid={Boolean(confirmacion) && confirmacion !== nuevaContrasena} /></div>
            <PasswordChecklist contrasena={nuevaContrasena} id="cu02-requisitos" /><PasswordMatch contrasena={nuevaContrasena} confirmacion={confirmacion} id="cu02-coincidencia" />
            <p className="text-xs leading-5 text-slate-400">Después del cambio vas a volver a ingresar. Las demás sesiones también se cerrarán.</p>
          </>}
          <div className="flex flex-wrap items-center justify-between gap-3"><Link to="/recuperar-contrasena" className="text-xs text-(--color-brand-cream)">No recuerdo mi contraseña: verificar por correo</Link><div className="flex gap-2"><button type="button" onClick={cancelar} className="rounded-lg border border-slate-700 px-3 py-2 text-sm">Cancelar</button><button type="submit" className="rounded-lg bg-(--color-brand-primary) px-4 py-2 text-sm font-semibold text-white">{guardando ? 'Procesando…' : accion === 'cambiar_correo' ? 'Enviar verificación' : 'Guardar contraseña'}</button></div></div>
        </form>}
        {espera > 0 && <p role="status" className="mt-3 text-xs text-slate-400">Podés solicitar otro cambio de correo en {espera} segundos.</p>}
        {!esVistaPrevia && capacidades && !capacidades.cambio_correo && <p className="mt-3 text-xs text-slate-500">El cambio de correo estará disponible próximamente. Tu correo actual sigue vigente.</p>}
      </fieldset>
      <ConfirmarDescarte abierto={descartar} onVolver={() => setDescartar(false)} onDescartar={limpiar} />
    </section>
  )
}
