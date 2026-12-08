import { createClient } from '@supabase/supabase-js'
import { crearPruebasHttp, ErrorPrueba } from './pruebasHttp.js'
import { limpiarValidacion, mostrarValidacionEspanol } from '../formValidation.js'

const controles = document.querySelector('#controles')
const estado = document.querySelector('#estado')
const resumen = document.querySelector('#resumen')
const resultados = []
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
const habilitado = import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(location.hostname) && Boolean(url && key)

if (!habilitado) {
  estado.textContent = 'Esta página solo está disponible en desarrollo local con la configuración del proyecto.'
} else {
  const pruebas = crearPruebasHttp(() => createClient(url, key, {
    auth: { storageKey: `cu01-prueba-${crypto.randomUUID()}`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }))
  document.querySelectorAll('#ingreso input').forEach((input) => {
    input.addEventListener('invalid', mostrarValidacionEspanol)
    input.addEventListener('input', limpiarValidacion)
  })
  const actualizarResumen = () => {
    resumen.value = JSON.stringify({ formato: 'CU01-HTTP-1', resultados }, null, 2)
  }
  async function ejecutar(operacion) {
    controles.disabled = true
    estado.textContent = 'Comprobando con Supabase…'
    try {
      const resultado = await operacion()
      resultados.push({ fecha: new Date().toISOString(), ...resultado })
      estado.textContent = `${resultado.estado.toUpperCase()}: ${resultado.detalle}`
      actualizarResumen()
    } catch (error) {
      estado.textContent = error instanceof ErrorPrueba ? error.message : 'No pudimos completar la comprobación. Revisá la conexión y volvé a intentar.'
    } finally { controles.disabled = false }
  }
  document.querySelector('#ingreso').addEventListener('submit', (evento) => {
    evento.preventDefault()
    const password = document.querySelector('#password')
    const clave = password.value
    password.value = ''
    void ejecutar(() => pruebas.ingresar(document.querySelector('#email').value, clave, document.querySelector('#modo').value))
  })
  document.querySelector('#propios').addEventListener('click', () => void ejecutar(pruebas.descargarPropios))
  document.querySelector('#ajenos').addEventListener('click', () => void ejecutar(pruebas.comprobarAjeno))
  document.querySelector('#sesion').addEventListener('click', () => void ejecutar(pruebas.comprobarRevocacion))
  document.querySelector('#cerrar').addEventListener('click', () => void ejecutar(pruebas.cerrar))
  document.querySelector('#copiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(resumen.value); estado.textContent = 'Resultados copiados, sin credenciales.' }
    catch { estado.textContent = 'Seleccioná el resumen y copialo manualmente.' }
  })
  controles.disabled = false
  estado.textContent = 'Lista para probar. Empezá ingresando con tu cuenta de Biblioteca.'
  actualizarResumen()
}
