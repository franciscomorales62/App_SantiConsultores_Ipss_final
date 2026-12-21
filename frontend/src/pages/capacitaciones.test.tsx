import { screen, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO } from '../api/mock/data'
import type { CapacitacionInput } from '../types'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const DATOS: CapacitacionInput = {
  empresa_id: 1, titulo: 'Izaje', tipo: 'REINDUCCION', contenido: 'Contenido', material_id: null, puntaje_minimo: 80,
  preguntas: [{ enunciado: '¿Quién dirige la maniobra?', opciones: ['El rigger', 'Cualquiera'], correcta: 0 }],
}

/** RF_09 CA1 (HR-37): contenido, prueba de selección múltiple y puntaje mínimo. */
describe('HR-37 capacitaciones', () => {
  it('el prevencionista crea una capacitación con su prueba, la edita y la desactiva', async () => {
    renderApp()
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Capacitaciones' }))
    await user.click(await screen.findByRole('button', { name: 'Nueva capacitación' }))
    const form = screen.getByRole('form', { name: 'Nueva capacitación' })
    await user.type(within(form).getByLabelText('Título'), 'Uso de extintores')
    await user.type(within(form).getByLabelText('Contenido'), 'Tipos de fuego y agente adecuado.')
    await user.type(within(form).getByLabelText('Pregunta 1'), '¿Qué extintor usar en un tablero eléctrico?')
    await user.type(within(form).getByLabelText('Pregunta 1, opción 1'), 'Agua')
    await user.type(within(form).getByLabelText('Pregunta 1, opción 2'), 'CO2')
    // Sin marcar la correcta no se guarda.
    await user.click(within(form).getByRole('button', { name: 'Crear capacitación' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Pregunta 1: marca la respuesta correcta')
    await user.click(within(form).getByLabelText('Pregunta 1: la opción 2 es la correcta'))
    // Al agregar y quitar opciones, la marca sigue a su opción.
    await user.click(within(form).getByRole('button', { name: '+ Opción' }))
    await user.click(within(form).getByRole('button', { name: 'Quitar la opción 1 de la pregunta 1' }))
    expect(within(form).getByLabelText('Pregunta 1: la opción 1 es la correcta')).toBeChecked()
    await user.type(within(form).getByLabelText('Pregunta 1, opción 2'), 'Agua')
    await user.click(within(form).getByRole('button', { name: 'Crear capacitación' }))
    expect(await screen.findByText('Capacitación creada.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Ver Uso de extintores' }))
    expect(within(screen.getByRole('article')).getByText('CO2 (correcta)')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Editar Uso de extintores' }))
    const editar = screen.getByRole('form', { name: 'Editar capacitación' })
    const minimo = within(editar).getByLabelText('Puntaje mínimo de aprobación (%)')
    await user.clear(minimo)
    await user.click(within(editar).getByRole('button', { name: 'Guardar cambios' }))
    expect(await within(editar).findByRole('alert')).toHaveTextContent('entre 1 y 100')
    await user.type(minimo, '90')
    await user.click(within(editar).getByRole('button', { name: 'Guardar cambios' }))
    const fila = (await screen.findByRole('cell', { name: '90 %' })).closest('tr')!
    await user.click(within(fila).getByRole('button', { name: 'Desactivar Uso de extintores' }))
    expect(await screen.findByText('Inactiva')).toBeInTheDocument()
  })

  it('el supervisor la consulta sin la respuesta correcta y no la modifica', async () => {
    renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Capacitaciones' }))
    await user.click(await screen.findByRole('button', { name: 'Ver Trabajo seguro en altura' }))
    expect(within(screen.getByRole('article')).getByText('1,8 m')).toBeInTheDocument()
    expect(screen.queryByText(/correcta/)).not.toBeInTheDocument()
    for (const nombre of [/Nueva capacitación/, /^Editar/, /^Desactivar/]) expect(screen.queryByRole('button', { name: nombre })).not.toBeInTheDocument()
  })

  it('permisos y aislamiento, igual que el servidor', async () => {
    const api = crearMockApi(0)
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    expect(JSON.stringify(await api.listarCapacitaciones())).not.toContain('"correcta"')
    await expect(api.crearCapacitacion(DATOS)).rejects.toMatchObject({ status: 403 })
    await expect(api.editarCapacitacion(1, { titulo: 'X' })).rejects.toMatchObject({ status: 403 })
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    await expect(api.listarCapacitaciones()).rejects.toMatchObject({ status: 403 })
    await api.login('admin@santi.cl', CLAVE_DEMO)
    const ajena = await api.crearCapacitacion({ ...DATOS, empresa_id: 2 })
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    expect((await api.listarCapacitaciones()).map((c) => c.id)).not.toContain(ajena.id)
    await expect(api.editarCapacitacion(ajena.id, { titulo: 'X' })).rejects.toMatchObject({ status: 404 })
  })
})
