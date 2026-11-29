// Cálculo del estado documental (RF_07) y del indicador de cumplimiento (RF_11).
import type { Documento, EstadoDocumento } from '../types'

/** Días antes del vencimiento en que un documento pasa a "por vencer". */
export const DIAS_AVISO = 30

const MS_DIA = 24 * 60 * 60 * 1000

export function estadoDocumento(doc: Documento, hoy: Date = new Date()): EstadoDocumento {
  if (!doc.fecha_carga) return 'FALTANTE'
  if (!doc.fecha_vencimiento) return 'VIGENTE'
  const vence = new Date(doc.fecha_vencimiento + 'T00:00:00')
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  const dias = Math.round((vence.getTime() - base.getTime()) / MS_DIA)
  if (dias < 0) return 'VENCIDO'
  if (dias <= DIAS_AVISO) return 'POR_VENCER'
  return 'VIGENTE'
}

export interface ResumenCumplimiento {
  total: number
  vigentes: number
  porVencer: number
  vencidos: number
  faltantes: number
  /** Porcentaje de documentos obligatorios vigentes o por vencer (0-100). */
  porcentaje: number
  semaforo: 'VERDE' | 'AMARILLO' | 'ROJO'
}

export function resumirCumplimiento(docs: Documento[], hoy: Date = new Date()): ResumenCumplimiento {
  const obligatorios = docs.filter((d) => d.obligatorio)
  const r = { total: obligatorios.length, vigentes: 0, porVencer: 0, vencidos: 0, faltantes: 0 }
  for (const d of obligatorios) {
    const e = estadoDocumento(d, hoy)
    if (e === 'VIGENTE') r.vigentes++
    else if (e === 'POR_VENCER') r.porVencer++
    else if (e === 'VENCIDO') r.vencidos++
    else r.faltantes++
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
  FALTANTE: 'Faltante',
}
