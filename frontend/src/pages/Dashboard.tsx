import { useCallback, type CSSProperties } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { EstadoBadge } from '../components/EstadoBadge'
import { useCarga } from '../hooks/useCarga'
import type { GrupoCumplimiento } from '../types'

const TEXTO_SEMAFORO = { VERDE: 'Al día', AMARILLO: 'Con alertas', ROJO: 'Crítico' }

/** Tarjeta con el porcentaje que calcula el servidor (HR-23). Sin requisitos no hay porcentaje ni semáforo. */
export function Indicador({ g, i }: { g: GrupoCumplimiento; i: number }) {
  const color = g.semaforo ? ` semaforo-${g.semaforo.toLowerCase()}` : ''
  return (
    <div className={`tarjeta indicador${color}`} style={{ '--i': i } as CSSProperties}>
      <div className="indicador-cab">
        <h3>{g.nombre}</h3>
        <span className="semaforo-txt"><i className="punto" />{g.semaforo ? TEXTO_SEMAFORO[g.semaforo] : 'Sin requisitos'}</span>
      </div>
      {g.porcentaje === null ? (
        <div className="porcentaje" aria-label="Sin documentos exigidos">—</div>
      ) : (
        <div className="porcentaje" aria-label={`Cumplimiento ${g.porcentaje} por ciento`}>{g.porcentaje}%</div>
      )}
      <div className="barra-progreso"><span style={{ width: `${g.porcentaje ?? 0}%` }} /></div>
      <ul className="conteos">
        <li><b>{g.vigentes}</b> vigentes</li>
        <li><b>{g.por_vencer}</b> por vencer</li>
        <li><b>{g.vencidos}</b> vencidos</li>
        <li><b>{g.pendientes}</b> pendientes</li>
        <li><b>{g.rechazados}</b> rechazados</li>
        <li><b>{g.cumplidos}</b> de {g.requeridos} exigidos</li>
      </ul>
    </div>
  )
}

/** RF_11: dashboard de cumplimiento con semáforo y tareas pendientes. El porcentaje viene del servidor (HR-23). */
export function Dashboard() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(
    () => Promise.all([api.obtenerCumplimiento('empresa'), api.listarDocumentos(usuario)]),
    [api, usuario],
  )
  const { datos, error, cargando } = useCarga(cargar)

  if (cargando) return <p>Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [cumplimiento, documentos] = datos!

  const pendientes = documentos
    .filter((d) => d.obligatorio && d.estado !== 'VIGENTE')
    .sort((a, b) => (a.fecha_vencimiento ?? '').localeCompare(b.fecha_vencimiento ?? ''))
  const nombreEmpresa = (id: number) => cumplimiento.grupos.find((g) => g.empresa_id === id)?.nombre ?? '—'

  return (
    <section>
      <h1>Cumplimiento documental</h1>
      <div className="grilla">
        {cumplimiento.grupos.filter((g) => g.activa !== false).map((g, i) => <Indicador key={g.clave} i={i} g={g} />)}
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
