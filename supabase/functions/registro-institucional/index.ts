import { createClient } from 'npm:@supabase/supabase-js@2.112.3'
import { crearManejadorRegistro } from './handler.js'

function clavePredeterminada(variableNueva: string, variableAnterior: string) {
  const valorNuevo = Deno.env.get(variableNueva)
  if (valorNuevo) {
    try { return JSON.parse(valorNuevo).default } catch { return null }
  }
  return Deno.env.get(variableAnterior)
}

Deno.serve(crearManejadorRegistro({
  createClient,
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  clavePublica: clavePredeterminada('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'),
  claveSecreta: clavePredeterminada('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'),
  origenesPermitidos: (Deno.env.get('APP_ORIGIN') || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map((origen) => origen.trim().replace(/\/$/, '')).filter(Boolean),
}))
