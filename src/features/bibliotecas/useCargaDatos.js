import { useCallback, useEffect, useState } from 'react'

/**
 * Carga datos al montar y expone `recargar` para después de guardar.
 * Ignora respuestas que llegan cuando la pantalla ya se desmontó (React monta
 * los efectos dos veces en desarrollo).
 */
export function useCargaDatos(cargar) {
  const [datos, setDatos] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    setCargando(true)
    setError(null)

    cargar()
      .then((resultado) => vigente && setDatos(resultado))
      .catch((fallo) => vigente && setError(fallo.message))
      .finally(() => vigente && setCargando(false))

    return () => {
      vigente = false
    }
  }, [cargar, version])

  const recargar = useCallback(() => setVersion((valor) => valor + 1), [])

  return { datos, cargando, error, recargar }
}
