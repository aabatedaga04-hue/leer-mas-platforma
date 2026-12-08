/**
 * Piezas visuales compartidas entre el catálogo (CU03) y la ficha de obra (CU04).
 * Viven acá para que ambas vistas muestren una obra de la misma manera.
 */

import { Star } from 'lucide-react'
import { TIPO_OBRA } from './catalogoApi'

const formatoFecha = new Intl.DateTimeFormat('es-AR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/** Fecha legible en castellano, o null si el valor no es una fecha. */
export function formatearFecha(valor) {
  if (!valor) return null

  // La API externa suele dar solo el año ("1846") o año-mes ("1846-08").
  // new Date() los completaría al 1 de enero, inventando una precisión que el
  // dato no tiene, así que se muestran tal cual.
  const texto = String(valor)
  if (/^\d{4}$/.test(texto)) return texto
  if (/^\d{4}-\d{2}$/.test(texto)) return texto

  const fecha = new Date(texto)
  return Number.isNaN(fecha.getTime()) ? null : formatoFecha.format(fecha)
}

/**
 * Calificación promedio. El detalle de estrellas es decorativo (aria-hidden):
 * el valor se anuncia una sola vez con un texto legible.
 */
export function Estrellas({ valor, tamano = 14, mostrarNumero = true }) {
  const promedio = Number(valor ?? 0)
  const llenas = Math.round(promedio)
  const sinCalificar = !promedio

  // Las cinco estrellas se dibujan siempre, también sin calificaciones: el
  // promedio tiene que ser visible en todas las obras, y una obra sin calificar
  // se lee como cinco estrellas vacías, no como la ausencia del indicador.
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="flex" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((posicion) => (
          <Star
            key={posicion}
            size={tamano}
            className={
              posicion <= llenas
                ? 'fill-(--color-brand-cream) text-(--color-brand-cream)'
                : 'text-slate-700'
            }
          />
        ))}
      </span>
      {mostrarNumero && (
        <span className="text-xs font-medium text-slate-400">
          {sinCalificar ? (
            <span className="text-slate-500">Sin calificaciones</span>
          ) : (
            <>
              <span className="sr-only">Calificación promedio: </span>
              {promedio.toFixed(1)} de 5
            </>
          )}
        </span>
      )}
      {/* Sin el número visible, el dato igual tiene que llegar al lector de pantalla. */}
      {!mostrarNumero && (
        <span className="sr-only">
          {sinCalificar ? 'Sin calificaciones' : `Calificación: ${promedio.toFixed(1)} de 5`}
        </span>
      )}
    </span>
  )
}

/** Etiqueta de subtipo. El color es redundante con el texto, nunca el único indicador. */
export function EtiquetaTipo({ tipo }) {
  const esEscrito = tipo === TIPO_OBRA.ESCRITO

  return (
    <span
      className={`text-[0.65rem] font-semibold uppercase tracking-[0.14em] ${
        esEscrito ? 'text-(--color-brand-mint)' : 'text-(--color-brand-sand)'
      }`}
    >
      {/* El estado de catalogación es interno: al lector solo le importa si es
          un libro o un escrito de la comunidad. */}
      {esEscrito ? 'Escrito de la comunidad' : 'Libro'}
    </span>
  )
}

/**
 * Portada. Los Escritos no tienen columna de imagen en el schema, así que para
 * ellos (y para los Libros sin portada cacheada) se compone una tapa
 * tipográfica con la inicial del título en lugar de un ícono genérico.
 */
/**
 * Las portadas de Google Books se guardan como miniatura (zoom=1, 128 px de
 * ancho) y se ven borrosas. El parámetro fife pide la misma imagen a más
 * resolución, hasta la que Google tenga. Se aplica al mostrar, no al guardar,
 * así también mejoran las portadas ya cargadas en la base.
 *
 * Límite conocido: en algunos libros escaneados (por ejemplo, una edición de
 * Rayuela) la versión grande es la portadilla interior en vez de la tapa.
 */
function portadaEnAlta(url) {
  if (!url || !url.startsWith('https://books.google.') || url.includes('fife=')) return url
  return `${url}&fife=w400-h600`
}

export function PortadaObra({ obra, className = 'h-24 w-16' }) {
  if (obra.portadaUrl) {
    return (
      <img
        src={portadaEnAlta(obra.portadaUrl)}
        alt={`Portada de ${obra.titulo}`}
        loading="lazy"
        className={`${className} shrink-0 rounded-sm object-cover ring-1 ring-slate-700/70`}
      />
    )
  }

  const inicial = obra.titulo?.trim()?.charAt(0)?.toUpperCase() ?? '?'
  const esEscrito = obra.tipo === TIPO_OBRA.ESCRITO

  return (
    <div
      role="img"
      aria-label={`Sin portada disponible para ${obra.titulo}`}
      className={`${className} flex shrink-0 items-center justify-center rounded-sm ring-1 ring-slate-700/70 ${
        esEscrito
          ? 'bg-linear-to-br from-(--color-brand-primary)/70 to-slate-900'
          : 'bg-linear-to-br from-(--color-brand-secondary)/60 to-slate-900'
      }`}
    >
      <span className="font-serif text-2xl text-(--color-brand-cream)/80">{inicial}</span>
    </div>
  )
}
