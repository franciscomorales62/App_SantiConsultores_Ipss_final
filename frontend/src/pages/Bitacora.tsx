import { useCallback, useState } from 'react'
import { useApi } from '../api/ApiContext'
import { useCarga } from '../hooks/useCarga'

/** RF_12: bitácora de auditoría (solo lectura; el backend impide modificarla). */
export function Bitacora() {
  const api = useApi()
  const cargar = useCallback(() => api.listarBitacora(), [api])
  const { datos, error, cargando } = useCarga(cargar)
  const [filtro, setFiltro] = useState('')

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const f = filtro.trim().toLowerCase()
  const lista = datos!.filter((b) => !f || `${b.usuario} ${b.accion} ${b.objeto} ${b.detalle}`.toLowerCase().includes(f))

  return (
    <section>
      <h1>Bitácora de auditoría</h1>
      <p className="sub-claro">Registro inmodificable de ingresos, cargas, registros, validaciones y cambios. Últimas 500 acciones.</p>
      <div className="filtros">
        <label>Buscar<input value={filtro} placeholder="usuario, acción o detalle" onChange={(e) => setFiltro(e.target.value)} /></label>
      </div>
      <div className="tabla-scroll">
        <table>
          <thead><tr><th>Fecha</th><th>Usuario</th><th>Rol</th><th>Acción</th><th>Objeto</th><th>Detalle</th></tr></thead>
          <tbody>
            {lista.map((b) => (
              <tr key={b.id}>
                <td>{new Date(b.fecha).toLocaleString('es-CL')}</td>
                <td>{b.usuario}</td>
                <td>{b.rol || '—'}</td>
                <td><b>{b.accion}</b></td>
                <td>{b.objeto}{b.objeto_id ? ` #${b.objeto_id}` : ''}</td>
                <td>{b.detalle || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lista.length === 0 && <p className="sub-claro">Sin acciones registradas.</p>}
    </section>
  )
}
