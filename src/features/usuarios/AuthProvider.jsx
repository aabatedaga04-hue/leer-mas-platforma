import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { supabase } from '../../supabaseClient'
import { AuthContext } from './authContext'
import {
  cerrarSesion as cerrarSesionApi,
  iniciarSesion as iniciarSesionApi,
  obtenerPerfil,
  obtenerSolicitudInstitucional,
} from './authApi'

export function AuthProvider({ children }) {
  const [sesion, setSesion] = useState(null)
  const [perfil, setPerfil] = useState(null)
  const [solicitud, setSolicitud] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState(null)
  const [avisoSeguridad, setAvisoSeguridad] = useState(null)
  const versionCarga = useRef(0)
  const sesionVigente = useRef(null)

  const cargarCuenta = useCallback(async (sesionActual) => {
    const version = ++versionCarga.current
    sesionVigente.current = sesionActual ?? null
    setSesion(sesionActual ?? null)
    setError(null)
    setPerfil(null)
    setSolicitud(null)

    if (!sesionActual?.user) {
      setPerfil(null)
      setSolicitud(null)
      setCargando(false)
      return null
    }

    setCargando(true)
    try {
      const perfilActual = await obtenerPerfil(sesionActual.user.id)
      const solicitudActual =
        perfilActual?.tipo_usuario === 'biblioteca' || perfilActual?.tipo_usuario === 'editorial'
          ? await obtenerSolicitudInstitucional(sesionActual.user.id)
          : null
      if (version !== versionCarga.current) return null
      setPerfil(perfilActual)
      setSolicitud(solicitudActual)
      return perfilActual
    } catch (fallo) {
      if (version !== versionCarga.current) return null
      setError(fallo)
      setPerfil(null)
      setSolicitud(null)
      return null
    } finally {
      if (version === versionCarga.current) setCargando(false)
    }
  }, [])

  useEffect(() => {
    let vigente = true

    const versionInicial = versionCarga.current
    supabase.auth.getSession().then(({ data, error: errorSesion }) => {
      if (!vigente || versionCarga.current !== versionInicial) return
      if (errorSesion) throw errorSesion
      cargarCuenta(data.session)
    }).catch(() => {
      if (vigente && versionCarga.current === versionInicial) {
        setError(new Error('No pudimos recuperar tu sesión. Volvé a ingresar.'))
        setCargando(false)
      }
    })

    const { data } = supabase.auth.onAuthStateChange((_evento, siguienteSesion) => {
      // Se difiere la consulta de perfil para no bloquear internamente el callback de Auth.
      setTimeout(() => {
        if (!vigente) return
        // signIn ya inicia la carga; el evento duplicado no debe cancelarla.
        if (siguienteSesion?.access_token
            && siguienteSesion.access_token === sesionVigente.current?.access_token
            && ['INITIAL_SESSION', 'SIGNED_IN', 'TOKEN_REFRESHED'].includes(_evento)) return
        cargarCuenta(siguienteSesion)
      }, 0)
    })

    return () => {
      vigente = false
      // Es un contador de solicitudes, no una referencia a un nodo del DOM.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      versionCarga.current++
      data.subscription.unsubscribe()
    }
  }, [cargarCuenta])

  const iniciarSesion = useCallback(
    async (credenciales) => {
      setAvisoSeguridad(null)
      const datos = await iniciarSesionApi(credenciales)
      const perfilActual = await cargarCuenta(datos.session)
      if (['baja','suspendido'].includes(perfilActual?.estado)) {
        try { await cerrarSesionApi() } finally { await cargarCuenta(null) }
        throw new Error(perfilActual.estado==='baja'?'Esta cuenta está desactivada. Contactá a la FLC si necesitás revisar su estado.':'Esta cuenta está suspendida. Contactá a la FLC para consultar su estado.')
      }
      return perfilActual
    },
    [cargarCuenta],
  )

  const cerrarSesion = useCallback(async (opciones = {}) => {
    await cerrarSesionApi()
    setAvisoSeguridad(opciones.contrasenaActualizada ? 'contrasena_actualizada' : opciones.cuentaDesactivada ? 'cuenta_desactivada' : null)
    await cargarCuenta(null)
  }, [cargarCuenta])

  const refrescar = useCallback(async () => cargarCuenta(sesionVigente.current), [cargarCuenta])

  const valor = useMemo(
    () => ({
      sesion,
      usuarioAuth: sesion?.user ?? null,
      perfil,
      solicitud,
      cargando,
      error,
      avisoSeguridad,
      estaAutenticado: Boolean(sesion?.user),
      estaActivo: perfil?.estado === 'activo',
      estaPendiente: perfil?.estado === 'pendiente',
      iniciarSesion,
      cerrarSesion,
      refrescar,
    }),
    [sesion, perfil, solicitud, cargando, error, avisoSeguridad, iniciarSesion, cerrarSesion, refrescar],
  )

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>
}
