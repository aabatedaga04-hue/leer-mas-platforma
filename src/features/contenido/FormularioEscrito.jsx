/**
 * Publicar una obra nueva (/mis-escritos/nuevo) o editar una propia
 * (/mis-escritos/:idObra/editar). Solo cuentas lector_escritor activas.
 *
 * El autor pega el texto en una caja: se guarda en la base, no como archivo.
 * TODO(archivos): la subida de archivos (PDF u otros) queda fuera por ahora.
 *
 * TODO(schema): escrito.texto, escrito.tipo_escrito y las funciones que
 * escriben obra + escrito juntas las agrega database/escritos_publicacion.sql,
 * pendiente de aprobación. Hasta entonces el formulario valida y se puede
 * completar, pero al enviar avisa que la publicación no está habilitada y no
 * guarda el texto.
 */

import { useEffect, useId, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, CheckCircle2, FileQuestion, Loader2, Send } from 'lucide-react'

import AccesoEscritor, { AvisoCentrado } from './AccesoEscritor'
import {
  GENEROS_ESCRITO,
  LARGO_MAXIMO_SINOPSIS,
  LARGO_MAXIMO_TEXTO,
  LARGO_MAXIMO_TITULO,
  TIPOS_ESCRITO,
  contarCaracteres,
  editarEscrito,
  obtenerEscritoParaEditar,
  publicarEscrito,
  validarEscrito,
} from './escritosApi'
import { CLASES_BOTON_PRIMARIO, CLASES_BOTON_SECUNDARIO, CLASES_CAMPO, CLASES_FOCO } from './piezasListas'

const VACIO = { titulo: '', sinopsis: '', genero: '', tipoEscrito: '', texto: '' }
const numero = (valor) => valor.toLocaleString('es-AR')

function EnlaceMisEscritos() {
  return (
    <Link
      to="/mis-escritos"
      className={`inline-flex items-center gap-1.5 rounded-sm text-sm text-slate-400 transition-colors hover:text-(--color-brand-cream) ${CLASES_FOCO}`}
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      Mis escritos
    </Link>
  )
}

export default function FormularioEscrito() {
  const { idObra } = useParams()
  const esEdicion = Boolean(idObra)

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-4">
      <EnlaceMisEscritos />
      <header className="space-y-1.5 border-b border-(--color-brand-secondary)/25 pb-5">
        <h1 className="font-serif text-3xl text-(--color-brand-cream)">
          {esEdicion ? 'Editar escrito' : 'Publicar nueva obra'}
        </h1>
        <p className="text-sm text-slate-400">
          {esEdicion
            ? 'Los cambios se ven en la ficha apenas los guardes.'
            : 'Pegá el texto de tu escrito. Va a aparecer en el catálogo para que otros lectores lo encuentren.'}
        </p>
      </header>
      <AccesoEscritor>
        {(idUsuario) =>
          esEdicion ? (
            <CargarYEditar key={idObra} idObra={Number(idObra)} idUsuario={idUsuario} />
          ) : (
            <Formulario />
          )
        }
      </AccesoEscritor>
    </div>
  )
}

function CargarYEditar({ idObra, idUsuario }) {
  const [estado, setEstado] = useState({ fase: 'cargando' })
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    if (!Number.isInteger(idObra) || idObra <= 0) {
      setEstado({ fase: 'no-encontrado' })
      return
    }
    const controlador = new AbortController()
    setEstado({ fase: 'cargando' })
    obtenerEscritoParaEditar(idObra, idUsuario, { signal: controlador.signal })
      .then((escrito) => {
        if (controlador.signal.aborted) return
        setEstado(escrito ? { fase: 'listo', escrito } : { fase: 'no-encontrado' })
      })
      .catch((error) => {
        if (error.name === 'AbortError') return
        setEstado({ fase: 'error', error })
      })
    return () => controlador.abort()
  }, [idObra, idUsuario, intento])

  if (estado.fase === 'cargando') {
    return (
      <p role="status" className="flex items-center gap-2 py-10 text-sm text-slate-400">
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        Cargando tu escrito…
      </p>
    )
  }
  if (estado.fase === 'no-encontrado') {
    return (
      <AvisoCentrado icono={FileQuestion} titulo="No encontramos ese escrito">
        <p>No existe o no es tuyo. Solo podés editar los escritos que publicaste.</p>
      </AvisoCentrado>
    )
  }
  if (estado.fase === 'error') {
    return (
      <div role="alert" className="space-y-3 rounded-lg border border-red-900/60 bg-red-950/30 p-6 text-sm text-red-200">
        <p>{estado.error.message}</p>
        <button type="button" onClick={() => setIntento((n) => n + 1)} className={CLASES_BOTON_SECUNDARIO}>
          Reintentar
        </button>
      </div>
    )
  }

  const { escrito } = estado
  return (
    <Formulario
      idObra={idObra}
      inicial={{
        titulo: escrito.titulo ?? '',
        sinopsis: escrito.sinopsis ?? '',
        genero: escrito.genero ?? '',
        tipoEscrito: escrito.tipoEscrito ?? '',
        texto: escrito.texto ?? '',
      }}
    />
  )
}

/** Contador "1.234 / 50.000" que se pone en rojo al pasarse. */
function Contador({ id, actual, maximo }) {
  const excedido = actual > maximo
  return (
    <p id={id} className={`text-xs tabular-nums ${excedido ? 'font-medium text-red-400' : 'text-slate-500'}`}>
      {numero(actual)} / {numero(maximo)} caracteres
      {excedido && ` · te pasaste por ${numero(actual - maximo)}`}
    </p>
  )
}

function MensajeError({ id, mensaje }) {
  if (!mensaje) return null
  return (
    <p id={id} className="flex items-center gap-1.5 text-xs text-red-400">
      <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
      {mensaje}
    </p>
  )
}

function Formulario({ idObra = null, inicial = VACIO }) {
  const esEdicion = idObra !== null
  const ids = {
    titulo: useId(),
    sinopsis: useId(),
    genero: useId(),
    tipoEscrito: useId(),
    texto: useId(),
  }

  const [datos, setDatos] = useState(inicial)
  // Los errores de un campo se muestran recién cuando se sale de él: no se
  // reta a nadie por un campo que todavía no llenó.
  const [tocados, setTocados] = useState({})
  const [enviando, setEnviando] = useState(false)
  const [errorEnvio, setErrorEnvio] = useState(null)
  const [publicado, setPublicado] = useState(null) // { idObra, titulo }
  // Evita el doble envío incluso si llegan dos eventos antes de re-renderizar.
  const enviandoRef = useRef(false)
  const refConfirmacion = useRef(null)

  const errores = validarEscrito(datos)
  const esValido = Object.keys(errores).length === 0
  const largoTexto = contarCaracteres(datos.texto)
  const largoSinopsis = contarCaracteres(datos.sinopsis.trim())
  const largoTitulo = contarCaracteres(datos.titulo.trim())

  useEffect(() => {
    if (publicado) refConfirmacion.current?.focus()
  }, [publicado])

  const cambiar = (campo) => (evento) => {
    setDatos((previos) => ({ ...previos, [campo]: evento.target.value }))
    setErrorEnvio(null)
  }
  const tocar = (campo) => () => setTocados((previos) => ({ ...previos, [campo]: true }))
  const errorVisible = (campo) => (tocados[campo] ? errores[campo] : null)
  const describir = (...partes) => partes.filter(Boolean).join(' ') || undefined

  const enviar = async (evento) => {
    evento.preventDefault()
    if (enviandoRef.current) return
    if (!esValido) {
      setTocados({ titulo: true, sinopsis: true, genero: true, tipoEscrito: true, texto: true })
      return
    }
    enviandoRef.current = true
    setEnviando(true)
    setErrorEnvio(null)
    try {
      if (esEdicion) {
        await editarEscrito(idObra, datos)
        setPublicado({ idObra, titulo: datos.titulo.trim() })
      } else {
        const idNuevo = await publicarEscrito(datos)
        setPublicado({ idObra: idNuevo, titulo: datos.titulo.trim() })
      }
    } catch (error) {
      setErrorEnvio(error.message)
    } finally {
      enviandoRef.current = false
      setEnviando(false)
    }
  }

  const otraVez = () => {
    setDatos(VACIO)
    setTocados({})
    setPublicado(null)
  }

  if (publicado) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="space-y-4 rounded-lg border border-(--color-brand-mint)/40 bg-(--color-brand-mint)/5 p-6"
      >
        <h2
          ref={refConfirmacion}
          tabIndex={-1}
          className={`flex items-center gap-2 font-serif text-xl text-(--color-brand-mint) ${CLASES_FOCO}`}
        >
          <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
          {esEdicion ? 'Cambios guardados' : 'Tu obra ya está publicada'}
        </h2>
        <p className="text-sm text-slate-300">
          «{publicado.titulo}» {esEdicion ? 'quedó actualizada.' : 'ya aparece en el catálogo.'}
        </p>
        <div className="flex flex-wrap gap-3">
          <Link to={`/obra/${publicado.idObra}`} className={CLASES_BOTON_PRIMARIO}>
            Ver la ficha
          </Link>
          {!esEdicion && (
            <button type="button" onClick={otraVez} className={CLASES_BOTON_SECUNDARIO}>
              Publicar otra obra
            </button>
          )}
          <Link to="/mis-escritos" className={CLASES_BOTON_SECUNDARIO}>
            Ir a mis escritos
          </Link>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="space-y-6" aria-busy={enviando}>
      {/* El formulario queda inerte mientras se publica: no se puede editar ni reenviar. */}
      <fieldset disabled={enviando} className="space-y-6">
        <legend className="sr-only">{esEdicion ? 'Datos del escrito' : 'Datos de la nueva obra'}</legend>

        <div className="space-y-1.5">
          <label htmlFor={ids.titulo} className="block text-sm font-medium text-slate-300">
            Título <span className="text-red-400" aria-hidden="true">*</span>
            <span className="sr-only"> (obligatorio)</span>
          </label>
          <input
            id={ids.titulo}
            type="text"
            value={datos.titulo}
            onChange={cambiar('titulo')}
            onBlur={tocar('titulo')}
            aria-required="true"
            aria-invalid={Boolean(errorVisible('titulo'))}
            aria-describedby={describir(`${ids.titulo}-contador`, errorVisible('titulo') && `${ids.titulo}-error`)}
            className={CLASES_CAMPO}
          />
          <div className="flex flex-wrap items-start justify-between gap-2">
            <MensajeError id={`${ids.titulo}-error`} mensaje={errorVisible('titulo')} />
            <span className="ml-auto">
              <Contador id={`${ids.titulo}-contador`} actual={largoTitulo} maximo={LARGO_MAXIMO_TITULO} />
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={ids.sinopsis} className="block text-sm font-medium text-slate-300">
            Sinopsis <span className="font-normal text-slate-500">(opcional)</span>
          </label>
          <textarea
            id={ids.sinopsis}
            rows={3}
            value={datos.sinopsis}
            onChange={cambiar('sinopsis')}
            onBlur={tocar('sinopsis')}
            aria-invalid={Boolean(errorVisible('sinopsis'))}
            aria-describedby={describir(`${ids.sinopsis}-contador`, errorVisible('sinopsis') && `${ids.sinopsis}-error`)}
            className={`${CLASES_CAMPO} resize-y`}
          />
          <div className="flex flex-wrap items-start justify-between gap-2">
            <MensajeError id={`${ids.sinopsis}-error`} mensaje={errorVisible('sinopsis')} />
            <span className="ml-auto">
              <Contador id={`${ids.sinopsis}-contador`} actual={largoSinopsis} maximo={LARGO_MAXIMO_SINOPSIS} />
            </span>
          </div>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor={ids.genero} className="block text-sm font-medium text-slate-300">
              Género <span className="text-red-400" aria-hidden="true">*</span>
              <span className="sr-only"> (obligatorio)</span>
            </label>
            <select
              id={ids.genero}
              value={datos.genero}
              onChange={cambiar('genero')}
              onBlur={tocar('genero')}
              aria-required="true"
              aria-invalid={Boolean(errorVisible('genero'))}
              aria-describedby={errorVisible('genero') ? `${ids.genero}-error` : undefined}
              className={CLASES_CAMPO}
            >
              <option value="">Elegí un género</option>
              {GENEROS_ESCRITO.map((genero) => (
                <option key={genero} value={genero}>
                  {genero}
                </option>
              ))}
            </select>
            <MensajeError id={`${ids.genero}-error`} mensaje={errorVisible('genero')} />
          </div>

          <div className="space-y-1.5">
            {/* TODO(schema): escrito.tipo_escrito todavía no existe en la base
                (database/escritos_publicacion.sql, pendiente de aprobación).
                El campo ya se completa y se envía; hasta aplicar el SQL no se
                guarda. */}
            <label htmlFor={ids.tipoEscrito} className="block text-sm font-medium text-slate-300">
              Tipo de escrito <span className="text-red-400" aria-hidden="true">*</span>
              <span className="sr-only"> (obligatorio)</span>
            </label>
            <select
              id={ids.tipoEscrito}
              value={datos.tipoEscrito}
              onChange={cambiar('tipoEscrito')}
              onBlur={tocar('tipoEscrito')}
              aria-required="true"
              aria-invalid={Boolean(errorVisible('tipoEscrito'))}
              aria-describedby={describir(
                `${ids.tipoEscrito}-ayuda`,
                errorVisible('tipoEscrito') && `${ids.tipoEscrito}-error`,
              )}
              className={CLASES_CAMPO}
            >
              <option value="">Elegí un tipo</option>
              {TIPOS_ESCRITO.map((tipo) => (
                <option key={tipo.valor} value={tipo.valor}>
                  {tipo.descripcion ? `${tipo.etiqueta} (${tipo.descripcion.toLowerCase()})` : tipo.etiqueta}
                </option>
              ))}
            </select>
            <p id={`${ids.tipoEscrito}-ayuda`} className="text-xs text-slate-500">
              Independiente del género: un cuento puede ser de terror o de humor.
            </p>
            <MensajeError id={`${ids.tipoEscrito}-error`} mensaje={errorVisible('tipoEscrito')} />
          </div>
        </div>

        <div className="space-y-1.5">
          {/* TODO(schema): escrito.texto todavía no existe en la base
              (database/escritos_publicacion.sql, pendiente de aprobación).
              Hasta aplicar el SQL el texto no se guarda. */}
          <label htmlFor={ids.texto} className="block text-sm font-medium text-slate-300">
            Texto <span className="text-red-400" aria-hidden="true">*</span>
            <span className="sr-only"> (obligatorio)</span>
          </label>
          <textarea
            id={ids.texto}
            rows={16}
            value={datos.texto}
            onChange={cambiar('texto')}
            onBlur={tocar('texto')}
            aria-required="true"
            aria-invalid={Boolean(errorVisible('texto') || largoTexto > LARGO_MAXIMO_TEXTO)}
            aria-describedby={describir(
              `${ids.texto}-ayuda`,
              `${ids.texto}-contador`,
              errorVisible('texto') && `${ids.texto}-error`,
            )}
            className={`${CLASES_CAMPO} min-h-64 resize-y font-serif leading-relaxed`}
          />
          <p id={`${ids.texto}-ayuda`} className="text-xs text-slate-500">
            Se respetan los saltos de línea y la sangría, útil para poesía.
          </p>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <MensajeError id={`${ids.texto}-error`} mensaje={errorVisible('texto')} />
            <span className="ml-auto">
              <Contador id={`${ids.texto}-contador`} actual={largoTexto} maximo={LARGO_MAXIMO_TEXTO} />
            </span>
          </div>
          {/* Aviso para lectores de pantalla solo al cruzar los umbrales, no
              en cada tecla. */}
          <p aria-live="polite" className="sr-only">
            {largoTexto > LARGO_MAXIMO_TEXTO
              ? `Superaste el límite de ${numero(LARGO_MAXIMO_TEXTO)} caracteres.`
              : largoTexto > LARGO_MAXIMO_TEXTO * 0.9
                ? 'Estás cerca del límite de caracteres.'
                : ''}
          </p>
        </div>

        {/* TODO(archivos): subir el escrito como PDF u otro formato queda fuera
            por ahora. */}
      </fieldset>

      <div role="alert" className="empty:hidden">
        {errorEnvio && (
          <p className="flex items-start gap-2 rounded-lg border border-red-900/60 bg-red-950/30 p-4 text-sm text-red-200">
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {errorEnvio}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={!esValido || enviando} className={CLASES_BOTON_PRIMARIO}>
          {enviando ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <Send aria-hidden="true" className="size-4" />
          )}
          {enviando ? (esEdicion ? 'Guardando…' : 'Publicando…') : esEdicion ? 'Guardar cambios' : 'Publicar'}
        </button>
        {!esValido && !enviando && (
          <p className="text-xs text-slate-500">Completá título, género, tipo de escrito y texto para publicar.</p>
        )}
      </div>
    </form>
  )
}
