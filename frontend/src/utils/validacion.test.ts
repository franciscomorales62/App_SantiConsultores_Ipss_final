import type { Campo } from '../types'
import { clave, estaVacio, resultadoChecklist, validarRegistro, valoresIniciales } from './validacion'

const sna: Campo = {
  id: 'ver', etiqueta: 'Verificación', tipo: 'sna', obligatorio: true, no_exige_evidencia: true,
  items: ['Guarda', 'Cable', 'Extintor'], criticos: ['Guarda', 'Cable'],
}
const tabla: Campo = {
  id: 'asist', etiqueta: 'Asistentes', tipo: 'tabla', obligatorio: true, min_filas: 1,
  columnas: [
    { id: 'trabajador', etiqueta: 'Trabajador', tipo: 'trabajador', obligatorio: true },
    { id: 'firma', etiqueta: 'Firma', tipo: 'firma', obligatorio: true },
  ],
}

describe('estaVacio', () => {
  it('detecta vacíos por tipo', () => {
    expect(estaVacio({ ...sna }, { Guarda: 'SI' })).toBe(true)
    expect(estaVacio(sna, { Guarda: 'SI', Cable: 'NA', Extintor: 'NO' })).toBe(false)
    expect(estaVacio({ id: 'x', etiqueta: 'x', tipo: 'checklist', obligatorio: true }, [])).toBe(true)
    expect(estaVacio({ id: 'x', etiqueta: 'x', tipo: 'numero', obligatorio: true }, 0)).toBe(false)
    expect(estaVacio({ id: 'x', etiqueta: 'x', tipo: 'texto', obligatorio: true }, '')).toBe(true)
  })
})

describe('validarRegistro (reglas del formato)', () => {
  it('exige los campos obligatorios con mensajes según el tipo', () => {
    const campos: Campo[] = [
      { id: 'tema', etiqueta: 'Tema', tipo: 'texto', obligatorio: true },
      { id: 'obs', etiqueta: 'Obs', tipo: 'texto_largo', obligatorio: false },
      { id: 'firma', etiqueta: 'Firma', tipo: 'firma', obligatorio: true },
      sna,
    ]
    expect(validarRegistro(campos, { tema: '', obs: '', firma: null, ver: {} })).toEqual({
      tema: 'Campo obligatorio', firma: 'Falta la firma', ver: 'Responde todos los ítems',
    })
  })

  it('valida rangos numéricos y cantidad mínima de fotos', () => {
    const campos: Campo[] = [
      { id: 'avance', etiqueta: 'Avance', tipo: 'numero', obligatorio: true, min: 0, max: 100 },
      { id: 'fotos', etiqueta: 'Fotos', tipo: 'foto', obligatorio: true, min_fotos: 2 },
    ]
    expect(validarRegistro(campos, { avance: 120, fotos: ['a'] })).toEqual({ avance: 'Máximo 100', fotos: 'Se requieren al menos 2 fotos' })
    expect(validarRegistro(campos, { avance: -1, fotos: ['a', 'b'] })).toEqual({ avance: 'Mínimo 0' })
    expect(validarRegistro(campos, { avance: 'abc', fotos: ['a', 'b'] })).toEqual({ avance: 'Debe ser un número' })
    expect(validarRegistro(campos, { avance: 50, fotos: ['a', 'b'] })).toEqual({})
  })

  it('en tablas exige el mínimo de filas y valida cada celda', () => {
    expect(validarRegistro([tabla], { asist: [] })).toEqual({ asist: 'Agrega al menos una fila' })
    expect(validarRegistro([{ ...tabla, min_filas: 3 }], { asist: [] })).toEqual({ asist: 'Agrega al menos 3 filas' })
    expect(validarRegistro([tabla], { asist: [{ trabajador: '1', firma: null }] })).toEqual({ 'asist.0.firma': 'Falta la firma' })
    expect(validarRegistro([tabla], { asist: [{ trabajador: '1', firma: 'data:x' }] })).toEqual({})
  })

  it('un trabajador no puede aparecer dos veces en la misma lista de asistentes', () => {
    const filas = [{ trabajador: '1', firma: 'data:x' }, { trabajador: '2', firma: 'data:x' }, { trabajador: '1', firma: 'data:x' }]
    expect(validarRegistro([tabla], { asist: filas })).toEqual({ 'asist.2.trabajador': 'Este trabajador ya está en la lista' })
  })

  it('regla de la pauta: si una respuesta es No, exige observación y foto', () => {
    const conNo = { ver: { Guarda: 'SI', Cable: 'NO', Extintor: 'SI' } } as const
    expect(validarRegistro([sna], { ...conNo })).toEqual({
      [clave.obs('ver')]: 'Hay ítems en NO: describe la observación',
      [clave.fotos('ver')]: 'Hay ítems en NO: agrega una foto de evidencia',
    })
    expect(validarRegistro([sna], { ...conNo, [clave.obs('ver')]: 'Cable dañado', [clave.fotos('ver')]: ['f'] })).toEqual({})
    // Sin la regla activada no se exige evidencia
    expect(validarRegistro([{ ...sna, no_exige_evidencia: false }], { ...conNo })).toEqual({})
  })
})

describe('resultadoChecklist (CL-HER-05)', () => {
  it('APTO, OBS o NO APTO según los ítems críticos', () => {
    expect(resultadoChecklist(sna, { Guarda: 'SI', Cable: 'SI', Extintor: 'NA' })).toBe('APTO')
    expect(resultadoChecklist(sna, { Guarda: 'SI', Cable: 'SI', Extintor: 'NO' })).toBe('OBS')
    expect(resultadoChecklist(sna, { Guarda: 'NO', Cable: 'SI', Extintor: 'SI' })).toBe('NO_APTO')
    expect(resultadoChecklist(sna, null)).toBe('APTO')
  })
})

describe('valoresIniciales', () => {
  it('prepara cada tipo y precarga la nómina en la asistencia', () => {
    const campos: Campo[] = [
      { id: 't', etiqueta: 't', tipo: 'texto', obligatorio: false },
      { id: 'n', etiqueta: 'n', tipo: 'numero', obligatorio: false },
      { id: 'c', etiqueta: 'c', tipo: 'checklist', obligatorio: false },
      { id: 's', etiqueta: 's', tipo: 'sna', obligatorio: false },
      { ...tabla, precargar_nomina: true },
      { ...tabla, id: 'otra' },
    ]
    expect(valoresIniciales(campos, [{ id: 4 }, { id: 9 }])).toEqual({
      t: '', n: null, c: [], s: {},
      asist: [{ trabajador: '4', firma: null }, { trabajador: '9', firma: null }],
      otra: [],
    })
  })
})

describe('campo de escaneo (captura E)', () => {
  const escaneo: Campo = { id: 'doc', etiqueta: 'Documento', tipo: 'escaneo', obligatorio: true, min_fotos: 2 }
  it('exige el documento y el mínimo configurado', () => {
    expect(validarRegistro([escaneo], { doc: [] })).toEqual({ doc: 'Campo obligatorio' })
    expect(validarRegistro([escaneo], { doc: ['a.pdf'] })).toEqual({ doc: 'Se requieren al menos 2 documentos' })
    expect(validarRegistro([escaneo], { doc: ['a.pdf', 'b.pdf'] })).toEqual({})
    expect(valoresIniciales([escaneo])).toEqual({ doc: [] })
  })
})
