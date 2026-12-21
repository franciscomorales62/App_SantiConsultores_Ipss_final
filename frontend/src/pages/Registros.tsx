import { useCallback, useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeValidar } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import { NOMBRE_ESTADO_REGISTRO } from '../utils/formatos'

/**
 * Bandeja de revisión (pauta, etapa 4). HR-21 (H-10): aprobar y rechazar se hace en el detalle de cada registro,
 * después de ver su contenido.
 */
export function Registros() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(() => Promise.all([api.listarRegistros(usuario), api.listarFormatos()]), [api, usuario])
  const { datos, error, cargando } = useCarga(cargar)
  const [errorAccion, setErrorAccion] = useState<string | null>(null)
  const validador = puedeValidar(usuario.rol)
  const navegar = useNavigate()

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  // H-24: el backend ya entrega los más recientes primero.
  const [lista, formatos] = datos!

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
              {usuario.rol !== 'TRABAJADOR' && (
                <div className="acciones">
                  {validador && r.estado === 'ENVIADO' ? (
                    <button className="btn btn-chico" onClick={() => navegar(`/registros/${r.id}`)} aria-label={`Revisar el registro ${r.id}`}>Revisar y validar</button>
                  ) : (
                    <button className="btn btn-sec btn-chico" onClick={() => navegar(`/registros/${r.id}`)} aria-label={`Ver el registro ${r.id}`}>Ver registro</button>
                  )}
                  <button className="btn btn-sec btn-chico" aria-label={`Descargar PDF del registro ${r.id}`}
                    onClick={() => api.descargarArchivo(`/api/registros/${r.id}/pdf/`, `${r.codigo}_folio${String(r.id).padStart(6, '0')}.pdf`)
                      .catch((e) => setErrorAccion((e as Error).message))}>
                    ⬇ Descargar PDF
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
