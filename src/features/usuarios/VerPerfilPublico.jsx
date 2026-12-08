import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BookOpen, ExternalLink } from 'lucide-react'
import { perfilPublicoApi } from './perfilPublicoApi'
import { useImagenPerfil } from './useImagenPerfil'

export default function VerPerfilPublico() {
  const { idUsuario } = useParams()
  const [resultado, setResultado] = useState({ id: null, perfil: null, error: null })
  const [intento, setIntento] = useState(0)
  const perfil = resultado.id === idUsuario ? resultado.perfil : null
  const imagen = useImagenPerfil(perfil?.imagen_ruta)
  useEffect(() => {
    let vigente = true
    perfilPublicoApi.obtenerPublico(idUsuario).then((datos) => {
      if (vigente) setResultado({ id: idUsuario, perfil: datos, error: null })
    }).catch(() => {
      if (vigente) setResultado({ id: idUsuario, perfil: null, error: 'No pudimos cargar el perfil. Revisá tu conexión e intentá nuevamente.' })
    })
    return () => { vigente = false }
  }, [idUsuario, intento])
  if (resultado.id !== idUsuario) return <p role="status" className="py-12 text-center text-slate-400">Cargando perfil…</p>
  if (resultado.error) return <div className="py-12 text-center"><p role="alert">{resultado.error}</p><button type="button" className="mt-4 rounded-full border border-slate-600 px-4 py-2" onClick={() => { setResultado({ id: null, perfil: null, error: null }); setIntento((valor) => valor + 1) }}>Reintentar</button></div>
  if (!perfil) return <div className="py-16 text-center"><h1 className="font-serif text-3xl text-(--color-brand-cream)">Perfil no disponible</h1><p className="mt-3 text-slate-400">Este perfil no está disponible para consultar.</p><Link to="/catalogo" className="mt-6 inline-block text-(--color-brand-cream)">Explorar el catálogo</Link></div>
  return (
    <article className="mx-auto max-w-3xl space-y-6 rounded-3xl border border-slate-800 bg-slate-900/60 p-6 sm:p-8">
      <header className="flex items-center gap-5">
        <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-2xl bg-(--color-brand-primary)/20">
          {imagen.url ? <img src={imagen.url} className="size-full object-cover" alt={`Imagen de ${perfil.nombre_publico}`} /> : <BookOpen aria-hidden="true" className="size-8 text-(--color-brand-cream)" />}
        </div>
        <div className="min-w-0"><p className="text-sm text-slate-400">{{ lector_escritor: 'Lector y escritor', biblioteca: 'Biblioteca', editorial: 'Editorial' }[perfil.tipo_usuario]}</p><h1 className="mt-1 break-words font-serif text-3xl text-(--color-brand-cream)">{perfil.nombre_publico}</h1>{perfil.ubicacion && <p className="mt-2 text-sm text-slate-400">{perfil.ubicacion}</p>}</div>
      </header>
      {perfil.biografia && <p className="whitespace-pre-line leading-7 text-slate-200">{perfil.biografia}</p>}
      {perfil.resumen_profesional && <section><h2 className="mb-2 text-sm font-semibold text-slate-300">Resumen profesional</h2><p className="whitespace-pre-line text-sm leading-6 text-slate-400">{perfil.resumen_profesional}</p></section>}
      {perfil.distinciones && <section><h2 className="mb-2 text-sm font-semibold text-slate-300">Premios y distinciones</h2><p className="whitespace-pre-line text-sm leading-6 text-slate-400">{perfil.distinciones}</p></section>}
      {perfil.recomendaciones?.length>0 && <section><h2 className="mb-3 text-sm font-semibold text-slate-300">Obras recomendadas</h2><ol className="space-y-2">{perfil.recomendaciones.map((obra)=><li key={obra.id}><Link to={`/obra/${obra.id}`} className="text-sm text-(--color-brand-cream) underline-offset-4 hover:underline">{obra.titulo}</Link>{obra.genero&&<span className="ml-2 text-xs text-slate-500">{obra.genero}</span>}</li>)}</ol></section>}
      {['generos', 'intereses'].map((grupo) => perfil[grupo]?.length > 0 && <section key={grupo}><h2 className="mb-3 text-sm font-semibold text-slate-300">{grupo === 'generos' ? 'Géneros, áreas y formatos' : 'Intereses de lectura'}</h2><div className="flex flex-wrap gap-2">{perfil[grupo].map((nombre) => <span key={nombre} className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-300">{nombre}</span>)}</div></section>)}
      {perfil.horarios_atencion && <section><h2 className="text-sm font-semibold text-slate-300">Horarios de atención</h2><p className="mt-2 whitespace-pre-line text-sm text-slate-400">{perfil.horarios_atencion}</p></section>}
      {perfil.enlaces_externos?.length > 0 && <ul className="flex flex-wrap gap-3">{perfil.enlaces_externos.map((enlace, indice) => <li key={indice}><a href={enlace.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full border border-slate-700 px-4 py-2 text-sm text-(--color-brand-cream)">{enlace.etiqueta}<ExternalLink aria-hidden="true" className="size-3.5" /></a></li>)}</ul>}
      {(perfil.email_contacto || perfil.telefono_contacto) && <section className="border-t border-slate-800 pt-5"><h2 className="mb-2 text-sm font-semibold text-slate-300">Contacto</h2>{perfil.email_contacto && <p className="break-words text-sm text-slate-400">{perfil.email_contacto}</p>}{perfil.telefono_contacto && <p className="text-sm text-slate-400">{perfil.telefono_contacto}</p>}</section>}
    </article>
  )
}
