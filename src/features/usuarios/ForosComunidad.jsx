import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Bell, BellOff, BookOpen, ChevronRight, Flag, MessageCircle, Plus, Send } from 'lucide-react'

import { useAuth } from './useAuth'
import { foroApi } from './foroApi'
import { CATEGORIAS_FORO, validarHilo, validarMensaje, validarMotivo } from './foroValidacion'

const botonPrincipal = 'inline-flex items-center justify-center gap-2 rounded-full bg-(--color-brand-primary) px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55'
const botonSuave = 'inline-flex items-center justify-center gap-2 rounded-full border border-slate-700 px-4 py-2 text-sm text-slate-200 transition hover:border-(--color-brand-cream) hover:text-(--color-brand-cream) disabled:opacity-50'
const campo = 'w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-slate-100 outline-none focus:border-(--color-brand-cream) focus:ring-1 focus:ring-(--color-brand-cream)'

function fechaLegible(valor) {
  if (!valor) return ''
  return new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium' }).format(new Date(valor))
}

function Aviso({ error, children }) {
  return error ? <p role="alert" className="rounded-xl border border-rose-800/70 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">{children}</p>
    : <p role="status" className="rounded-xl border border-emerald-800/70 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200">{children}</p>
}

function Encabezado({ detalle }) {
  return <header className="grid gap-3 border-b border-slate-800 pb-7 sm:grid-cols-[auto_1fr] sm:gap-6">
    <div className="grid size-14 place-items-center rounded-2xl border border-(--color-brand-secondary)/40 bg-(--color-brand-primary)/10 text-(--color-brand-cream)"><MessageCircle aria-hidden="true" /></div>
    <div>
      <p className="text-xs font-semibold uppercase tracking-[.2em] text-(--color-brand-secondary)">La comunidad de LEER+</p>
      <h1 className="mt-2 font-serif text-3xl text-(--color-brand-cream) sm:text-4xl">{detalle ? 'Conversar sobre libros' : 'El foro de lectores y escritores'}</h1>
      <p className="mt-2 max-w-2xl leading-6 text-slate-400">Compartí preguntas, lecturas e ideas con la comunidad. Cada conversación tiene su propio espacio.</p>
    </div>
  </header>
}

function NuevoHilo({ onCreado, onCancelar }) {
  const [borrador, setBorrador] = useState({ titulo: '', categoria: '', contenido: '' })
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  async function enviar(evento) {
    evento.preventDefault()
    const problema = validarHilo(borrador)
    if (problema) { setError(problema); return }
    setGuardando(true)
    setError('')
    try { onCreado(await foroApi.crear(borrador)) }
    catch (fallo) { setError(foroApi.mensajeError(fallo)); setGuardando(false) }
  }

  return <section aria-label="Crear hilo" className="rounded-3xl border border-(--color-brand-secondary)/40 bg-slate-900 p-5 sm:p-7">
    <div className="mb-5 flex items-start justify-between gap-4"><div><p className="text-xs uppercase tracking-[.2em] text-(--color-brand-secondary)">Nueva conversación</p><h2 className="mt-1 font-serif text-2xl text-(--color-brand-cream)">Abrí un hilo</h2></div><button type="button" className={botonSuave} onClick={onCancelar}>Cancelar</button></div>
    <form onSubmit={enviar} className="space-y-4">
      <label className="block text-sm font-medium text-slate-200">Título<input className={`${campo} mt-2`} value={borrador.titulo} maxLength={200} onChange={(e) => setBorrador({ ...borrador, titulo: e.target.value })} placeholder="¿Qué te gustaría conversar?" required /></label>
      <label className="block text-sm font-medium text-slate-200">Categoría<select className={`${campo} mt-2`} value={borrador.categoria} onChange={(e) => setBorrador({ ...borrador, categoria: e.target.value })} required><option value="">Elegí una categoría</option>{CATEGORIAS_FORO.map((nombre) => <option key={nombre}>{nombre}</option>)}</select></label>
      <label className="block text-sm font-medium text-slate-200">Mensaje inicial<textarea className={`${campo} mt-2 min-h-32 resize-y`} value={borrador.contenido} maxLength={4000} onChange={(e) => setBorrador({ ...borrador, contenido: e.target.value })} placeholder="Contá tu idea o pregunta para empezar la conversación…" required /></label>
      <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-slate-500">{borrador.contenido.trim().length}/4000 caracteres</span><button type="submit" disabled={guardando} className={botonPrincipal}><Plus aria-hidden="true" className="size-4" />{guardando ? 'Publicando…' : 'Publicar hilo'}</button></div>
      {error && <Aviso error>{error}</Aviso>}
    </form>
  </section>
}

function AvisosForo() {
  const [avisos, setAvisos] = useState([])
  const [error, setError] = useState('')
  useEffect(() => {
    let vigente = true
    foroApi.listarAvisos().then((datos) => { if (vigente) setAvisos(datos) })
      .catch(() => { if (vigente) setError('No pudimos cargar tus avisos.') })
    return () => { vigente = false }
  }, [])
  return <details className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
    <summary className="flex cursor-pointer items-center gap-2 text-sm text-slate-200"><Bell aria-hidden="true" className="size-4 text-(--color-brand-cream)" />Avisos de hilos{avisos.some((a) => !a.leida) && <span className="rounded-full bg-(--color-brand-primary) px-2 py-0.5 text-xs text-white">{avisos.filter((a) => !a.leida).length}</span>}</summary>
    <div className="mt-4 space-y-2">{error && <Aviso error>{error}</Aviso>}{!error && avisos.length === 0 && <p className="text-sm text-slate-500">Todavía no tenés avisos de hilos seguidos.</p>}{avisos.map((aviso) => <Link key={aviso.id_notificacion} to={`/foros/${aviso.referencia_id}`} onClick={() => { if (!aviso.leida) foroApi.marcarAvisoLeido(aviso.id_notificacion).catch(() => {}) }} className="block rounded-xl border border-slate-800 px-3 py-2 text-sm text-slate-300 hover:text-(--color-brand-cream)">{!aviso.leida && <span aria-label="Sin leer" className="mr-2 inline-block size-2 rounded-full bg-(--color-brand-primary)" />}{aviso.contenido}<span className="ml-2 text-xs text-slate-500">{fechaLegible(aviso.fecha_creacion)}</span></Link>)}</div>
  </details>
}

function ListadoForos() {
  const { perfil } = useAuth()
  const navegar = useNavigate()
  const [categoria, setCategoria] = useState('')
  const [pagina, setPagina] = useState(0)
  const [nuevo, setNuevo] = useState(false)
  const [recarga, setRecarga] = useState(0)
  const [estado, setEstado] = useState({ cargando: true, datos: null, error: '' })

  useEffect(() => {
    let vigente = true
    foroApi.listar({ categoria, pagina }).then((datos) => {
      if (vigente) setEstado({ cargando: false, datos, error: '' })
    }).catch(() => {
      if (vigente) setEstado({ cargando: false, datos: null, error: 'No pudimos cargar los hilos. Revisá tu conexión e intentá nuevamente.' })
    })
    return () => { vigente = false }
  }, [categoria, pagina, recarga])

  function elegirCategoria(valor) {
    setCategoria(valor)
    setPagina(0)
    setEstado({ cargando: true, datos: null, error: '' })
  }

  return <div className="space-y-7"><Encabezado />
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-400">Un lugar para volver a las conversaciones que importan.</p><div className="flex flex-wrap gap-2">{perfil?.tipo_usuario === 'administrador' && <Link to="/foros/moderacion" className={botonSuave}><Flag aria-hidden="true" className="size-4" />Moderación</Link>}<button type="button" onClick={() => setNuevo(!nuevo)} className={botonPrincipal}><Plus aria-hidden="true" className="size-4" />Nuevo hilo</button></div></div>
    <AvisosForo />
    {nuevo && <NuevoHilo onCancelar={() => setNuevo(false)} onCreado={(id) => navegar(`/foros/${id}`)} />}
    <div className="grid gap-7 lg:grid-cols-[210px_1fr]">
      <aside><h2 className="mb-3 text-xs font-semibold uppercase tracking-[.18em] text-slate-500">Explorar por tema</h2><div className="flex gap-2 overflow-x-auto pb-2 lg:flex-col">{['Todas', ...CATEGORIAS_FORO].map((nombre) => { const valor = nombre === 'Todas' ? '' : nombre; return <button key={nombre} type="button" aria-pressed={categoria === valor} onClick={() => elegirCategoria(valor)} className={`shrink-0 rounded-xl px-4 py-2.5 text-left text-sm transition ${categoria === valor ? 'bg-(--color-brand-primary)/20 text-(--color-brand-cream)' : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100'}`}>{nombre}</button> })}</div></aside>
      <section aria-label="Hilos del foro" className="min-w-0 space-y-3">
        {estado.cargando && <p role="status" className="py-10 text-center text-slate-400">Cargando conversaciones…</p>}
        {estado.error && <div className="space-y-3"><Aviso error>{estado.error}</Aviso><button type="button" className={botonSuave} onClick={() => { setEstado({ cargando: true, datos: null, error: '' }); setRecarga(recarga + 1) }}>Reintentar</button></div>}
        {!estado.cargando && !estado.error && estado.datos?.hilos.length === 0 && <div className="rounded-3xl border border-dashed border-slate-700 p-10 text-center"><BookOpen className="mx-auto size-8 text-(--color-brand-cream)" aria-hidden="true" /><h2 className="mt-4 font-serif text-xl text-(--color-brand-cream)">Todavía no hay publicaciones</h2><p className="mt-2 text-sm text-slate-400">Podés abrir la primera conversación en {categoria || 'la comunidad'}.</p></div>}
        {estado.datos?.hilos.map((hilo) => <Link key={hilo.id_foro} to={`/foros/${hilo.id_foro}`} className="group flex items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 transition hover:border-(--color-brand-secondary)/60 hover:bg-slate-900"><div className="min-w-0"><span className="text-xs font-semibold uppercase tracking-wider text-(--color-brand-secondary)">{hilo.categoria}</span><h2 className="mt-2 break-words font-serif text-xl text-(--color-brand-cream) group-hover:underline">{hilo.titulo}</h2><p className="mt-2 text-xs text-slate-500">{estado.datos.firmas[hilo.id_usuario_creador] || 'Miembro de la comunidad'} · {fechaLegible(hilo.fecha_creacion)}</p></div><ChevronRight className="size-5 shrink-0 text-slate-500" aria-hidden="true" /></Link>)}
        {estado.datos && estado.datos.total > estado.datos.tamanoPagina && <div className="flex items-center justify-between gap-3 pt-3"><button type="button" className={botonSuave} disabled={pagina === 0} onClick={() => { setPagina(pagina - 1); setEstado({ cargando: true, datos: null, error: '' }) }}>Anterior</button><span className="text-xs text-slate-400">Página {pagina + 1} de {Math.ceil(estado.datos.total / estado.datos.tamanoPagina)}</span><button type="button" className={botonSuave} disabled={(pagina + 1) * estado.datos.tamanoPagina >= estado.datos.total} onClick={() => { setPagina(pagina + 1); setEstado({ cargando: true, datos: null, error: '' }) }}>Siguiente</button></div>}
      </section>
    </div>
  </div>
}

function ModeracionForo() {
  const [estado, setEstado] = useState({ cargando: true, reportes: [], error: '' })
  const [recarga, setRecarga] = useState(0)
  const [resolviendo, setResolviendo] = useState(null)
  const [aviso, setAviso] = useState('')
  useEffect(() => {
    let vigente = true
    foroApi.listarReportes().then((reportes) => {
      if (vigente) setEstado({ cargando: false, reportes, error: '' })
    }).catch(() => {
      if (vigente) setEstado({ cargando: false, reportes: [], error: 'No pudimos cargar los reportes.' })
    })
    return () => { vigente = false }
  }, [recarga])

  async function resolver(id, ocultar) {
    setResolviendo(id); setAviso('')
    try { await foroApi.resolverReporte(id, ocultar); setAviso(ocultar ? 'Publicación oculta y reporte revisado.' : 'Reporte descartado.'); setRecarga((n) => n + 1) }
    catch (fallo) { setAviso(foroApi.mensajeError(fallo)) }
    finally { setResolviendo(null) }
  }

  return <div className="space-y-7"><header><Link to="/foros" className="inline-flex items-center gap-2 text-sm text-(--color-brand-cream)"><ArrowLeft className="size-4" aria-hidden="true" />Volver a los foros</Link><h1 className="mt-5 font-serif text-3xl text-(--color-brand-cream)">Moderación del foro</h1><p className="mt-2 text-sm text-slate-400">Revisá cada reporte antes de ocultar una publicación.</p></header>
    {aviso && <p role="status" className="text-sm text-(--color-brand-cream)">{aviso}</p>}
    {estado.cargando && <p role="status">Cargando reportes…</p>}
    {estado.error && <div className="space-y-3"><Aviso error>{estado.error}</Aviso><button type="button" className={botonSuave} onClick={() => { setEstado({ cargando: true, reportes: [], error: '' }); setRecarga(recarga + 1) }}>Reintentar</button></div>}
    {!estado.cargando && !estado.error && estado.reportes.length === 0 && <div className="rounded-2xl border border-slate-800 p-8 text-center text-slate-400">No hay reportes pendientes.</div>}
    {estado.reportes.map((reporte) => <article key={reporte.id_reporte} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5"><div><p className="text-xs uppercase tracking-wider text-(--color-brand-secondary)">Reporte del {fechaLegible(reporte.fecha_creacion)}</p><p className="mt-2 break-words text-slate-200">{reporte.motivo}</p></div>{reporte.publicacion ? <div className="rounded-xl bg-slate-950 p-4"><p className="whitespace-pre-wrap break-words text-sm text-slate-400">{reporte.publicacion.contenido}</p><Link to={`/foros/${reporte.publicacion.id_foro}`} className="mt-3 inline-block text-sm text-(--color-brand-cream) hover:underline">Ver hilo</Link></div> : <p className="text-sm text-slate-500">La publicación ya no está visible.</p>}<div className="flex flex-wrap gap-2"><button type="button" disabled={Boolean(resolviendo)} className={botonPrincipal} onClick={() => resolver(reporte.id_reporte, true)}>Ocultar publicación</button><button type="button" disabled={Boolean(resolviendo)} className={botonSuave} onClick={() => resolver(reporte.id_reporte, false)}>Descartar reporte</button></div></article>)}
  </div>
}

function DetalleForo({ id }) {
  const { usuarioAuth } = useAuth()
  const [estado, setEstado] = useState({ cargando: true, datos: null, error: '' })
  const [recarga, setRecarga] = useState(0)
  const [respuesta, setRespuesta] = useState('')
  const [accion, setAccion] = useState('')
  const [aviso, setAviso] = useState('')
  const [errorAccion, setErrorAccion] = useState('')
  const [reportando, setReportando] = useState(null)
  const [motivo, setMotivo] = useState('')

  useEffect(() => {
    let vigente = true
    foroApi.obtener(id, usuarioAuth.id).then((datos) => {
      if (vigente) setEstado({ cargando: false, datos, error: '' })
    }).catch(() => {
      if (vigente) setEstado({ cargando: false, datos: null, error: 'No pudimos cargar esta conversación. Intentá nuevamente.' })
    })
    return () => { vigente = false }
  }, [id, usuarioAuth.id, recarga])

  async function ejecutar(tipo, tarea, exito) {
    setAccion(tipo); setErrorAccion(''); setAviso('')
    try { await tarea(); setAviso(exito); setRecarga((n) => n + 1); return true }
    catch (fallo) { setErrorAccion(foroApi.mensajeError(fallo)); return false }
    finally { setAccion('') }
  }

  async function enviarRespuesta(evento) {
    evento.preventDefault()
    const problema = validarMensaje(respuesta)
    if (problema) { setErrorAccion(problema); return }
    if (await ejecutar('responder', () => foroApi.responder(Number(id), respuesta), 'Tu respuesta se publicó.')) setRespuesta('')
  }

  async function enviarReporte(evento) {
    evento.preventDefault()
    const problema = validarMotivo(motivo)
    if (problema) { setErrorAccion(problema); return }
    if (await ejecutar('reportar', () => foroApi.reportar(reportando, motivo), 'El reporte se envió a moderación.')) { setReportando(null); setMotivo('') }
  }

  const datos = estado.datos
  return <div className="space-y-7"><Encabezado detalle />
    <Link to="/foros" className="inline-flex items-center gap-2 text-sm text-(--color-brand-cream) hover:underline"><ArrowLeft aria-hidden="true" className="size-4" />Volver a los foros</Link>
    {estado.cargando && <p role="status" className="py-12 text-center text-slate-400">Cargando conversación…</p>}
    {estado.error && <div className="space-y-3"><Aviso error>{estado.error}</Aviso><button className={botonSuave} type="button" onClick={() => { setEstado({ cargando: true, datos: null, error: '' }); setRecarga(recarga + 1) }}>Reintentar</button></div>}
    {!estado.cargando && !estado.error && !datos?.hilo && <p className="py-12 text-center text-slate-400">Este hilo ya no está disponible.</p>}
    {datos?.hilo && <>
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-6"><div><span className="text-xs font-semibold uppercase tracking-[.18em] text-(--color-brand-secondary)">{datos.hilo.categoria}</span><h2 className="mt-2 break-words font-serif text-3xl text-(--color-brand-cream)">{datos.hilo.titulo}</h2><p className="mt-2 text-xs text-slate-500">Abierto el {fechaLegible(datos.hilo.fecha_creacion)}</p></div><button type="button" disabled={Boolean(accion)} className={botonSuave} onClick={() => ejecutar('seguir', () => datos.siguiendo ? foroApi.dejarDeSeguir(Number(id), usuarioAuth.id) : foroApi.seguir(Number(id), usuarioAuth.id), datos.siguiendo ? 'Dejaste de seguir el hilo.' : 'Recibirás avisos dentro de LEER+ cuando haya respuestas.')} >{datos.siguiendo ? <BellOff aria-hidden="true" className="size-4" /> : <Bell aria-hidden="true" className="size-4" />}{datos.siguiendo ? 'Dejar de seguir' : 'Seguir hilo'}</button></div>
      {aviso && <Aviso>{aviso}</Aviso>}{errorAccion && <Aviso error>{errorAccion}</Aviso>}
      <section aria-label="Publicaciones" className="space-y-3">{datos.publicaciones.length === 0 ? <p className="rounded-2xl border border-slate-800 p-6 text-slate-400">No hay publicaciones visibles en este hilo.</p> : datos.publicaciones.map((publicacion, indice) => <article key={publicacion.id_publicacion} className={`rounded-2xl border p-5 sm:p-6 ${indice === 0 ? 'border-(--color-brand-secondary)/40 bg-slate-900' : 'border-slate-800 bg-slate-900/60'}`}><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold text-(--color-brand-cream)">{datos.firmas[publicacion.id_usuario] || 'Miembro de la comunidad'}{publicacion.id_usuario === usuarioAuth.id && <span className="ml-2 text-xs font-normal text-slate-500">Vos</span>}</p><p className="mt-1 text-xs text-slate-500">{fechaLegible(publicacion.fecha_publicacion)}{indice === 0 ? ' · Inicio del hilo' : ''}</p></div><button type="button" onClick={() => { setReportando(publicacion.id_publicacion); setMotivo(''); setErrorAccion('') }} className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs text-slate-500 hover:text-rose-300"><Flag aria-hidden="true" className="size-3.5" />Reportar</button></div><p className="whitespace-pre-wrap break-words leading-7 text-slate-200">{publicacion.contenido}</p>{reportando === publicacion.id_publicacion && <form onSubmit={enviarReporte} className="mt-5 space-y-3 border-t border-slate-700 pt-4"><label className="block text-sm text-slate-300">Motivo del reporte<textarea className={`${campo} mt-2 min-h-24`} value={motivo} maxLength={400} onChange={(e) => setMotivo(e.target.value)} placeholder="Contanos qué deberíamos revisar…" required /></label><div className="flex gap-2"><button className={botonPrincipal} disabled={Boolean(accion)} type="submit">Enviar reporte</button><button className={botonSuave} type="button" onClick={() => setReportando(null)}>Cancelar</button></div></form>}</article>)}</section>
      <form onSubmit={enviarRespuesta} className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/70 p-5 sm:p-7"><div><p className="text-xs uppercase tracking-[.18em] text-(--color-brand-secondary)">Sumate a la conversación</p><h3 className="mt-1 font-serif text-2xl text-(--color-brand-cream)">Tu respuesta</h3></div><label className="sr-only" htmlFor="respuesta-foro">Escribí tu respuesta</label><textarea id="respuesta-foro" className={`${campo} min-h-36 resize-y`} value={respuesta} maxLength={4000} onChange={(e) => setRespuesta(e.target.value)} placeholder="Escribí tu opinión o respondé a la pregunta…" required /><div className="flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-slate-500">{respuesta.trim().length}/4000 caracteres</span><button type="submit" className={botonPrincipal} disabled={Boolean(accion)}><Send className="size-4" aria-hidden="true" />{accion === 'responder' ? 'Publicando…' : 'Publicar respuesta'}</button></div></form>
    </>}
  </div>
}

export default function ForosComunidad({ moderacion = false }) {
  const { idForo } = useParams()
  return moderacion ? <ModeracionForo /> : idForo ? <DetalleForo key={idForo} id={idForo} /> : <ListadoForos />
}
