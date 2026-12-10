import { useEffect, useState } from 'react'
import { perfilPublicoApi } from './perfilPublicoApi'

export function useImagenPerfil(ruta) {
  const [estado, setEstado] = useState({ ruta: null, url: '', error: null })
  useEffect(() => {
    if (!ruta) return undefined
    let vigente = true
    let url = ''
    perfilPublicoApi.descargarImagen(ruta).then((archivo) => {
      if (!vigente) return
      url = URL.createObjectURL(archivo)
      setEstado({ ruta, url, error: null })
    }).catch(() => {
      if (vigente) setEstado({ ruta, url: '', error: 'No pudimos cargar la imagen del perfil.' })
    })
    return () => { vigente = false; if (url) URL.revokeObjectURL(url) }
  }, [ruta])
  return estado.ruta === ruta ? estado : { ruta, url: '', error: null }
}
