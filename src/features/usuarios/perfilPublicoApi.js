import { supabase } from '../../supabaseClient'
import { prepararImagenPerfil } from './imagenPerfil'
import { crearServicioPerfilPublico } from './perfilPublicoServicio'

export const perfilPublicoApi = crearServicioPerfilPublico(supabase, prepararImagenPerfil)
