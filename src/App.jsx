import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'

// Importación del Logo Oficial desde assets
import logoLeerMas from './assets/LEER+ LOGOS-03.png'

// Componente Compartido Global
import LandingPage from './components/LandingPage'
import LimiteDeError from './components/LimiteDeError'

// Archivos de Módulos (Features)
import AuthModal from './features/usuarios/AuthModal'
import CatalogoBuscador from './features/contenido/CatalogoBuscador'
import FichaObra from './features/contenido/FichaObra'
import PerfilAutor from './features/contenido/PerfilAutor'
import MisListas from './features/contenido/MisListas'
import MisEscritos from './features/contenido/MisEscritos'
import FormularioEscrito from './features/contenido/FormularioEscrito'
import DashboardMetricas from './features/bibliotecas/DashboardMetricas'
import GestionEjemplares from './features/bibliotecas/GestionEjemplares'
import GestionPrestamos from './features/bibliotecas/GestionPrestamos'
import MisPrestamos from './features/bibliotecas/MisPrestamos'
import SolicitudesRol from './features/bibliotecas/SolicitudesRol'
import { AuthProvider } from './features/usuarios/AuthProvider'
import { ControlesSesion, DesviarCuentaPendiente } from './features/usuarios/ControlesSesion'
import DocumentoLegalMvp from './features/usuarios/DocumentoLegalMvp'
import EstadoSolicitud from './features/usuarios/EstadoSolicitud'
import MiPerfil from './features/usuarios/MiPerfil'
import ConfirmarCambioCorreo from './features/usuarios/ConfirmarCambioCorreo'
import VerPerfilPublico from './features/usuarios/VerPerfilPublico'
import RecuperarContrasena from './features/usuarios/RecuperarContrasena'
import RestablecerContrasena from './features/usuarios/RestablecerContrasena'
import RutaProtegida from './features/usuarios/RutaProtegida'
import VerificarCorreo from './features/usuarios/VerificarCorreo'
import VistaPreviaPerfil from './features/usuarios/VistaPreviaPerfil'
import SolicitudesGestionCuenta from './features/usuarios/SolicitudesGestionCuenta'
import ForosComunidad from './features/usuarios/ForosComunidad'
import { useAuth } from './features/usuarios/useAuth'

const CLASES_FOCO =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--color-brand-cream) focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

// La navegación pasó de useState a rutas reales para que la ficha de obra
// (CU04) tenga URL propia y el botón "atrás" del navegador funcione.
function clasesNav({ isActive }) {
  return `px-4 py-1.5 rounded-full text-sm font-medium transition-colors cursor-pointer ${CLASES_FOCO} ${
    isActive
      ? 'bg-(--color-brand-primary) text-white shadow-sm'
      : 'text-slate-400 hover:text-(--color-brand-cream)'
  }`
}

function AppContent() {
  const { perfil, estaActivo, estaPendiente } = useAuth()
  const navegar = useNavigate()
  const ubicacion = useLocation()

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-(--color-brand-primary) selection:text-white">

      <DesviarCuentaPendiente />

      {/* HEADER / BARRA DE NAVEGACIÓN */}
      <header className="bg-slate-900/90 backdrop-blur-sm border-b border-(--color-brand-secondary)/30 px-6 py-3 flex flex-wrap justify-between gap-3 items-center sticky top-0 z-50">

        {/* LOGO CON IMAGEN Y NOMBRE */}
        <NavLink
          to={estaPendiente ? '/estado-solicitud' : '/'}
          className={`flex items-center gap-3 rounded-full hover:opacity-85 transition-opacity cursor-pointer ${CLASES_FOCO}`}
        >
          <img
            src={logoLeerMas}
            alt="Logo LEER+"
            className="h-10 w-auto object-contain"
          />
          <span className="text-2xl font-black text-(--color-brand-primary) tracking-wider">
            LEER<span className="text-(--color-brand-cream)">+</span>
          </span>
        </NavLink>

        {/* NAVEGACIÓN PRINCIPAL */}
        {!estaPendiente && (
          <nav
            aria-label="Navegación principal"
            className="order-3 flex w-full gap-2 overflow-x-auto whitespace-nowrap rounded-full border border-(--color-brand-secondary)/30 bg-slate-950/80 p-1.5 text-sm sm:order-none sm:w-auto"
          >
            <NavLink to="/" end className={clasesNav}>
              Inicio
            </NavLink>

            <NavLink to="/catalogo" className={clasesNav}>
              Catálogo
            </NavLink>

            {estaActivo && ['lector_escritor', 'biblioteca', 'editorial'].includes(perfil?.tipo_usuario) && (
              <NavLink to="/mi-perfil" className={clasesNav}>
                Mi perfil
              </NavLink>
            )}

            {estaActivo && <NavLink to="/foros" className={clasesNav}>Foros</NavLink>}

            {/* Mis listas y Mis escritos están en el menú del nombre de usuario
                (ControlesSesion). */}

            {/* Módulo Bibliotecas: cada rol ve solo sus pantallas (CU08–CU11, CU16). */}
            {estaActivo && perfil?.tipo_usuario === 'biblioteca' && (
              <>
                <NavLink to="/ejemplares" className={clasesNav}>
                  Ejemplares
                </NavLink>
                <NavLink to="/gestion-prestamos" className={clasesNav}>
                  Préstamos
                </NavLink>
              </>
            )}

            {estaActivo && perfil?.tipo_usuario === 'lector_escritor' && (
              <NavLink to="/mis-prestamos" className={clasesNav}>
                Mis préstamos
              </NavLink>
            )}

            {estaActivo && ['biblioteca', 'editorial'].includes(perfil?.tipo_usuario) && (
              <NavLink to="/metricas" className={clasesNav}>
                Métricas
              </NavLink>
            )}

            {estaActivo && perfil?.tipo_usuario === 'administrador' && (
              <NavLink to="/solicitudes-rol" className={clasesNav}>
                Solicitudes
              </NavLink>
            )}
            {estaActivo && perfil?.tipo_usuario === 'administrador' && (
              <NavLink to="/gestion-cuentas" className={clasesNav}>Gestión de cuentas</NavLink>
            )}
          </nav>
        )}

        {/* ÁREA DE SESIÓN */}
        <div><ControlesSesion /></div>
      </header>

      {/* CONTENIDO PRINCIPAL */}
      <main className="flex-1 p-6 max-w-6xl mx-auto w-full">
        {/* Contiene los fallos de render: sin esto, una excepción en cualquier
            vista deja la pantalla en blanco sin explicación. */}
        <LimiteDeError claveReinicio={ubicacion.pathname}>
          <Routes>
            <Route path="/" element={<LandingPage onIngresar={() => navegar('/ingresar')} />} />
            <Route path="/ingresar" element={estaActivo ? <Navigate to="/catalogo" replace /> : <AuthModal />} />
            <Route path="/verificar-correo" element={<VerificarCorreo />} />
            <Route path="/confirmar-cambio-correo" element={<ConfirmarCambioCorreo />} />
            <Route path="/recuperar-contrasena" element={<RecuperarContrasena />} />
            <Route path="/restablecer-contrasena" element={<RestablecerContrasena />} />
            <Route path="/estado-solicitud" element={<EstadoSolicitud />} />
            <Route path="/mi-perfil" element={<RutaProtegida roles={['lector_escritor', 'biblioteca', 'editorial']}><MiPerfil /></RutaProtegida>} />
            <Route path="/perfil/:idUsuario" element={<VerPerfilPublico />} />
            <Route path="/gestion-cuentas" element={<RutaProtegida roles={['administrador']}><SolicitudesGestionCuenta /></RutaProtegida>} />
            <Route path="/foros" element={<RutaProtegida><ForosComunidad /></RutaProtegida>} />
            <Route path="/foros/moderacion" element={<RutaProtegida roles={['administrador']}><ForosComunidad moderacion /></RutaProtegida>} />
            <Route path="/foros/:idForo" element={<RutaProtegida><ForosComunidad /></RutaProtegida>} />
            {import.meta.env.DEV && <Route path="/vista-previa-cu02" element={<VistaPreviaPerfil />} />}
            <Route path="/terminos" element={<DocumentoLegalMvp tipo="terminos" />} />
            <Route path="/privacidad" element={<DocumentoLegalMvp tipo="privacidad" />} />

            <Route path="/catalogo" element={<CatalogoBuscador />} />
            <Route path="/obra/externa/:googleBooksId" element={<FichaObra />} />
            <Route path="/obra/:idObra" element={<FichaObra />} />
            {/* Perfil de autor, público como la ficha. Dos rutas porque hay dos
                tipos de autor: de libros (por nombre) y de la plataforma (por id). */}
            <Route path="/autor/libro/:nombre" element={<PerfilAutor />} />
            <Route path="/autor/:idAutor" element={<PerfilAutor />} />

            {/* CU06a. Sin RutaProtegida a propósito: sin sesión la vista invita
                a ingresar en vez de redirigir. */}
            <Route path="/mis-listas" element={<MisListas />} />

            {/* Escritos propios. Igual que Mis listas: sin RutaProtegida, la
                vista explica por qué no se puede publicar en vez de redirigir. */}
            <Route path="/mis-escritos" element={<MisEscritos />} />
            <Route path="/mis-escritos/nuevo" element={<FormularioEscrito />} />
            <Route path="/mis-escritos/:idObra/editar" element={<FormularioEscrito />} />

            <Route
              path="/gestion-prestamos"
              element={
                <RutaProtegida roles={['biblioteca']}>
                  <GestionPrestamos />
                </RutaProtegida>
              }
            />
            <Route
              path="/ejemplares"
              element={
                <RutaProtegida roles={['biblioteca']}>
                  <GestionEjemplares />
                </RutaProtegida>
              }
            />
            <Route
              path="/mis-prestamos"
              element={
                <RutaProtegida roles={['lector_escritor']}>
                  <MisPrestamos />
                </RutaProtegida>
              }
            />
            <Route
              path="/metricas"
              element={
                <RutaProtegida roles={['biblioteca', 'editorial']}>
                  <DashboardMetricas />
                </RutaProtegida>
              }
            />
            <Route
              path="/solicitudes-rol"
              element={
                <RutaProtegida roles={['administrador']}>
                  <SolicitudesRol />
                </RutaProtegida>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </LimiteDeError>
      </main>
    </div>
  )
}

export default function App() {
  return <AuthProvider><AppContent /></AuthProvider>
}
