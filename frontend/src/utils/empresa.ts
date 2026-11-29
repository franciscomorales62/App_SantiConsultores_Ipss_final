import type { EmpresaInput } from '../types'
import { validarRut } from './rut'

/** Validación del formulario de empresa (RF_03). Devuelve un error por campo. */
export function validarFormularioEmpresa(d: EmpresaInput): Record<string, string> {
  const errores: Record<string, string> = {}
  if (!d.nombre.trim()) errores.nombre = 'Ingresa el nombre'
  if (!validarRut(d.rut)) errores.rut = 'RUT inválido'
  if (d.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.correo)) errores.correo = 'Correo inválido'
  return errores
}
