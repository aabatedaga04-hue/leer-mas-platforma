// No mostrar error_description: viene de la URL y puede contener texto ajeno.
export const MENSAJE_ENLACE_USADO = 'El enlace ya se utilizó, no es válido o venció. Si ya confirmaste tu correo, podés ingresar con tu cuenta.'

export function leerEnlaceVerificacion({ search = '', hash = '' }) {
  const consulta = new URLSearchParams(search)
  const fragmento = new URLSearchParams(hash.replace(/^#/, ''))
  const codigo = consulta.get('error_code') || fragmento.get('error_code')
  const hayError = codigo || consulta.has('error') || fragmento.has('error')
  if (hayError) return { tokenHash: null, error: codigo === 'otp_expired'
    ? MENSAJE_ENLACE_USADO
    : 'No pudimos validar este enlace. Podés ingresar si ya confirmaste tu correo o solicitar uno nuevo.' }

  const tokenHash = consulta.get('token_hash')
  if (tokenHash && consulta.get('type') === 'email') return { tokenHash, error: null }
  if (consulta.has('token_hash') || consulta.has('type')) {
    return { tokenHash: null, error: 'Este enlace no corresponde a una verificación de correo válida.' }
  }
  return { tokenHash: null, error: null }
}
