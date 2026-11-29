import type { Documento } from '../types'
import { estadoDocumento, resumirCumplimiento, semaforo } from './cumplimiento'

const HOY = new Date(2026, 10, 15) // 15-11-2026

function doc(parcial: Partial<Documento>): Documento {
  return {
    id: 1, empresa_id: 1, nombre: 'Doc', departamento: 'RRHH', carpeta: 'C', trabajador: 'T',
    fecha_carga: '2026-01-01', fecha_vencimiento: null, obligatorio: true, ...parcial,
  }
}

describe('estadoDocumento (RF_07)', () => {
  it('sin carga es FALTANTE', () => {
    expect(estadoDocumento(doc({ fecha_carga: null }), HOY)).toBe('FALTANTE')
  })
  it('sin vencimiento es VIGENTE', () => {
    expect(estadoDocumento(doc({}), HOY)).toBe('VIGENTE')
  })
  it('vencido ayer es VENCIDO', () => {
    expect(estadoDocumento(doc({ fecha_vencimiento: '2026-11-14' }), HOY)).toBe('VENCIDO')
  })
  it('vence hoy o dentro de 30 días es POR_VENCER', () => {
    expect(estadoDocumento(doc({ fecha_vencimiento: '2026-11-15' }), HOY)).toBe('POR_VENCER')
    expect(estadoDocumento(doc({ fecha_vencimiento: '2026-12-15' }), HOY)).toBe('POR_VENCER')
  })
  it('vence en 31 días o más es VIGENTE', () => {
    expect(estadoDocumento(doc({ fecha_vencimiento: '2026-12-16' }), HOY)).toBe('VIGENTE')
  })
})

describe('resumirCumplimiento (RF_11)', () => {
  it('sin documentos obligatorios queda en 100 % y verde', () => {
    const r = resumirCumplimiento([doc({ obligatorio: false, fecha_carga: null })], HOY)
    expect(r).toMatchObject({ total: 0, porcentaje: 100, semaforo: 'VERDE' })
  })

  it('cuenta cada estado y calcula el porcentaje', () => {
    const r = resumirCumplimiento(
      [
        doc({}),
        doc({ fecha_vencimiento: '2026-11-20' }),
        doc({ fecha_vencimiento: '2026-11-01' }),
        doc({ fecha_carga: null }),
      ],
      HOY,
    )
    expect(r).toEqual({ total: 4, vigentes: 1, porVencer: 1, vencidos: 1, faltantes: 1, porcentaje: 50, semaforo: 'ROJO' })
  })

  it('aplica los umbrales del semáforo', () => {
    expect(semaforo(90)).toBe('VERDE')
    expect(semaforo(89)).toBe('AMARILLO')
    expect(semaforo(70)).toBe('AMARILLO')
    expect(semaforo(69)).toBe('ROJO')
  })
})
