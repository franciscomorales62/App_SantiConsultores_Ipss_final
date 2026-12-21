import { describe, expect, it } from 'vitest'
import { CLASE_ESTADO, ESTADOS_DOCUMENTO, ETIQUETA_ESTADO, semaforo } from './cumplimiento'

describe('semáforo de cumplimiento (RF_11 CA2)', () => {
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
