import { describe, expect, it } from 'vitest'
import type { Documento, EstadoDocumento } from '../types'
import { CLASE_ESTADO, ESTADOS_DOCUMENTO, ETIQUETA_ESTADO, resumirCumplimiento, semaforo } from './cumplimiento'

function doc(estado: EstadoDocumento, parcial: Partial<Documento> = {}): Documento {
  return {
    id: 1, empresa_id: 1, nombre: 'Doc', departamento: 'RRHH', carpeta: 'C', trabajador: 'T',
    fecha_carga: '2026-01-01', fecha_vencimiento: null, obligatorio: true, estado, ...parcial,
  }
}

describe('resumirCumplimiento (RF_11) con el estado del servidor (HR-09)', () => {
  it('sin documentos obligatorios queda en 100 % y verde', () => {
    const r = resumirCumplimiento([doc('PENDIENTE', { obligatorio: false })])
    expect(r).toMatchObject({ total: 0, porcentaje: 100, semaforo: 'VERDE' })
  })

  it('cuenta cada estado; pendientes y rechazados no suman', () => {
    const r = resumirCumplimiento([doc('VIGENTE'), doc('POR_VENCER'), doc('VENCIDO'), doc('PENDIENTE'), doc('RECHAZADO')])
    expect(r).toEqual({ total: 5, vigentes: 1, porVencer: 1, vencidos: 1, pendientes: 1, rechazados: 1, porcentaje: 40, semaforo: 'ROJO' })
  })

  it('aplica los umbrales del semáforo', () => {
    expect(semaforo(90)).toBe('VERDE')
    expect(semaforo(89)).toBe('AMARILLO')
    expect(semaforo(70)).toBe('AMARILLO')
    expect(semaforo(69)).toBe('ROJO')
  })
})

describe('estados de documento', () => {
  it('cada estado tiene etiqueta y una clase existente', () => {
    expect(ESTADOS_DOCUMENTO).toEqual(['VIGENTE', 'POR_VENCER', 'VENCIDO', 'PENDIENTE', 'RECHAZADO'])
    for (const e of ESTADOS_DOCUMENTO) {
      expect(ETIQUETA_ESTADO[e]).toBeTruthy()
      expect(CLASE_ESTADO[e]).toMatch(/^(badge|reg)-/)
    }
  })
})
