import { useCallback, type CSSProperties } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { EstadoBadge } from '../components/EstadoBadge'
import { useCarga } from '../hooks/useCarga'
import { resumirCumplimiento, type ResumenCumplimiento } from '../utils/cumplimiento'

const TEXTO_SEMAFORO = { VERDE: 'Al día', AMARILLO: 'Con alertas', ROJO: 'Crítico' }

function Indicador({ titulo, r, i }: { titulo: string; r: ResumenCumplimiento; i: number }) {
  return (
    <div className={`tarjeta indicador semaforo-${r.semaforo.toLowerCase()}`} style={{ '--i': i } as CSSProperties}>
      <div className="indicador-cab">
        <h3>{titulo}</h3>
        <span className="semaforo-txt"><i className="punto" />{TEXTO_SEMAFORO[r.semaforo]}</span>
      </div>
      <div className="porcentaje" aria-label={`Cumplimiento ${r.porcentaje} por ciento`}>{r.porcentaje}%</div>
      <div className="barra-progreso"><span style={{ width: `${r.porcentaje}%` }} /></div>
      <ul className="conteos">
        <li><b>{r.vigentes}</b> vigentes</li>
        <li><b>{r.porVencer}</b> por vencer</li>
        <li><b>{r.vencidos}</b> vencidos</li>
        <li><b>{r.pendientes}</b> pendientes</li>
        <li><b>{r.rechazados}</b> rechazados</li>
      </ul>
    </div>
  )
}

/** RF_11: dashboard de cumplimiento con semáforo y tareas pendientes. */
export function Dashboard() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(
    () => Promise.all([api.listarEmpresas(usuario), api.listarDocumentos(usuario)]),
    [api, usuario],
  )
  const { datos, error, cargando } = useCarga(cargar)

  if (cargando) return <p>Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [empresas, documentos] = datos!

  const pendientes = documentos
    .filter((d) => d.obligatorio && d.estado !== 'VIGENTE')
    .sort((a, b) => (a.fecha_vencimiento ?? '').localeCompare(b.fecha_vencimiento ?? ''))
  const nombreEmpresa = (id: number) => empresas.find((e) => e.id === id)?.nombre ?? '—'

  return (
    <section>
      <h1>Cumplimiento documental</h1>
      <div className="grilla">
        {empresas.filter((e) => e.activo).map((e, i) => (
          <Indicador key={e.id} i={i} titulo={e.nombre} r={resumirCumplimiento(documentos.filter((d) => d.empresa_id === e.id))} />
        ))}
      </div>

      <h2>Pendientes ({pendientes.length})</h2>
      {pendientes.length === 0 ? (
        <p>No hay documentos pendientes.</p>
      ) : (
        <div className="tabla-scroll">
          <table>
            <thead>
              <tr><th>Documento</th><th>Trabajador</th>{usuario.rol === 'SUPER_ADMIN' && <th>Empresa</th>}<th>Vence</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {pendientes.map((d, i) => (
                <tr key={d.id} className="fila-entra" style={{ '--i': i } as CSSProperties}>
                  <td>{d.nombre}</td>
                  <td>{d.trabajador}</td>
                  {usuario.rol === 'SUPER_ADMIN' && <td>{nombreEmpresa(d.empresa_id)}</td>}
                  <td>{d.fecha_vencimiento ?? '—'}</td>
                  <td><EstadoBadge estado={d.estado} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
