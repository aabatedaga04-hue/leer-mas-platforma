import { useState } from 'react'

import MiPerfil from './MiPerfil'

const EJEMPLOS = {
  lector_escritor: {
    tipo_usuario: 'lector_escritor', estado: 'activo',
    nombre: 'Alex', apellido: 'López', email: 'alex@ejemplo.com',
    telefono: '+54 11 1234-5678', pais: 'Argentina', provincia: 'Buenos Aires', localidad: 'La Plata',
    detalle: { apodo: 'alexlee' },
    publico: {
      imagen_url: '', biografia: 'Leo para descubrir otras formas de mirar el mundo y escribo cuentos breves.',
      generos: ['Cuento', 'Artículos y papers científicos', 'Ciencias sociales'],
      intereses: ['Descubrir autores emergentes', 'Escribir reseñas', 'Leer artículos y papers científicos'],
      enlaces_externos: [{ etiqueta: 'Portfolio de escritura', url: 'https://ejemplo.com/alex' }],
      obras_publicadas: [
        { id: 1, titulo: 'Cuaderno de invierno', tipo: 'Cuento', fecha: '12/08/2026', estado: 'Publicada' },
        { id: 2, titulo: 'La ciudad que recuerda', tipo: 'Fragmento', fecha: '03/06/2026', estado: 'Publicada' },
        { id: 3, titulo: 'Notas sobre lectura digital', tipo: 'Ensayo', fecha: '18/03/2026', estado: 'Publicada' },
      ],
      email_contacto: '', telefono_contacto: '', contacto_visible: false,
      perfil_visible: true, ubicacion_visible: false,
    },
  },
  biblioteca: {
    tipo_usuario: 'biblioteca', estado: 'activo',
    nombre: null, apellido: null, email: 'biblioteca@ejemplo.com',
    telefono: '+54 11 1234-5678', pais: 'Argentina', provincia: 'Buenos Aires', localidad: 'La Plata',
    detalle: { nombre: 'Biblioteca del Encuentro', cuit: '30-00000000-0', direccion: 'Calle Ejemplo 123' },
    publico: {
      imagen_url: '', biografia: 'Una biblioteca barrial abierta al encuentro, la lectura y la circulación de historias.',
      generos: [], intereses: [], horarios_atencion: 'Lunes a viernes de 9 a 18 h.',
      enlaces_externos: [{ etiqueta: 'Catálogo en línea', url: 'https://ejemplo.com/catalogo' }],
      email_contacto: 'consultas@bibliotecadelencuentro.org', telefono_contacto: '+54 11 5555-0101', contacto_visible: false,
      perfil_visible: true, ubicacion_visible: false,
    },
  },
  editorial: {
    tipo_usuario: 'editorial', estado: 'activo',
    nombre: null, apellido: null, email: 'editorial@ejemplo.com',
    telefono: '+54 11 1234-5678', pais: 'Argentina', provincia: 'Buenos Aires', localidad: 'La Plata',
    detalle: { nombre_fantasia: 'Tinta Norte', razon_social: 'Editorial de Ejemplo S.A.', cuit: '30-00000000-0', sitio_web: 'https://ejemplo.com' },
    publico: {
      imagen_url: '', biografia: 'Editorial independiente enfocada en nuevas voces de la narrativa latinoamericana.',
      generos: ['Novela', 'Poesía', 'Literatura académica'], intereses: [],
      enlaces_externos: [{ etiqueta: 'Sitio editorial', url: 'https://ejemplo.com' }],
      email_contacto: 'prensa@tintanorte.example', telefono_contacto: '', contacto_visible: false,
      perfil_visible: true, ubicacion_visible: false,
    },
  },
}

const TIPOS = [
  ['lector_escritor', 'Lector / escritor'],
  ['biblioteca', 'Biblioteca'],
  ['editorial', 'Editorial'],
]

export default function VistaPreviaPerfil() {
  const [tipo, setTipo] = useState('lector_escritor')
  const [perfil, setPerfil] = useState(EJEMPLOS.lector_escritor)

  const elegirTipo = (siguienteTipo) => {
    setTipo(siguienteTipo)
    setPerfil(EJEMPLOS[siguienteTipo])
  }

  const guardarLocalmente = (datos) => {
    setPerfil((actual) => ({
      ...actual,
      nombre: tipo === 'lector_escritor' ? datos.nombre : null,
      apellido: tipo === 'lector_escritor' ? datos.apellido : null,
      telefono: datos.telefono,
      pais: datos.pais,
      provincia: datos.provincia,
      localidad: datos.localidad,
      detalle: {
        ...actual.detalle,
        ...(tipo === 'lector_escritor' && { apodo: datos.apodo }),
        ...(tipo === 'biblioteca' && { direccion: datos.direccion }),
        ...(tipo === 'editorial' && { nombre_fantasia: datos.nombreFantasia, sitio_web: datos.sitioWeb }),
      },
    }))
  }

  const guardarPerfilPublico = (datos) => {
    setPerfil((actual) => ({
      ...actual,
      publico: {
        ...actual.publico,
        imagen_url: datos.imagenPerfilUrl,
        biografia: datos.biografia,
        resumen_profesional: datos.resumenProfesional,
        distinciones: datos.distinciones,
        generos: datos.generos,
        intereses: datos.intereses,
        enlaces_externos: datos.enlacesExternos,
        email_contacto: datos.emailContacto,
        telefono_contacto: datos.telefonoContacto,
        horarios_atencion: datos.horariosAtencion,
        perfil_visible: datos.perfilVisible,
        ubicacion_visible: datos.ubicacionVisible,
        contacto_visible: datos.contactoVisible,
      },
    }))
  }

  return (
    <div>
      <aside className="mx-auto mb-4 flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-600/40 bg-amber-950/30 px-4 py-3 text-sm text-amber-100">
        <div><p className="font-semibold">Vista previa local de CU02</p><p className="text-xs text-amber-100/70">Datos ficticios · Sin acceso a Supabase</p></div>
        <div role="group" aria-label="Tipo de perfil de ejemplo" className="flex flex-wrap gap-2">
          {TIPOS.map(([valor, etiqueta]) => (
            <button key={valor} type="button" onClick={() => elegirTipo(valor)} aria-pressed={tipo === valor}
              className={`rounded-full px-4 py-2 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 ${tipo === valor ? 'bg-amber-100 text-slate-950' : 'border border-amber-100/40 text-amber-100 hover:bg-amber-100/10'}`}>
              {etiqueta}
            </button>
          ))}
        </div>
      </aside>
      <MiPerfil key={tipo} perfilDemostracion={perfil} onGuardarVistaPrevia={guardarLocalmente} onGuardarPerfilPublico={guardarPerfilPublico} />
    </div>
  )
}
