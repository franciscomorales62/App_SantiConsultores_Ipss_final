import { calcularDv, formatearRut, limpiarRut, validarRut } from './rut'

describe('RUT chileno', () => {
  it('limpia puntos, guion y pasa la K a mayúscula', () => {
    expect(limpiarRut('12.345.678-k')).toBe('12345678K')
  })

  it('calcula el dígito verificador, incluidos 0 y K', () => {
    expect(calcularDv('76543210')).toBe('3')
    expect(calcularDv('11111111')).toBe('1')
    expect(calcularDv('10000013')).toBe('K')
    expect(calcularDv('10000004')).toBe('0')
  })

  it.each(['76.543.210-3', '765432103', '10.000.013-k'])('acepta %s', (rut) => {
    expect(validarRut(rut)).toBe(true)
  })

  it.each(['76.543.210-4', '', '1-9', 'abc', '123456789012-3'])('rechaza %s', (rut) => {
    expect(validarRut(rut)).toBe(false)
  })

  it('formatea con puntos y guion', () => {
    expect(formatearRut('765432103')).toBe('76.543.210-3')
    expect(formatearRut('1')).toBe('1')
  })
})
