import { screen, within } from '@testing-library/react'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

/** RF_13 CA2 (HR-27): el supervisor programa tareas con cargos, procedimiento y documentos requeridos. */
describe('HR-27 tareas de faena', () => {
  it('el supervisor programa una tarea completa y solo quita las que creó', async () => {
    renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Calendario' }))
    await user.click(await screen.findByRole('button', { name: 'Programar tarea' }))
    const form = screen.getByRole('form', { name: 'Programar tarea' })
    await user.type(within(form).getByLabelText('Nombre de la tarea'), 'Izaje de vigas')
    // Los cargos se sugieren desde la nómina de la faena.
    const cargos = within(form).getByRole('group', { name: 'Cargos' })
    const primero = within(cargos).getAllByRole('checkbox')[0]
    await user.click(primero)
    await user.type(within(form).getByLabelText('Otro cargo (opcional)'), 'Rigger')
    await user.click(within(within(form).getByRole('group', { name: 'Documentos que exige' })).getByRole('checkbox', { name: 'Examen' }))
    await user.click(within(form).getByRole('button', { name: 'Guardar tarea' }))
    expect(screen.queryByRole('form', { name: 'Programar tarea' })).not.toBeInTheDocument()

    const fila = (await screen.findByText('Izaje de vigas', { selector: 'b' })).closest('tr')!
    expect(within(fila).getByText(/Rigger/)).toBeInTheDocument()
    expect(within(fila).getByText('Examen')).toBeInTheDocument()
    expect(within(fila).getByText('Supervisor Andinos')).toBeInTheDocument()
    // Las tareas de la demo no las creó él: no puede quitarlas.
    expect(screen.getAllByRole('button', { name: /^Quitar/ })).toHaveLength(1)
    await user.click(within(fila).getByRole('button', { name: 'Quitar Izaje de vigas' }))
    expect(await screen.findByRole('heading', { name: /Tareas programadas/ })).toBeInTheDocument()
    expect(screen.queryByText('Izaje de vigas', { selector: 'b' })).not.toBeInTheDocument()
  })
})
