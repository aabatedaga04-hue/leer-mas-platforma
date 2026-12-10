import { createClient } from 'npm:@supabase/supabase-js@2.112.3'
import { crearManejadorSeguridad } from './handler.js'

function clavePublica() {
  const claves = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')
  if (claves) { try { return JSON.parse(claves).default } catch { return null } }
  return Deno.env.get('SUPABASE_ANON_KEY')
}

function claveServidor() {
  const claves = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (claves) { try { return JSON.parse(claves).default } catch { return null } }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
}

Deno.serve(crearManejadorSeguridad({
  createClient,
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  clavePublica: clavePublica(),
  claveSecreta: claveServidor(),
  // Habilitar solo despues del trigger de sincronizacion y las dos URLs exactas.
  cambioCorreoHabilitado: Deno.env.get('CU02_CAMBIO_CORREO_HABILITADO') === 'true',
  origenesPermitidos: (Deno.env.get('APP_ORIGIN') || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map((valor) => valor.trim().replace(/\/$/, '')).filter(Boolean),
}))
