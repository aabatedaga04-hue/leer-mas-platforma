const MAXIMO_PDF = 10 * 1024 * 1024
const BUCKET = 'documentacion-institucional'
const MAXIMO_FORMULARIO = 2 * MAXIMO_PDF + 65536

async function leerFormulario(request) {
  const lector = request.body?.getReader()
  if (!lector) throw new Error('formulario_vacio')
  let tamano = 0
  const partes = []
  try {
    for (;;) {
      const { done, value } = await lector.read()
      if (done) break
      tamano += value.byteLength
      if (tamano > MAXIMO_FORMULARIO) {
        await lector.cancel()
        throw new Error('formulario_grande')
      }
      partes.push(value)
    }
  } finally { lector.releaseLock() }
  return new Response(new Blob(partes), { headers: { 'content-type': request.headers.get('content-type') ?? '' } }).formData()
}

// Dependencias inyectadas para probar el mismo handler desplegado sin claves reales.
export function crearManejadorRegistro({ createClient, supabaseUrl, clavePublica, claveSecreta, origenesPermitidos }) {
function cabecerasCors(origen) {
  const permitido = origen && origenesPermitidos.includes(origen) ? origen : origenesPermitidos[0]
  return {
    'Access-Control-Allow-Origin': permitido,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
}

function responder(origen, estado, cuerpo) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...cabecerasCors(origen), 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function texto(valor, maximo = 255) {
  return typeof valor === 'string' ? valor.trim().slice(0, maximo) : ''
}

function validarEntrada(email, password, metadata, documentos) {
  if (!/^\S+@\S+\.\S+$/.test(email)) return 'Ingresá un correo electrónico válido.'
  // Coincide con el preset nativo de Supabase: A-Z, a-z, 0-9 y puntuación ASCII.
  // Auth cuenta puntos Unicode para el mínimo y limita a 72 bytes UTF-8.
  if ([...password].length < 8 || new TextEncoder().encode(password).byteLength > 72
      || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)
      || !/[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E]/.test(password)) {
    return 'La contraseña no cumple todos los requisitos de seguridad.'
  }
  if (!['biblioteca', 'editorial'].includes(texto(metadata.tipo_usuario))) return 'El tipo de institución no es válido.'
  if (!texto(metadata.pais, 100) || !texto(metadata.provincia, 120) || !texto(metadata.localidad, 150)) {
    return 'Completá todos los datos de ubicación.'
  }
  if (metadata.politicas_aceptadas !== 'true') return 'Debés aceptar los Términos y la Política de Privacidad.'
  if (metadata.terminos_version !== 'MVP-1' || metadata.privacidad_version !== 'MVP-1') return 'La versión de las políticas no es válida.'
  if (!/^\+[0-9-]{1,8} [0-9 ()-]{6,20}$/.test(texto(metadata.telefono, 30))) return 'Ingresá un teléfono válido.'
  if (!/^\d{11}$/.test(texto(metadata.cuit).replace(/\D/g, ''))) return 'Ingresá un CUIT válido de 11 dígitos.'
  if (metadata.tipo_usuario === 'biblioteca' && (!texto(metadata.nombre_institucion, 150) || !texto(metadata.direccion, 255))) {
    return 'Ingresá el nombre y la dirección de la biblioteca.'
  }
  if (metadata.tipo_usuario === 'editorial' && (!texto(metadata.nombre_fantasia, 150) || !texto(metadata.razon_social, 150))) {
    return 'Ingresá el nombre de fantasía y la razón social de la editorial.'
  }
  if (documentos.length !== 2) return 'Adjuntá exactamente dos archivos PDF.'
  if (documentos.some((archivo) => archivo.type !== 'application/pdf')) return 'Los dos documentos deben estar en formato PDF.'
  if (documentos.some((archivo) => archivo.size < 1 || archivo.size > MAXIMO_PDF)) return 'Cada archivo PDF debe pesar como máximo 10 MB.'
  return null
}

return async (request) => {
  const origen = request.headers.get('origin')?.replace(/\/$/, '') || null

  if (request.method === 'OPTIONS') return new Response('ok', { headers: cabecerasCors(origen) })
  if (request.method !== 'POST') return responder(origen, 405, { error: 'Método no permitido.' })
  if (origen && !origenesPermitidos.includes(origen)) return responder(origen, 403, { error: 'Origen no permitido.' })
  if (!supabaseUrl || !clavePublica || !claveSecreta) {
    return responder(origen, 500, { error: 'El servicio de registro institucional no está configurado.' })
  }

  let usuarioCreado = null
  let solicitudCreada = null
  let finalizando = false
  const rutasCargadas = []
  const administrador = createClient(supabaseUrl, claveSecreta, { auth: { persistSession: false } })

  try {
    let formulario
    try { formulario = await leerFormulario(request) } catch (error) {
      return responder(origen, error.message === 'formulario_grande' ? 413 : 400,
        { error: 'El formulario no es válido o supera el tamaño permitido.' })
    }
    const datosCrudos = formulario.get('datos')
    if (typeof datosCrudos !== 'string') return responder(origen, 400, { error: 'Faltan los datos del registro.' })

    let datos
    try {
      datos = JSON.parse(datosCrudos)
    } catch {
      return responder(origen, 400, { error: 'Los datos del registro no tienen un formato válido.' })
    }

    if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return responder(origen, 400, { error: 'Los datos no tienen un formato válido.' })
    const email = texto(datos.email, 150).toLowerCase()
    const password = typeof datos.password === 'string' ? datos.password : ''
    const metadata = datos.metadata && typeof datos.metadata === 'object' ? datos.metadata : {}
    const documentos = formulario.getAll('documentos').filter((archivo) => archivo instanceof File)
    const errorValidacion = validarEntrada(email, password, metadata, documentos)
    if (errorValidacion) return responder(origen, 400, { error: errorValidacion })
    const campos = ['tipo_usuario', 'telefono', 'pais', 'provincia', 'localidad', 'politicas_aceptadas', 'terminos_version', 'privacidad_version', 'cuit', 'nombre_institucion', 'direccion', 'nombre_fantasia', 'razon_social', 'sitio_web']
    const metadataInstitucional = Object.fromEntries(campos.filter((clave) => clave in metadata).map((clave) => [clave, texto(metadata[clave])]))
    for (const archivo of documentos) {
      const firma = new TextDecoder().decode(await archivo.slice(0, 5).arrayBuffer())
      if (firma !== '%PDF-') return responder(origen, 400, { error: 'Uno de los archivos no contiene un PDF válido.' })
    }

    const { data: cuentaExistente, error: errorEmail } = await administrador
      .from('usuario')
      .select('id_usuario')
      .eq('email', email)
      .maybeSingle()
    if (errorEmail) throw errorEmail
    if (cuentaExistente) return responder(origen, 409, { error: 'Ya existe una cuenta asociada a ese correo electrónico.' })

    const cuit = texto(metadata.cuit).replace(/\D/g, '')
    const { data: cuitExistente, error: errorCuit } = await administrador
      .from('cuit_institucional')
      .select('id_usuario')
      .eq('cuit_normalizado', cuit)
      .maybeSingle()
    if (errorCuit) throw errorCuit
    if (cuitExistente) return responder(origen, 409, { error: 'Ya existe una institución registrada con ese CUIT.' })

    const clientePublico = createClient(supabaseUrl, clavePublica, { auth: { persistSession: false } })
    const origenRedireccion = origen && origenesPermitidos.includes(origen) ? origen : origenesPermitidos[0]
    const { data: alta, error: errorAlta } = await clientePublico.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${origenRedireccion}/verificar-correo`,
        data: metadataInstitucional,
      },
    })
    if (errorAlta) {
      if (/already registered/i.test(errorAlta.message)) return responder(origen, 409, { error: 'Ya existe una cuenta asociada a ese correo electrónico.' })
      if (errorAlta.code === 'over_email_send_rate_limit' || /email rate limit/i.test(errorAlta.message)) {
        return responder(origen, 429, { error: 'Se alcanzó el límite de envíos de correo del servicio. Esperá antes de intentar nuevamente.' })
      }
      if (errorAlta.code === 'over_request_rate_limit' || /rate limit|too many requests/i.test(errorAlta.message)) {
        return responder(origen, 429, { error: 'Se realizaron demasiados intentos. Esperá antes de probar nuevamente.' })
      }
      return responder(origen, 400, { error: 'No fue posible crear la cuenta. Revisá que el CUIT no esté registrado.' })
    }
    if (!alta.user || alta.user.identities?.length === 0) return responder(origen, 409, { error: 'Ya existe una cuenta asociada a ese correo electrónico.' })
    usuarioCreado = alta.user.id

    const metadatosDocumentos = []
    for (const archivo of documentos) {
      const ruta = `${usuarioCreado}/${crypto.randomUUID()}.pdf`
      const { error: errorCarga } = await administrador.storage
        .from(BUCKET)
        .upload(ruta, archivo, { contentType: 'application/pdf', upsert: false })
      if (errorCarga) throw errorCarga
      rutasCargadas.push(ruta)
      metadatosDocumentos.push({
        ruta_storage: ruta,
        nombre_original: archivo.name.slice(0, 255),
        mime_type: 'application/pdf',
        tamano_bytes: archivo.size,
      })
    }

    finalizando = true
    const { data: solicitud, error: errorSolicitud } = await administrador.rpc('fn_finalizar_registro_institucional', {
      p_usuario: usuarioCreado, p_documentos: metadatosDocumentos,
    })
    if (errorSolicitud) throw errorSolicitud
    solicitudCreada = solicitud

    return responder(origen, 201, { ok: true, email })
  } catch {
    // Una respuesta de red puede perderse despues del COMMIT. Consultar antes
    // de limpiar evita eliminar archivos de un registro que si se completo.
    if (finalizando && usuarioCreado && !solicitudCreada) {
      const { data: confirmada, error } = await administrador.from('solicitud_rol')
        .select('id_solicitud').eq('id_usuario', usuarioCreado).maybeSingle()
      if (error) return responder(origen, 503, { error: 'No pudimos confirmar el registro. Contactá a la administración antes de volver a registrarte.' })
      if (confirmada) return responder(origen, 201, { ok: true })
    }
    let limpiezaFallida = false
    if (rutasCargadas.length) {
      const { error } = await administrador.storage.from(BUCKET).remove(rutasCargadas)
      limpiezaFallida ||= Boolean(error)
    }
    if (solicitudCreada) {
      await administrador.from('notificacion').delete().eq('tipo', 'solicitud_rol').eq('referencia_id', solicitudCreada)
      await administrador.from('solicitud_rol').delete().eq('id_solicitud', solicitudCreada)
    }
    if (usuarioCreado) {
      const { error } = await administrador.auth.admin.deleteUser(usuarioCreado)
      limpiezaFallida ||= Boolean(error)
    }
    return responder(origen, 500, { error: limpiezaFallida
      ? 'No fue posible completar el registro. Contactá a la administración para revisar la cuenta.'
      : 'No fue posible completar el registro institucional. Intentá nuevamente.' })
  }
}
}
