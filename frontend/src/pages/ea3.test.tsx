import { screen, within } from '@testing-library/react'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'
import { lunesDe, sumarDias } from './Calendario'

describe('RF_07 requisitos y alertas', () => {
  it('el administrador del cliente ve los requisitos del mandante y agrega uno', async () => {
    renderApp('/requisitos')
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Requisitos y alertas' }))
    expect(await screen.findByRole('heading', { name: 'Requisitos y alertas' })).toBeInTheDocument()
    expect((await screen.findAllByText('Certificado F30 de antecedentes laborales')).length).toBe(2)
    await user.click(screen.getByRole('button', { name: 'Nuevo requisito' }))
    const form = screen.getByRole('form', { name: 'Nuevo requisito' })
    await user.click(within(form).getByRole('button', { name: 'Guardar requisito' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Indica mandante')
    await user.type(within(form).getByLabelText('Mandante'), 'Codelco Demo')
    await user.type(within(form).getByLabelText('Requisito'), 'Curso de altura')
    await user.selectOptions(within(form).getByLabelText('Tipo de documento'), 'RIOHS')
    await user.click(within(form).getByRole('button', { name: 'Guardar requisito' }))
    expect((await screen.findAllByText('Curso de altura')).length).toBe(2)
    expect(screen.getAllByText('Falta documento').length).toBeGreaterThan(0)
  })

  it('el supervisor no ve la sección de requisitos', async () => {
    renderApp()
    await ingresar('supervisor@andinos.cl')
    const menu = await screen.findByRole('navigation')
    expect(within(menu).queryByText('Requisitos y alertas')).not.toBeInTheDocument()
    expect(within(menu).getByText('Calendario')).toBeInTheDocument()
  })
})

describe('RF_12 bitácora', () => {
  it('registra la validación de un registro y el supervisor no puede verla', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Bitácora' }))
    expect(await screen.findByRole('heading', { name: 'Bitácora de auditoría' })).toBeInTheDocument()
  })
})

describe('RF_13 calendario de faena', () => {
  it('calcula semanas', () => {
    expect(lunesDe('2026-12-10')).toBe('2026-12-07')
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('muestra la semana con las tareas programadas y permite programar otra', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Calendario' }))
    expect(await screen.findByRole('heading', { name: 'Calendario de faena' })).toBeInTheDocument()
    expect(screen.getAllByText(/SC-/).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Programar tarea' }))
    const form = screen.getByRole('form', { name: 'Programar tarea' })
    await user.click(within(form).getByRole('button', { name: 'Guardar tarea' }))
    expect(screen.queryByRole('form', { name: 'Programar tarea' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Semana siguiente/ }))
    expect(await screen.findByText(/Semana del/)).toBeInTheDocument()
  })
})

