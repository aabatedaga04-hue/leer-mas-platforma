import { createClient } from 'npm:@supabase/supabase-js@2.112.3'
import { crearManejadorResolucion } from './handler.js'

function clave(nombre: string, anterior: string) {
  try { return JSON.parse(Deno.env.get(nombre) || '{}').default || Deno.env.get(anterior) } catch { return null }
}
Deno.serve(crearManejadorResolucion({
  createClient,supabaseUrl:Deno.env.get('SUPABASE_URL'),
  clavePublica:clave('SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY'),
  claveSecreta:clave('SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY'),
  origenesPermitidos:(Deno.env.get('APP_ORIGIN')||'http://localhost:5173,http://127.0.0.1:5173').split(',').map(v=>v.trim().replace(/\/$/,'')).filter(Boolean),
}))
