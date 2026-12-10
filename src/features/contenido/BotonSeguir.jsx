/**
 * "Seguir" / "Dejar de seguir" en el perfil de un autor.
 *
 * Solo lo usan las cuentas lector_escritor activas. Sin sesión, el botón lleva
 * a ingresar. Otros tipos de cuenta no lo ven, y un autor de la plataforma no
 * se ve a sí mismo como alguien a quien seguir.
 *
 * Cada cambio se anuncia en una región aria-live ("Empezaste a seguir a…").
 */

import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Loader2, UserCheck, UserPlus } from 'lucide-react'

import { dejarDeSeguirAutor, obtenerSeguimiento, seguirAutor } from './seguimientoApi'
import { CLASES_BOTON_PRIMARIO, CLASES_BOTON_SECUNDARIO } from './piezasListas'
import { useAuth } from '../usuarios/useAuth'

export default function BotonSeguir({ autor, nombreVisible }) {
  const { cargando: cargandoSesion, estaAutenticado, estaActivo, perfil, usuarioAuth } = useAuth()
  const ubicacion = useLocation()

  const esLector = estaActivo && perfil?.tipo_usuario === 'lector_escritor'
  const esUnoMismo = autor.tipo === 'plataforma' && autor.id === usuarioAuth?.id
  const claveAutor = autor.tipo === 'plataforma' ? autor.id : autor.nombre

  // null mientras se consulta; { disponible, siguiendo } después.
  const [estado, setEstado] = useState(null)
  const [enProceso, setEnProceso] = useState(false)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')
  const enProcesoRef = useRef(false)

  useEffect(() => {
    if (!esLector || esUnoMismo) return
    const controlador = new AbortController()
    setEstado(null)
    setAviso('')
    setError('')
    obtenerSeguimiento(autor, { signal: controlador.signal })
      .then((resultado) => !controlador.signal.aborted && setEstado(resultado))
      .catch((fallo) => {
        if (fallo.name === 'AbortError') return
        // Sin saber si lo sigue, mejor no ofrecer un botón que podría mentir.
        setEstado({ disponible: false, siguiendo: false })
      })
    return () => controlador.abort()
    // autor cambia de identidad en cada render: alcanza con su clave.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esLector, esUnoMismo, autor.tipo, claveAutor])

  if (cargandoSesion) return null

  if (!estaAutenticado) {
    return (
      <Link to="/ingresar" state={{ desde: ubicacion.pathname }} className={CLASES_BOTON_PRIMARIO}>
        <UserPlus aria-hidden="true" className="size-4" />
        Seguir
        <span className="sr-only"> a {nombreVisible} (requiere iniciar sesión)</span>
      </Link>
    )
  }

  if (!esLector || esUnoMismo) return null
  // TODO(schema): sin la tabla seguimiento_autor (database/seguimiento_autor.sql)
  // el botón no se muestra.
  if (estado && !estado.disponible) return null

  const siguiendo = Boolean(estado?.siguiendo)

  const alternar = async () => {
    if (enProcesoRef.current || !estado) return
    enProcesoRef.current = true
    setEnProceso(true)
    setError('')
    setAviso('')
    try {
      if (siguiendo) {
        await dejarDeSeguirAutor(autor)
        setEstado({ disponible: true, siguiendo: false })
        setAviso(`Dejaste de seguir a ${nombreVisible}.`)
      } else {
        const nuevo = await seguirAutor(usuarioAuth.id, autor)
        setEstado({ disponible: true, siguiendo: true })
        setAviso(nuevo ? `Empezaste a seguir a ${nombreVisible}.` : `Ya seguías a ${nombreVisible}.`)
      }
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      enProcesoRef.current = false
      setEnProceso(false)
    }
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={alternar}
        disabled={!estado || enProceso}
        className={siguiendo ? CLASES_BOTON_SECUNDARIO : CLASES_BOTON_PRIMARIO}
      >
        {!estado || enProceso ? (
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        ) : siguiendo ? (
          <UserCheck aria-hidden="true" className="size-4" />
        ) : (
          <UserPlus aria-hidden="true" className="size-4" />
        )}
        {siguiendo ? 'Dejar de seguir' : 'Seguir'}
        <span className="sr-only"> a {nombreVisible}</span>
      </button>
      <p role="status" aria-live="polite" className="text-sm text-(--color-brand-mint)">
        {aviso}
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
    </div>
  )
}
