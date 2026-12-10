import { NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useId, useRef, useState } from 'react'
import { BookMarked, ChevronDown, PenLine } from 'lucide-react'

import { useAuth } from './useAuth'

const CLASES_FOCO =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--color-brand-cream) focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

const ETIQUETAS_ROL = {
  lector_escritor: 'Lector-Escritor',
  biblioteca: 'Biblioteca',
  editorial: 'Editorial',
  administrador: 'Administrador',
}

export function DesviarCuentaPendiente() {
  const { cargando, estaAutenticado, estaPendiente } = useAuth()
  const ubicacion = useLocation()
  const permitidas = ['/estado-solicitud', '/verificar-correo', '/confirmar-cambio-correo', '/restablecer-contrasena', '/terminos', '/privacidad']

  // Solo datos ficticios en desarrollo; no omite la proteccion de /mi-perfil.
  if (import.meta.env.DEV && ubicacion.pathname === '/vista-previa-cu02') return null

  if (!cargando && estaAutenticado && estaPendiente && !permitidas.includes(ubicacion.pathname)) {
    return <Navigate to="/estado-solicitud" replace />
  }
  return null
}

/** Accesos personales del menú del usuario, según el tipo de cuenta. */
function accesosPersonales(perfil, estaActivo) {
  if (!estaActivo) return []
  if (perfil?.tipo_usuario === 'lector_escritor') {
    return [
      { to: '/mis-listas', etiqueta: 'Mis listas', icono: BookMarked },
      { to: '/mis-escritos', etiqueta: 'Mis escritos', icono: PenLine },
    ]
  }
  return []
}

/**
 * Nombre del usuario. Si la cuenta tiene accesos personales, es un botón que
 * despliega un menú con ellos (patrón disclosure: botón con aria-expanded y una
 * lista de enlaces). Se cierra con Escape, con un clic afuera o al navegar.
 */
function MenuUsuario({ nombre, accesos }) {
  const [abierto, setAbierto] = useState(false)
  const idMenu = useId()
  const refContenedor = useRef(null)
  const refBoton = useRef(null)
  const ubicacion = useLocation()

  // Al cambiar de página el menú se cierra.
  useEffect(() => setAbierto(false), [ubicacion.pathname])

  useEffect(() => {
    if (!abierto) return
    const alClic = (evento) => {
      if (!refContenedor.current?.contains(evento.target)) setAbierto(false)
    }
    const alTecla = (evento) => {
      if (evento.key === 'Escape') {
        setAbierto(false)
        refBoton.current?.focus()
      }
    }
    document.addEventListener('mousedown', alClic)
    document.addEventListener('keydown', alTecla)
    return () => {
      document.removeEventListener('mousedown', alClic)
      document.removeEventListener('keydown', alTecla)
    }
  }, [abierto])

  if (accesos.length === 0) {
    return <span className="hidden text-sm font-medium text-slate-100 sm:inline">{nombre}</span>
  }

  return (
    <div
      ref={refContenedor}
      className="relative"
      // Si el foco sale del menú con Tab, se cierra.
      onBlur={(evento) => {
        if (!refContenedor.current?.contains(evento.relatedTarget)) setAbierto(false)
      }}
    >
      <button
        ref={refBoton}
        type="button"
        onClick={() => setAbierto((actual) => !actual)}
        aria-expanded={abierto}
        aria-controls={idMenu}
        className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 text-sm font-medium text-slate-100 transition-colors hover:text-(--color-brand-cream) cursor-pointer ${CLASES_FOCO}`}
      >
        <span className="hidden sm:inline">{nombre}</span>
        <span className="sr-only sm:hidden">Menú de {nombre}</span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 transition-transform ${abierto ? 'rotate-180' : ''}`}
        />
      </button>

      {abierto && (
        <ul
          id={idMenu}
          className="absolute right-0 top-full z-50 mt-3 min-w-48 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 py-1.5 shadow-2xl"
        >
          {accesos.map(({ to, etiqueta, icono: Icono }) => (
            <li key={to}>
              <NavLink
                to={to}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-4 py-2 text-sm transition-colors ${CLASES_FOCO} focus-visible:ring-inset focus-visible:ring-offset-0 ${
                    isActive
                      ? 'bg-(--color-brand-primary)/20 text-(--color-brand-cream)'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-(--color-brand-cream)'
                  }`
                }
              >
                <Icono aria-hidden="true" className="size-4 shrink-0" />
                {etiqueta}
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ControlesSesion() {
  const { perfil, estaAutenticado, estaActivo, estaPendiente, cerrarSesion } = useAuth()
  const navegar = useNavigate()
  const [errorSalida, setErrorSalida] = useState(null)
  const [saliendo, setSaliendo] = useState(false)

  const salir = async () => {
    setSaliendo(true)
    setErrorSalida(null)
    try {
      await cerrarSesion()
      navegar('/')
    } catch (error) {
      setErrorSalida(error.message)
    } finally {
      setSaliendo(false)
    }
  }

  if (!estaAutenticado) {
    return (
      <NavLink
        to="/ingresar"
        className={`inline-block bg-(--color-brand-primary) hover:opacity-90 text-white px-5 py-2 rounded-full text-sm font-semibold transition-all shadow-md active:scale-95 cursor-pointer ${CLASES_FOCO}`}
      >
        Ingresar / Registrarse
      </NavLink>
    )
  }

  return (
    <div className="flex gap-3 items-center bg-slate-800/80 px-4 py-1.5 rounded-full border border-(--color-brand-secondary)/40">
      <span className="text-xs font-semibold text-(--color-brand-cream) bg-(--color-brand-primary)/40 px-2 py-0.5 rounded-md border border-(--color-brand-primary)/50">
        {estaPendiente ? 'Solicitud pendiente' : ETIQUETAS_ROL[perfil?.tipo_usuario] || 'Usuario'}
      </span>
      <MenuUsuario
        nombre={perfil?.detalle?.nombre_fantasia || perfil?.detalle?.nombre || perfil?.detalle?.apodo || perfil?.nombre || perfil?.email}
        accesos={accesosPersonales(perfil, estaActivo)}
      />
      {errorSalida && <span role="alert" className="text-xs text-red-200">{errorSalida}</span>}
      <button
        type="button"
        onClick={salir}
        disabled={saliendo}
        className={`text-red-400 hover:text-red-300 text-xs font-bold bg-red-950/40 hover:bg-red-950/80 px-2.5 py-1 rounded-full border border-red-900/40 transition-colors cursor-pointer ${CLASES_FOCO}`}
      >
        {saliendo ? 'Saliendo…' : 'Salir'}
      </button>
    </div>
  )
}
