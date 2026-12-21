import type { ResultadoPrueba } from '../types'

const INSIGNIA: Record<ResultadoPrueba, [string, string]> = {
  PENDIENTE: ['por_vencer', 'Prueba pendiente'], APROBADO: ['vigente', 'Aprobado'], REPROBADO: ['vencido', 'Reprobado'],
}

export function InsigniaResultado({ resultado, puntaje }: { resultado: ResultadoPrueba; puntaje: number | null }) {
  const [clase, texto] = INSIGNIA[resultado]
  return <span className={`badge badge-${clase}`}>{texto}{puntaje !== null && ` · ${puntaje} %`}</span>
}
