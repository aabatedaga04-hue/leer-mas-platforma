import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, Check, RefreshCw, X } from 'lucide-react'
import { listarGestiones, resolverGestion } from './solicitudesGestionApi'
import { limpiarValidacion, mostrarValidacionEspanol } from './formValidation'
import ConfirmarDescarte from './ConfirmarDescarte'

const TIPOS={modificacion_institucional:'Cambio de datos verificados',desactivacion_institucional:'Desactivación institucional'}
const ESTADOS={pendiente:'Pendiente',aprobada:'Aprobada',rechazada:'Rechazada'}
const BOTON='inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:border-slate-500 disabled:opacity-40'
const FECHA=new Intl.DateTimeFormat('es-AR',{dateStyle:'short',timeStyle:'short'})
function DatosVerificados({titulo,datos}){
  return <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/40 p-3"><h3 className="mb-2 text-xs uppercase tracking-wider text-slate-500">{titulo}</h3><dl className="space-y-2 text-sm"><div><dt className="text-xs text-slate-500">Nombre verificado / razón social</dt><dd className="break-words">{datos?.nombre_verificado||'Sin dato'}</dd></div><div><dt className="text-xs text-slate-500">CUIT</dt><dd>{datos?.cuit||'Sin dato'}</dd></div></dl></div>
}

export default function SolicitudesGestionCuenta(){
  const [filtro,setFiltro]=useState('pendiente')
  const [desde,setDesde]=useState(0)
  const [intento,setIntento]=useState(0)
  const [carga,setCarga]=useState({datos:null,error:null,cargando:true})
  const [seleccion,setSeleccion]=useState(null)
  const [comentario,setComentario]=useState('')
  const [confirmacion,setConfirmacion]=useState(false)
  const [guardando,setGuardando]=useState(false)
  const [error,setError]=useState(null)
  const [aviso,setAviso]=useState(null)
  const [descartar,setDescartar]=useState(false)
  useEffect(()=>{
    let vigente=true
    listarGestiones(filtro,desde).then(datos=>{if(vigente)setCarga({datos,error:null,cargando:false})})
      .catch(fallo=>{if(vigente)setCarga({datos:null,error:fallo.message,cargando:false})})
    return ()=>{vigente=false}
  },[filtro,desde,intento])
  const actualizar=()=>{setCarga({datos:null,error:null,cargando:true});setIntento(v=>v+1)}
  const elegir=(pedido,aprobar)=>{setSeleccion({pedido,aprobar});setComentario('');setConfirmacion(false);setError(null);setAviso(null)}
  const limpiar=()=>{setSeleccion(null);setComentario('');setConfirmacion(false);setError(null);setDescartar(false)}
  const cancelar=()=>{if(comentario||confirmacion)setDescartar(true);else limpiar()}
  const guardar=async(evento)=>{
    evento.preventDefault()
    if(guardando||!seleccion||!confirmacion)return
    setGuardando(true);setError(null);setAviso(null)
    try{
      const respuesta=await resolverGestion(seleccion.pedido.id_solicitud,seleccion.aprobar,comentario)
      limpiar()
      setAviso(respuesta.acceso_bloqueado===false
        ?'La baja fue aprobada y la cuenta está desactivada en LEER+. Falta confirmar el bloqueo de acceso en Auth: desde Aprobadas podés reintentarlo sin repetir la resolución.'
        :respuesta.estado==='aprobada'?'Solicitud aprobada. Los cambios fueron aplicados.':'Solicitud rechazada. Los datos y el estado de la institución se conservaron.')
      actualizar()
    }catch(fallo){setError(fallo.message)}finally{setGuardando(false)}
  }
  return <section className="mx-auto max-w-4xl space-y-5">
    <header className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-(--color-brand-secondary)">Administración · Cuentas</p><h1 className="font-serif text-3xl text-(--color-brand-cream)">Solicitudes de gestión</h1><p className="mt-3 text-sm leading-6 text-slate-400">Revisá cambios de datos verificados y pedidos de baja de bibliotecas y editoriales.</p><Link to="/solicitudes-rol" className="mt-3 inline-block text-sm text-(--color-brand-cream) hover:underline">Ver solicitudes de registro institucional</Link></header>
    <div className="flex flex-wrap items-center justify-between gap-3"><div aria-label="Filtrar solicitudes" className="flex flex-wrap gap-2">{[['pendiente','Pendientes'],['aprobada','Aprobadas'],['rechazada','Rechazadas'],[null,'Todas']].map(([valor,etiqueta])=><button key={etiqueta} type="button" aria-pressed={filtro===valor} disabled={guardando||Boolean(seleccion)} onClick={()=>{setFiltro(valor);setDesde(0);setCarga({datos:null,error:null,cargando:true});setError(null)}} className={`${BOTON} ${filtro===valor?'bg-(--color-brand-primary)':''}`}>{etiqueta}</button>)}</div><button type="button" disabled={guardando||Boolean(seleccion)} onClick={actualizar} className={BOTON}><RefreshCw aria-hidden="true" className="size-4" />Actualizar</button></div>
    {aviso&&<p role="status" className="rounded-xl border border-emerald-700/40 bg-emerald-950/20 p-4 text-sm leading-6 text-emerald-100">{aviso}</p>}
    {error&&<p role="alert" className="rounded-xl border border-red-800/40 p-4 text-sm text-red-200">{error}</p>}
    {carga.error&&<div role="alert" className="rounded-xl border border-amber-800/40 p-4 text-sm text-amber-100"><p>{carga.error}</p><button type="button" onClick={actualizar} className={`${BOTON} mt-3`}>Reintentar</button></div>}
    {carga.cargando&&<p role="status" className="p-4 text-sm text-slate-400">Consultando solicitudes…</p>}
    {!carga.cargando&&carga.datos?.solicitudes.length===0&&<p className="rounded-xl border border-dashed border-slate-700 p-6 text-sm text-slate-400">No hay solicitudes en esta lista.</p>}
    <ul className="space-y-4">{carga.datos?.solicitudes.map(pedido=>{
      const baja=pedido.tipo==='desactivacion_institucional'
      const editando=seleccion?.pedido.id_solicitud===pedido.id_solicitud
      const bloqueado=guardando||Boolean(seleccion)&&!editando
      return <li key={pedido.id_solicitud} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="flex items-center gap-2 font-semibold text-slate-100"><Building2 aria-hidden="true" className="size-4 shrink-0" /><span className="break-words">{pedido.nombre_institucion||'Institución'}</span></p><p className="mt-1 text-xs text-slate-400">#{pedido.id_solicitud} · {pedido.tipo_usuario==='biblioteca'?'Biblioteca':'Editorial'} · {FECHA.format(new Date(pedido.fecha_solicitud))}</p></div><span className="rounded-full border border-slate-700 px-3 py-1 text-xs text-(--color-brand-cream)">{ESTADOS[pedido.estado]}</span></div>
        <h2 className="font-serif text-xl text-(--color-brand-cream)">{TIPOS[pedido.tipo]}</h2>
        <div className={`grid gap-3 ${!baja?'sm:grid-cols-2':''}`}><DatosVerificados titulo="Datos al solicitar" datos={pedido.datos_actuales} />{!baja&&<DatosVerificados titulo="Datos solicitados" datos={pedido.datos_solicitados} />}</div>
        {pedido.motivo&&<p className="whitespace-pre-wrap break-words text-sm text-slate-300"><span className="text-slate-500">Motivo: </span>{pedido.motivo}</p>}
        {baja&&pedido.estado==='pendiente'&&<p className={`text-sm ${pedido.obligaciones?.puede_desactivar?'text-slate-400':'text-amber-200'}`}>{pedido.obligaciones?.total_prestamos??0} préstamos pendientes · {pedido.obligaciones?.sanciones_vigentes??0} sanciones vigentes. Se comprueba nuevamente al aprobar.</p>}
        {pedido.comentario_resolucion&&<p className="whitespace-pre-wrap break-words text-sm text-slate-400">Resolución: {pedido.comentario_resolucion}</p>}
        {editando?<form onSubmit={guardar} className="space-y-3 border-t border-slate-800 pt-4"><h3 className="font-semibold">{pedido.estado==='aprobada'?'Reintentar bloqueo de acceso':seleccion.aprobar?'Confirmar aprobación':'Confirmar rechazo'}</h3><p className="text-sm leading-6 text-slate-400">{seleccion.aprobar?baja?'La cuenta se desactivará y conservará su historial. Se bloqueará su acceso mediante Auth.':'Se aplicarán los datos verificados nuevos. El servidor controla que el pedido siga vigente y el CUIT esté disponible.':'La institución conservará sus datos y su estado actuales.'}</p>{pedido.estado==='pendiente'&&<label className="block space-y-2 text-sm text-slate-300">Comentario para la institución (opcional)<textarea aria-label="Comentario para la institución" disabled={guardando} value={comentario} onChange={e=>setComentario(e.target.value)} rows={3} maxLength={1000} className="block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100" /></label>}<label className="flex items-start gap-2 text-sm leading-6 text-slate-300"><input type="checkbox" required disabled={guardando} checked={confirmacion} onChange={e=>setConfirmacion(e.target.checked)} onInput={limpiarValidacion} onInvalid={mostrarValidacionEspanol} className="mt-1" />Revisé la solicitud y confirmo esta operación.</label><div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={guardando} onClick={cancelar} className={BOTON}>Cancelar</button><button type="submit" disabled={guardando} className={`${BOTON} bg-(--color-brand-primary)`}>{guardando?'Procesando…':'Confirmar resolución'}</button></div></form>
          :pedido.estado==='pendiente'?<div className="flex flex-wrap gap-2 border-t border-slate-800 pt-4"><button type="button" disabled={bloqueado||baja&&!pedido.obligaciones?.puede_desactivar} onClick={()=>elegir(pedido,true)} className={BOTON}><Check aria-hidden="true" className="size-4" />Aprobar</button><button type="button" disabled={bloqueado} onClick={()=>elegir(pedido,false)} className={BOTON}><X aria-hidden="true" className="size-4" />Rechazar</button></div>
          :baja&&pedido.estado==='aprobada'?<button type="button" disabled={bloqueado} onClick={()=>elegir(pedido,true)} className={BOTON}>Comprobar bloqueo de acceso</button>:null}
      </li>
    })}</ul>
    {carga.datos&&<div className="flex justify-end gap-3"><button type="button" disabled={desde===0||guardando||Boolean(seleccion)} onClick={()=>{setDesde(v=>Math.max(0,v-20));setCarga({datos:null,error:null,cargando:true})}} className={BOTON}>Anterior</button><button type="button" disabled={!carga.datos.hay_mas||guardando||Boolean(seleccion)} onClick={()=>{setDesde(v=>v+20);setCarga({datos:null,error:null,cargando:true})}} className={BOTON}>Siguiente</button></div>}
    <ConfirmarDescarte abierto={descartar} onVolver={()=>setDescartar(false)} onDescartar={limpiar} />
  </section>
}
