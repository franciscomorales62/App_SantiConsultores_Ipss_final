import { apiFetch } from '../sesionApi'
import { useEffect, useState, type FormEvent } from 'react'
import './Usuarios.css'

type Empresa = { id: number; razon_social: string; activa: boolean }
type Contexto = { empresas: Empresa[]; empresa_fija: number | null }
type Carpeta = { id: number; nombre: string }
type Departamento = { id: number; nombre: string; carpetas: Carpeta[] }
type Edicion = { departamento: Departamento; carpeta?: Carpeta }

async function consultar<T>(ruta: string, token: string, opciones: RequestInit = {}): Promise<T> {
  const respuesta = await apiFetch(ruta, {
    ...opciones,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(opciones.body && !(opciones.body instanceof FormData)
        ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  if (respuesta.status === 401) throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
  if (respuesta.status === 403) throw new Error('Tu cuenta no tiene acceso a esta sección.')
  if (respuesta.status === 404) throw new Error('La empresa, departamento o carpeta no está disponible.')
  if (respuesta.status === 204) return undefined as T
  if (respuesta.status === 409) {
    const datos = await respuesta.json().catch(() => null)
    throw new Error(datos?.detail ?? 'La carpeta ya no se puede eliminar.')
  }
  if (respuesta.status === 400) {
    const datos = await respuesta.json().catch(() => null)
    for (const campo of ['nombre', 'tipo', 'fecha_documento', 'archivo', 'archivos',
      'hasta', 'detail', 'non_field_errors']) {
      const valor = datos?.[campo]

      if (typeof valor === 'string' && valor.trim()) {
        throw new Error(valor)
      }

      if (Array.isArray(valor)) {
        const mensajes = valor.filter(
          (mensaje): mensaje is string => typeof mensaje === 'string'
        )
        if (mensajes.length) {
          throw new Error(mensajes.join(' '))
        }
      }
    }
  }
  if (!respuesta.ok) throw new Error('No se pudo completar la operación (HTTP ' + respuesta.status + ').')
  return respuesta.json()
}

function mensajesValidacion(datos: unknown): string {
  if (typeof datos === 'string') return datos

  if (Array.isArray(datos)) {
    return datos.map(mensajesValidacion).filter(Boolean).join(' ')
  }

  if (datos && typeof datos === 'object') {
    return Object.values(datos)
      .map(mensajesValidacion)
      .filter(Boolean)
      .join(' ')
  }

  return ''
}

function describirError(err: unknown) {
  if (err instanceof TypeError) return 'No se pudo conectar con SantiApp.'
  return err instanceof Error ? err.message : 'No se pudo completar la operación.'
}

export default function Documentos({ token }: { token: string }) {
  const [contexto, setContexto] = useState<Contexto | null>(null)
  const [empresaId, setEmpresaId] = useState<number | null>(null)
  const [departamentos, setDepartamentos] = useState<Departamento[]>([])
  const [revision, setRevision] = useState(0)
  const [cargandoEmpresas, setCargandoEmpresas] = useState(true)
  const [cargandoDepartamentos, setCargandoDepartamentos] = useState(false)
  const [errorEmpresas, setErrorEmpresas] = useState('')
  const [errorDepartamentos, setErrorDepartamentos] = useState('')
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const [carpetaAbierta, setCarpetaAbierta] = useState<number | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [operacionDocumental, setOperacionDocumental] = useState(false)
  const [errorCambio, setErrorCambio] = useState('')
  const [mensaje, setMensaje] = useState('')

  useEffect(() => {
    const controlador = new AbortController()
    setCargandoEmpresas(true)
    setErrorEmpresas('')
    void consultar<Contexto>('/api/usuarios/contexto/', token, { signal: controlador.signal })
      .then((datos) => {
        if (controlador.signal.aborted) return
        setContexto(datos)
        const primera = datos.empresa_fija ?? datos.empresas.find((empresa) => empresa.activa)?.id
          ?? datos.empresas[0]?.id ?? null
        setEmpresaId((anterior) => datos.empresas.some((empresa) => empresa.id === anterior)
          ? anterior : primera)
      })
      .catch((err: unknown) => {
        if (controlador.signal.aborted) return
        setContexto(null)
        setEmpresaId(null)
        setErrorEmpresas(describirError(err))
      })
      .finally(() => { if (!controlador.signal.aborted) setCargandoEmpresas(false) })
    return () => controlador.abort()
  }, [token, revision])

  useEffect(() => {
    if (empresaId === null) return
    const controlador = new AbortController()
    setCargandoDepartamentos(true)
    setDepartamentos([])
    setErrorDepartamentos('')
    void consultar<Departamento[]>('/api/empresas/' + empresaId + '/departamentos/', token,
      { signal: controlador.signal })
      .then((datos) => {
        if (!controlador.signal.aborted) setDepartamentos(datos)
      })
      .catch((err: unknown) => {
        if (!controlador.signal.aborted) setErrorDepartamentos(describirError(err))
      })
      .finally(() => { if (!controlador.signal.aborted) setCargandoDepartamentos(false) })
    return () => controlador.abort()
  }, [empresaId, token, revision])

  function abrirEdicion(departamento: Departamento, carpeta?: Carpeta) {
    if (operacionDocumental || guardando) return
    setMensaje('')
    setErrorCambio('')
    setEdicion({ departamento, carpeta })
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (empresaId === null || !edicion || guardando || operacionDocumental) return
    const nombre = String(new FormData(evento.currentTarget).get('nombre') ?? '').trim()
    if (!nombre) {
      setErrorCambio('Ingresa un nombre para la carpeta.')
      return
    }

    const { departamento, carpeta } = edicion
    const ruta = '/api/empresas/' + empresaId + '/departamentos/' + departamento.id + '/carpetas/'
    setGuardando(true)
    setErrorCambio('')
    try {
      await consultar<Carpeta>(carpeta ? ruta + carpeta.id + '/' : ruta, token, {
        method: carpeta ? 'PATCH' : 'POST',
        body: JSON.stringify({ nombre }),
      })
      setEdicion(null)
      setMensaje(carpeta ? 'Carpeta renombrada.' : 'Carpeta creada.')
      setRevision((actual) => actual + 1)
    } catch (err: unknown) {
      setErrorCambio(describirError(err))
    } finally {
      setGuardando(false)
    }
  }

  const empresa = contexto?.empresas.find((opcion) => opcion.id === empresaId)
  const cargando = cargandoEmpresas || cargandoDepartamentos

  return (
    <section className="usuarios-modulo" aria-busy={cargando || guardando || operacionDocumental}>
      <div className="usuarios-encabezado">
        <h2>Estructura documental</h2>
        <button type="button" className="usuarios-boton" disabled={cargando || guardando || operacionDocumental}
          onClick={() => {
            setEdicion(null)
            setMensaje('')
            setRevision((actual) => actual + 1)
          }}>Actualizar</button>
      </div>

      {cargando && <p role="status">Cargando estructura documental…</p>}
      {mensaje && <p role="status" className="usuarios-confirmacion">{mensaje}</p>}
      {errorEmpresas && <p role="alert" className="usuarios-error">{errorEmpresas}</p>}
      {errorDepartamentos && !cargandoEmpresas && <p role="alert" className="usuarios-error">{errorDepartamentos}</p>}
      {contexto && !contexto.empresas.length && <p>Aún no hay empresas registradas.</p>}
      {!!contexto?.empresas.length && (
        contexto.empresa_fija !== null ? <p>Empresa: {empresa?.razon_social}</p> : (
          <div className="usuarios-formulario usuarios-formulario-gestion">
            <form>
              <label>
                Empresa cliente
                <select value={empresaId ?? ''} disabled={guardando || operacionDocumental}
                  onChange={(evento) => {
                    setEdicion(null)
                    setMensaje('')
                    setErrorDepartamentos('')
                    setDepartamentos([])
                    setCarpetaAbierta(null)
                    setEmpresaId(Number(evento.target.value))
                  }}>
                  {contexto.empresas.map((opcion) => (
                    <option key={opcion.id} value={opcion.id}>
                      {opcion.razon_social}{opcion.activa ? '' : ' (inactiva)'}
                    </option>
                  ))}
                </select>
              </label>
            </form>
          </div>
        )
      )}

      {edicion && (
        <form className="usuarios-formulario usuarios-formulario-gestion" onSubmit={guardar}>
          <h3>{edicion.carpeta ? 'Renombrar carpeta' : 'Nueva carpeta'} · {edicion.departamento.nombre}</h3>
          <fieldset disabled={guardando}>
            <label>Nombre de la carpeta
              <input name="nombre" maxLength={120} required defaultValue={edicion.carpeta?.nombre ?? ''} />
            </label>
          </fieldset>
          {errorCambio && <p role="alert" className="usuarios-error">{errorCambio}</p>}
          <div className="usuarios-acciones-fila">
            <button className="usuarios-boton" type="submit" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar carpeta'}
            </button>
            <button className="usuarios-boton" type="button" disabled={guardando}
              onClick={() => setEdicion(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {!cargando && !errorDepartamentos && departamentos.map((departamento) => (
        <section key={departamento.id} className="usuarios-formulario-gestion"
          aria-labelledby={'departamento-' + departamento.id}>
          <div className="usuarios-encabezado">
            <h3 id={'departamento-' + departamento.id}>{departamento.nombre}</h3>
            <button className="usuarios-boton" type="button" disabled={Boolean(edicion) || guardando || operacionDocumental}
              aria-label={'Nueva carpeta en ' + departamento.nombre}
              onClick={() => abrirEdicion(departamento)}>Nueva carpeta</button>
          </div>
          {departamento.carpetas.length ? (
            <ul>
              {departamento.carpetas.map((carpeta) => (
                <li key={carpeta.id}>
                  {carpeta.nombre}{' '}
                  <button className="usuarios-boton" type="button"
                    disabled={guardando || operacionDocumental}
                    aria-expanded={carpetaAbierta === carpeta.id}
                    aria-controls={carpetaAbierta === carpeta.id ? 'contenido-carpeta-' + carpeta.id : undefined}
                    onClick={() => setCarpetaAbierta((actual) => actual === carpeta.id ? null : carpeta.id)}>
                    {carpetaAbierta === carpeta.id ? 'Cerrar carpeta' : 'Abrir carpeta'}
                  </button>{' '}
                  <button className="usuarios-boton" type="button" disabled={Boolean(edicion) || guardando || operacionDocumental}
                    aria-label={'Renombrar carpeta ' + carpeta.nombre}
                    onClick={() => abrirEdicion(departamento, carpeta)}>Renombrar</button>
                  {carpetaAbierta === carpeta.id && empresaId !== null && (
                    <ContenidoCarpeta key={carpeta.id} carpeta={carpeta} token={token}
                      ruta={'/api/empresas/' + empresaId + '/departamentos/' + departamento.id
                        + '/carpetas/' + carpeta.id + '/'}
                      edicionAbierta={Boolean(edicion) || guardando}
                      alCambiarOperacion={setOperacionDocumental}
                      alEliminar={() => {
                        setCarpetaAbierta(null)
                        setMensaje('Carpeta eliminada.')
                        setRevision((actual) => actual + 1)
                      }} />
                  )}
                </li>
              ))}
            </ul>
          ) : <p>Aún no hay carpetas en este departamento.</p>}
        </section>
      ))}
    </section>
  )
}


type Documento = {
  id: number
  nombre: string
  tipo: string
  fecha_documento: string
}

function ContenidoCarpeta({ carpeta, ruta, token, edicionAbierta, alEliminar, alCambiarOperacion }: {
  carpeta: Carpeta
  ruta: string
  token: string
  edicionAbierta: boolean
  alEliminar: () => void
  alCambiarOperacion: (activa: boolean) => void
}) {
  const [resultados, setResultados] = useState<Documento[]>([])
  const [consulta, setConsulta] = useState('')
  const [revision, setRevision] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [eliminando, setEliminando] = useState(false)
  const [errorEliminar, setErrorEliminar] = useState('')
  const [formularioCarga, setFormularioCarga] = useState(false)
  const [cargandoArchivo, setCargandoArchivo] = useState(false)
  const [errorCarga, setErrorCarga] = useState('')
  const [mensajeCarga, setMensajeCarga] = useState('')
  const [descargandoId, setDescargandoId] = useState<number | null>(null)
  const [errorDescarga, setErrorDescarga] = useState('')
  const [mensajeDescarga, setMensajeDescarga] = useState('')
  const [formularioMasivo, setFormularioMasivo] = useState(false)
  const [archivosMasivos, setArchivosMasivos] = useState<File[]>([])
  const [resultadoMasivo, setResultadoMasivo] = useState<{
    total_recibidos: number
    total_guardados: number
    total_rechazados: number
    resultados: {
      indice: number
      archivo: string
      estado: string
      errores?: Record<string, unknown>
    }[]
  } | null>(null)

  useEffect(() => {
    const control = new AbortController()
    setCargando(true)
    setError('')
    const destino = ruta + 'documentos/' + (consulta ? '?' + consulta : '')
    void consultar<Documento[]>(destino, token, { signal: control.signal })
      .then((datos) => {
        if (!control.signal.aborted) setResultados(datos)
      })
      .catch((err: unknown) => {
        if (!control.signal.aborted) {
          setResultados([])
          setError(describirError(err))
        }
      })
      .finally(() => { if (!control.signal.aborted) setCargando(false) })
    return () => control.abort()
  }, [ruta, token, consulta, revision])

  function buscar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const formulario = new FormData(evento.currentTarget)
    const parametros = new URLSearchParams()
    for (const campo of ['nombre', 'tipo', 'desde', 'hasta']) {
      const valor = String(formulario.get(campo) ?? '').trim()
      if (valor) parametros.set(campo, valor)
    }
    setCargando(true)
    setConsulta(parametros.toString())
    setRevision((actual) => actual + 1)
  }

  async function cargarDocumento(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()

    if (cargandoArchivo || eliminando || edicionAbierta || descargandoId !== null) return

    const formulario = evento.currentTarget
    const datos = new FormData(formulario)

    const nombre = String(datos.get('nombre') ?? '').trim()
    const tipo = String(datos.get('tipo') ?? '').trim()
    const fecha = String(datos.get('fecha_documento') ?? '')
    const archivo = datos.get('archivo')

    setErrorCarga('')
    setMensajeCarga('')

    if (!nombre || !tipo || !fecha) {
      setErrorCarga('Completa todos los campos obligatorios.')
      return
    }

    if (!(archivo instanceof File) || archivo.size === 0) {
      setErrorCarga('Selecciona un archivo que no esté vacío.')
      return
    }

    const extension = archivo.name.split('.').pop()?.toLowerCase()

    if (!archivo.name.includes('.') || !extension || !['pdf', 'docx', 'xlsx', 'jpg', 'jpeg', 'png'].includes(extension)) {
      setErrorCarga('El formato del archivo no está permitido.')
      return
    }

    if (archivo.size > 20 * 1024 * 1024) {
      setErrorCarga('El archivo supera el límite de 20 MiB.')
      return
    }

    datos.set('nombre', nombre)
    datos.set('tipo', tipo)

    alCambiarOperacion(true)
    setCargandoArchivo(true)

    try {
      await consultar<Documento>(ruta + 'documentos/', token, {
        method: 'POST',
        body: datos,
      })

      formulario.reset()
      setFormularioCarga(false)
      setMensajeCarga('Documento cargado correctamente.')
      setRevision((actual) => actual + 1)

    } catch (err: unknown) {
      setErrorCarga(err instanceof TypeError
        ? 'No se pudo confirmar la carga. Revisa el listado antes de reintentar.'
        : describirError(err))

      setRevision((actual) => actual + 1)
    } finally {
      setCargandoArchivo(false)
      alCambiarOperacion(false)
    }
  }

  async function cargarMasivamente(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()

    if (cargandoArchivo || eliminando || edicionAbierta || descargandoId !== null) return

    const formulario = evento.currentTarget
    const datos = new FormData(formulario)

    const tipo = String(datos.get('tipo') ?? '').trim()
    const fecha = String(datos.get('fecha_documento') ?? '')

    setErrorCarga('')
    setMensajeCarga('')
    setResultadoMasivo(null)

    if (!tipo || !fecha) {
      setErrorCarga('Completa el tipo y la fecha del documento.')
      return
    }

    if (archivosMasivos.length === 0) {
      setErrorCarga('Selecciona al menos un archivo.')
      return
    }

    if (archivosMasivos.length > 20) {
      setErrorCarga('El máximo permitido es de 20 archivos por lote.')
      return
    }

    const totalBytes = archivosMasivos.reduce(
      (total, archivo) => total + archivo.size, 0
    )

    if (totalBytes > 100 * 1024 * 1024) {
      setErrorCarga('El lote supera el límite de 100 MiB.')
      return
    }

    datos.set('tipo', tipo)
    datos.delete('archivos')

    for (const archivo of archivosMasivos) {
      datos.append('archivos', archivo)
    }

    alCambiarOperacion(true)
    setCargandoArchivo(true)

    try {
      const respuesta = await apiFetch(ruta + 'documentos/carga-masiva/', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
        },
        body: datos,
      })

      const contenido = await respuesta.json().catch(() => null)

      if (
        [200, 201, 400].includes(respuesta.status) &&
        contenido &&
        typeof contenido.total_guardados === 'number' &&
        typeof contenido.total_rechazados === 'number' &&
        Array.isArray(contenido.resultados)
      ) {
        setResultadoMasivo(contenido)

        if (contenido.total_guardados > 0) {
          setRevision((actual) => actual + 1)
        }

        if (contenido.total_rechazados === 0) {
          setMensajeCarga('Todos los documentos fueron cargados correctamente.')
        } else if (contenido.total_guardados === 0) {
          setErrorCarga('Ningún documento fue aceptado. Revisa los resultados.')
        } else {
          setMensajeCarga('Carga parcial. Revisa los documentos rechazados.')
        }

        formulario.reset()
        setArchivosMasivos([])

      } else if (respuesta.status === 401) {
        setErrorCarga('Tu sesión ha expirado. Inicia sesión nuevamente.')
      } else if (respuesta.status === 403) {
        setErrorCarga('No tienes permisos para cargar documentos.')
      } else if (respuesta.status === 404) {
        setErrorCarga('La carpeta no está disponible.')
      } else if (respuesta.status === 400) {
        setErrorCarga(
          mensajesValidacion(contenido) || 'Datos de carga no válidos.'
        )
      } else {
        setErrorCarga(
          'No se pudo confirmar la carga. Revisa el listado antes de reintentar.'
        )
        setRevision((actual) => actual + 1)
      }

    } catch {
      setErrorCarga(
        'No se pudo confirmar la carga. Revisa el listado antes de reintentar.'
      )
      setRevision((actual) => actual + 1)

    } finally {
      setCargandoArchivo(false)
      alCambiarOperacion(false)
    }
  }

  async function descargarDocumento(documento: Documento) {
    if (descargandoId !== null || eliminando || cargandoArchivo) return

    alCambiarOperacion(true)
    setDescargandoId(documento.id)
    setErrorDescarga('')
    setMensajeDescarga('')

    let urlTemporal: string | null = null
    let enlace: HTMLAnchorElement | null = null

    try {
      const respuesta = await apiFetch(
        ruta + 'documentos/' + documento.id + '/descargar/',
        {
          method: 'GET',
          headers: {
            Authorization: 'Bearer ' + token,
          },
          cache: 'no-store',
        }
      )

      if (respuesta.status === 401) {
        throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
      }

      if (respuesta.status === 403) {
        throw new Error('No tienes permisos para descargar este documento.')
      }

      if (respuesta.status === 404) {
        throw new Error('El documento o su archivo no está disponible.')
      }

      if (!respuesta.ok) {
        throw new Error('No se pudo recuperar el documento.')
      }

      const disposicion = respuesta.headers.get('Content-Disposition') ?? ''

      if (!/^attachment(?:;|$)/i.test(disposicion.trim())) {
        throw new Error('El servidor no devolvió un archivo descargable.')
      }

      let nombreArchivo = documento.nombre || 'documento'

      const nombreUtf8 = disposicion.match(
        /filename\*=UTF-8''([^;]+)/i
      )

      const nombreNormal = disposicion.match(
        /filename="([^"]+)"|filename=([^;]+)/i
      )

      if (nombreUtf8?.[1]) {
        try {
          nombreArchivo = decodeURIComponent(nombreUtf8[1].trim())
        } catch {
          nombreArchivo = documento.nombre || 'documento'
        }
      } else if (nombreNormal) {
        nombreArchivo = (
          nombreNormal[1] || nombreNormal[2] || nombreArchivo
        ).trim()
      }

      nombreArchivo = nombreArchivo
        .replace(/[\\/:*?"<>|]/g, '_')
        .split('')
        .map((caracter) => {
          const codigo = caracter.charCodeAt(0)
          return codigo < 32 || codigo === 127 ? '_' : caracter
        })
        .join('')
        .trim() || 'documento'

      const archivo = await respuesta.blob()

      if (archivo.size === 0) {
        throw new Error('El archivo recuperado está vacío.')
      }

      urlTemporal = URL.createObjectURL(archivo)

      enlace = document.createElement('a')
      enlace.href = urlTemporal
      enlace.download = nombreArchivo

      document.body.appendChild(enlace)
      enlace.click()

      setMensajeDescarga(
        'Descarga iniciada: ' + nombreArchivo
      )

    } catch (err: unknown) {
      setErrorDescarga(describirError(err))
    } finally {
      enlace?.remove()

      if (urlTemporal !== null) {
        const url = urlTemporal
        window.setTimeout(() => URL.revokeObjectURL(url), 60000)
      }

      setDescargandoId(null)
      alCambiarOperacion(false)
    }
  }

  async function eliminar() {
    if (eliminando || cargandoArchivo || !confirmando || edicionAbierta || descargandoId !== null) return
    alCambiarOperacion(true)
    setEliminando(true)
    setErrorEliminar('')
    try {
      await consultar<void>(ruta, token, { method: 'DELETE' })
      alEliminar()
    } catch (err: unknown) {
      setErrorEliminar(err instanceof TypeError
        ? 'No se pudo confirmar la eliminación. Actualiza el listado antes de reintentar.'
        : describirError(err))
      setConfirmando(false)
    } finally {
      setEliminando(false)
      alCambiarOperacion(false)
    }
  }

  return (
    <section id={'contenido-carpeta-' + carpeta.id}
      className="usuarios-formulario usuarios-formulario-gestion"
      aria-labelledby={'titulo-carpeta-' + carpeta.id} aria-busy={cargando || eliminando || cargandoArchivo || descargandoId !== null}>
      <h4 id={'titulo-carpeta-' + carpeta.id}>Documentos de {carpeta.nombre}</h4>
      <div className="usuarios-acciones-fila">
        <button
          type="button"
          className="usuarios-boton"
          disabled={eliminando || cargandoArchivo || edicionAbierta || confirmando || descargandoId !== null}
          aria-expanded={formularioCarga}
          onClick={() => {
            setErrorCarga('')
            setMensajeCarga('')
            setFormularioMasivo(false)
            setArchivosMasivos([])
            setResultadoMasivo(null)
            setFormularioCarga((actual) => !actual)
          }}>
          {formularioCarga ? 'Cerrar formulario' : 'Cargar documento'}
        </button>

        <button
          type="button"
          className="usuarios-boton"
          disabled={eliminando || cargandoArchivo || edicionAbierta || confirmando || descargandoId !== null}
          aria-expanded={formularioMasivo}
          onClick={() => {
            setFormularioCarga(false)
            setErrorCarga('')
            setMensajeCarga('')
            setResultadoMasivo(null)
            setArchivosMasivos([])
            setFormularioMasivo((actual) => !actual)
          }}>
          {formularioMasivo ? 'Cerrar carga masiva' : 'Carga masiva'}
        </button>
      </div>

      {mensajeCarga && (
        <p role="status" className="usuarios-confirmacion">{mensajeCarga}</p>
      )}

      {formularioCarga && (
        <form
          className="usuarios-formulario usuarios-formulario-gestion"
          onSubmit={cargarDocumento}>
          <h3>Nuevo documento</h3>

          <fieldset disabled={cargandoArchivo || eliminando || edicionAbierta || descargandoId !== null}>
            <label>
              Nombre del documento
              <input name="nombre" maxLength={180} required />
            </label>

            <label>
              Tipo de documento
              <input name="tipo" maxLength={100} required />
            </label>

            <label>
              Fecha del documento
              <input name="fecha_documento" type="date" required />
            </label>

            <label>
              Archivo
              <input
                name="archivo"
                type="file"
                accept=".pdf,.docx,.xlsx,.jpg,.jpeg,.png"
                required />
            </label>
          </fieldset>

          <p>Formatos permitidos: PDF, DOCX, XLSX, JPG, JPEG y PNG.</p>
          <p>Tamaño máximo por archivo: 20 MiB.</p>

          {errorCarga && (
            <p role="alert" className="usuarios-error">{errorCarga}</p>
          )}

          <div className="usuarios-acciones-fila">
            <button
              className="usuarios-boton"
              type="submit"
              disabled={cargandoArchivo || eliminando || edicionAbierta || descargandoId !== null}>
              {cargandoArchivo ? 'Cargando documento…' : 'Cargar documento'}
            </button>

            <button
              className="usuarios-boton usuarios-boton-secundario"
              type="button"
              disabled={cargandoArchivo || descargandoId !== null}
              onClick={() => {
                setFormularioCarga(false)
                setErrorCarga('')
              }}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {formularioMasivo && (
        <form
          className="usuarios-formulario usuarios-formulario-gestion"
          onSubmit={cargarMasivamente}>

          <h3>Carga masiva de documentos</h3>

          <fieldset disabled={cargandoArchivo || eliminando || edicionAbierta || descargandoId !== null}>

            <label>
              Tipo de documento para el lote
              <input name="tipo" maxLength={100} required />
            </label>

            <label>
              Fecha de los documentos
              <input name="fecha_documento" type="date" required />
            </label>

            <label>
              Seleccionar archivos
              <input
                name="archivos"
                type="file"
                multiple
                accept=".pdf,.docx,.xlsx,.jpg,.jpeg,.png"
                onChange={(evento) => {
                  setArchivosMasivos(
                    Array.from(evento.currentTarget.files ?? [])
                  )
                  setResultadoMasivo(null)
                  setErrorCarga('')
                  setMensajeCarga('')
                }}
                required />
            </label>

          </fieldset>

          <p>Máximo 20 archivos por lote.</p>
          <p>20 MiB por archivo y 100 MiB acumulados.</p>
          <p>El tipo y la fecha se aplicarán a todos los documentos.</p>

          {archivosMasivos.length > 0 && (
            <div>
              <h4>Archivos seleccionados: {archivosMasivos.length}</h4>

              <ul>
                {archivosMasivos.map((archivo, indice) => (
                  <li key={indice}>
                    {archivo.name} — {(archivo.size / 1024).toFixed(1)} KB
                  </li>
                ))}
              </ul>

              <p>
                Tamaño total: {
                  (archivosMasivos.reduce(
                    (total, archivo) => total + archivo.size, 0
                  ) / (1024 * 1024)).toFixed(2)
                } MiB
              </p>
            </div>
          )}

          {errorCarga && (
            <p role="alert" className="usuarios-error">{errorCarga}</p>
          )}

          <div className="usuarios-acciones-fila">

            <button
              type="submit"
              className="usuarios-boton"
              disabled={
                cargandoArchivo ||
                eliminando ||
                edicionAbierta ||
                descargandoId !== null ||
                archivosMasivos.length === 0
              }>
              {cargandoArchivo ? 'Procesando archivos…' : 'Cargar archivos'}
            </button>

            <button
              type="button"
              className="usuarios-boton usuarios-boton-secundario"
              disabled={cargandoArchivo || descargandoId !== null}
              onClick={() => {
                setFormularioMasivo(false)
                setArchivosMasivos([])
                setResultadoMasivo(null)
                setErrorCarga('')
              }}>
              Cancelar
            </button>

          </div>
        </form>
      )}

      {formularioMasivo && resultadoMasivo && (
        <section aria-label="Resultado de carga masiva">

          <h3>Resultado de la carga</h3>

          <p role="status">
            Recibidos: {resultadoMasivo.total_recibidos} |
            Guardados: {resultadoMasivo.total_guardados} |
            Rechazados: {resultadoMasivo.total_rechazados}
          </p>

          <ul>
            {resultadoMasivo.resultados.map((resultado) => (
              <li key={resultado.indice}>
                <strong>{resultado.archivo}</strong>
                {' — '}
                {resultado.estado === 'guardado' ? 'Guardado' : 'Rechazado'}

                {resultado.errores && (
                  <p className="usuarios-error">
                    {Object.values(resultado.errores).map((valor) =>
                      Array.isArray(valor)
                        ? valor.join(', ')
                        : String(valor)
                    ).join(' — ')}
                  </p>
                )}
              </li>
            ))}
          </ul>

        </section>
      )}

      <form className="usuarios-formulario-gestion" onSubmit={buscar}
        onReset={() => {
          setCargando(true)
          setConsulta('')
          setRevision((actual) => actual + 1)
        }}>
        <fieldset disabled={eliminando}>
          <label>Nombre<input name="nombre" maxLength={180} /></label>
          <label>Tipo<input name="tipo" maxLength={100} /></label>
          <label>Desde<input name="desde" type="date" /></label>
          <label>Hasta<input name="hasta" type="date" /></label>
        </fieldset>
        <div className="usuarios-acciones-fila">
          <button type="submit" className="usuarios-boton" disabled={cargando || eliminando}>Buscar</button>
          <button type="reset" className="usuarios-boton" disabled={eliminando}>Limpiar filtros</button>
        </div>
      </form>

      {mensajeDescarga && (
        <p role="status" className="usuarios-confirmacion">
          {mensajeDescarga}
        </p>
      )}

      {errorDescarga && (
        <p role="alert" className="usuarios-error">
          {errorDescarga}
        </p>
      )}

      {cargando && <p role="status">Cargando documentos…</p>}
      {error && <p className="usuarios-error" role="alert">{error}</p>}
      {!cargando && !error && (
        resultados.length ? (
          <div className="usuarios-tabla-gestion">
            <table className="usuarios-tabla">
              <thead><tr><th scope="col">Nombre</th><th scope="col">Tipo</th><th scope="col">Fecha</th><th scope="col">Acciones</th></tr></thead>
              <tbody>
                {resultados.map((documento) => (
                  <tr key={documento.id}>
                    <td>{documento.nombre}</td>
                    <td>{documento.tipo}</td>
                    <td>{documento.fecha_documento}</td>
                    <td>
                      <button
                        type="button"
                        className="usuarios-boton"
                        disabled={
                          descargandoId !== null ||
                          eliminando ||
                          cargandoArchivo ||
                          confirmando ||
                          edicionAbierta
                        }
                        aria-label={'Descargar ' + documento.nombre}
                        onClick={() => void descargarDocumento(documento)}>
                        {descargandoId === documento.id
                          ? 'Descargando…'
                          : 'Descargar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p>{consulta ? 'No hay documentos que coincidan con la búsqueda.' : 'Esta carpeta no tiene documentos.'}</p>
      )}

      {confirmando ? (
        <div>
          <p>¿Eliminar la carpeta «{carpeta.nombre}»? Solo se puede eliminar si está vacía.</p>
          <div className="usuarios-acciones-fila">
            <button className="usuarios-boton" type="button" disabled={eliminando || cargandoArchivo || edicionAbierta || descargandoId !== null}
              onClick={() => void eliminar()}>{eliminando ? 'Eliminando…' : 'Confirmar eliminación'}</button>
            <button className="usuarios-boton" type="button" disabled={eliminando}
              onClick={() => setConfirmando(false)}>Cancelar</button>
          </div>
        </div>
      ) : (
        <button className="usuarios-boton" type="button" disabled={edicionAbierta || cargandoArchivo || formularioCarga || formularioMasivo || descargandoId !== null}
          onClick={() => { setErrorEliminar(''); setConfirmando(true) }}>Eliminar carpeta</button>
      )}
      {errorEliminar && <p className="usuarios-error" role="alert">{errorEliminar}</p>}
    </section>
  )
}
