import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { vi } from 'vitest'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO, RUT_EMPRESA_DEMO } from '../api/mock/data'
import type { Campo, Trabajador, ValorCampo } from '../types'
import { FIRMA_PENDIENTE, validarRegistro, type Valores } from '../utils/validacion'
import { FormularioFormato } from './FormularioFormato'

// RF_10 CA2 (HR-19): el trabajador con cuenta que no está presente firma su fila después, desde su sesión.
const tabla: Campo = {
  id: 'asistentes', etiqueta: 'Asistentes', tipo: 'tabla', obligatorio: true, min_filas: 1,
  columnas: [
    { id: 'trabajador', etiqueta: 'Trabajador', tipo: 'trabajador', obligatorio: true },
    { id: 'firma', etiqueta: 'Firma', tipo: 'firma', obligatorio: true },
  ],
}
const nomina: Trabajador[] = [
  { id: 7, empresa_id: 1, servicio_id: 1, nombre: 'Ana Díaz', rut: '11.111.111-1', cargo: 'Rigger', activo: true, con_cuenta: true },
  { id: 8, empresa_id: 1, servicio_id: 1, nombre: 'Beto Soto', rut: '12.222.222-2', cargo: 'Soldador', activo: true, con_cuenta: false },
]
let ultimo: Valores = {}

function Formulario() {
  const [valores, setValores] = useState<Valores>({ asistentes: [{ trabajador: null, firma: null }] })
  function cambiar(id: string, v: ValorCampo) {
    ultimo = { ...valores, [id]: v }
    setValores(ultimo)
  }
  return <FormularioFormato campos={[tabla]} valores={valores} errores={{}} nomina={nomina} onCambio={cambiar} />
}

const FIRMA = 'data:image/png;base64,iVBORw0KGgo='
const sesion = async (api: ReturnType<typeof crearMockApi>, correo: string) =>
  (await api.login(correo, CLAVE_DEMO, RUT_EMPRESA_DEMO[correo])).usuario

describe('Firma posterior desde la sesión del trabajador (RF_10 CA2, HR-19)', () => {
  it('solo se ofrece a quien tiene cuenta, y se puede volver a firmar aquí', async () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never
    const user = userEvent.setup()
    render(<Formulario />)
    const opcion = 'Firma 1: firmará desde su sesión'
    expect(screen.queryByRole('button', { name: opcion })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Trabajador 1'), '8')
    expect(screen.queryByRole('button', { name: opcion })).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Trabajador 1'), '7')
    await user.click(screen.getByRole('button', { name: opcion }))
    expect(screen.getByText(/Ana Díaz firmará desde su sesión/)).toBeInTheDocument()
    expect((ultimo.asistentes as Record<string, ValorCampo>[])[0].firma).toBe(FIRMA_PENDIENTE)
    expect(validarRegistro([tabla], ultimo)).toEqual({})

    // Si cambia a alguien sin cuenta, la firma deja de estar pendiente.
    await user.selectOptions(screen.getByLabelText('Trabajador 1'), '8')
    expect((ultimo.asistentes as Record<string, ValorCampo>[])[0].firma).toBeNull()
    await user.selectOptions(screen.getByLabelText('Trabajador 1'), '7')
    await user.click(screen.getByRole('button', { name: opcion }))
    await user.click(screen.getByRole('button', { name: '✍ Firmar aquí' }))
    expect((ultimo.asistentes as Record<string, ValorCampo>[])[0].firma).toBeNull()
  })

  it('en el mock: el trabajador firma su fila y recién entonces se aprueba el registro', async () => {
    const api = crearMockApi(0)
    const sup = await sesion(api, 'supervisor@andinos.cl')
    const nominaSup = await api.listarTrabajadores(sup, 1)
    expect(nominaSup.find((t) => t.nombre === 'Pedro Rojas')?.con_cuenta).toBe(true)
    const sinCuenta = nominaSup.find((t) => t.nombre !== 'Pedro Rojas')!
    const base = {
      formato_id: 1, codigo: 'SC-PRP-CHA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: sup.id,
      automaticos: { fecha: '2026-12-20', hora: '08:00', usuario: sup.nombre, dispositivo: 'x', version_formato: 1, gps: null },
    }
    const valores = (filas: Record<string, ValorCampo>[]) =>
      ({ tema: 'Uso de EPP', asistentes: filas, foto: [FIRMA], firma_supervisor: FIRMA })
    await expect(api.crearRegistro({ ...base, valores: valores([{ trabajador: String(sinCuenta.id), firma: FIRMA_PENDIENTE }]) }))
      .rejects.toThrow('sin cuenta')
    const r = await api.crearRegistro({ ...base, valores: valores([{ trabajador: '1', firma: FIRMA_PENDIENTE }]) })
    expect(r.firmas_pendientes).toBe(1)

    const prev = await sesion(api, 'prevencion@andinos.cl')
    await expect(api.validarRegistro(r.id, 'APROBADO')).rejects.toThrow('firmas pendientes')
    expect((await api.listarRegistros(prev))[0].firmas_pendientes).toBe(1)

    await sesion(api, 'trabajador@andinos.cl')
    const [s] = await api.porFirmar()
    expect([s.registro_id, s.fila, s.puede_anular]).toEqual([r.id, 0, false])
    expect((await api.firmarSolicitud(s.id, FIRMA)).estado).toBe('COMPLETADA')

    await sesion(api, 'prevencion@andinos.cl')
    expect((await api.listarRegistros(prev))[0].firmas_pendientes).toBe(0)
    expect((await api.validarRegistro(r.id, 'APROBADO')).estado).toBe('APROBADO')
  })
})
