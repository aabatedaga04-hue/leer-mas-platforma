const OPCIONES_AUTH={persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}

export function crearManejadorResolucion({createClient,supabaseUrl,clavePublica,claveSecreta,origenesPermitidos}) {
  return async(request)=>{
    const origen=request.headers.get('origin')
    const permitido=origenesPermitidos.includes(origen)
    const cabeceras={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin',
      ...(permitido?{'Access-Control-Allow-Origin':origen}:{}),
      'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version'}
    const responder=(datos,status=200)=>new Response(JSON.stringify(datos),{status,headers:cabeceras})
    if(!permitido)return responder({error:'Origen no autorizado.'},403)
    if(request.method==='OPTIONS')return responder({ok:true})
    if(request.method!=='POST')return responder({error:'Método no permitido.'},405)
    const bearer=request.headers.get('authorization')??''
    if(!/^Bearer \S+$/i.test(bearer))return responder({error:'Volvé a ingresar para continuar.'},401)
    if(!request.headers.get('content-type')?.startsWith('application/json'))return responder({error:'El formato de la solicitud no es válido.'},415)
    if(!supabaseUrl||!clavePublica||!claveSecreta)return responder({error:'La resolución de solicitudes todavía no está disponible.'},503)
    try {
      const lector=request.body?.getReader();if(!lector)return responder({error:'Completá la resolución.'},400)
      const partes=[];let total=0
      while(true){const {value,done}=await lector.read();if(done)break;total+=value.byteLength;if(total>8192){await lector.cancel();return responder({error:'La solicitud supera el tamaño permitido.'},400)}partes.push(value)}
      const bytes=new Uint8Array(total);let posicion=0;for(const parte of partes){bytes.set(parte,posicion);posicion+=parte.byteLength}
      let datos;try{datos=JSON.parse(new TextDecoder().decode(bytes))}catch{return responder({error:'El formato de la resolución no es válido.'},400)}
      if(!Number.isInteger(datos?.idSolicitud)||datos.idSolicitud<1||datos.idSolicitud>2147483647||typeof datos.aprobar!=='boolean'||datos.confirmacion!=='RESOLVER'||typeof datos.comentario!=='string'||datos.comentario.length>1000)return responder({error:'Completá una resolución válida y confirmala.'},400)
      const cuenta=createClient(supabaseUrl,clavePublica,{auth:OPCIONES_AUTH,global:{headers:{Authorization:bearer}}})
      const {data:identidad,error:errorIdentidad}=await cuenta.auth.getUser(bearer.replace(/^Bearer /i,''))
      if(errorIdentidad||!identidad?.user?.id||!identidad.user.email_confirmed_at)return responder({error:'Tu sesión no es válida. Volvé a ingresar.'},401)
      const {data:perfil,error:errorPerfil}=await cuenta.from('usuario').select('tipo_usuario,estado').eq('id_usuario',identidad.user.id).maybeSingle()
      if(errorPerfil)return responder({error:'No pudimos comprobar tus permisos. Intentá nuevamente.'},503)
      if(perfil?.tipo_usuario!=='administrador'||perfil.estado!=='activo')return responder({error:'Solo Administración puede resolver estas solicitudes.'},403)
      const servidor=createClient(supabaseUrl,claveSecreta,{auth:OPCIONES_AUTH})
      const {data:resolucion,error}=await servidor.rpc('fn_cu02_resolver_gestion',{p_administrador:identidad.user.id,p_id:datos.idSolicitud,p_aprobar:datos.aprobar,p_comentario:datos.comentario.trim()})
      if(error)return responder({error:error.code==='P0001'?error.message:error.code==='23505'?'Ese CUIT ya está asociado a otra institución.':'No pudimos completar la resolución. Actualizá su estado antes de repetirla.'},400)
      if(resolucion?.resuelta!==true||resolucion.id_solicitud!==datos.idSolicitud||resolucion.estado!==(datos.aprobar?'aprobada':'rechazada')
        ||typeof resolucion.desactivar_auth!=='boolean'||(!datos.aprobar&&resolucion.desactivar_auth)
        ||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resolucion.id_usuario??''))return responder({error:'No pudimos comprobar la resolución. Actualizá la lista antes de repetirla.'},502)
      let accesoBloqueado=null
      if(resolucion.desactivar_auth===true){
        accesoBloqueado=false
        // Baja logica: API soportada de Auth, sin borrar usuario ni tocar sesiones por SQL.
        // El bloqueo impide ingreso/renovacion; el estado real de la DB protege los JWT previos.
        try{const {data,error:fallo}=await servidor.auth.admin.updateUserById(resolucion.id_usuario,{ban_duration:'876000h'});accesoBloqueado=!fallo&&data?.user?.id===resolucion.id_usuario}catch{/* La baja de DB ya se confirmo; se informa el resultado parcial. */}
      }
      return responder({resuelta:true,id_solicitud:datos.idSolicitud,estado:resolucion.estado,acceso_bloqueado:accesoBloqueado})
    }catch{return responder({error:'No pudimos completar la operación. Actualizá la lista para comprobar su estado.'},503)}
  }
}
