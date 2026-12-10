import { validarImagenPerfil } from './perfilPublicoValidation.js'

// Decodificar y volver a codificar elimina EXIF (incluida ubicacion GPS).
// El bucket tambien restringe MIME/peso. No se aceptan SVG ni URLs de archivos.
export async function prepararImagenPerfil(archivo) {
  const fallo = validarImagenPerfil(archivo)
  if (fallo) throw new Error(fallo)
  let imagen
  try { imagen = await createImageBitmap(archivo) } catch {
    throw new Error('El archivo no contiene una imagen válida. Elegí otra imagen.')
  }
  try {
    if (!imagen.width || !imagen.height || imagen.width * imagen.height > 25000000) {
      throw new Error('La imagen es demasiado grande. Elegí una de hasta 25 megapíxeles.')
    }
    const escala = Math.min(1, 2048 / Math.max(imagen.width, imagen.height))
    const lienzo = document.createElement('canvas')
    lienzo.width = Math.max(1, Math.round(imagen.width * escala))
    lienzo.height = Math.max(1, Math.round(imagen.height * escala))
    const contexto = lienzo.getContext('2d')
    if (!contexto) throw new Error('No pudimos preparar la imagen. Probá con otro navegador.')
    contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height)
    const resultado = await new Promise((resolve) => lienzo.toBlob(resolve, archivo.type, 0.9))
    const error = validarImagenPerfil(resultado)
    if (error) throw new Error(error)
    return resultado
  } finally { imagen.close() }
}
