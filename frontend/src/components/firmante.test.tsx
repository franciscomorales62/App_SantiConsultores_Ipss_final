import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { vi } from 'vitest'
import type { Campo, Trabajador, ValorCampo } from '../types'
import { validarRegistro, type Valores } from '../utils/validacion'
import { FormularioFormato } from './FormularioFormato'

// RF_10 CA3 (HR-17): el supervisor elige al trabajador de la nómina de su faena y verifica su cédula en persona.
const tabla: Campo = {
  id: 'asistentes', etiqueta: 'Asistentes', tipo: 'tabla', obligatorio: true, min_filas: 1,
  columnas: [
    { id: 'trabajador', etiqueta: 'Trabajador', tipo: 'trabajador', obligatorio: true },
    { id: 'firma', etiqueta: 'Firma', tipo: 'firma', obligatorio: true },
  ],
}
const nomina: Trabajador[] = [
  { id: 7, empresa_id: 1, servicio_id: 1, nombre: 'Ana Díaz', rut: '11.111.111-1', cargo: 'Rigger', activo: true },
]

function Formulario() {
  const [valores, setValores] = useState<Valores>({ asistentes: [{ trabajador: null, firma: null }] })
  return (
    <FormularioFormato campos={[tabla]} valores={valores} errores={{}} nomina={nomina}
      onCambio={(id: string, v: ValorCampo) => setValores((x) => ({ ...x, [id]: v }))} />
  )
}

describe('Firmante presencial (RF_10 CA3, HR-17)', () => {
  it('no deja firmar la fila hasta elegir al trabajador, y muestra quién firma en el canvas', async () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never
    const user = userEvent.setup()
    render(<Formulario />)
    expect(screen.getByRole('button', { name: /Firmar/ })).toBeDisabled()
    expect(screen.getByText('Elige primero al trabajador que firma en esta fila.')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Trabajador 1'), '7')
    await user.click(screen.getByRole('button', { name: /Firmar/ }))
    expect(screen.getByText('Ana Díaz (RUT 11.111.111-1)')).toBeInTheDocument()
    expect(screen.getByText(/Verifica su cédula de identidad antes de que firme/)).toBeInTheDocument()
  })

  it('una fila con firma y sin trabajador no se puede enviar', () => {
    const errores = validarRegistro([tabla], { asistentes: [{ trabajador: '', firma: 'data:image/png;base64,AAAA' }] })
    expect(errores['asistentes.0.trabajador']).toBe('Elige al trabajador que firma en esta fila')
  })
})
