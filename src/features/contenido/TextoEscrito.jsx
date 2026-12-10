/**
 * Texto completo de un escrito en la ficha. Si es largo, se ve el comienzo con
 * un desvanecido y "Seguir leyendo" despliega el resto en la misma página.
 * Un texto corto (un poema, un cuento breve) se muestra entero, sin botón.
 */

import { useId, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'

import { cortarVistaPrevia } from './escritosApi'
import { CLASES_FOCO } from './piezasListas'

const CLASES_TEXTO = 'max-w-2xl whitespace-pre-wrap font-serif text-lg leading-relaxed text-slate-200'

export default function TextoEscrito({ texto }) {
  const [expandido, setExpandido] = useState(false)
  const idTexto = useId()
  const refContenedor = useRef(null)
  const vistaPrevia = cortarVistaPrevia(texto)

  if (!vistaPrevia) return <div className={CLASES_TEXTO}>{texto}</div>

  const alternar = () => {
    if (expandido) {
      // Al plegar, la página quedaría al final de un texto que ya no está:
      // se vuelve al comienzo del escrito.
      refContenedor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    setExpandido((actual) => !actual)
  }

  return (
    <div ref={refContenedor} className="scroll-mt-24 space-y-3">
      <div id={idTexto} className="relative">
        <div className={CLASES_TEXTO}>{expandido ? texto : `${vistaPrevia}…`}</div>
        {!expandido && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-slate-950 to-transparent"
          />
        )}
      </div>
      <button
        type="button"
        onClick={alternar}
        aria-expanded={expandido}
        aria-controls={idTexto}
        className={`inline-flex items-center gap-1.5 rounded-full border border-slate-700 px-4 py-2 text-sm text-slate-200 transition-colors hover:border-(--color-brand-secondary) hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
      >
        {expandido ? (
          <ChevronUp aria-hidden="true" className="size-4" />
        ) : (
          <ChevronDown aria-hidden="true" className="size-4" />
        )}
        {expandido ? 'Mostrar menos' : 'Seguir leyendo'}
      </button>
    </div>
  )
}
