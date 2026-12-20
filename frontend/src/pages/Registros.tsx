import { useCallback, useState, type CSSProperties } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeValidar } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import { VerificarIntegridad } from '../components/VerificarIntegridad'
import type { EstadoRegistro, Registro } from '../types'
import { NOMBRE_ESTADO_REGISTRO } from '../utils/formatos'

/** Bandeja de revisión (pauta, etapa 4): aprobar o rechazar registros con motivo. */
export function Registros() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(() => Promise.all([api.listarRegistros(usuario), api.listarFormatos()]), [api, usuario])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const [rechazando, setRechazando] = useState<number | null>(null)
  const [motivo, setMotivo] = useState('')
  const [errorAccion, setErrorAccion] = useState<string | null>(null)
  const validador = puedeValidar(usuario.rol)

  async function validar(r: Registro, estado: Exclude<EstadoRegistro, 'ENVIADO'>) {
    setErrorAccion(null)
    try {
      await api.validarRegistro(r.id, estado, motivo)
      setRechazando(null)
      setMotivo('')
      recargar()
    } catch (e) {
      setErrorAccion((e as Error).message)
    }
  }

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [registros, formatos] = datos!
  const lista = [...registros].reverse()

  return (
    <section>
      <h1>{validador ? 'Bandeja de revisión' : 'Mis registros'}</h1>
      {lista.length === 0 && <p className="sub-claro">Todavía no hay registros. Se crean al llenar un formato desde “Tareas del día”.</p>}
      {errorAccion && <p className="error" role="alert">{errorAccion}</p>}
      <ul className="registros">
        {lista.map((r, i) => {
          const f = formatos.find((x) => x.id === r.formato_id)
          return (
            <li key={r.id} className="tarjeta registro" style={{ '--i': i } as CSSProperties}>
              <div className="registro-cab">
                <div>
                  <span className="eyebrow">{r.codigo} · v{r.version}</span>
                  <strong>{f?.nombre}</strong>
                  <small>{r.automaticos.fecha} {r.automaticos.hora} · {r.automaticos.usuario}</small>
                </div>
                <span className={`badge reg-${r.estado.toLowerCase()}`}>{NOMBRE_ESTADO_REGISTRO[r.estado]}</span>
              </div>
              {r.estado === 'ENVIADO' && !!r.firmas_pendientes && (
                // RF_10 CA2 (HR-19): hasta que cada trabajador firme desde su sesión, el registro no se aprueba.
                <p className="ayuda">
                  {r.firmas_pendientes === 1 ? 'Falta 1 firma' : `Faltan ${r.firmas_pendientes} firmas`} de trabajadores que firman desde su sesión.
                  {validador && ' Podrás aprobarlo cuando firmen.'}
                </p>
              )}
              {validador && r.estado === 'ENVIADO' && (
                rechazando === r.id ? (
                  <div className="rechazo">
                    <label htmlFor={`motivo-${r.id}`}>Motivo del rechazo</label>
                    <textarea id={`motivo-${r.id}`} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                    <div className="acciones">
                      <button className="btn btn-chico btn-peligro" onClick={() => validar(r, 'RECHAZADO')}>Confirmar rechazo</button>
                      <button className="btn btn-sec btn-chico" onClick={() => setRechazando(null)}>Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <div className="acciones">
                    <button className="btn btn-chico" onClick={() => validar(r, 'APROBADO')} disabled={!!r.firmas_pendientes}>Aprobar</button>
                    <button className="btn btn-sec btn-chico" onClick={() => { setRechazando(r.id); setMotivo('') }}>Rechazar</button>
                  </div>
                )
              )}
              {usuario.rol !== 'TRABAJADOR' && (
                <VerificarIntegridad registro={r}>
                  <button className="btn btn-sec btn-chico" aria-label={`Descargar PDF del registro ${r.id}`}
                    onClick={() => api.descargarArchivo(`/api/registros/${r.id}/pdf/`, `${r.codigo}_folio${String(r.id).padStart(6, '0')}.pdf`)
                      .catch((e) => setErrorAccion((e as Error).message))}>
                    ⬇ Descargar PDF
                  </button>
                </VerificarIntegridad>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
