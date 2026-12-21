import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeValidar } from '../auth/permissions'
import { VerificarIntegridad } from '../components/VerificarIntegridad'
import { VistaRegistro } from '../components/VistaRegistro'
import { useCarga } from '../hooks/useCarga'
import type { EstadoRegistro } from '../types'
import { NOMBRE_ESTADO_REGISTRO } from '../utils/formatos'

const fechaHora = (iso: string) => {
  const f = new Date(iso)
  const dos = (n: number) => String(n).padStart(2, '0')
  return `${dos(f.getDate())}-${dos(f.getMonth() + 1)}-${f.getFullYear()} ${dos(f.getHours())}:${dos(f.getMinutes())}`
}
const folio = (id: number) => String(id).padStart(6, '0')

/** HR-21 (H-10): el validador revisa el contenido del registro (valores, fotos, firmas y huella) antes de aprobar. */
export function RegistroDetalle() {
  const { id } = useParams()
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(() => api.obtenerRegistro(Number(id)), [api, id])
  const { datos: r, error, cargando, recargar } = useCarga(cargar, id)
  const [rechazando, setRechazando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [errorAccion, setErrorAccion] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)

  async function validar(estado: Exclude<EstadoRegistro, 'ENVIADO'>) {
    setErrorAccion(null)
    try {
      await api.validarRegistro(Number(id), estado, motivo)
      setRechazando(false)
      setHecho(estado === 'APROBADO' ? 'Registro aprobado.' : 'Registro rechazado.')
      recargar()
    } catch (e) {
      setErrorAccion((e as Error).message)
    }
  }

  const volver = <Link to="/registros" className="enlace">← Registros</Link>
  if (cargando) return <p className="cargando">Cargando…</p>
  if (error || !r) return <section><h1>Registro no disponible</h1><p className="error">{error}</p>{volver}</section>
  const validable = puedeValidar(usuario.rol) && r.estado === 'ENVIADO'

  return (
    <section className="llenado">
      {volver}
      <header className="encabezado-formato">
        <div>
          <span className="eyebrow">{r.codigo} · Versión {r.version} · Folio {folio(r.id)}</span>
          <h1>{r.formato}</h1>
          <span className={`badge reg-${r.estado.toLowerCase()}`}>{NOMBRE_ESTADO_REGISTRO[r.estado]}</span>
        </div>
        <dl>
          <dt>Faena</dt><dd>{r.servicio ?? '—'}</dd>
          <dt>Registró</dt><dd>{r.enviado_por}</dd>
          <dt>Fecha</dt><dd>{r.automaticos.fecha} {r.automaticos.hora}</dd>
          {r.automaticos.gps && <><dt>GPS</dt><dd>{r.automaticos.gps}</dd></>}
          {r.validado_por && <><dt>Validó</dt><dd>{r.validado_por}{r.fecha_validacion && ` · ${fechaHora(r.fecha_validacion)}`}</dd></>}
          {r.hash_sha256 && <><dt>SHA-256</dt><dd><span title={r.hash_sha256}>{r.hash_sha256.slice(0, 16)}…{r.hash_sha256.slice(-8)}</span></dd></>}
        </dl>
      </header>
      {/* La misma separación entre bloques que los campos del formulario. */}
      <div className="formato-campos">
        {hecho && <p className="aviso aviso-ok" role="status">{hecho}</p>}
        {r.estado === 'RECHAZADO' && r.motivo && <p className="aviso aviso-error">Rechazado: {r.motivo}</p>}
        {r.estado === 'ENVIADO' && r.pendientes.length > 0 && (
          // RF_10 CA2 (HR-19): hasta que cada trabajador firme desde su sesión, el registro no se aprueba.
          <p className="ayuda">
            {r.pendientes.length === 1 ? 'Falta 1 firma' : `Faltan ${r.pendientes.length} firmas`} de trabajadores que firman desde su sesión
            ({r.pendientes.map((p) => p.trabajador ?? 'sin nombre').join(', ')}).
            {validable && ' Podrás aprobarlo cuando firmen.'}
          </p>
        )}

        <VistaRegistro detalle={r} />

        <div className="tarjeta">
          <VerificarIntegridad registro={r}>
            <button className="btn btn-sec btn-chico" aria-label={`Descargar PDF del registro ${r.id}`}
              onClick={() => api.descargarArchivo(`/api/registros/${r.id}/pdf/`, `${r.codigo}_folio${folio(r.id)}.pdf`)
                .catch((e) => setErrorAccion((e as Error).message))}>
              ⬇ Descargar PDF
            </button>
          </VerificarIntegridad>
        </div>

        {errorAccion && <p className="error" role="alert">{errorAccion}</p>}
        {validable && (
          rechazando ? (
            <div className="tarjeta rechazo">
              <label htmlFor="motivo-rechazo">Motivo del rechazo</label>
              <textarea id="motivo-rechazo" rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
              <div className="acciones">
                <button className="btn btn-chico btn-peligro" onClick={() => validar('RECHAZADO')}>Confirmar rechazo</button>
                <button className="btn btn-sec btn-chico" onClick={() => setRechazando(false)}>Cancelar</button>
              </div>
            </div>
          ) : (
            <div className="barra-envio">
              <button className="btn btn-sec" onClick={() => { setRechazando(true); setMotivo('') }}>Rechazar</button>
              <button className="btn" onClick={() => validar('APROBADO')} disabled={r.pendientes.length > 0}>Aprobar</button>
            </div>
          )
        )}
      </div>
    </section>
  )
}
