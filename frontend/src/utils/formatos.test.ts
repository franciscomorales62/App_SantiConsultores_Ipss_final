import type { Formato, Registro } from '../types'
import { formatosIniciales } from '../api/mock/formatos'
import { avanceDiario, horaActual, hoyIso, tareasDelDia } from './formatos'

const AHORA = new Date(2026, 10, 15, 9, 30) // 15-11-2026 09:30

function registro(formato: Formato, usuario_id = 3, fecha = '2026-11-15'): Registro {
  return {
    id: 1, formato_id: formato.id, codigo: formato.codigo, version: 1, empresa_id: 1, servicio_id: 1, usuario_id, valores: {},
    automaticos: { fecha, hora: '08:00', usuario: 'S', dispositivo: 'x', version_formato: 1, gps: null }, estado: 'ENVIADO',
  }
}

describe('tareas del día', () => {
  const formatos = formatosIniciales()
  const charla = formatos.find((f) => f.codigo === 'SC-PRP-CHA-01')!
  const epp = formatos.find((f) => f.codigo === 'SC-PRP-EPP-01')!
  const reporte = formatos.find((f) => f.codigo === 'SC-OPE-RDA-01')!

  it('formatea fecha y hora locales', () => {
    expect(hoyIso(AHORA)).toBe('2026-11-15')
    expect(horaActual(AHORA)).toBe('09:30')
  })

  it('solo muestra formatos publicados', () => {
    const tareas = tareasDelDia(formatos, [], 3, AHORA)
    expect(tareas).toHaveLength(7)  // ola 1 y la inspección (HR-15)
    expect(tareasDelDia(formatos.map((f) => ({ ...f, estado: 'PAUSADO' as const })), [], 3, AHORA)).toHaveLength(0)
  })

  it('marca atrasadas, pendientes, a demanda y hechas, en ese orden', () => {
    const tareas = tareasDelDia(formatos, [registro(reporte), registro(epp)], 3, AHORA)
    const estado = (f: Formato) => tareas.find((t) => t.formato.id === f.id)!.estado
    expect(estado(charla)).toBe('ATRASADA') // límite 09:00
    expect(estado(reporte)).toBe('HECHA')
    expect(estado(epp)).toBe('HECHA')
    expect(tareas[0].estado).toBe('ATRASADA')
    expect(tareas[tareas.length - 1].estado).toBe('HECHA')
  })

  it('no cuenta registros de otro usuario ni de otro día', () => {
    const tareas = tareasDelDia(formatos, [registro(charla, 99), registro(charla, 3, '2026-11-14')], 3, AHORA)
    expect(tareas.find((t) => t.formato.id === charla.id)!.estado).toBe('ATRASADA')
    expect(tareasDelDia(formatos, [], 3, new Date(2026, 10, 15, 7, 0)).find((t) => t.formato.id === charla.id)!.estado).toBe('PENDIENTE')
  })

  it('calcula el avance de los formatos diarios', () => {
    expect(avanceDiario(tareasDelDia(formatos, [registro(charla), registro(reporte)], 3, AHORA))).toBe(40)
    expect(avanceDiario([])).toBe(100)
  })
})
