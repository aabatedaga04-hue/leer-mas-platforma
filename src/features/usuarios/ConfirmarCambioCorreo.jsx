import { useEffect, useState } from 'react'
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
  useEffect(() => {
    if (!cargando && (window.location.search || window.location.hash)) navegar('/confirmar-cambio-correo',{replace:true})
  },[cargando,navegar])
  useEffect(() => {
    if (cargando || enlace.tokenHash || enlace.error || !estaAutenticado) return undefined
    let vigente = true
    consultarCorreoVigente().then((datos) => { if (vigente) setResultado(datos) }).catch((fallo) => { if (vigente) setError(fallo.message) })
    return () => { vigente = false }
  },[cargando,estaAutenticado,enlace])
  const confirmar = async () => {
    if (confirmando || confirmado) return
    setConfirmando(true); setError(null)
    try { setResultado(await confirmarCambioCorreo(enlace.tokenHash)); setConfirmado(true) }
    catch (fallo) { setError(fallo.message) }
    finally { setConfirmando(false) }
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
    </section>
  )
}
