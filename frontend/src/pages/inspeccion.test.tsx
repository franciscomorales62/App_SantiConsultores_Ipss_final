import { screen, within } from '@testing-library/react'
import { CLAVE_DEMO } from '../api/mock/data'
import { crearMockApi } from '../api/mock/mockApi'
import type { ValorCampo } from '../types'
import { versionActual } from '../utils/constructor'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='

describe('HR-15 · inspección de área (SC-PRP-INS-01) con preguntas de prueba', () => {
  it('está publicada y un NO exige observación y foto; el registro queda observado', async () => {
    const api = crearMockApi(0)
    await api.login('admin@santi.cl', CLAVE_DEMO)
    const formato = (await api.listarFormatos()).find((f) => f.codigo === 'SC-PRP-INS-01')!
    expect([formato.estado, formato.frecuencia, formato.valida]).toEqual(['PUBLICADO', 'SEMANAL', 'Prevencionista'])
    const campos = versionActual(formato)!.campos
    expect(campos.map((c) => c.id)).toEqual(['area', 'motivo', 'condiciones', 'medidas', 'fotos', 'firma_inspector'])
    const items = campos[2].items!
    expect(items).toHaveLength(13)

    const auto = { fecha: '2026-12-20', hora: '10:00', usuario: 'Admin', dispositivo: 'x', version_formato: 1, gps: null }
    const base = { formato_id: formato.id, codigo: formato.codigo, version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 1, automaticos: auto }
    const condiciones: Record<string, 'SI' | 'NO' | 'NA'> = { ...Object.fromEntries(items.map((i) => [i, 'SI' as const])), [items[3]]: 'NO' }
    const valores: Record<string, ValorCampo> = { area: 'Galpón 3', motivo: 'Planificada (semanal)', firma_inspector: PNG, condiciones }
    await expect(api.crearRegistro({ ...base, valores })).rejects.toThrow('incompletos')
    const r = await api.crearRegistro({ ...base, valores: { ...valores, condiciones__obs: 'Extintor sin carga', condiciones__fotos: [PNG] } })
    expect([r.estado, r.automaticos.resultado]).toEqual(['ENVIADO', 'OBS'])
  })

  it('el supervisor la ve en sus tareas y la abre con sus 13 condiciones', async () => {
    renderApp('/login')
    const user = await ingresar('supervisor@andinos.cl')
    const tarea = (await screen.findByText('Inspección de área y condiciones de trabajo')).closest('a')!
    await user.click(tarea)
    expect(await screen.findByRole('heading', { name: 'Inspección de área y condiciones de trabajo' })).toBeInTheDocument()
    expect(screen.getByLabelText(/^Área o sector inspeccionado/)).toBeInTheDocument()
    expect(screen.getAllByRole('radiogroup')).toHaveLength(13)
    expect(within(screen.getByRole('radiogroup', { name: 'Personal usando el EPP requerido' })).getAllByRole('radio')).toHaveLength(3)
  })
})
