import type { Campo, Formato } from '../types'
import { agregarVersion, crearCampo, idDesdeEtiqueta, lineas, moverCampo, validarConfiguracion, versionActual } from './constructor'
import { formatosIniciales } from '../api/mock/formatos'

const texto = (id: string): Campo => ({ id, etiqueta: id, tipo: 'texto', obligatorio: false })

describe('constructor de formatos', () => {
  it('genera identificadores sin tildes ni repetidos', () => {
    expect(idDesdeEtiqueta('Fecha de reposición', [])).toBe('fecha_de_reposicion')
    expect(idDesdeEtiqueta('Tema', ['tema', 'tema_2'])).toBe('tema_3')
    expect(idDesdeEtiqueta('¿¡!?', [])).toBe('campo')
  })

  it('crea campos con valores por defecto según el tipo', () => {
    expect(crearCampo('lista', []).opciones).toHaveLength(2)
    expect(crearCampo('sna', []).items).toEqual(['Ítem 1'])
    expect(crearCampo('foto', []).min_fotos).toBe(1)
    expect(crearCampo('tabla', []).columnas?.[0].tipo).toBe('trabajador')
    expect(crearCampo('texto', ['texto_corto']).id).toBe('texto_corto_2')
  })

  it('mueve campos sin salirse de los bordes', () => {
    const c = [texto('a'), texto('b'), texto('c')]
    expect(moverCampo(c, 0, 1).map((x) => x.id)).toEqual(['b', 'a', 'c'])
    expect(moverCampo(c, 2, -1).map((x) => x.id)).toEqual(['a', 'c', 'b'])
    expect(moverCampo(c, 0, -1)).toBe(c)
    expect(moverCampo(c, 2, 1)).toBe(c)
  })

  it('valida la configuración antes de guardar', () => {
    expect(validarConfiguracion({ codigo: 'SC-PRP-INS-01', nombre: 'Inspección' }, [texto('a')])).toEqual([])
    const errores = validarConfiguracion({ codigo: 'PRP-1', nombre: ' ' }, [])
    expect(errores).toHaveLength(3)
    expect(validarConfiguracion({ codigo: 'SC-OPE-FOT-01', nombre: 'x' }, [
      { id: 'l', etiqueta: 'Lista', tipo: 'lista', obligatorio: true, opciones: [' '] },
      { id: 's', etiqueta: 'Check', tipo: 'sna', obligatorio: true, items: [] },
      { id: 't', etiqueta: 'Tabla', tipo: 'tabla', obligatorio: true, columnas: [] },
      { id: 'n', etiqueta: 'Num', tipo: 'numero', obligatorio: true, min: 5, max: 1 },
      { id: 'n', etiqueta: '', tipo: 'texto', obligatorio: true },
    ])).toEqual([
      '"Lista" necesita opciones', '"Check" necesita al menos un ítem', '"Tabla" necesita columnas',
      '"Num": el mínimo es mayor que el máximo', 'Hay un campo sin etiqueta', 'El identificador "n" está repetido',
    ])
  })

  it('cada guardado crea una versión nueva y conserva las anteriores', () => {
    const sinConfigurar = formatosIniciales().find((f) => f.estado === 'SIN_CONFIGURAR') as Formato
    expect(versionActual(sinConfigurar)).toBeNull()
    const v1 = agregarVersion(sinConfigurar, [texto('a')], 'Admin', '2026-11-15T10:00:00Z')
    expect(v1.estado).toBe('BORRADOR')
    const v2 = agregarVersion({ ...v1, estado: 'PUBLICADO' }, [texto('a'), texto('b')], 'Admin')
    expect(v2.estado).toBe('PUBLICADO')
    expect(v2.versiones.map((v) => [v.version, v.campos.length])).toEqual([[1, 1], [2, 2]])
  })

  it('convierte opciones entre texto y lista', () => {
    expect(lineas.aLista(' A \n\nB\n')).toEqual(['A', 'B'])
    expect(lineas.aTexto(['A', 'B'])).toBe('A\nB')
    expect(lineas.aTexto()).toBe('')
  })

  it('el catálogo inicial trae los 6 formatos de la Ola 1 publicados y válidos', () => {
    const ola1 = formatosIniciales().filter((f) => f.ola === 1)
    expect(ola1.map((f) => f.codigo)).toEqual(['SC-PRP-CHA-01', 'SC-PRP-AST-01', 'SC-PRP-CHK-01', 'SC-PRP-EPP-01', 'SC-RRHH-ASI-01', 'SC-OPE-RDA-01'])
    for (const f of ola1) {
      expect(f.estado).toBe('PUBLICADO')
      expect(validarConfiguracion(f, versionActual(f)!.campos)).toEqual([])
    }
    expect(formatosIniciales()).toHaveLength(24)
  })
})
