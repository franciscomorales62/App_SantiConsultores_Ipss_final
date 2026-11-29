import type { EstadoDocumento } from '../types'
import { ETIQUETA_ESTADO } from '../utils/cumplimiento'

export function EstadoBadge({ estado }: { estado: EstadoDocumento }) {
  return <span className={`badge badge-${estado.toLowerCase()}`}>{ETIQUETA_ESTADO[estado]}</span>
}
