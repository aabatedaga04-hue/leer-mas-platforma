const MAXIMO_CUERPO = 16384
const TIPOS = ['lector_escritor', 'biblioteca', 'editorial']
const OPCIONES_AUTH = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

function errorAuth(error) {
  const mensajes = {
    invalid_credentials: 'La contraseña actual no es correcta.',
    current_password_mismatch: 'La contraseña actual no es correcta.',
    same_password: 'La contraseña nueva debe ser diferente de la actual.',
    weak_password: 'La contraseña nueva no cumple los requisitos de seguridad.',
    email_exists: 'Ese correo ya está asociado a otra cuenta.',
    user_already_exists: 'Ese correo ya está asociado a otra cuenta.',
    email_address_invalid: 'Ingresá un correo electrónico válido.',
    email_address_not_authorized: 'El servicio de correo todavía no permite enviar a esa dirección.',
    over_email_send_rate_limit: 'Se alcanzó el límite de envíos. Esperá antes de intentar nuevamente.',
    over_request_rate_limit: 'Se realizaron demasiados intentos. Esperá unos minutos.',
    reauthentication_needed: 'No pudimos completar la verificación de identidad. Volvé a ingresar.',
    insufficient_aal: 'Tu cuenta requiere completar su segundo factor antes de cambiar credenciales.',
  }
  return mensajes[error?.code] || 'No pudimos completar el cambio. Revisá tu conexión e intentá nuevamente.'
}

function contrasenaValida(valor) {
  return typeof valor === 'string' && [...valor].length >= 8 && new TextEncoder().encode(valor).length <= 72
    && /[A-Z]/.test(valor) && /[a-z]/.test(valor) && /[0-9]/.test(valor)
    && /[!@#$%^&*()_+\-=[\]{};'\\:"|<>?,./`~]/.test(valor)
}

async function leerDatos(request) {
  const lector = request.body?.getReader()
  if (!lector) return null
  const partes = []
  let total = 0
  while (true) {
    const { value, done } = await lector.read()
    if (done) break
    total += value.byteLength
    if (total > MAXIMO_CUERPO) { await lector.cancel(); throw new Error('cuerpo_grande') }
    partes.push(value)
  }
  const bytes = new Uint8Array(total)
  let posicion = 0
  for (const parte of partes) { bytes.set(parte, posicion); posicion += parte.byteLength }
  return JSON.parse(new TextDecoder().decode(bytes))
}

// Credenciales: solo clave publica. La clave de servidor se usa exclusivamente
// para las RPC de gestion, DESPUES de validar JWT, cuenta y contraseña actual.
export function crearManejadorSeguridad({ createClient, supabaseUrl, clavePublica, claveSecreta, origenesPermitidos, cambioCorreoHabilitado = false }) {
  return async (request) => {
    const origen = request.headers.get('origin')
    const permitido = origenesPermitidos.includes(origen)
    const cabeceras = {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Vary': 'Origin',
      ...(permitido ? { 'Access-Control-Allow-Origin': origen } : {}),
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
    }
    const respuesta = (datos, status = 200) => new Response(JSON.stringify(datos), { status, headers: cabeceras })
    if (!permitido) return respuesta({ error: 'Origen no autorizado.' }, 403)
    if (request.method === 'OPTIONS') return respuesta({ ok: true })
    if (request.method !== 'POST') return respuesta({ error: 'Método no permitido.' }, 405)
    if (!supabaseUrl || !clavePublica) return respuesta({ error: 'El servicio de seguridad todavía no está disponible.' }, 503)
    const autorizacion = request.headers.get('authorization') ?? ''
    if (!/^Bearer \S+$/i.test(autorizacion)) return respuesta({ error: 'Volvé a ingresar para continuar.' }, 401)
    if (!request.headers.get('content-type')?.startsWith('application/json')) return respuesta({ error: 'El formato de la solicitud no es válido.' }, 415)

    let verificador
    try {
      let datos
      try { datos = await leerDatos(request) } catch {
        return respuesta({ error: 'La solicitud está incompleta o supera el tamaño permitido.' }, 400)
      }
      if (!datos || !['capacidades','cambiar_contrasena','cambiar_correo','solicitar_modificacion','desactivar_cuenta'].includes(datos.accion)) return respuesta({ error: 'La operación solicitada no está permitida.' }, 400)
      if (datos.accion !== 'capacidades' && (typeof datos.contrasenaActual !== 'string' || !datos.contrasenaActual || datos.contrasenaActual.length > 1024)) {
        return respuesta({ error: 'Ingresá tu contraseña actual para verificar tu identidad.' }, 400)
      }
      if (datos.accion === 'cambiar_contrasena' && (!contrasenaValida(datos.nuevaContrasena) || datos.nuevaContrasena !== datos.confirmacion)) {
        return respuesta({ error: 'La contraseña nueva debe cumplir los requisitos y coincidir con su confirmación.' }, 400)
      }
      if (datos.accion === 'desactivar_cuenta' && datos.confirmacion !== 'DESACTIVAR') return respuesta({ error: 'Confirmá explícitamente la desactivación para continuar.' }, 400)
      if (datos.accion === 'solicitar_modificacion' && (!datos.datosInstitucionales || typeof datos.datosInstitucionales !== 'object' || Array.isArray(datos.datosInstitucionales))) return respuesta({ error: 'Completá los datos institucionales que querés solicitar.' }, 400)
      const nuevoCorreo = typeof datos.nuevoCorreo === 'string' ? datos.nuevoCorreo.trim().toLowerCase() : ''
      if (datos.accion === 'cambiar_correo' && (nuevoCorreo.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nuevoCorreo))) {
        return respuesta({ error: 'Ingresá un correo electrónico válido.' }, 400)
      }
      const cuenta = createClient(supabaseUrl, clavePublica, { auth: OPCIONES_AUTH, global: { headers: { Authorization: autorizacion } } })
      const { data: identidad, error: errorIdentidad } = await cuenta.auth.getUser(autorizacion.replace(/^Bearer /i, ''))
      if (errorIdentidad || !identidad?.user?.id || !identidad.user.email || !identidad.user.email_confirmed_at) return respuesta({ error: 'Tu sesión no es válida. Volvé a ingresar.' }, 401)
      const { data: perfil, error: errorPerfil } = await cuenta.from('usuario').select('estado,tipo_usuario').eq('id_usuario', identidad.user.id).maybeSingle()
      if (errorPerfil) return respuesta({ error: 'No pudimos comprobar el estado de tu cuenta. Intentá nuevamente.' }, 503)
      const bajaReintentable = datos.accion === 'desactivar_cuenta' && perfil?.estado === 'baja' && perfil.tipo_usuario === 'lector_escritor'
      if (!perfil || (perfil.estado !== 'activo' && !bajaReintentable) || !TIPOS.includes(perfil.tipo_usuario)) return respuesta({ error: 'Tu cuenta no está habilitada para realizar esta operación.' }, 403)
      if (datos.accion === 'capacidades') return respuesta({ cambio_contrasena: true, cambio_correo: cambioCorreoHabilitado, gestion_cuenta: Boolean(claveSecreta) })
      if (datos.accion === 'cambiar_correo' && !cambioCorreoHabilitado) return respuesta({ error: 'El cambio de correo todavía no está disponible. Tu correo actual se mantiene vigente.' }, 503)
      if (datos.accion === 'cambiar_correo' && nuevoCorreo === identidad.user.email?.toLowerCase()) return respuesta({ error: 'Ingresá un correo diferente del actual.' }, 400)
      const esGestion = ['solicitar_modificacion','desactivar_cuenta'].includes(datos.accion)
      if (esGestion && !claveSecreta) return respuesta({ error: 'La gestión de cuenta todavía no está disponible.' }, 503)
      if (datos.accion === 'solicitar_modificacion' && !['biblioteca','editorial'].includes(perfil.tipo_usuario)) return respuesta({ error: 'Esta solicitud corresponde a una cuenta institucional.' }, 403)

      verificador = createClient(supabaseUrl, clavePublica, { auth: OPCIONES_AUTH })
      const { data: ingreso, error: errorIngreso } = await verificador.auth.signInWithPassword({ email: identidad.user.email, password: datos.contrasenaActual })
      if (errorIngreso) return respuesta({ error: errorAuth(errorIngreso) }, 400)
      if (!ingreso?.user?.id || ingreso.user.id !== identidad.user.id || !ingreso.session) return respuesta({ error: 'No pudimos verificar tu identidad.' }, 401)

      if (esGestion) {
        const servidor = createClient(supabaseUrl, claveSecreta, { auth: OPCIONES_AUTH })
        const esPersonal = perfil.tipo_usuario === 'lector_escritor'
        const nombreRpc = datos.accion === 'desactivar_cuenta' && esPersonal ? 'fn_cu02_desactivar_personal' : 'fn_cu02_solicitar_gestion'
        const parametros = { p_usuario: identidad.user.id }
        if (nombreRpc === 'fn_cu02_solicitar_gestion') Object.assign(parametros, {
          p_tipo: datos.accion === 'desactivar_cuenta' ? 'desactivacion_institucional' : 'modificacion_institucional',
          p_datos: datos.accion === 'solicitar_modificacion' ? datos.datosInstitucionales : {}, p_motivo: typeof datos.motivo === 'string' ? datos.motivo : '',
        })
        const { data: gestion, error: errorGestion } = await servidor.rpc(nombreRpc, parametros)
        if (errorGestion) return respuesta({ error: errorGestion.code === 'P0001' ? errorGestion.message : errorGestion.code === '23505' ? 'Ya tenés una solicitud pendiente de este tipo.' : 'No pudimos registrar la operación. Consultá su estado antes de repetirla.' },400)
        if (nombreRpc === 'fn_cu02_solicitar_gestion') {
          if (!Number.isInteger(gestion) || gestion < 1) return respuesta({ error: 'No pudimos comprobar la solicitud. Consultá su estado antes de repetirla.' },502)
          return respuesta({solicitud_registrada:true,id_solicitud:gestion,pendiente:true})
        }
        if (gestion?.cuenta_desactivada !== true) return respuesta({error:'No pudimos comprobar la desactivación. Revisá el estado de tu cuenta antes de repetirla.'},502)
        try {
          const {error:errorSalida}=await verificador.auth.signOut({scope:'global'})
          return respuesta({cuenta_desactivada:true,sesiones_cerradas:!errorSalida})
        } catch { return respuesta({cuenta_desactivada:true,sesiones_cerradas:false}) }
      }

      if (datos.accion === 'cambiar_correo') {
        const { data: cambio, error } = await verificador.auth.updateUser({ email: nuevoCorreo }, { emailRedirectTo: `${origen}/confirmar-cambio-correo` })
        if (error) return respuesta({ error: errorAuth(error) }, 400)
        if (cambio?.user?.id !== identidad.user.id) return respuesta({ error: 'No pudimos comprobar la solicitud. Consultá tu correo antes de repetirla.' }, 502)
        return respuesta({ solicitud_enviada: true })
      }

      const { data: cambio, error } = await verificador.auth.updateUser({ password: datos.nuevaContrasena, current_password: datos.contrasenaActual })
      if (error) return respuesta({ error: errorAuth(error) }, 400)
      if (cambio?.user?.id !== identidad.user.id) return respuesta({ error: 'No pudimos comprobar el cambio. Revisá tu acceso antes de repetirlo.' }, 502)
      // La actualizacion nativa invalida las otras sesiones. Se cierra tambien
      // la de verificacion; el cliente debera volver a ingresar con la clave nueva.
      try {
        const { error: errorSalida } = await verificador.auth.signOut({ scope: 'global' })
        return respuesta({ cambio_guardado: true, sesiones_cerradas: !errorSalida })
      } catch { return respuesta({ cambio_guardado: true, sesiones_cerradas: false }) }
    } catch {
      return respuesta({ error: 'No pudimos completar la operación. Comprobá tu acceso antes de repetirla.' }, 503)
    } finally {
      if (verificador) {
        try { await verificador.auth.signOut({ scope: 'local' }) } catch { /* No exponer credenciales ni errores internos. */ }
      }
    }
  }
}
