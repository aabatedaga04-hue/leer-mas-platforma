/**
 * Puerta de las páginas de escritos propios: decide si se muestra el
 * contenido o un mensaje claro. Sin redirecciones (como Mis listas): quien
 * llega sin sesión o con una cuenta que no puede publicar entiende por qué.
 *
 * Solo publican las cuentas lector_escritor activas: escrito.id_autor
 * referencia a lector_escritor.
 */

import { Link, useLocation } from 'react-router-dom'
import { AlertCircle, Loader2, LogIn, PenLine } from 'lucide-react'

import { CLASES_BOTON_PRIMARIO } from './piezasListas'
import { useAuth } from '../usuarios/useAuth'

export function AvisoCentrado({ icono: Icono, titulo, children }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-700 p-10 text-center">
      <Icono aria-hidden="true" className="mx-auto size-7 text-slate-600" />
      <h2 className="mt-3 font-serif text-xl text-slate-200">{titulo}</h2>
      <div className="mt-2 space-y-4 text-sm text-slate-400">{children}</div>
    </div>
  )
}

/** `children` es una función que recibe el id del usuario. */
export default function AccesoEscritor({ children }) {
  const { cargando, estaAutenticado, estaActivo, perfil, usuarioAuth, error } = useAuth()
  const ubicacion = useLocation()

  if (cargando) {
    return (
      <p role="status" className="flex items-center gap-2 py-10 text-sm text-slate-400">
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        Comprobando la sesión…
      </p>
    )
  }

  if (!estaAutenticado) {
    return (
      <AvisoCentrado icono={LogIn} titulo="Iniciá sesión para publicar">
        <p>Para publicar y gestionar tus escritos necesitamos saber quién sos.</p>
        <Link
          to="/ingresar"
          state={{ desde: ubicacion.pathname }}
          className={`${CLASES_BOTON_PRIMARIO} inline-flex`}
        >
          Ingresar o registrarme
        </Link>
      </AvisoCentrado>
    )
  }

  if (error && !perfil) {
    return (
      <div role="alert" className="rounded-lg border border-red-900/60 bg-red-950/30 p-6 text-sm text-red-200">
        No pudimos cargar tu perfil. {error.message}
      </div>
    )
  }

  if (!estaActivo) {
    return (
      <AvisoCentrado icono={AlertCircle} titulo="Tu cuenta todavía no está activa">
        <p>Vas a poder publicar cuando confirmes tu correo y la cuenta quede activa.</p>
      </AvisoCentrado>
    )
  }

  if (perfil?.tipo_usuario !== 'lector_escritor') {
    return (
      <AvisoCentrado icono={PenLine} titulo="La publicación es para lectores y escritores">
        <p>Tu tipo de cuenta no puede publicar escritos en LEER+.</p>
      </AvisoCentrado>
    )
  }

  return children(usuarioAuth.id)
}
