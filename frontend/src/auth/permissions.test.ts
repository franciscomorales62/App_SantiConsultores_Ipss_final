import type { Usuario } from '../types'
import { PERMISOS, puedeAccederEmpresa, puedeEditarFormatos, puedeValidar, puedeVer, seccionInicial } from './permissions'

const admin: Usuario = { id: 1, nombre: 'A', correo: 'a@a.cl', rol: 'SUPER_ADMIN', empresa_id: null }
const adminCliente: Usuario = { id: 2, nombre: 'G', correo: 'g@g.cl', rol: 'ADMIN_CLIENTE', empresa_id: 1 }

describe('matriz de permisos (RF_02, pauta sección 4)', () => {
  it('solo el super administrador gestiona clientes', () => {
    for (const rol of Object.keys(PERMISOS) as (keyof typeof PERMISOS)[]) {
      expect(puedeVer(rol, 'empresas')).toBe(rol === 'SUPER_ADMIN')
    }
  })

  it('los administradores configuran formatos; el resto no', () => {
    expect(puedeEditarFormatos('SUPER_ADMIN')).toBe(true)
    expect(puedeEditarFormatos('ADMIN_CLIENTE')).toBe(false)
    expect(puedeEditarFormatos('SUPERVISOR')).toBe(false)
    expect(puedeVer('SUPERVISOR', 'formatos')).toBe(false)
  })

  it('el prevencionista valida registros, el supervisor no', () => {
    expect(puedeValidar('PREVENCIONISTA')).toBe(true)
    expect(puedeValidar('SUPERVISOR')).toBe(false)
    expect(puedeValidar('REVISOR')).toBe(false)
  })

  it('cada rol entra a su sección principal', () => {
    expect(seccionInicial('SUPERVISOR')).toBe('tareas')
    expect(seccionInicial('TRABAJADOR')).toBe('documentos')
    expect(seccionInicial('REVISOR')).toBe('dashboard')
    expect(puedeVer('TRABAJADOR', 'dashboard')).toBe(false)
  })
})

describe('aislamiento por empresa (RNF_02)', () => {
  it('el super administrador accede a cualquier empresa', () => {
    expect(puedeAccederEmpresa(admin, 1)).toBe(true)
    expect(puedeAccederEmpresa(admin, 99)).toBe(true)
  })
  it('un usuario de empresa solo accede a la suya', () => {
    expect(puedeAccederEmpresa(adminCliente, 1)).toBe(true)
    expect(puedeAccederEmpresa(adminCliente, 2)).toBe(false)
  })
})
