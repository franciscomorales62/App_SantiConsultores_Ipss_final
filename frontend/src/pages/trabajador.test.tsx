import { screen } from '@testing-library/react'
import { CLAVE_DEMO } from '../api/mock/data'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'
import type { RegistroInput } from '../types'

/** Asistencia en faena (SC-RRHH-ASI-01) con los trabajadores indicados de la nómina. */
function asistencia(...ids: number[]): RegistroInput {
  return {
    formato_id: 5, codigo: 'SC-RRHH-ASI-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3,
    valores: { turno: 'Día', asistencia: ids.map((id) => ({ trabajador: String(id), estado: 'Presente', hora: null, firma: null })) },
    automaticos: { fecha: '2026-12-20', hora: '08:00', usuario: 'Supervisor Andinos', dispositivo: 'test', version_formato: 1, gps: null },
  }
}

describe('RF_02 CA3 · el trabajador ve lo suyo por su ficha de nómina (HR-04)', () => {
  it('ve el registro donde participa y no el de otros, sin acceso a los registros de la empresa', async () => {
    const api = crearMockApi(0)
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    await api.crearRegistro(asistencia(1, 2)) // Pedro Rojas (ficha 1) y Luis Muñoz
    await api.crearRegistro(asistencia(3)) // solo Carlos Soto
    const { usuario } = await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    const docs = await api.listarDocumentos(usuario)
    expect(docs.filter((d) => d.origen === 'FORMATO')).toHaveLength(1)
    // Siguen visibles sus documentos cargados (contrato, examen…) y no los de otra persona.
    expect(docs.some((d) => d.nombre === 'Contrato de trabajo')).toBe(true)
    expect(docs.every((d) => d.origen === 'FORMATO' || d.trabajador === 'Pedro Rojas')).toBe(true)
    await expect(api.listarRegistros(usuario)).rejects.toThrow()

    renderApp('/login', api)
    await ingresar('trabajador@andinos.cl')
    expect(await screen.findByText(/SC-RRHH-ASI-01/)).toBeInTheDocument()
    expect(screen.queryByText('Inducción ODI / Derecho a Saber')).not.toBeInTheDocument()
  })

  it('una cuenta sin ficha en la nómina no ve documentos (ni los de un homónimo)', async () => {
    const api = crearMockApi(0)
    const { usuario } = await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    // Mismo nombre, otro RUT: no hay ficha con ese RUT en la nómina.
    expect(await api.listarDocumentos({ ...usuario, rut: '12.345.678-5' })).toEqual([])
  })
})
