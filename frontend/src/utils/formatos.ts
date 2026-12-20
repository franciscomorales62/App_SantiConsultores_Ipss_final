// Utilidades de presentación y de agenda de los formatos.
import type { Captura, EstadoFormato, EstadoRegistro, Formato, Frecuencia, Registro, Servicio } from '../types'

export const NOMBRE_FRECUENCIA: Record<Frecuencia, string> = {
  DIARIA: 'Diaria',
  SEMANAL: 'Semanal',
  MENSUAL: 'Mensual',
  POR_EVENTO: 'Por evento',
  POR_TAREA: 'Por tarea',
  POR_INGRESO: 'Por ingreso',
  POR_SERVICIO: 'Por servicio',
  SEGUN_PROGRAMA: 'Según programa',
}

export const NOMBRE_CAPTURA: Record<Captura, string> = { F: 'Formulario', E: 'Escaneo', Fo: 'Foto', Fi: 'Firma' }

export const NOMBRE_ESTADO_FORMATO: Record<EstadoFormato, string> = {
  SIN_CONFIGURAR: 'Sin configurar',
  BORRADOR: 'Borrador',
  PUBLICADO: 'Publicado',
  PAUSADO: 'Pausado',
  RETIRADO: 'Retirado',
}

export const NOMBRE_ESTADO_REGISTRO: Record<EstadoRegistro, string> = {
  ENVIADO: 'Por revisar',
  APROBADO: 'Aprobado',
  RECHAZADO: 'Rechazado',
}

export function hoyIso(fecha = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())}`
}

export function horaActual(fecha = new Date()): string {
  return fecha.toTimeString().slice(0, 5)
}

export type EstadoTarea = 'HECHA' | 'PENDIENTE' | 'ATRASADA' | 'A_DEMANDA'

export interface Tarea {
  formato: Formato
  estado: EstadoTarea
  registrosHoy: number
}

/**
 * Tareas del día del supervisor: los formatos publicados.
 * Los diarios son pendientes hasta que haya un registro hoy; si pasó la hora límite, atrasados.
 * Los de otras frecuencias quedan disponibles "a demanda".
 */
export function tareasDelDia(formatos: Formato[], registros: Registro[], usuarioId: number, ahora = new Date()): Tarea[] {
  const hoy = hoyIso(ahora)
  const hora = horaActual(ahora)
  return formatos
    .filter((f) => f.estado === 'PUBLICADO')
    .map((formato) => {
      const registrosHoy = registros.filter(
        (r) => r.formato_id === formato.id && r.usuario_id === usuarioId && r.automaticos.fecha === hoy,
      ).length
      let estado: EstadoTarea = 'A_DEMANDA'
      if (formato.frecuencia === 'DIARIA') {
        if (registrosHoy > 0) estado = 'HECHA'
        else estado = formato.hora_limite && hora > formato.hora_limite ? 'ATRASADA' : 'PENDIENTE'
      } else if (registrosHoy > 0) estado = 'HECHA'
      return { formato, estado, registrosHoy }
    })
    .sort((a, b) => orden(a.estado) - orden(b.estado))
}

function orden(e: EstadoTarea) {
  return { ATRASADA: 0, PENDIENTE: 1, A_DEMANDA: 2, HECHA: 3 }[e]
}

/** RF_08 CA5 (HR-14): hay un registro de hoy de ese formato con resultado NO APTO (calculado por el servidor). */
export function astNoAptoHoy(registros: Registro[], formatoId: number, ahora = new Date()): boolean {
  const hoy = hoyIso(ahora)
  return registros.some((r) => r.formato_id === formatoId && r.automaticos.fecha === hoy && r.automaticos.resultado === 'NO_APTO')
}

/** Porcentaje de tareas diarias cumplidas hoy. */
export function avanceDiario(tareas: Tarea[]): number {
  const diarias = tareas.filter((t) => t.formato.frecuencia === 'DIARIA')
  if (!diarias.length) return 100
  return Math.round((diarias.filter((t) => t.estado === 'HECHA').length / diarias.length) * 100)
}

/** RF_02 CA4: faenas activas de la empresa donde la cuenta registra (al supervisor el backend ya le entrega solo las suyas). */
export function faenasParaRegistrar(servicios: Servicio[], empresaId: number | null): Servicio[] {
  return servicios.filter((s) => s.activa && s.empresa_id === empresaId)
}
