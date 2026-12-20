import { screen, within } from '@testing-library/react'
import { CLAVE_DEMO } from '../api/mock/data'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'
import type { RegistroInput } from '../types'

const nuevaFaena = { empresa_id: 1, nombre: 'Montaje nave 4', mandante: 'Minera Ficticia Dos', lugar: 'Patio norte', fecha_inicio: '2026-12-01', fecha_termino: '2027-06-30' }

describe('RF_02 CA4 · supervisores asignados a las faenas (HR-03)', () => {
  it('el administrador del cliente asigna y quita supervisores, y queda en la bitácora', async () => {
    const api = crearMockApi(0)
    await api.login('admin@andinos.cl', CLAVE_DEMO)
    const faena = await api.crearServicio(nuevaFaena)
    renderApp('/login', api)
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    const seccion = await screen.findByRole('region', { name: 'Supervisores asignados' })
    await user.selectOptions(within(seccion).getByLabelText('Faena de la asignación'), 'Montaje nave 4')
    const form = await within(seccion).findByRole('form', { name: 'Asignar supervisores' })
    const guardar = within(form).getByRole('button', { name: 'Guardar asignación' })
    expect(guardar).toBeDisabled()
    await user.click(within(form).getByRole('checkbox', { name: /Supervisor Andinos/ }))
    await user.click(guardar)
    expect(await within(seccion).findByRole('status')).toHaveTextContent('Asignación de "Montaje nave 4" guardada.')
    expect((await api.listarSupervisoresFaena(faena.id)).find((s) => s.correo === 'supervisor@andinos.cl')?.asignado).toBe(true)
    expect((await api.listarBitacora()).some((b) => b.accion === 'ASIGNAR' && b.detalle.includes('Supervisor Andinos'))).toBe(true)

    await user.click(within(form).getByRole('checkbox', { name: /Supervisor Andinos/ }))
    await user.click(within(form).getByRole('button', { name: 'Guardar asignación' }))
    expect(await within(seccion).findByRole('status')).toHaveTextContent('guardada')
    expect((await api.listarBitacora()).some((b) => b.accion === 'DESASIGNAR')).toBe(true)
  })

  it('el supervisor ve las asignaciones en solo lectura y la API no le deja cambiarlas', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    const seccion = await screen.findByRole('region', { name: 'Supervisores asignados' })
    expect(within(await within(seccion).findByRole('table', { name: 'Supervisores de la faena' })).getByText('Supervisor Andinos')).toBeInTheDocument()
    expect(within(seccion).queryByRole('checkbox')).not.toBeInTheDocument()
    await expect(api.asignarSupervisores(1, [])).rejects.toThrow('Tu rol no puede asignar supervisores')
  })

  it('el supervisor solo ve y registra en sus faenas', async () => {
    const api = crearMockApi(0)
    await api.login('admin@andinos.cl', CLAVE_DEMO)
    const ajena = await api.crearServicio(nuevaFaena)
    const { usuario } = await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    expect([usuario.servicios, usuario.servicio_id]).toEqual([[1], 1])
    expect((await api.listarServicios(usuario)).map((s) => s.nombre)).toEqual(['Montaje estructural Galpón 3'])
    const formato = (await api.listarFormatos()).find((f) => f.estado === 'PUBLICADO')!
    const registro: RegistroInput = {
      formato_id: formato.id, codigo: formato.codigo, version: formato.versiones.at(-1)!.version, empresa_id: 1, servicio_id: null,
      usuario_id: usuario.id, valores: {}, automaticos: { fecha: '2026-12-20', hora: '08:00', usuario: usuario.nombre, dispositivo: 'test', version_formato: 1, gps: null },
    }
    await expect(api.crearRegistro(registro)).rejects.toThrow('Elige una de tus faenas para el registro')
    await expect(api.crearRegistro({ ...registro, servicio_id: ajena.id })).rejects.toThrow('No tienes asignada esa faena')
  })

  it('con varias faenas se elige la faena en las tareas y antes de llenar el formato', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('supervisor@andinos.cl')
    await api.crearServicio(nuevaFaena) // el supervisor que crea una faena queda asignado
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    await user.click(await screen.findByRole('link', { name: 'Tareas del día' }))
    const selector = await screen.findByRole('combobox', { name: 'Faena' })
    await user.selectOptions(selector, 'Montaje nave 4 · Mandante Minera Ficticia Dos')
    await user.click(screen.getAllByRole('link', { name: /SC-/ })[0])
    // Llega con la faena elegida: el formulario ya está disponible.
    expect(await screen.findByLabelText('Faena del registro')).toHaveDisplayValue('Montaje nave 4 · Minera Ficticia Dos')
    expect(await screen.findByRole('button', { name: 'Enviar registro' })).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Faena del registro'), 'Elige la faena')
    expect(screen.getByText(/Elige la faena antes de llenar el formato/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar registro' })).not.toBeInTheDocument()
  })

  it('sin faenas asignadas el supervisor ve el aviso y no llena formatos', async () => {
    const api = crearMockApi(0)
    await api.login('admin@andinos.cl', CLAVE_DEMO)
    await api.asignarSupervisores(1, [])
    const app = renderApp('/login', api)
    await ingresar('supervisor@andinos.cl')
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes faenas asignadas')
    app.unmount() // la sesión queda en sessionStorage: se entra directo al formulario
    renderApp('/tareas/1', api)
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes faenas asignadas')
    expect(screen.queryByRole('button', { name: 'Enviar registro' })).not.toBeInTheDocument()
  })
})
