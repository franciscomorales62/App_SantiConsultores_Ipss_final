import type { EstadoDocumento } from '../types'
import { CLASE_ESTADO, ETIQUETA_ESTADO } from '../utils/cumplimiento'

export function EstadoBadge({ estado }: { estado: EstadoDocumento }) {
  return <span className={`badge ${CLASE_ESTADO[estado]}`}>{ETIQUETA_ESTADO[estado]}</span>
}
