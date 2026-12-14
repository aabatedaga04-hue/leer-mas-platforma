export const CATEGORIAS_FORO = ['Lecturas', 'Recomendaciones', 'Escritura', 'Consultas', 'Comunidad']

export function validarHilo({ titulo, categoria, contenido }) {
  const nombre = titulo?.trim() ?? ''
  const mensaje = contenido?.trim() ?? ''
  if (nombre.length < 5 || nombre.length > 200) return 'El título debe tener entre 5 y 200 caracteres.'
  if (!CATEGORIAS_FORO.includes(categoria)) return 'Elegí una categoría.'
  return validarMensaje(mensaje)
}

export function validarMensaje(contenido) {
  const largo = contenido?.trim().length ?? 0
  return largo >= 10 && largo <= 4000 ? null : 'El mensaje debe tener entre 10 y 4000 caracteres.'
}

export function validarMotivo(motivo) {
  const largo = motivo?.trim().length ?? 0
  return largo >= 10 && largo <= 400 ? null : 'Describí el motivo en 10 a 400 caracteres.'
}
