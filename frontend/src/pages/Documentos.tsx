import { useCallback, useMemo, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { NOMBRE_ROL, puedeCargarDocumentos, puedeGestionarCarpetas, puedeObservar, puedeValidar } from '../auth/permissions'
import { FotoInput } from '../components/campos/FotoInput'
import { EstadoBadge } from '../components/EstadoBadge'
import { useCarga } from '../hooks/useCarga'
import type { ArchivoCarga, CambioEstadoDocumento, Carpeta, Departamento, Documento, EstadoDocumento, ResumenCarga, Servicio, TipoDocumento, Trabajador } from '../types'
import { agruparDocumentos, filtrarDocumentos, NOMBRE_DEPTO, tiposDocumento } from '../utils/documentos'
import { formatearTamano, MAX_ARCHIVO_BYTES, MAX_ARCHIVOS_LOTE } from '../utils/archivos'
import { ESTADOS_DOCUMENTO, ETIQUETA_ESTADO } from '../utils/cumplimiento'
import { FirmasDocumento } from '../components/SolicitudesFirma'
import { VerificarIntegridad } from '../components/VerificarIntegridad'

interface Asociacion { servicioId: number | ''; trabajadores: number[] }

/**
 * RF_05 CA4 (HR-08): faena y trabajadores de la nómina a los que se refiere el documento.
 * Con una faena elegida se ofrecen sus trabajadores; sin faena, toda la nómina de la empresa.
 * El supervisor siempre carga en una de sus faenas.
 */
function FaenaYTrabajadores({ prefijo, faenas, nomina, empresaId, valor, onCambio }: {
  prefijo: string; faenas: Servicio[]; nomina: Trabajador[]; empresaId: number; valor: Asociacion; onCambio(v: Asociacion): void
}) {
  const usuario = useUsuario()
  const propias = faenas.filter((f) => f.empresa_id === empresaId)
  const ofrecidos = nomina.filter((t) => t.empresa_id === empresaId && t.activo && (valor.servicioId === '' || t.servicio_id === valor.servicioId))
  const elegirFaena = (id: number | '') => {
    const quedan = nomina.filter((t) => id === '' || t.servicio_id === id).map((t) => t.id)
    onCambio({ servicioId: id, trabajadores: valor.trabajadores.filter((t) => quedan.includes(t)) })
  }
  const marcar = (id: number, si: boolean) =>
    onCambio({ ...valor, trabajadores: si ? [...valor.trabajadores, id] : valor.trabajadores.filter((x) => x !== id) })
  return (
    <>
      <div className="campo">
        <label htmlFor={`${prefijo}-faena`}>Faena</label>
        <select id={`${prefijo}-faena`} value={valor.servicioId} onChange={(e) => elegirFaena(e.target.value ? Number(e.target.value) : '')}>
          <option value="">{usuario.rol === 'SUPERVISOR' ? 'Elige una de tus faenas…' : '— Documento de la empresa —'}</option>
          {propias.map((f) => <option key={f.id} value={f.id}>{f.nombre}{f.activa ? '' : ' (desactivada)'}</option>)}
        </select>
      </div>
      <div className="campo ancho">
        <span className="etq-campo">Trabajadores (opcional)</span>
        {ofrecidos.length === 0 ? <small>No hay trabajadores en la nómina{valor.servicioId === '' ? '' : ' de esta faena'}.</small> : (
          <div className="checklist" role="group" aria-label="Trabajadores del documento">
            {ofrecidos.map((t) => (
              <label key={t.id} className={`check-op ${valor.trabajadores.includes(t.id) ? 'activo' : ''}`}>
                <input type="checkbox" checked={valor.trabajadores.includes(t.id)} onChange={(e) => marcar(t.id, e.target.checked)} />
                {t.nombre}
              </label>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

/** El supervisor parte con su faena si tiene una sola. */
const asociacionInicial = (faenas: Servicio[], empresaId: number, rol: string): Asociacion => {
  const propias = faenas.filter((f) => f.empresa_id === empresaId && f.activa)
  return { servicioId: rol === 'SUPERVISOR' && propias.length === 1 ? propias[0].id : '', trabajadores: [] }
}

/** Formulario para subir un documento en papel escaneado (captura E de la pauta). */
function CargaEscaneo({ carpetas, nomina, faenas, tipos, empresaId, onListo, onCancelar }: {
  carpetas: Carpeta[]; nomina: Trabajador[]; faenas: Servicio[]; tipos: TipoDocumento[]; empresaId: number; onListo(): void; onCancelar(): void
}) {
  const api = useApi()
  const usuario = useUsuario()
  const [carpetaId, setCarpetaId] = useState<number | ''>('')
  const [nombre, setNombre] = useState('')
  const [tipoId, setTipoId] = useState<number | ''>('')
  const [asociacion, setAsociacion] = useState<Asociacion>(() => asociacionInicial(faenas, empresaId, usuario.rol))
  const [vence, setVence] = useState('')
  const [obligatorio, setObligatorio] = useState(true)
  const [archivos, setArchivos] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const carpeta = carpetas.find((c) => c.id === carpetaId)
    if (!carpeta) return setError('Elige la carpeta de destino')
    if (!nombre.trim()) return setError('Indica el nombre del documento')
    if (!archivos.length) return setError('Escanea o adjunta el documento')
    try {
      await api.cargarDocumento(usuario, {
        empresa_id: empresaId, nombre, departamento: carpeta.departamento, carpeta: carpeta.nombre,
        trabajador: '—', fecha_vencimiento: vence || null, obligatorio, archivos, tipo_id: tipoId || null,
        servicio_id: asociacion.servicioId || null, trabajadores: asociacion.trabajadores,
      })
      onListo()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form className="tarjeta formulario carga" onSubmit={enviar} noValidate aria-label="Subir documento escaneado">
      <span className="etiqueta-inclinada">Escaneo · captura E</span>
      <div className="campo">
        <label htmlFor="esc-carpeta">Carpeta de destino</label>
        <select id="esc-carpeta" value={carpetaId} onChange={(e) => setCarpetaId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Selecciona…</option>
          {(Object.keys(NOMBRE_DEPTO) as Departamento[]).map((d) => (
            <optgroup key={d} label={NOMBRE_DEPTO[d]}>
              {carpetas.filter((c) => c.departamento === d).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="campo">
        <label htmlFor="esc-nombre">Nombre del documento</label>
        <input id="esc-nombre" placeholder="Contrato de trabajo" value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="esc-tipo">Tipo de documento (opcional)</label>
        <select id="esc-tipo" value={tipoId} onChange={(e) => setTipoId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">— Sin tipo —</option>
          {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
      </div>
      <div className="campo">
        <label htmlFor="esc-vence">Vence el (opcional)</label>
        <input id="esc-vence" type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
      </div>
      <FaenaYTrabajadores prefijo="esc" faenas={faenas} nomina={nomina} empresaId={empresaId} valor={asociacion} onCambio={setAsociacion} />
      <label className="check"><input type="checkbox" checked={obligatorio} onChange={(e) => setObligatorio(e.target.checked)} /> Cuenta para el cumplimiento</label>
      <div className="campo ancho">
        <span className="etq-campo">Documento</span>
        <FotoInput valor={archivos} onCambio={setArchivos} etiqueta="Documento escaneado" modo="escaneo" />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button className="btn" type="submit">Guardar en la carpeta</button>
        <button className="btn btn-sec" type="button" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}

/** RF_07 (HR-09): aprobar o rechazar, con motivo, un documento cuyo tipo requiere aprobación. Mismos roles que validan registros. */
function Validacion({ doc, onCambio }: { doc: Documento; onCambio(): void }) {
  const api = useApi()
  const usuario = useUsuario()
  const [rechazando, setRechazando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!puedeValidar(usuario.rol) || doc.validacion !== 'POR_VALIDAR') return null

  async function validar(estado: 'APROBADO' | 'RECHAZADO') {
    try {
      await api.validarDocumento(doc.id, estado, motivo)
      setError(null)
      onCambio()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return rechazando ? (
    <div className="rechazo">
      <label htmlFor={`rechazo-${doc.id}`}>Motivo del rechazo</label>
      <textarea id={`rechazo-${doc.id}`} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      {error && <span className="error" role="alert">{error}</span>}
      <div className="acciones">
        <button type="button" className="btn btn-chico btn-peligro" onClick={() => validar('RECHAZADO')}>Confirmar rechazo</button>
        <button type="button" className="btn btn-sec btn-chico" onClick={() => setRechazando(false)}>Cancelar</button>
      </div>
    </div>
  ) : (
    <div className="acciones">
      {error && <span className="error" role="alert">{error}</span>}
      <button type="button" className="btn btn-chico" onClick={() => validar('APROBADO')} aria-label={`Aprobar ${doc.nombre}`}>Aprobar</button>
      <button type="button" className="btn btn-sec btn-chico" onClick={() => { setRechazando(true); setMotivo('') }}
        aria-label={`Rechazar ${doc.nombre}`}>Rechazar</button>
    </div>
  )
}

/** Observaciones de un documento y formulario para agregar una (revisor y validadores). */
function Observaciones({ doc, onCambio }: { doc: Documento; onCambio(): void }) {
  const api = useApi()
  const usuario = useUsuario()
  const [abierta, setAbierta] = useState(false)
  const [texto, setTexto] = useState('')
  const [hasta, setHasta] = useState('')
  const [error, setError] = useState<string | null>(null)
  const obs = doc.observaciones ?? []

  async function guardar() {
    try {
      await api.agregarObservacion(usuario, doc.id, { texto, actualizar_hasta: hasta || null })
      setTexto('')
      setHasta('')
      setAbierta(false)
      setError(null)
      onCambio()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="observaciones">
      {obs.map((o) => (
        <p key={o.id} className="observacion">
          <b>{o.autor}</b> <small>({NOMBRE_ROL[o.rol]})</small>: {o.texto}
          {o.actualizar_hasta && <span className="condicion">Actualizar hasta {o.actualizar_hasta}</span>}
        </p>
      ))}
      {puedeObservar(usuario.rol) && (abierta ? (
        <div className="obs-form">
          <label htmlFor={`obs-${doc.id}`}>Observación</label>
          <textarea id={`obs-${doc.id}`} rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} />
          <label htmlFor={`obs-hasta-${doc.id}`}>Actualizar hasta (opcional)</label>
          <input id={`obs-hasta-${doc.id}`} type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          {error && <span className="error" role="alert">{error}</span>}
          <div className="acciones">
            <button type="button" className="btn btn-chico" onClick={guardar}>Guardar observación</button>
            <button type="button" className="btn btn-sec btn-chico" onClick={() => setAbierta(false)}>Cancelar</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn-texto" onClick={() => setAbierta(true)} aria-label={`Observar ${doc.nombre}`}>+ Observación</button>
      ))}
    </div>
  )
}

const describirCambio = (c: CambioEstadoDocumento) =>
  `${c.estado_anterior ? `${ETIQUETA_ESTADO[c.estado_anterior]} → ` : ''}${ETIQUETA_ESTADO[c.estado_nuevo]}`

function ListaHistorial({ doc }: { doc: Documento }) {
  const api = useApi()
  const cargar = useCallback(() => api.historialDocumento(doc.id), [api, doc.id])
  // Se vuelve a pedir cuando cambia el estado (por ejemplo, después de aprobar o rechazar).
  const { datos, error, cargando } = useCarga(cargar, doc.estado)
  if (cargando) return <p className="vacia">Cargando historial…</p>
  if (error) return <span className="error" role="alert">{error}</span>
  return (
    <ul className="historial" aria-label={`Historial de estados de ${doc.nombre}`}>
      {(datos ?? []).map((c) => (
        <li key={c.id}>
          {new Date(c.fecha).toLocaleString('es-CL')} · {c.usuario ? <><b>{c.usuario}</b> · {c.proceso}</> : c.proceso} · {describirCambio(c)}
        </li>
      ))}
    </ul>
  )
}

/** RF_07 CA9 (HR-10): historial de cambios de estado del documento (fecha y hora, usuario o proceso, cambio). */
function HistorialEstados({ doc }: { doc: Documento }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <>
      <button type="button" className="btn-texto" onClick={() => setAbierto(!abierto)} aria-expanded={abierto}
        aria-label={`Historial de ${doc.nombre}`}>
        {abierto ? 'Ocultar historial' : 'Historial'}
      </button>
      {abierto && <ListaHistorial doc={doc} />}
    </>
  )
}

function leerArchivo(f: File): Promise<ArchivoCarga> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve({ nombre: f.name, tipo_mime: f.type, tamano: f.size, contenido: String(r.result) })
    r.onerror = () => reject(new Error(`No se pudo leer ${f.name}`))
    r.readAsDataURL(f)
  })
}

const opcionesCarpetas = (carpetas: Carpeta[]) => (Object.keys(NOMBRE_DEPTO) as Departamento[]).map((d) => (
  <optgroup key={d} label={NOMBRE_DEPTO[d]}>
    {carpetas.filter((c) => c.departamento === d).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
  </optgroup>
))

/** RF_06: carga masiva de archivos a una carpeta, con validación por archivo y resumen del lote. */
function CargaMasiva({ carpetas, tipos, nomina, faenas, empresaId, onListo, onCancelar }: {
  carpetas: Carpeta[]; tipos: TipoDocumento[]; nomina: Trabajador[]; faenas: Servicio[]; empresaId: number
  onListo(r: ResumenCarga): void; onCancelar(): void
}) {
  const api = useApi()
  const usuario = useUsuario()
  const [carpetaId, setCarpetaId] = useState<number | ''>('')
  const [tipoId, setTipoId] = useState<number | ''>('')
  const [asociacion, setAsociacion] = useState<Asociacion>(() => asociacionInicial(faenas, empresaId, usuario.rol))
  const [vence, setVence] = useState('')
  const [archivos, setArchivos] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!carpetaId) return setError('Elige la carpeta de destino')
    if (!tipoId) return setError('Elige el tipo de documento')
    if (!archivos.length) return setError('Selecciona al menos un archivo')
    if (archivos.length > MAX_ARCHIVOS_LOTE) return setError(`Máximo ${MAX_ARCHIVOS_LOTE} archivos por carga`)
    setEnviando(true)
    try {
      const leidos = await Promise.all(archivos.map(leerArchivo))
      onListo(await api.cargarDocumentosMasivo(usuario, {
        empresa_id: empresaId, carpeta_id: carpetaId, tipo_id: tipoId, fecha_vencimiento: vence || null,
        servicio_id: asociacion.servicioId || null, trabajadores: asociacion.trabajadores,
      }, leidos))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <form className="tarjeta formulario carga" onSubmit={enviar} noValidate aria-label="Carga masiva de documentos">
      <span className="etiqueta-inclinada">Carga masiva · RF_06</span>
      <div className="campo">
        <label htmlFor="cm-carpeta">Carpeta de destino</label>
        <select id="cm-carpeta" value={carpetaId} onChange={(e) => setCarpetaId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Selecciona…</option>
          {opcionesCarpetas(carpetas)}
        </select>
      </div>
      <div className="campo">
        <label htmlFor="cm-tipo">Tipo de documento</label>
        <select id="cm-tipo" value={tipoId} onChange={(e) => setTipoId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Elige del catálogo…</option>
          {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
      </div>
      <div className="campo">
        <label htmlFor="cm-vence">Vence el (opcional)</label>
        <input id="cm-vence" type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
      </div>
      <FaenaYTrabajadores prefijo="cm" faenas={faenas} nomina={nomina} empresaId={empresaId} valor={asociacion} onCambio={setAsociacion} />
      <div className="campo ancho">
        <label htmlFor="cm-archivos">Archivos</label>
        <input id="cm-archivos" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx"
          onChange={(e) => setArchivos(Array.from(e.target.files ?? []))} />
        <small className="ayuda">PDF, JPG, PNG, DOCX o XLSX · hasta {formatearTamano(MAX_ARCHIVO_BYTES)} por archivo · máximo {MAX_ARCHIVOS_LOTE} por carga.</small>
        {archivos.length > 0 && <small>{archivos.length} archivo(s) seleccionado(s)</small>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button className="btn" type="submit" disabled={enviando}>{enviando ? 'Subiendo…' : 'Subir archivos'}</button>
        <button className="btn btn-sec" type="button" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}

/** RF_05: crear una carpeta propia de la empresa en un departamento. */
function NuevaCarpeta({ empresaId, onListo, onCancelar }: { empresaId: number; onListo(nombre: string): void; onCancelar(): void }) {
  const api = useApi()
  const usuario = useUsuario()
  const [depto, setDepto] = useState<Departamento>('PRP')
  const [nombre, setNombre] = useState('')
  const [error, setError] = useState<string | null>(null)
  async function enviar(e: FormEvent) {
    e.preventDefault()
    try {
      await api.crearCarpeta(usuario, { empresa_id: empresaId, departamento: depto, nombre })
      onListo(nombre.trim())
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <form className="tarjeta formulario carga" onSubmit={enviar} noValidate aria-label="Nueva carpeta">
      <div className="campo">
        <label htmlFor="nc-depto">Departamento de la carpeta</label>
        <select id="nc-depto" value={depto} onChange={(e) => setDepto(e.target.value as Departamento)}>
          {Object.entries(NOMBRE_DEPTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="campo">
        <label htmlFor="nc-nombre">Nombre de la carpeta</label>
        <input id="nc-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button className="btn" type="submit">Crear carpeta</button>
        <button className="btn btn-sec" type="button" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}

type Panel = null | 'escaneo' | 'masiva' | 'carpeta'

/** RF_05 (estructura por empresa y departamento, carpetas y búsqueda), RF_06 (carga) y RF_07 (estado y vencimiento). */
export function Documentos() {
  const api = useApi()
  const usuario = useUsuario()
  const [empresaSel, setEmpresaSel] = useState<number | ''>(usuario.empresa_id ?? '')
  const cargar = useCallback(
    () => Promise.all([
      api.listarDocumentos(usuario), api.listarCarpetas(empresaSel === '' ? undefined : empresaSel),
      api.listarEmpresas(usuario), api.listarTrabajadores(usuario), api.listarTiposDocumento(),
      api.listarServicios(usuario),
    ]),
    [api, usuario, empresaSel],
  )
  const { datos, error, cargando, recargar } = useCarga(cargar, String(empresaSel))
  const [texto, setTexto] = useState('')
  const [depto, setDepto] = useState<Departamento | ''>('')
  const [tipo, setTipo] = useState('')
  const [faena, setFaena] = useState('')
  const [estados, setEstados] = useState<EstadoDocumento[]>([])
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [panel, setPanel] = useState<Panel>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [resumen, setResumen] = useState<ResumenCarga | null>(null)

  const docsEmpresa = useMemo(() => (datos?.[0] ?? []).filter((d) => empresaSel === '' || d.empresa_id === empresaSel), [datos, empresaSel])
  const hayFiltro = !!(texto.trim() || tipo || faena || estados.length || desde || hasta)
  const grupos = useMemo(() => {
    const filtrados = filtrarDocumentos(docsEmpresa, texto, depto, { tipo, faena, estados, desde, hasta })
    // Sin filtros de contenido se muestra la estructura completa, incluidas las carpetas vacías.
    const carpetas = !hayFiltro && empresaSel !== '' ? (datos?.[1] ?? []).filter((c) => !depto || c.departamento === depto) : []
    return agruparDocumentos(filtrados, carpetas)
  }, [docsEmpresa, datos, texto, depto, tipo, faena, estados, desde, hasta, hayFiltro, empresaSel])

  const carpetas = datos?.[1] ?? []
  const gestiona = puedeGestionarCarpetas(usuario.rol) && empresaSel !== ''
  const editableCarpeta = (c: Carpeta) => gestiona && (c.empresa_id != null || usuario.rol === 'SUPER_ADMIN')
  const buscarCarpeta = (dep: Departamento, nombre: string) =>
    carpetas.find((c) => c.departamento === dep && c.nombre === nombre && c.empresa_id != null) ?? carpetas.find((c) => c.departamento === dep && c.nombre === nombre)

  function abrir(p: Panel) {
    setPanel(p)
    setAviso(null)
    setResumen(null)
  }

  async function renombrar(c: Carpeta) {
    const nombre = window.prompt('Nuevo nombre de la carpeta', c.nombre)
    if (!nombre || nombre.trim() === c.nombre || empresaSel === '') return
    try {
      await api.renombrarCarpeta(usuario, c.id, nombre, empresaSel)
      setAviso(`Carpeta renombrada a ${nombre.trim()}`)
      recargar()
    } catch (e) {
      setAviso((e as Error).message)
    }
  }

  async function eliminar(c: Carpeta) {
    if (empresaSel === '' || !window.confirm(`¿Eliminar la carpeta ${c.nombre}?`)) return
    try {
      await api.eliminarCarpeta(usuario, c.id, empresaSel)
      setAviso(`Carpeta ${c.nombre} eliminada`)
      recargar()
    } catch (e) {
      setAviso((e as Error).message)
    }
  }

  const empresas = datos?.[2] ?? []
  const puedeCargar = puedeCargarDocumentos(usuario.rol) && empresaSel !== ''

  return (
    <section>
      <div className="cabecera">
        <h1>Documentos</h1>
        {!panel && (
          <div className="acciones">
            {puedeCargar && <button className="btn" onClick={() => abrir('masiva')}>⇪ Carga masiva</button>}
            {puedeCargar && <button className="btn btn-sec" onClick={() => abrir('escaneo')}>📄 Subir documento escaneado</button>}
            {gestiona && <button className="btn btn-sec" onClick={() => abrir('carpeta')}>+ Nueva carpeta</button>}
          </div>
        )}
      </div>

      {usuario.empresa_id === null && (
        <div className="filtros">
          <select value={empresaSel} onChange={(e) => { setEmpresaSel(e.target.value ? Number(e.target.value) : ''); setPanel(null) }} aria-label="Empresa">
            <option value="">Todas las empresas</option>
            {empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select>
          {empresaSel === '' && <small className="ayuda">Elige una empresa para ver su estructura de carpetas y cargar documentos.</small>}
        </div>
      )}

      {aviso && <p className="aviso aviso-ok" role="status">{aviso}</p>}
      {resumen && (
        <div className="tarjeta resumen-carga" role="status" aria-label="Resumen de la carga">
          <strong>{resumen.guardados.length} de {resumen.recibidos} archivo(s) guardado(s)</strong>
          {resumen.rechazados.length > 0 && (
            <ul>{resumen.rechazados.map((r) => <li key={r.archivo}><b>{r.archivo}</b>: {r.motivo}</li>)}</ul>
          )}
        </div>
      )}
      {panel === 'escaneo' && datos && empresaSel !== '' && (
        <CargaEscaneo carpetas={carpetas} nomina={datos[3]} faenas={datos[5]} tipos={datos[4]} empresaId={empresaSel} onCancelar={() => setPanel(null)}
          onListo={() => { setPanel(null); setAviso('Documento guardado en la carpeta'); recargar() }} />
      )}
      {panel === 'masiva' && datos && empresaSel !== '' && (
        <CargaMasiva carpetas={carpetas} tipos={datos[4]} nomina={datos[3]} faenas={datos[5]} empresaId={empresaSel} onCancelar={() => setPanel(null)}
          onListo={(r) => { setPanel(null); setResumen(r); recargar() }} />
      )}
      {panel === 'carpeta' && empresaSel !== '' && (
        <NuevaCarpeta empresaId={empresaSel} onCancelar={() => setPanel(null)}
          onListo={(n) => { setPanel(null); setAviso(`Carpeta ${n} creada`); recargar() }} />
      )}

      <div className="filtros">
        <input className="buscador" placeholder="Buscar documento, trabajador o carpeta" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar documento" />
        <select value={depto} onChange={(e) => setDepto(e.target.value as Departamento | '')} aria-label="Departamento">
          <option value="">Todos los departamentos</option>
          {Object.entries(NOMBRE_DEPTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo de documento">
          <option value="">Todos los tipos</option>
          {tiposDocumento(docsEmpresa).map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={faena} onChange={(e) => setFaena(e.target.value)} aria-label="Faena">
          <option value="">Todas las faenas</option>
          <option value="sin">Sin faena (empresa)</option>
          {(datos?.[5] ?? []).filter((f) => empresaSel === '' || f.empresa_id === empresaSel).map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
        </select>
        <label className="filtro-fecha">Cargado desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label className="filtro-fecha">Cargado hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        {/* RF_07 CA6 (HR-09): filtro por el estado que calcula el servidor. */}
        <div className="checklist" role="group" aria-label="Estado">
          {ESTADOS_DOCUMENTO.map((e) => {
            const activo = estados.includes(e)
            return (
              <label key={e} className={`check-op${activo ? ' activo' : ''}`}>
                <input type="checkbox" checked={activo} onChange={() => setEstados(activo ? estados.filter((x) => x !== e) : [...estados, e])} />
                <EstadoBadge estado={e} />
              </label>
            )
          })}
        </div>
      </div>

      {cargando && <p>Cargando…</p>}
      {error && <p className="error">{error}</p>}
      {datos && grupos.size === 0 && <p>No se encontraron documentos.</p>}

      {[...grupos].map(([dep, carpetasDep]) => (
        <div key={dep} className="tarjeta depto">
          <h2>{NOMBRE_DEPTO[dep]}</h2>
          {[...carpetasDep].map(([carpeta, docs]) => {
            const c = buscarCarpeta(dep, carpeta)
            return (
              <details key={carpeta} open>
                <summary>
                  📁 {carpeta} <small>({docs.length})</small>
                  {c && editableCarpeta(c) && (
                    <span className="acciones-carpeta">
                      <button type="button" className="btn-texto" onClick={() => renombrar(c)} aria-label={`Renombrar carpeta ${carpeta}`}>Renombrar</button>
                      <button type="button" className="btn-texto" onClick={() => eliminar(c)} aria-label={`Eliminar carpeta ${carpeta}`}>Eliminar</button>
                    </span>
                  )}
                </summary>
                {docs.length === 0 ? <p className="vacia">Carpeta vacía</p> : (
                  <ul className="lista-docs">
                    {docs.map((d) => (
                      <li key={d.id}>
                        <div className="doc-fila">
                          <span>
                            <strong>{d.nombre}</strong>
                            <small>
                              {d.tipo ? `${d.tipo} · ` : ''}{d.trabajador}
                              {d.servicio ? ` · faena ${d.servicio}` : ''}
                              {d.fecha_vencimiento ? ` · vence ${d.fecha_vencimiento}` : ''}
                              {d.origen === 'ESCANEO' && ' · escaneado'}
                              {d.fecha_carga ? ` · cargado ${d.fecha_carga}` : ''}
                              {d.tamano_bytes ? ` · ${formatearTamano(d.tamano_bytes)}` : ''}
                              {d.motivo_rechazo ? ` · rechazado: ${d.motivo_rechazo}` : ''}
                            </small>
                          </span>
                          <span className="doc-estados">
                            {d.archivos?.[0]?.startsWith('data:') && (
                              <a className="btn-texto" href={d.archivos[0]} download={d.nombre_original ?? d.nombre} aria-label={`Descargar ${d.nombre}`}>⇩ Descargar</a>
                            )}
                            {d.archivos?.[0]?.startsWith('/api/') && (
                              <button type="button" className="btn-texto" aria-label={`Descargar ${d.nombre}`}
                                onClick={() => api.descargarArchivo(d.archivos![0], d.nombre_original ?? d.nombre).catch((e) => setAviso((e as Error).message))}>
                                ⇩ Descargar
                              </button>
                            )}
                            {(d.observaciones?.length ?? 0) > 0 && <span className="badge badge-obs">Observado</span>}
                            <EstadoBadge estado={d.estado} />
                          </span>
                        </div>
                        <Validacion doc={d} onCambio={recargar} />
                        <Observaciones doc={d} onCambio={recargar} />
                        <HistorialEstados doc={d} />
                        <FirmasDocumento doc={d} onCambio={recargar} />
                        <VerificarIntegridad doc={d} />
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            )
          })}
        </div>
      ))}
    </section>
  )
}
