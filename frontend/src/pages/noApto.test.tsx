import { screen, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO, RUT_EMPRESA_DEMO } from '../api/mock/data'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'
import type { Campo, ValorCampo } from '../types'
import { PREGUNTA_APTITUD } from '../utils/validacion'
import { hoyIso } from '../utils/formatos'

const FIRMA = 'data:image/png;base64,iVBORw0KGgo='

function valores(campos: Campo[], trabajador: number, respuestas: Record<string, string>): Record<string, ValorCampo> {
  const v: Record<string, ValorCampo> = {}
  const simple = (c: Campo): ValorCampo => c.tipo === 'lista' ? c.opciones![0] : c.tipo === 'checklist' ? [c.opciones![0]]
    : c.tipo === 'trabajador' ? String(trabajador) : c.tipo === 'firma' ? FIRMA : c.tipo === 'foto' ? [FIRMA] : 'texto'
  for (const c of campos) {
    if (c.tipo === 'tabla') v[c.id] = [Object.fromEntries((c.columnas ?? []).map((col) => [col.id, simple(col as Campo)]))] as ValorCampo
    else if (c.tipo === 'sna') {
      v[c.id] = { ...Object.fromEntries((c.items ?? []).map((i) => [i, 'SI'])), ...respuestas } as ValorCampo
      v[`${c.id}__obs`] = 'Se detiene la tarea'
      v[`${c.id}__fotos`] = [FIRMA]
    } else v[c.id] = simple(c)
  }
  return v
}

/** RF_08 CA5 (HR-14): AST NO APTO calculado en el servidor, aviso al prevencionista y tarea detenida. */
describe('HR-14 AST NO APTO', () => {
  it('avisa al prevencionista y detiene la tarea del supervisor', async () => {
    const api = crearMockApi(0)
    const { usuario: sup } = await api.login('supervisor@andinos.cl', CLAVE_DEMO, RUT_EMPRESA_DEMO['supervisor@andinos.cl'])
    const ast = (await api.listarFormatos()).find((f) => f.codigo === 'SC-PRP-AST-01')!
    const version = ast.versiones.at(-1)!
    const trabajador = (await api.listarTrabajadores(sup, 1)).find((t) => t.activo)!
    const r = await api.crearRegistro({
      formato_id: ast.id, codigo: ast.codigo, version: version.version, empresa_id: 1, servicio_id: 1, usuario_id: sup.id,
      valores: valores(version.campos, trabajador.id, { [PREGUNTA_APTITUD]: 'NO' }),
      // El cliente dice APTO: el servidor lo recalcula.
      automaticos: { fecha: hoyIso(), hora: '08:00', usuario: sup.nombre, dispositivo: 'test', version_formato: 1, gps: null, resultado: 'APTO' },
    })
    expect(r.automaticos).toMatchObject({ resultado: 'NO_APTO', criticos_en_no: [PREGUNTA_APTITUD] })

    // El supervisor ve la tarea detenida.
    const vista = renderApp('/login', api)
    let user = await ingresar('supervisor@andinos.cl')
    expect(await screen.findByText('AST NO APTO: tarea detenida')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))

    // El prevencionista recibe el aviso en la cabecera y lo marca como leído.
    user = await ingresar('prevencion@andinos.cl')
    const boton = await screen.findByRole('button', { name: 'Avisos, 1 sin leer' })
    await user.click(boton)
    const panel = screen.getByRole('region', { name: 'Avisos' })
    expect(within(panel).getByText(/fatiga, alcohol o drogas/)).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: 'Marcar como leído' }))
    expect(await screen.findByRole('button', { name: 'Avisos' })).toBeInTheDocument()
    vista.unmount()
  })
})
