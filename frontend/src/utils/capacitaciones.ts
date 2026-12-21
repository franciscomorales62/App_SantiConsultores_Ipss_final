import type { TipoCapacitacion } from '../types'

export const TEXTO_TIPO_CAPACITACION: Record<TipoCapacitacion, string> = { CAPACITACION: 'Capacitación', REINDUCCION: 'Reinducción' }

/** "2026-12-21" → "21-12-2026" (sin pasar por Date, que la correría un día según la zona horaria). */
export const fechaCorta = (iso: string) => iso.split('-').reverse().join('-')
