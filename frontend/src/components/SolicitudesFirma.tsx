import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeCargarDocumentos } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Documento, EstadoFirmante, EstadoSolicitudFirma, FirmantePosible, SolicitudFirma } from '../types'

/** RF_10 CA1, CA2 y CA5 (HR-18): firma a distancia de un documento, por firmantes en orden. Solo clases existentes. */
const ESTADO_SOLICITUD: Record<EstadoSolicitudFirma, [string, string]> = {
  PENDIENTE: ['Pendiente de firma', 'badge-por_vencer'],
  EN_CURSO: ['Firma en curso', 'badge-por_vencer'],
  COMPLETADA: ['Firmas completas', 'badge-vigente'],
  RECHAZADA: ['Firma rechazada', 'badge-vencido'],
  ANULADA: ['Solicitud anulada', 'badge-faltante'],
}
const ESTADO_FIRMANTE: Record<EstadoFirmante, string> = {
  ESPERANDO: 'espera su turno', POR_FIRMAR: 'le toca firmar', FIRMADO: 'firmó', RECHAZADO: 'rechazó',
}

export function EstadoSolicitud({ estado }: { estado: EstadoSolicitudFirma }) {
  const [texto, clase] = ESTADO_SOLICITUD[estado]
  return <span className={`badge ${clase}`}>{texto}</span>
}

const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CL')

/** Seguimiento: estado de la solicitud y de cada firmante, motivo y constancia. */
export function DetalleSolicitud({ s, onCambio }: { s: SolicitudFirma; onCambio(): void }) {
  const api = useApi()
  const [error, setError] = useState<string | null>(null)
  async function anular() {
    if (!window.confirm(`¿Anular la solicitud de firma de "${s.documento}"?`)) return
    try {
      await api.anularSolicitud(s.id)
      onCambio()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <div className="observaciones" aria-label={`Solicitud de firma ${s.id}`}>
      <p className="observacion">
        <EstadoSolicitud estado={s.estado} /> Pedida por <b>{s.creada_por}</b> el {fechaHora(s.creada)}
        {s.mensaje && <> · «{s.mensaje}»</>}
        {s.motivo && <> · motivo: {s.motivo}</>}
      </p>
      <ol className="historial">
        {s.firmantes.map((f) => (
          <li key={f.id}>
            {f.orden}. <b>{f.nombre}</b> · {ESTADO_FIRMANTE[f.estado]}{f.respondida ? ` el ${fechaHora(f.respondida)}` : ''}
            {f.motivo ? ` · ${f.motivo}` : ''}
          </li>
        ))}
      </ol>
      {error && <span className="error" role="alert">{error}</span>}
      <div className="acciones">
        {s.constancia && (
          <button type="button" className="btn-texto" aria-label={`Descargar constancia de firma de ${s.documento}`}
            onClick={() => api.descargarArchivo(s.constancia!, `constancia_firma_${s.id}.pdf`).catch((e) => setError((e as Error).message))}>
            ⇩ Constancia de firma
          </button>
        )}
        {s.puede_anular && <button type="button" className="btn-texto" onClick={anular}>Anular solicitud</button>}
      </div>
    </div>
  )
}

function NuevaSolicitud({ doc, onListo, onCancelar }: { doc: Documento; onListo(): void; onCancelar(): void }) {
  const api = useApi()
  const cargar = useCallback(() => api.firmantesPosibles(doc.id), [api, doc.id])
  const { datos: posibles, error: errorCarga } = useCarga<FirmantePosible[]>(cargar)
  const [elegidos, setElegidos] = useState<FirmantePosible[]>([])
  const [mensaje, setMensaje] = useState('')
  const [error, setError] = useState<string | null>(null)
  const libres = (posibles ?? []).filter((p) => !elegidos.some((e) => e.id === p.id))

  function mover(i: number, paso: -1 | 1) {
    const lista = [...elegidos]
    ;[lista[i], lista[i + paso]] = [lista[i + paso], lista[i]]
    setElegidos(lista)
  }
  async function enviar(e: FormEvent) {
    e.preventDefault()
    try {
      await api.solicitarFirma(doc.id, { firmantes: elegidos.map((x) => x.id), mensaje })
      onListo()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form className="obs-form" onSubmit={enviar} noValidate aria-label={`Solicitar firma de ${doc.nombre}`}>
      <label htmlFor={`firmante-${doc.id}`}>Agregar firmante (firman en este orden)</label>
      <select id={`firmante-${doc.id}`} value="" onChange={(e) => {
        const p = libres.find((x) => String(x.id) === e.target.value)
        if (p) setElegidos([...elegidos, p])
      }}>
        <option value="">Elige una cuenta de la empresa…</option>
        {libres.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.rut ? ` · ${p.rut}` : ''}</option>)}
      </select>
      {errorCarga && <span className="error" role="alert">{errorCarga}</span>}
      {elegidos.length > 0 && (
        <ol className="historial" aria-label="Firmantes en orden">
          {elegidos.map((p, i) => (
            <li key={p.id}>
              {i + 1}. {p.nombre}{' '}
              <button type="button" className="btn btn-sec btn-chico" disabled={i === 0} onClick={() => mover(i, -1)}
                aria-label={`Subir a ${p.nombre}`}>↑</button>{' '}
              <button type="button" className="btn btn-sec btn-chico" disabled={i === elegidos.length - 1} onClick={() => mover(i, 1)}
                aria-label={`Bajar a ${p.nombre}`}>↓</button>{' '}
              <button type="button" className="btn btn-sec btn-chico" onClick={() => setElegidos(elegidos.filter((x) => x.id !== p.id))}
                aria-label={`Quitar a ${p.nombre}`}>Quitar</button>
            </li>
          ))}
        </ol>
      )}
      <label htmlFor={`mensaje-firma-${doc.id}`}>Mensaje para los firmantes (opcional)</label>
      <textarea id={`mensaje-firma-${doc.id}`} rows={2} value={mensaje} onChange={(e) => setMensaje(e.target.value)} />
      {error && <span className="error" role="alert">{error}</span>}
      <div className="acciones">
        <button type="submit" className="btn btn-chico" disabled={!elegidos.length}>Enviar solicitud</button>
        <button type="button" className="btn btn-sec btn-chico" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}

function ListaSolicitudes({ doc, onCambio }: { doc: Documento; onCambio(): void }) {
  const api = useApi()
  const usuario = useUsuario()
  const [nueva, setNueva] = useState(false)
  const cargar = useCallback(() => api.solicitudesDeDocumento(doc.id), [api, doc.id])
  const { datos, error, cargando, recargar } = useCarga(cargar, doc.estado)
  if (cargando) return <p className="vacia">Cargando firmas…</p>
  if (error) return <span className="error" role="alert">{error}</span>
  const lista = datos ?? []
  const abierta = lista.some((s) => s.estado === 'PENDIENTE' || s.estado === 'EN_CURSO')
  const puedeSolicitar = puedeCargarDocumentos(usuario.rol) && !!doc.fecha_carga && doc.origen !== 'FORMATO' && !abierta
  const cambio = () => { recargar(); onCambio() }
  return (
    <>
      {lista.length === 0 && !nueva && <p className="vacia">Sin solicitudes de firma.</p>}
      {lista.map((s) => <DetalleSolicitud key={s.id} s={s} onCambio={cambio} />)}
      {nueva ? (
        <NuevaSolicitud doc={doc} onCancelar={() => setNueva(false)} onListo={() => { setNueva(false); cambio() }} />
      ) : puedeSolicitar && (
        <button type="button" className="btn btn-sec btn-chico" onClick={() => setNueva(true)}
          aria-label={`Solicitar firma de ${doc.nombre}`}>✍ Solicitar firma</button>
      )}
    </>
  )
}

/** En la fila del documento: "Firmas" muestra el seguimiento y permite solicitar una firma a distancia. */
export function FirmasDocumento({ doc, onCambio }: { doc: Documento; onCambio(): void }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <>
      {' · '}
      <button type="button" className="btn-texto" onClick={() => setAbierto(!abierto)} aria-expanded={abierto}
        aria-label={`Firmas de ${doc.nombre}`}>
        {abierto ? 'Ocultar firmas' : 'Firmas'}
      </button>
      {abierto && <ListaSolicitudes doc={doc} onCambio={onCambio} />}
    </>
  )
}
