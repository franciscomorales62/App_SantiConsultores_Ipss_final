import type { Carpeta, Departamento, Documento, EstadoDocumento } from '../types'

export const NOMBRE_DEPTO: Record<Departamento, string> = {
  PRP: 'Prevención de Riesgos',
  RRHH: 'RRHH y Relaciones Laborales',
  OPE: 'Operaciones',
  ADM: 'Administración General',
}

/** Agrupa por departamento y carpeta (RF_05). Con `carpetas`, también aparecen las carpetas vacías. */
export function agruparDocumentos(docs: Documento[], carpetas: Carpeta[] = []) {
  const grupos = new Map<Departamento, Map<string, Documento[]>>()
  for (const c of [...carpetas].sort((a, b) => a.orden - b.orden)) {
    const m = grupos.get(c.departamento) ?? new Map<string, Documento[]>()
    if (!m.has(c.nombre)) m.set(c.nombre, [])
    grupos.set(c.departamento, m)
  }
  for (const d of docs) {
    const carpetas = grupos.get(d.departamento) ?? new Map<string, Documento[]>()
    carpetas.set(d.carpeta, [...(carpetas.get(d.carpeta) ?? []), d])
    grupos.set(d.departamento, carpetas)
  }
  return grupos
}

export interface FiltrosExtra {
  tipo?: string
  /** RF_05 CA3 (HR-08): id de la faena, o `sin` para los documentos de la empresa sin faena. */
  faena?: string
  /** RF_07 CA6 (HR-09): estados elegidos (vacío: todos). */
  estados?: EstadoDocumento[]
  /** Rango de fecha de carga, en formato AAAA-MM-DD (ambos extremos incluidos). */
  desde?: string
  hasta?: string
}

export function filtrarDocumentos(docs: Documento[], texto: string, depto: Departamento | '', extra: FiltrosExtra = {}) {
  const t = texto.trim().toLowerCase()
  return docs.filter(
    (d) =>
      (!depto || d.departamento === depto) &&
      (!t || `${d.nombre} ${d.trabajador} ${d.carpeta} ${d.tipo ?? ''}`.toLowerCase().includes(t)) &&
      (!extra.tipo || d.tipo === extra.tipo) &&
      (!extra.faena || (extra.faena === 'sin' ? d.servicio_id == null : d.servicio_id === Number(extra.faena))) &&
      (!extra.estados?.length || extra.estados.includes(d.estado)) &&
      (!extra.desde || (!!d.fecha_carga && d.fecha_carga >= extra.desde)) &&
      (!extra.hasta || (!!d.fecha_carga && d.fecha_carga <= extra.hasta)),
  )
}

/** Tipos de documento presentes, para el filtro (RF_05). */
export function tiposDocumento(docs: Documento[]) {
  return [...new Set(docs.map((d) => d.tipo).filter((t): t is string => !!t))].sort()
}
