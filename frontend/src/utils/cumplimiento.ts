// Indicador de cumplimiento (RF_11) a partir del estado documental que calcula el servidor (RF_07, HR-09).
import type { Documento, EstadoDocumento } from '../types'

export interface ResumenCumplimiento {
  total: number
  vigentes: number
  porVencer: number
  vencidos: number
  /** Esperan validación o son requeridos sin cargar. */
  pendientes: number
  rechazados: number
  /** Porcentaje de documentos obligatorios vigentes o por vencer (0-100). */
  porcentaje: number
  semaforo: 'VERDE' | 'AMARILLO' | 'ROJO'
}

export function resumirCumplimiento(docs: Documento[]): ResumenCumplimiento {
  const obligatorios = docs.filter((d) => d.obligatorio)
  const r = { total: obligatorios.length, vigentes: 0, porVencer: 0, vencidos: 0, pendientes: 0, rechazados: 0 }
  for (const d of obligatorios) {
    if (d.estado === 'VIGENTE') r.vigentes++
    else if (d.estado === 'POR_VENCER') r.porVencer++
    else if (d.estado === 'VENCIDO') r.vencidos++
    else if (d.estado === 'RECHAZADO') r.rechazados++
    else r.pendientes++
  }
  const porcentaje = r.total === 0 ? 100 : Math.round(((r.vigentes + r.porVencer) / r.total) * 100)
  return { ...r, porcentaje, semaforo: semaforo(porcentaje) }
}

export function semaforo(porcentaje: number): 'VERDE' | 'AMARILLO' | 'ROJO' {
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
