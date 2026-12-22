// Matriz de permisos por rol (RF_02), según la pauta SC-PAU-APP-01, sección 4.
import type { Rol, Usuario } from '../types'

export type Seccion = 'tareas' | 'dashboard' | 'formatos' | 'registros' | 'empresas' | 'usuarios' | 'documentos' | 'requisitos' | 'calendario' | 'faenas' | 'capacitaciones' | 'negativas' | 'bitacora' | 'por-firmar'

export const NOMBRE_ROL: Record<Rol, string> = {
  SUPER_ADMIN: 'Super administrador',
  ADMIN_CLIENTE: 'Administrador del cliente',
  SUPERVISOR: 'Supervisor',
  PREVENCIONISTA: 'Prevencionista',
  TRABAJADOR: 'Trabajador',
  REVISOR: 'Revisor / mandante',
}

// HR-18: la bandeja "Por firmar" es para todos los roles (cualquier cuenta de la empresa puede ser firmante).
export const PERMISOS: Record<Rol, Seccion[]> = {
  SUPER_ADMIN: ['dashboard', 'formatos', 'registros', 'empresas', 'usuarios', 'documentos', 'requisitos', 'calendario', 'faenas', 'capacitaciones', 'negativas', 'bitacora', 'por-firmar'],
  ADMIN_CLIENTE: ['dashboard', 'formatos', 'registros', 'usuarios', 'documentos', 'requisitos', 'calendario', 'faenas', 'capacitaciones', 'negativas', 'bitacora', 'por-firmar'],
  SUPERVISOR: ['tareas', 'dashboard', 'registros', 'documentos', 'calendario', 'faenas', 'capacitaciones', 'negativas', 'por-firmar'],
  PREVENCIONISTA: ['tareas', 'dashboard', 'registros', 'documentos', 'requisitos', 'calendario', 'faenas', 'capacitaciones', 'negativas', 'por-firmar'],
  TRABAJADOR: ['documentos', 'capacitaciones', 'negativas', 'por-firmar'],
  REVISOR: ['dashboard', 'documentos', 'requisitos', 'bitacora', 'por-firmar'],
}

export function puedeVer(rol: Rol, seccion: Seccion): boolean {
  return PERMISOS[rol].includes(seccion)
}

/** Aislamiento por empresa (RNF_02): solo el super administrador ve otras empresas. */
export function puedeAccederEmpresa(usuario: Usuario, empresaId: number): boolean {
  return usuario.rol === 'SUPER_ADMIN' || usuario.empresa_id === empresaId
}

/** Los formatos son comunes a todas las empresas: solo Santi Consultores los modifica (crear, versionar, publicar). */
export function puedeEditarFormatos(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN'
}

/** Quién puede validar registros (bandeja de revisión). */
export function puedeValidar(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE' || rol === 'PREVENCIONISTA'
}

export function seccionInicial(rol: Rol): Seccion {
  return PERMISOS[rol][0]
}

/** Quién deja observaciones en los documentos (el revisor y quienes validan). */
export function puedeObservar(rol: Rol): boolean {
  return rol === 'REVISOR' || puedeValidar(rol)
}

/** Quién sube documentos escaneados a las carpetas. */
export function puedeCargarDocumentos(rol: Rol): boolean {
  return rol !== 'TRABAJADOR' && rol !== 'REVISOR'
}

/** Quién crea, edita y desactiva usuarios (RF_04). */
export function puedeGestionarUsuarios(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE'
}

/** Quién crea, renombra y elimina carpetas (RF_05; pauta: carpetas editables). */
export function puedeGestionarCarpetas(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE'
}

/** Roles que puede asignar cada administrador: el del cliente no puede crear administradores (sin escalar privilegios). */
export function rolesAsignables(rol: Rol): Rol[] {
  if (rol === 'SUPER_ADMIN') return ['SUPER_ADMIN', 'ADMIN_CLIENTE', 'SUPERVISOR', 'PREVENCIONISTA', 'TRABAJADOR', 'REVISOR']
  if (rol === 'ADMIN_CLIENTE') return ['SUPERVISOR', 'PREVENCIONISTA', 'TRABAJADOR', 'REVISOR']
  return []
}

/** RF_07: quién define los requisitos que exige cada mandante. */
export function puedeDefinirRequisitos(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE'
}

/** RF_13 CA1: quién crea faenas. El supervisor también, y queda asignado a las que crea (solo edita esas). */
export function puedeCrearFaenas(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE' || rol === 'PREVENCIONISTA' || rol === 'SUPERVISOR'
}

/** RF_02 CA4 (HR-03): quién asigna supervisores a las faenas. El supervisor solo ve las asignaciones de sus faenas. */
export function puedeAsignarSupervisores(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE' || rol === 'PREVENCIONISTA'
}

/** RF_13: quién programa tareas en el calendario de faena. */
/** RF_13 CA2 (HR-27): el supervisor también programa, en sus faenas asignadas. */
export function puedeProgramarTareas(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'ADMIN_CLIENTE' || rol === 'PREVENCIONISTA' || rol === 'SUPERVISOR'
}

/** RF_09 CA1 (HR-37): quién crea capacitaciones y ve la respuesta correcta de su prueba. */
export function puedeEditarCapacitaciones(rol: Rol): boolean {
  return rol === 'SUPER_ADMIN' || rol === 'PREVENCIONISTA'
}

/** RF_09 CA2 (HR-38): quién registra una capacitación realizada en faena (los que llenan formatos en terreno). */
export function puedeRegistrarCapacitaciones(rol: Rol): boolean {
  return rol === 'SUPERVISOR' || rol === 'PREVENCIONISTA'
}

/** RF_15 CA1 (HR-40): quién registra una negativa. El trabajador, solo la propia; el supervisor, en sus faenas. */
export function puedeRegistrarNegativas(rol: Rol): boolean {
  return rol === 'TRABAJADOR' || rol === 'SUPERVISOR'
}

/** RF_15 CA3 (HR-41): solo el prevencionista evalúa y resuelve. */
export function puedeResolverNegativas(rol: Rol): boolean {
  return rol === 'PREVENCIONISTA'
}
