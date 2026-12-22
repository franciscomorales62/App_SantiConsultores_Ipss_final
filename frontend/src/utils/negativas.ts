import type { ResolucionNegativa } from '../types'

/** RF_15 CA3 (HR-41): textos de la resolución, iguales a los del servidor. */
export const TEXTO_RESOLUCION: Record<ResolucionNegativa, string> = {
  DETENIDA: 'Tarea detenida',
  MODIFICADA: 'Tarea modificada',
  REANUDADA: 'Tarea reanudada con medidas adicionales',
}
