import { useCallback, useState } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeCargarDocumentos } from '../auth/permissions'
import { DetalleSolicitud, EstadoSolicitud } from '../components/SolicitudesFirma'
import { FirmaPad } from '../components/campos/FirmaPad'
import { useCarga } from '../hooks/useCarga'
import { EVENTO_POR_FIRMAR } from '../hooks/usePorFirmar'
import type { SolicitudFirma } from '../types'

/** Un documento que me toca firmar: verlo, firmarlo en el canvas o rechazarlo con motivo. */
function PorFirmarItem({ s, onListo }: { s: SolicitudFirma; onListo(texto: string): void }) {
  const api = useApi()
  const [firma, setFirma] = useState<string | null>(null)
  const [rechazando, setRechazando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const yo = s.firmantes.find((f) => f.estado === 'POR_FIRMAR')

  async function responder(accion: () => Promise<SolicitudFirma>, texto: string) {
    try {
      await accion()
      onListo(texto)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <li className="tarjeta" aria-label={`Por firmar: ${s.documento}`}>
      <div className="doc-fila">
        <span>
          <strong>{s.documento}</strong>
          <small>
            Pedida por {s.creada_por} el {new Date(s.creada).toLocaleString('es-CL')}
            {yo ? ` · firmas en el lugar ${yo.orden} de ${s.firmantes.length}` : ''}
          </small>
        </span>
        <EstadoSolicitud estado={s.estado} />
      </div>
      {s.mensaje && <p className="sub-claro">«{s.mensaje}»</p>}
      {s.archivo && (
        <button type="button" className="btn-texto" aria-label={`Ver ${s.documento}`}
          onClick={() => api.descargarArchivo(s.archivo!, s.documento).catch((e) => setError((e as Error).message))}>
          ⇩ Ver el documento antes de firmar
        </button>
      )}
      {rechazando ? (
        <div className="rechazo">
          <label htmlFor={`motivo-firma-${s.id}`}>Motivo del rechazo</label>
          <textarea id={`motivo-firma-${s.id}`} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          {error && <span className="error" role="alert">{error}</span>}
          <div className="acciones">
            <button type="button" className="btn btn-chico btn-peligro"
              onClick={() => responder(() => api.rechazarSolicitud(s.id, motivo), `Rechazaste firmar "${s.documento}".`)}>
              Confirmar rechazo
            </button>
            <button type="button" className="btn btn-sec btn-chico" onClick={() => setRechazando(false)}>Cancelar</button>
          </div>
        </div>
      ) : (
        <>
          <FirmaPad valor={firma} onCambio={setFirma} etiqueta={s.documento} />
          {error && <span className="error" role="alert">{error}</span>}
          <div className="acciones">
            <button type="button" className="btn btn-chico" disabled={!firma}
              onClick={() => responder(() => api.firmarSolicitud(s.id, firma!), `Firmaste "${s.documento}".`)}>
              Firmar documento
            </button>
            <button type="button" className="btn btn-sec btn-chico" onClick={() => { setRechazando(true); setMotivo('') }}>
              Rechazar
            </button>
          </div>
        </>
      )}
    </li>
  )
}

function Enviadas() {
  const api = useApi()
  const cargar = useCallback(() => api.solicitudesEnviadas(), [api])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  if (cargando) return <p className="vacia">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  if (!datos?.length) return <p className="vacia">No has enviado solicitudes de firma.</p>
  return (
    <ul className="lista-alertas" aria-label="Solicitudes enviadas">
      {datos.map((s) => (
        <li key={s.id} className="tarjeta">
          <strong>{s.documento}</strong>
          <DetalleSolicitud s={s} onCambio={recargar} />
        </li>
      ))}
    </ul>
  )
}

/** RF_10 CA2 (HR-18): bandeja "Por firmar" de la propia cuenta y seguimiento de las solicitudes enviadas. */
export function PorFirmar() {
  const api = useApi()
  const usuario = useUsuario()
  const [aviso, setAviso] = useState<string | null>(null)
  const cargar = useCallback(() => api.porFirmar(), [api])
  const { datos, error, cargando, recargar } = useCarga(cargar)

  return (
    <section>
      <div className="cabecera">
        <h1>Por firmar</h1>
      </div>
      <p className="sub-claro">
        Documentos que te piden firmar. Firmas con tu sesión: la firma queda registrada con tu nombre, la fecha y la hora.
      </p>
      {aviso && <p className="aviso aviso-ok" role="status">{aviso}</p>}
      {cargando && <p>Cargando…</p>}
      {error && <p className="error">{error}</p>}
      {datos && datos.length === 0 && <p className="vacia">No tienes documentos por firmar.</p>}
      {datos && datos.length > 0 && (
        <ul className="lista-alertas">
          {datos.map((s) => (
            <PorFirmarItem key={s.id} s={s} onListo={(texto) => {
              setAviso(texto)
              recargar()
              window.dispatchEvent(new Event(EVENTO_POR_FIRMAR))
            }} />
          ))}
        </ul>
      )}
      {puedeCargarDocumentos(usuario.rol) && (
        <>
          <h2>Solicitudes que enviaste</h2>
          <Enviadas />
        </>
      )}
    </section>
  )
}
