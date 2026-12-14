import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PerfilPublico from './PerfilPublico'
import { perfilPublicoApi } from './perfilPublicoApi'
import { useImagenPerfil } from './useImagenPerfil'

export default function PerfilPublicoConectado({ perfil, bloqueado, onEditando }) {
  const [publico, setPublico] = useState(null)
  const [error, setError] = useState(null)
  const [intento, setIntento] = useState(0)
  const imagen = useImagenPerfil(publico?.imagen_ruta)
  useEffect(() => {
    let vigente = true
    perfilPublicoApi.obtenerPropio().then((datos) => {
      if (vigente) { setPublico(datos); setError(null) }
    }).catch((fallo) => { if (vigente) setError(fallo.message) })
    return () => { vigente = false }
  }, [perfil.id_usuario, intento])

  const recargar = async () => {
    try { setPublico(await perfilPublicoApi.obtenerPropio()) } catch {
      throw new Error('Guardamos el cambio, pero no pudimos actualizar la pantalla. Recargá para comprobarlo.')
    }
  }
  const guardar = async (datos, campo) => {
    await perfilPublicoApi.guardar(datos, perfil.tipo_usuario, campo)
    await recargar()
  }
  const cambiarImagen = async (archivo) => {
    await perfilPublicoApi.cambiarImagen(archivo)
    await recargar()
  }

  if (error) return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <h2 className="font-serif text-xl text-(--color-brand-cream)">Perfil público</h2>
      <p role="alert" className="mt-3 text-sm text-slate-300">{error}</p>
      <button type="button" onClick={() => { setError(null); setIntento((valor) => valor + 1) }} className="mt-3 rounded-full border border-slate-600 px-4 py-2 text-sm">Reintentar</button>
    </section>
  )
  if (!publico) return <p role="status" className="p-5 text-sm text-slate-400">Cargando tu presentación y preferencias…</p>
  return (
    <div className="space-y-3">
      {imagen.error && <p role="alert" className="text-sm text-amber-200">{imagen.error} Podés reemplazarla o quitarla.</p>}
      <PerfilPublico perfil={{ ...perfil, publico: { ...publico, imagen_url: imagen.url } }} onGuardar={guardar} onCambiarImagen={cambiarImagen} bloqueado={bloqueado} onEditando={onEditando} />
      <Link to={`/perfil/${perfil.id_usuario}`} className="inline-block rounded-full border border-slate-700 px-4 py-2 text-sm text-(--color-brand-cream)">Ver cómo se muestra mi perfil</Link>
    </div>
  )
}
