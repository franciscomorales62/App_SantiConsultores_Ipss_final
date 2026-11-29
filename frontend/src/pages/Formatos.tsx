import { useCallback, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeEditarFormatos } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Departamento } from '../types'
import { versionActual } from '../utils/constructor'
import { NOMBRE_DEPTO } from '../utils/documentos'
import { NOMBRE_CAPTURA, NOMBRE_ESTADO_FORMATO, NOMBRE_FRECUENCIA } from '../utils/formatos'

/** Inventario de formatos por ola (pauta, sección 3). */
export function Formatos() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(() => api.listarFormatos(), [api])
  const { datos, error, cargando } = useCarga(cargar)
  const [ola, setOla] = useState<0 | 1 | 2 | 3>(0)
  const [depto, setDepto] = useState<Departamento | ''>('')

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const formatos = datos!
  const lista = formatos.filter((f) => (!ola || f.ola === ola) && (!depto || f.departamento === depto))
  const publicados = formatos.filter((f) => f.estado === 'PUBLICADO').length

  return (
    <section>
      <div className="cabecera">
        <div>
          <h1>Formatos</h1>
          <p className="sub-claro">{publicados} de {formatos.length} publicados · Los formatos se configuran aquí, sin programar.</p>
        </div>
        {puedeEditarFormatos(usuario.rol) && <Link className="btn" to="/formatos/nuevo">+ Nuevo formato</Link>}
      </div>

      <div className="filtros">
        <div className="segmentos" role="tablist" aria-label="Ola">
          {([0, 1, 2, 3] as const).map((o) => (
            <button key={o} role="tab" aria-selected={ola === o} className={ola === o ? 'activo' : ''} onClick={() => setOla(o)}>
              {o === 0 ? 'Todas' : `Ola ${o}`}
            </button>
          ))}
        </div>
        <select value={depto} onChange={(e) => setDepto(e.target.value as Departamento | '')} aria-label="Departamento">
          <option value="">Todos los departamentos</option>
          {Object.entries(NOMBRE_DEPTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      <div className="tabla-scroll">
        <table>
          <thead>
            <tr><th>Código</th><th>Formato</th><th>Captura</th><th>Frecuencia</th><th>Ola</th><th>Versión</th><th>Estado</th></tr>
          </thead>
          <tbody>
            {lista.map((f, i) => (
              <tr key={f.id} style={{ '--i': i } as CSSProperties}>
                <td><code>{f.codigo}</code>{f.codigo_ref && <small className="ref">{f.codigo_ref}</small>}</td>
                <td><Link to={`/formatos/${f.id}`} className="enlace-fila">{f.nombre}</Link></td>
                <td>{f.captura.map((c) => <span key={c} className="cap" title={NOMBRE_CAPTURA[c]}>{c}</span>)}</td>
                <td>{NOMBRE_FRECUENCIA[f.frecuencia]}</td>
                <td>{f.ola}</td>
                <td>{versionActual(f) ? `v${versionActual(f)!.version}` : '—'}</td>
                <td><span className={`badge est-${f.estado.toLowerCase()}`}>{NOMBRE_ESTADO_FORMATO[f.estado]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
