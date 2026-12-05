import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { confirmarCorreo, reenviarVerificacion } from './authApi'
import { leerEnlaceVerificacion } from './enlaceVerificacion'
import { limpiarValidacion, mostrarValidacionEspanol } from './formValidation'
import { useAuth } from './useAuth'

export default function VerificarCorreo() {
  const { cargando, estaAutenticado, usuarioAuth, perfil, error: errorPerfil, refrescar } = useAuth()
  const navegar = useNavigate()
  const [enlace, setEnlace] = useState(() => leerEnlaceVerificacion(window.location))
  const [confirmando, setConfirmando] = useState(false)
  const [email, setEmail] = useState('')
  const [reenviando, setReenviando] = useState(false)
  const [aviso, setAviso] = useState(null)
  const [errorReenvio, setErrorReenvio] = useState(null)
  const [espera, setEspera] = useState(0)
  const bloqueoConfirmacion = useRef(false)
  const verificado = Boolean(estaAutenticado && usuarioAuth?.email_confirmed_at && perfil)
  const destino = perfil?.estado === 'activo' ? '/catalogo' : '/estado-solicitud'

  useEffect(() => {
    if (cargando || confirmando || !verificado || enlace.error || enlace.tokenHash) return undefined
    const temporizador = setTimeout(() => navegar(destino, { replace: true }), 1200)
    return () => clearTimeout(temporizador)
  }, [cargando, confirmando, verificado, enlace, destino, navegar])

  useEffect(() => {
    if (!espera) return undefined
    const temporizador = setTimeout(() => setEspera((actual) => Math.max(0, actual - 1)), 1000)
    return () => clearTimeout(temporizador)
  }, [espera])

  const confirmar = async () => {
    if (bloqueoConfirmacion.current || !enlace.tokenHash) return
    bloqueoConfirmacion.current = true
    setConfirmando(true)
    // Quitar la credencial de la barra e historial antes de consumirla.
    navegar('/verificar-correo', { replace: true })
    try {
      await confirmarCorreo(enlace.tokenHash)
      setEnlace({ tokenHash: null, error: null })
    } catch (fallo) {
      setEnlace({ tokenHash: null, error: fallo.message })
    } finally {
      bloqueoConfirmacion.current = false
      setConfirmando(false)
    }
  }

  const reenviar = async (evento) => {
    evento.preventDefault()
    if (reenviando || espera) return
    setReenviando(true)
    setErrorReenvio(null)
    setAviso(null)
    try {
      await reenviarVerificacion(email)
      setAviso('Si tu cuenta sigue pendiente de verificación, recibirás un nuevo enlace. Revisá también Spam. Si ya confirmaste el correo, ingresá con tu cuenta.')
      setEspera(60)
    } catch (fallo) {
      setErrorReenvio(fallo.message)
    } finally {
      setReenviando(false)
    }
  }

  const mostrarReenvio = !cargando && !confirmando && !enlace.tokenHash && (!verificado || Boolean(enlace.error))

  return (
    <section className="mx-auto max-w-lg rounded-2xl border border-slate-800 bg-slate-900/80 p-6 sm:p-8">
      <h1 className="text-center font-serif text-3xl text-(--color-brand-cream)">Verificación de correo</h1>
      {confirmando || cargando ? (
        <p role="status" className="mt-4 text-center text-slate-300">Validando tu cuenta…</p>
      ) : enlace.tokenHash ? (
        <div className="mt-5 space-y-5 text-center">
          <p className="text-sm leading-6 text-slate-300">Confirmá tu correo para continuar en LEER+. Este enlace puede usarse una sola vez.</p>
          <button type="button" onClick={confirmar} className="w-full rounded-lg bg-(--color-brand-primary) px-5 py-3 font-semibold text-white hover:opacity-90">Confirmar mi correo</button>
        </div>
      ) : enlace.error ? (
        <p role="alert" className="mt-5 rounded-lg border border-amber-800/40 bg-amber-950/20 p-4 text-sm leading-6 text-(--color-brand-cream)">{enlace.error}</p>
      ) : estaAutenticado && errorPerfil ? (
        <div className="mt-5 space-y-4 text-sm leading-6">
          <p role="alert" className="text-red-200">Tu sesión está iniciada, pero no pudimos cargar tu perfil. Esto no significa que el enlace haya vencido.</p>
          <button type="button" onClick={refrescar} className="font-semibold text-(--color-brand-cream) underline underline-offset-4">Volver a cargar mi perfil</button>
        </div>
      ) : verificado ? (
        <div className="mt-5 space-y-4 text-center">
          <p role="status" className="text-slate-300">Tu correo está verificado. Te estamos llevando al siguiente paso.</p>
          <Link to={destino} className="text-sm font-semibold text-(--color-brand-cream) hover:underline">Continuar en LEER+</Link>
        </div>
      ) : (
        <p className="mt-5 text-sm leading-6 text-slate-300">Si ya confirmaste tu correo, ingresá con tu cuenta. Si todavía no lo hiciste, abrí el enlace más reciente o solicitá uno nuevo.</p>
      )}

      {mostrarReenvio && (
        <div className="mt-6 space-y-5">
          <Link to="/ingresar" className="inline-block text-sm font-semibold text-(--color-brand-cream) hover:underline">Ir al inicio de sesión</Link>
          <form onSubmit={reenviar} className="space-y-4 border-t border-slate-800 pt-5">
            <h2 className="text-sm font-semibold text-slate-200">Solicitar otro enlace</h2>
            <label htmlFor="verificacion-email" className="block space-y-2.5 text-sm text-slate-300">
              <span>Correo electrónico de tu cuenta</span>
              <input id="verificacion-email" type="email" autoComplete="email" required value={email} onChange={(evento) => setEmail(evento.target.value)} onInput={limpiarValidacion} onInvalid={mostrarValidacionEspanol} className="w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2.5 text-slate-100 focus:outline-none focus:ring-2 focus:ring-(--color-brand-primary)/40" />
            </label>
            {aviso && <p role="status" className="text-sm leading-6 text-emerald-200">{aviso}</p>}
            {errorReenvio && <p role="alert" className="text-sm text-red-200">{errorReenvio}</p>}
            <button type="submit" disabled={reenviando || espera > 0} className="w-full rounded-lg border border-slate-600 px-4 py-2.5 text-sm font-semibold text-(--color-brand-cream) hover:border-(--color-brand-secondary) disabled:opacity-60">{reenviando ? 'Enviando…' : espera ? `Podés reenviar en ${espera} s` : 'Reenviar verificación'}</button>
          </form>
        </div>
      )}
    </section>
  )
}
