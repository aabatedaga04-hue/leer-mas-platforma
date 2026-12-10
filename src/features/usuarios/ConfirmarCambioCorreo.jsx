import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { confirmarCambioCorreo, consultarCorreoVigente, leerConfirmacionCambioCorreo } from './seguridadCuentaApi'
import { useAuth } from './useAuth'

export default function ConfirmarCambioCorreo() {
  const { cargando, estaAutenticado } = useAuth()
  const navegar = useNavigate()
  const [enlace] = useState(() => leerConfirmacionCambioCorreo(window.location))
  const [resultado, setResultado] = useState(null)
  const [error, setError] = useState(enlace.error)
  const [confirmando, setConfirmando] = useState(false)
  const [confirmado, setConfirmado] = useState(false)
  const [reintento, setReintento] = useState(null)
  const bloqueo = useRef(false)
  useEffect(() => {
    if (!cargando && (window.location.search || window.location.hash)) navegar('/confirmar-cambio-correo',{replace:true})
  },[cargando,navegar])
  useEffect(() => {
    if (cargando || enlace.tokenHash || enlace.error || !estaAutenticado) return undefined
    let vigente = true
    consultarCorreoVigente().then((datos) => { if (vigente) setResultado(datos) }).catch((fallo) => { if (vigente) { setError(fallo.message); setReintento('consultar') } })
    return () => { vigente = false }
  },[cargando,estaAutenticado,enlace])
  const confirmar = async () => {
    if (bloqueo.current || confirmado) return
    bloqueo.current = true
    setConfirmando(true); setError(null); setReintento(null)
    try { setResultado(await confirmarCambioCorreo(enlace.tokenHash)); setConfirmado(true) }
    catch (fallo) {
      setError(fallo.message)
      if (fallo.code === 'consulta_posterior') { setConfirmado(true); setReintento('consultar') }
      else if (fallo.code === 'conexion_confirmacion') setReintento('confirmar')
    }
    finally { bloqueo.current = false; setConfirmando(false) }
  }
  const consultar = async () => {
    if (bloqueo.current) return
    bloqueo.current = true; setConfirmando(true); setError(null); setReintento(null)
    try { setResultado(await consultarCorreoVigente()) }
    catch (fallo) { setError(fallo.message); setReintento('consultar') }
    finally { bloqueo.current = false; setConfirmando(false) }
  }
  return (
    <section className="mx-auto max-w-lg space-y-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-6 sm:p-8">
      <h1 className="font-serif text-3xl text-(--color-brand-cream)">Cambio de correo</h1>
      {error ? <p role="alert" className="text-sm leading-6 text-amber-100">{error}</p>
        : cargando || confirmando ? <p role="status" className="text-sm text-slate-300">Comprobando la confirmación…</p>
        : enlace.tokenHash && !confirmado ? <><p className="text-sm leading-6 text-slate-300">Confirmá este enlace para continuar con el cambio de correo. Solo puede utilizarse una vez.</p><button type="button" onClick={confirmar} className="w-full rounded-lg bg-(--color-brand-primary) px-4 py-3 font-semibold text-white">Confirmar cambio de correo</button></>
        : resultado ? <div role="status" className="space-y-3 text-sm leading-6 text-slate-300"><p>{resultado.pendiente ? 'La verificación todavía está pendiente. Completá también la confirmación de la otra casilla si recibiste dos mensajes.' : 'Este es el correo vigente de tu cuenta:'}</p>{resultado.email && <p className="break-words font-semibold text-(--color-brand-cream)">{resultado.email}</p>}</div>
        : <p className="text-sm leading-6 text-slate-300">Ingresá con tu cuenta para consultar el correo vigente. Si falta una confirmación, revisá las casillas involucradas. Podés solicitar otro enlace desde Mi perfil.</p>}
      <Link to={estaAutenticado ? '/mi-perfil' : '/ingresar'} className="inline-block text-sm font-semibold text-(--color-brand-cream)">{estaAutenticado ? 'Volver a Mi perfil' : 'Ir al ingreso'}</Link>
      {reintento && <button type="button" disabled={confirmando} onClick={reintento === 'confirmar' ? confirmar : consultar} className="block rounded-lg border border-slate-600 px-4 py-2 text-sm text-(--color-brand-cream)">{reintento === 'confirmar' ? 'Reintentar confirmación' : 'Volver a consultar el correo'}</button>}
    </section>
  )
}
