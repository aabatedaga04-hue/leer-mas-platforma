import { useEffect, useId, useRef } from 'react'

export default function ConfirmarDescarte({ abierto, onVolver, onDescartar }) {
  const dialogo = useRef(null)
  const tituloId = useId()
  useEffect(() => {
    const elemento = dialogo.current
    if (abierto && !elemento.open) elemento.showModal()
    if (!abierto && elemento.open) elemento.close()
    return () => { if (elemento.open) elemento.close() }
  }, [abierto])
  return (
    <dialog ref={dialogo} aria-labelledby={tituloId} onCancel={(evento) => { evento.preventDefault(); onVolver() }} className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-200 shadow-2xl backdrop:bg-slate-950/80">
      <h2 id={tituloId} className="font-serif text-xl text-(--color-brand-cream)">¿Descartar el cambio?</h2>
      <p className="mt-3 text-sm leading-6 text-slate-400">Lo que escribiste todavía no se guardó. Podés seguir editando o descartar este cambio.</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onVolver} className="rounded-full border border-slate-600 px-4 py-2 text-sm">Seguir editando</button>
        <button type="button" onClick={onDescartar} className="rounded-full bg-(--color-brand-primary) px-4 py-2 text-sm font-semibold text-white">Descartar</button>
      </div>
    </dialog>
  )
}
