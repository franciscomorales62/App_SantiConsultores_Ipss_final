// Estados documentales (RF_07, HR-09). El porcentaje de cumplimiento (RF_11) lo calcula el servidor (HR-23,
// `/api/cumplimiento/`); el semáforo de aquí lo usa la demo sin servidor.
import type { EstadoDocumento, Semaforo } from '../types'

/** Umbrales de RF_11 CA2: verde ≥ 90 %, amarillo de 70 % a 89 %, rojo < 70 %. */
export function semaforo(porcentaje: number): Semaforo {
  if (porcentaje >= 90) return 'VERDE'
  if (porcentaje >= 70) return 'AMARILLO'
  return 'ROJO'
}

export const ETIQUETA_ESTADO: Record<EstadoDocumento, string> = {
  VIGENTE: 'Vigente',
  POR_VENCER: 'Por vencer',
  VENCIDO: 'Vencido',
  PENDIENTE: 'Pendiente',
  RECHAZADO: 'Rechazado',
}

/** Clases existentes: las del semáforo y, para pendiente y rechazado, las de los registros (enviado y rechazado). */
export const CLASE_ESTADO: Record<EstadoDocumento, string> = {
  VIGENTE: 'badge-vigente',
  POR_VENCER: 'badge-por_vencer',
  VENCIDO: 'badge-vencido',
  PENDIENTE: 'reg-enviado',
  RECHAZADO: 'reg-rechazado',
}

/** Orden de los estados en el filtro de documentos (RF_07 CA6). */
export const ESTADOS_DOCUMENTO = Object.keys(ETIQUETA_ESTADO) as EstadoDocumento[]
