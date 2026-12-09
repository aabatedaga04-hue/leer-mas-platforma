// Comprobaciones manuales con una sesión independiente, sin exportar credenciales.
const BUCKET = 'documentacion-institucional'
const resultado = (prueba, estado, detalle) => ({ prueba, estado, detalle })
export class ErrorPrueba extends Error {}
const fallo = (detalle) => { throw new ErrorPrueba(detalle) }

export function crearPruebasHttp(crearCliente) {
  let cliente = null
  let base = null
  let objetivos = []

  async function usuarioActual() {
    if (!cliente) fallo('Primero iniciá una sesión de prueba.')
    const { data, error } = await cliente.auth.getUser()
    if (error || !data?.user) fallo('La sesión no es válida. Volvé a iniciar sesión para esta prueba.')
    return data.user
  }

  async function ingresar(email, password, modo = 'actual') {
    const correo = email.trim().toLowerCase()
    if (modo !== 'actual' && !base) fallo('Primero ingresá con la contraseña actual para preparar la prueba.')
    if (['anterior', 'nueva'].includes(modo) && correo !== base.email) fallo('Usá el mismo correo de la cuenta preparada.')
    const temporal = crearCliente()
    const { data, error } = await temporal.auth.signInWithPassword({ email: correo, password })
    if (error) {
      if (modo === 'anterior' && error.code === 'invalid_credentials') {
        return resultado('contraseña anterior', 'aprobado', 'Auth rechazó la contraseña indicada como anterior para la cuenta preparada.')
      }
      fallo(error.code === 'invalid_credentials'
        ? 'El correo o la contraseña no son correctos.'
        : 'No se pudo iniciar la sesión. Revisá tus datos o la conexión y volvé a intentar.')
    }
    if (!data?.session || !data.user?.id) fallo('El servicio no devolvió una sesión de prueba válida.')
    if (modo === 'anterior') {
      await temporal.auth.signOut({ scope: 'local' })
      return resultado('contraseña anterior', 'fallo', 'La contraseña indicada como anterior todavía permite ingresar.')
    }
    if ((modo === 'nueva' && data.user.id !== base.id) || (modo === 'otra' && data.user.id === base.id)) {
      await temporal.auth.signOut({ scope: 'local' })
      fallo('La cuenta ingresada no corresponde al tipo de prueba seleccionado.')
    }
    if (cliente) await cliente.auth.signOut({ scope: 'local' })
    cliente = temporal
    if (modo === 'actual') {
      base = { id: data.user.id, email: correo }
      objetivos = []
    }
    return resultado(modo === 'nueva' ? 'contraseña nueva' : 'sesión independiente', 'aprobado',
      modo === 'nueva' ? 'La contraseña indicada como nueva permite ingresar a la misma cuenta.' : 'Sesión de prueba iniciada sin cambiar la sesión de la aplicación.')
  }

  async function descargarPropios() {
    const user = await usuarioActual()
    if (user.id !== base?.id) fallo('Ingresá primero con la cuenta institucional preparada.')
    const { data: documentos, error } = await cliente.from('documento_solicitud_rol')
      .select('ruta_storage,tamano_bytes,mime_type').eq('id_usuario', user.id)
    if (error) fallo('No pudimos consultar la documentación de esta cuenta.')
    if (documentos?.length !== 2) fallo('Esta prueba requiere una institución con sus dos documentos registrados.')
    objetivos = []
    for (const documento of documentos) {
      const { data: archivo, error: errorArchivo } = await cliente.storage.from(BUCKET).download(documento.ruta_storage)
      if (errorArchivo || !archivo || archivo.size !== Number(documento.tamano_bytes) || archivo.type.split(';')[0] !== 'application/pdf') {
        fallo('No se pudo descargar uno de los PDF propios con el tamaño y formato registrados.')
      }
    }
    objetivos = documentos.map(({ ruta_storage }) => ruta_storage)
    return resultado('descarga propia', 'aprobado', 'Las dos descargas HTTP autenticadas devolvieron PDF con tamaño correcto. No se abrieron ni guardaron en disco.')
  }

  async function comprobarRevocacion() {
    if (!cliente || !base) fallo('Prepará la sesión antes de recuperar la contraseña en otra pestaña.')
    const { data, error } = await cliente.auth.refreshSession()
    if (error && ['refresh_token_not_found', 'session_not_found'].includes(error.code)) {
      return resultado('renovación de sesión anterior', 'aprobado', 'El servidor rechazó renovar esta sesión. Solo cuenta si fue preparada antes de la recuperación y no la cerraste manualmente.')
    }
    if (error || !data?.session) {
      return resultado('renovación de sesión anterior', 'inconcluso', 'El error de conexión o de sesión no demuestra revocación. No se cuenta como una prueba aprobada.')
    }
    return resultado('renovación de sesión anterior', 'fallo', 'La sesión todavía puede renovarse. Si aún no terminaste la recuperación, completala y repetí esta comprobación.')
  }

  async function comprobarAjeno() {
    const user = await usuarioActual()
    if (!base || user.id === base.id || objetivos.length !== 2) fallo('Verificá primero los PDF propios y después ingresá con otra cuenta de prueba autorizada.')
    const { data: perfil, error: errorPerfil } = await cliente.from('usuario').select('tipo_usuario').eq('id_usuario', user.id).single()
    if (errorPerfil || !perfil || perfil.tipo_usuario === 'administrador') fallo('Usá una segunda cuenta sin rol administrador: administración sí puede revisar documentos.')
    const { data, error } = await cliente.from('documento_solicitud_rol').select('id_documento').eq('id_usuario', base.id)
    if (error || !Array.isArray(data)) fallo('La consulta no terminó correctamente; no se cuenta como aislamiento aprobado.')
    if (data.length) return resultado('aislamiento HTTP', 'fallo', 'La segunda cuenta puede consultar metadatos documentales ajenos.')
    for (const ruta of objetivos) {
      const { data: archivo, error: errorArchivo } = await cliente.storage.from(BUCKET).download(ruta)
      if (archivo || !errorArchivo) return resultado('aislamiento HTTP', 'fallo', 'La segunda cuenta pudo descargar un documento ajeno.')
      if (![400, 403, 404].includes(Number(errorArchivo.status ?? errorArchivo.statusCode))) {
        return resultado('aislamiento HTTP', 'inconcluso', 'El servicio no dio un rechazo de acceso verificable. Revisá la sesión y la conexión.')
      }
    }
    return resultado('aislamiento HTTP', 'aprobado', 'Otra cuenta autenticada y sin rol administrador no pudo consultar ni descargar los dos documentos verificados anteriormente.')
  }

  async function cerrar() {
    try { if (cliente) await cliente.auth.signOut({ scope: 'local' }) } finally {
      cliente = null; base = null; objetivos = []
    }
    return resultado('fin de prueba', 'aprobado', 'Se cerró la sesión de esta página y se retiraron sus referencias en memoria.')
  }

  return { ingresar, descargarPropios, comprobarRevocacion, comprobarAjeno, cerrar }
}
