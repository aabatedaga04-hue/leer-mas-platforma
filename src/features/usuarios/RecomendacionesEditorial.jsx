import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import ConfirmarDescarte from './ConfirmarDescarte'
import { buscarRecomendables, guardarRecomendaciones, listarRecomendaciones } from './recomendacionesPerfilApi'

const EJEMPLOS=[{id:1,titulo:'Historias junto al río',genero:'Cuento',disponible:true},{id:2,titulo:'Cuaderno de lecturas',genero:'Ensayo',disponible:true},{id:3,titulo:'La ciudad de papel',genero:'Novela',disponible:true}]
export default function RecomendacionesEditorial({bloqueado,onEditando,esVistaPrevia=false}) {
  const [guardadas,setGuardadas]=useState(esVistaPrevia?EJEMPLOS.slice(0,1):null)
  const [seleccion,setSeleccion]=useState([])
  const [editando,setEditando]=useState(false)
  const [consulta,setConsulta]=useState('')
  const [desde,setDesde]=useState(0)
  const [resultados,setResultados]=useState(null)
  const [errorBusqueda,setErrorBusqueda]=useState(null)
  const [intentoBusqueda,setIntentoBusqueda]=useState(0)
  const [cargando,setCargando]=useState(false)
  const [guardando,setGuardando]=useState(false)
  const [error,setError]=useState(null)
  const [aviso,setAviso]=useState(null)
  const [descarte,setDescarte]=useState(false)
  const [intento,setIntento]=useState(0)
  useEffect(()=>{onEditando?.(editando||guardando)},[editando,guardando,onEditando])
  useEffect(()=>{
    if(esVistaPrevia)return undefined
    let vigente=true
    listarRecomendaciones().then(datos=>{if(vigente){setGuardadas(datos);setError(null)}}).catch(fallo=>{if(vigente)setError(fallo.message)})
    return ()=>{vigente=false}
  },[esVistaPrevia,intento])
  useEffect(()=>{
    if(!editando||esVistaPrevia)return undefined
    let vigente=true
    const temporizador=setTimeout(()=>{
      setCargando(true);setErrorBusqueda(null)
      buscarRecomendables(consulta,desde).then(datos=>{if(vigente)setResultados(datos)})
        .catch(fallo=>{if(vigente)setErrorBusqueda(fallo.message)}).finally(()=>{if(vigente)setCargando(false)})
    },300)
    return ()=>{vigente=false;clearTimeout(temporizador)}
  },[editando,consulta,desde,esVistaPrevia,intentoBusqueda])
  const cerrar=()=>{setEditando(false);setSeleccion([]);setConsulta('');setDesde(0);setResultados(null);setError(null);setErrorBusqueda(null);setCargando(false);setDescarte(false)}
  const cancelar=()=>{
    if(JSON.stringify(seleccion.map(o=>o.id))!==JSON.stringify(guardadas.map(o=>o.id)))setDescarte(true)
    else cerrar()
  }
  const mover=(indice,cambio)=>setSeleccion(actual=>{
    const copia=[...actual];const otro=indice+cambio
    if(otro<0||otro>=copia.length)return actual
    ;[copia[indice],copia[otro]]=[copia[otro],copia[indice]]
    return copia
  })
  const guardar=async()=>{
    setGuardando(true);setError(null);setAviso(null)
    try{
      if(esVistaPrevia){setGuardadas([...seleccion]);setAviso('Orden actualizado solo en esta vista previa.')}
      else{
        await guardarRecomendaciones(seleccion)
        try{setGuardadas(await listarRecomendaciones())}catch{throw new Error('Guardamos las recomendaciones, pero no pudimos recargar el listado. Actualizá la página para comprobarlo.')}
        setAviso('Recomendaciones guardadas correctamente.')
      }
      cerrar()
    }catch(fallo){setError(fallo.message)}finally{setGuardando(false)}
  }
  const candidatas=esVistaPrevia?{obras:EJEMPLOS.filter(o=>o.titulo.toLocaleLowerCase('es').includes(consulta.toLocaleLowerCase('es'))),hay_mas:false}:resultados
  return <section aria-labelledby="recomendaciones-editorial-titulo" className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5">
    <div className="mb-3 flex items-center justify-between gap-3"><h2 id="recomendaciones-editorial-titulo" className="flex items-center gap-2 font-serif text-xl text-(--color-brand-cream)"><BookOpen aria-hidden="true" className="size-5" />Obras recomendadas</h2>{guardadas&&!editando&&<button type="button" aria-label="Editar recomendaciones" disabled={bloqueado} onClick={()=>{setSeleccion([...guardadas]);setEditando(true);setError(null);setAviso(null)}} className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-700 text-slate-300 disabled:opacity-40"><Pencil aria-hidden="true" className="size-3.5" /></button>}</div>
    <p className="mb-4 text-xs leading-5 text-slate-500">Elegí obras del catálogo de LEER+ y ordenalas como querés presentarlas en el perfil editorial.</p>
    {aviso&&<p role="status" className="mb-3 text-sm text-emerald-200">{aviso}</p>}
    {error&&<p role="alert" className="mb-3 text-sm text-red-200">{error}</p>}
    {guardadas===null?<div><p role="status" className="text-sm text-slate-400">{error?'El listado no está disponible.':'Cargando recomendaciones…'}</p>{error&&<button type="button" onClick={()=>setIntento(v=>v+1)} className="mt-2 text-sm text-(--color-brand-cream)">Reintentar</button>}</div>:!editando?
      guardadas.length?<ol className="space-y-2">{guardadas.map((obra,indice)=><li key={obra.id} className="flex items-center gap-3 rounded-xl border border-slate-800 px-3 py-2 text-sm"><span className="text-xs text-slate-500">{indice+1}</span>{esVistaPrevia||!obra.disponible?<span>{obra.titulo}</span>:<Link to={`/obra/${obra.id}`} className="text-(--color-brand-cream) hover:underline">{obra.titulo}</Link>}</li>)}</ol>:<p className="text-sm text-slate-500">Todavía no seleccionaste obras para recomendar.</p>
      :<fieldset disabled={guardando||bloqueado} aria-busy={guardando} className="min-w-0 space-y-4 disabled:opacity-60"><legend className="sr-only">Editar recomendaciones editoriales</legend>
        <ol aria-label="Orden de recomendaciones" className="space-y-2">{seleccion.map((obra,indice)=><li key={obra.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-950/40 p-3"><p className="min-w-0 flex-1 break-words text-sm">{indice+1}. {obra.titulo}</p><div className="flex shrink-0 gap-1"><button type="button" disabled={indice===0} aria-label={`Subir ${obra.titulo}`} onClick={()=>mover(indice,-1)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 disabled:opacity-30"><ArrowUp aria-hidden="true" className="size-4" /></button><button type="button" disabled={indice===seleccion.length-1} aria-label={`Bajar ${obra.titulo}`} onClick={()=>mover(indice,1)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 disabled:opacity-30"><ArrowDown aria-hidden="true" className="size-4" /></button><button type="button" aria-label={`Quitar ${obra.titulo}`} onClick={()=>setSeleccion(actual=>actual.filter(o=>o.id!==obra.id))} className="rounded-lg p-2 text-red-300 hover:bg-red-950/30"><Trash2 aria-hidden="true" className="size-4" /></button></div></li>)}</ol>
        <label className="block space-y-2 text-sm text-slate-300">Buscar una obra del catálogo<input autoFocus type="search" maxLength={100} value={consulta} onChange={e=>{setConsulta(e.target.value);setDesde(0);setResultados(null)}} className="block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-slate-100" placeholder="Escribí parte del título…" /></label>
        {errorBusqueda&&!cargando?<div><p role="alert" className="text-sm text-red-200">{errorBusqueda}</p><button type="button" onClick={()=>setIntentoBusqueda(v=>v+1)} className="mt-2 text-sm text-(--color-brand-cream)">Reintentar búsqueda</button></div>:cargando||!candidatas?<p role="status" className="text-sm text-slate-400">Buscando obras…</p>:<><ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 px-3">{candidatas.obras.map(obra=><li key={obra.id} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><p className="break-words text-sm">{obra.titulo}</p>{obra.genero&&<p className="text-xs text-slate-500">{obra.genero}</p>}</div><button type="button" aria-label={`Agregar ${obra.titulo}`} disabled={seleccion.some(o=>o.id===obra.id)} onClick={()=>setSeleccion(actual=>[...actual,obra])} className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-700 text-(--color-brand-cream) disabled:opacity-30"><Plus aria-hidden="true" className="size-4" /></button></li>)}</ul>{!candidatas.obras.length&&<p className="text-sm text-slate-500">No encontramos obras con esa búsqueda.</p>}{!esVistaPrevia&&<div className="flex justify-end gap-3 text-xs text-slate-300"><button type="button" disabled={desde===0} onClick={()=>{setDesde(v=>Math.max(0,v-20));setResultados(null)}} className="disabled:opacity-30">Anterior</button><button type="button" disabled={!candidatas.hay_mas} onClick={()=>{setDesde(v=>v+20);setResultados(null)}} className="disabled:opacity-30">Siguiente</button></div>}</>}
        <div className="flex justify-end gap-2"><button type="button" onClick={cancelar} className="rounded-lg border border-slate-700 px-3 py-2 text-sm">Cancelar</button><button type="button" onClick={guardar} className="rounded-lg bg-(--color-brand-primary) px-4 py-2 text-sm font-semibold text-white">{guardando?'Guardando…':'Guardar recomendaciones'}</button></div>
      </fieldset>}
    <ConfirmarDescarte abierto={descarte} onVolver={()=>setDescarte(false)} onDescartar={cerrar} />
  </section>
}
