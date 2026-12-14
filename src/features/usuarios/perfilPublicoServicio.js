import { validarCampoPublico, validarImagenPerfil } from './perfilPublicoValidation.js'

const BUCKET = 'imagenes-perfil'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export class ErrorPerfil extends Error {}

function falloServicio(error, respaldo) {
  if (['PGRST202', '42P01', '42883'].includes(error?.code)) {
    return new ErrorPerfil('La edición del perfil público todavía no está habilitada. Intentá nuevamente más adelante.')
  }
  if (error?.code === '42501') return new ErrorPerfil('Tu cuenta no está habilitada para realizar esta operación.')
  if (error?.code === 'P0001') return new ErrorPerfil(error.message)
  return new ErrorPerfil(respaldo)
}

export function crearServicioPerfilPublico(cliente, prepararImagen) {
  async function rpc(nombre, parametros) {
    let respuesta
    try { respuesta = await cliente.rpc(nombre, parametros) } catch {
      throw new ErrorPerfil('No pudimos conectarnos. Revisá tu conexión e intentá nuevamente.')
    }
    if (respuesta.error) throw falloServicio(respuesta.error, 'No pudimos completar la operación. Revisá tu conexión e intentá nuevamente.')
    return respuesta.data
  }
  const obtenerPropio = () => rpc('fn_obtener_mi_perfil_publico')
  const obtenerPublico = (id) => UUID.test(id ?? '') ? rpc('fn_obtener_perfil_publico', { p_id_usuario: id }) : Promise.resolve(null)

  async function guardar(datos, tipo, campo) {
    const errores = validarCampoPublico(datos, tipo, campo)
    if (errores.length) throw new ErrorPerfil(errores[0])
    const valores = {
      biografia: datos.biografia?.trim(), generos: datos.generos, intereses: datos.intereses,
      resumenProfesional: datos.resumenProfesional?.trim(), distinciones: datos.distinciones?.trim(),
      horariosAtencion: datos.horariosAtencion?.trim(),
      enlacesExternos: campo === 'enlacesExternos' ? datos.enlacesExternos.map((enlace) => ({ etiqueta: enlace.etiqueta.trim(), url: new URL(enlace.url.trim()).href })) : undefined,
      perfilVisible: datos.perfilVisible, ubicacionVisible: datos.ubicacionVisible,
      contacto: { email: datos.emailContacto?.trim(), telefono: datos.telefonoContacto?.trim(), visible: datos.contactoVisible },
    }
    if (!Object.hasOwn(valores, campo)) throw new ErrorPerfil('Este dato no admite edición.')
    await rpc('fn_actualizar_perfil_publico', { p_campo: campo, p_valor: valores[campo] })
  }

  async function descargarImagen(ruta) {
    const { data, error } = await cliente.storage.from(BUCKET).download(ruta)
    if (error) throw new ErrorPerfil('No pudimos cargar la imagen del perfil.')
    if (validarImagenPerfil(data)) throw new ErrorPerfil('La imagen guardada no tiene un formato válido.')
    return data
  }

  async function cambiarImagen(archivo) {
    const { data, error } = await cliente.auth.getUser()
    if (error || !UUID.test(data?.user?.id ?? '')) throw new ErrorPerfil('Volvé a ingresar para cambiar tu imagen.')
    const anterior = await obtenerPropio()
    let ruta = null
    if (archivo) {
      const imagen = await prepararImagen(archivo)
      const fallo = validarImagenPerfil(imagen)
      if (fallo) throw new ErrorPerfil(fallo)
      const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[imagen.type]
      ruta = `${data.user.id}/${crypto.randomUUID()}.${extension}`
      const { error: errorCarga } = await cliente.storage.from(BUCKET).upload(ruta, imagen, {
        contentType: imagen.type, cacheControl: '0', upsert: false,
      })
      if (errorCarga) throw new ErrorPerfil('No pudimos subir la imagen. Intentá nuevamente.')
    }
    // Ante respuesta de RPC incierta NO borrar la imagen: pudo confirmarse el
    // cambio en servidor. Una recarga permite comprobarlo sin romper el perfil.
    await rpc('fn_actualizar_perfil_publico', { p_campo: 'imagen', p_valor: ruta })
    let limpiezaPendiente = false
    if (anterior?.imagen_ruta && anterior.imagen_ruta !== ruta) {
      try {
        const { error: errorBorrado } = await cliente.storage.from(BUCKET).remove([anterior.imagen_ruta])
        limpiezaPendiente = Boolean(errorBorrado)
      } catch { limpiezaPendiente = true }
    }
    return { ruta, limpiezaPendiente }
  }
  return { obtenerPropio, obtenerPublico, guardar, descargarImagen, cambiarImagen }
}
