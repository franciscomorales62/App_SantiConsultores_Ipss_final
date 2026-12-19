import { screen, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const nomina = () => screen.getByRole('table', { name: 'Nómina' })

describe('RF_13 CA1 · nómina de trabajadores desde la app (HR-02)', () => {
  it('el administrador del cliente agrega un trabajador validando el RUT', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    expect(await within(await screen.findByRole('table', { name: 'Nómina' })).findByText('Luis Muñoz')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Agregar trabajador' }))
    const form = screen.getByRole('form', { name: 'Nuevo trabajador' })
    await user.type(within(form).getByLabelText('Nombre completo'), 'Rosa Fuentes')
    await user.type(within(form).getByLabelText('RUT'), '12.345.678-9')
    await user.click(within(form).getByRole('button', { name: 'Agregar' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Ingresa un RUT válido.')
    // Un RUT que ya está en la nómina de la empresa lo rechaza la API.
    const repetido = (await api.listarTrabajadores((await api.listarUsuarios({ id: 1, nombre: '', correo: '', rol: 'SUPER_ADMIN', empresa_id: null }))[1]))[0].rut
    await user.clear(within(form).getByLabelText('RUT'))
    await user.type(within(form).getByLabelText('RUT'), repetido)
    await user.click(within(form).getByRole('button', { name: 'Agregar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Ya hay un trabajador con ese RUT')
    await user.clear(within(form).getByLabelText('RUT'))
    await user.type(within(form).getByLabelText('RUT'), '123456785')
    await user.type(within(form).getByLabelText('Cargo'), 'Rigger')
    await user.selectOptions(within(form).getByLabelText('Faena'), 'Montaje estructural Galpón 3')
    await user.click(within(form).getByRole('button', { name: 'Agregar' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Rosa Fuentes agregado a la nómina.')
    const fila = within(nomina()).getByText('Rosa Fuentes').closest('tr')!
    expect(within(fila).getByText('12.345.678-5')).toBeInTheDocument()
    expect(within(fila).getByText('Montaje estructural Galpón 3')).toBeInTheDocument()
  })

  it('cambiar de faena queda en la bitácora y un trabajador desactivado no se ofrece al llenar formatos', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    await user.click(await screen.findByRole('button', { name: 'Editar Luis Muñoz' }))
    const form = screen.getByRole('form', { name: 'Editar trabajador' })
    await user.selectOptions(within(form).getByLabelText('Faena'), 'Sin faena')
    await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Cambios guardados.')
    expect(await within(within(nomina()).getByText('Luis Muñoz').closest('tr')!).findByText('Sin faena')).toBeInTheDocument()
    expect((await api.listarBitacora()).some((b) => b.accion === 'ASIGNAR_FAENA' && b.detalle.includes('Luis Muñoz: Montaje estructural Galpón 3 → sin faena'))).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Desactivar Luis Muñoz' }))
    expect(await screen.findByRole('status')).toHaveTextContent('ya no aparece al llenar formatos')
    expect(await within(within(nomina()).getByText('Luis Muñoz').closest('tr')!).findByText('Inactivo')).toBeInTheDocument()
    const sesion = { id: 2, nombre: '', correo: '', rol: 'ADMIN_CLIENTE' as const, empresa_id: 1 }
    expect((await api.listarTrabajadores(sesion)).map((t) => t.nombre)).not.toContain('Luis Muñoz')
    expect((await api.listarTrabajadores(sesion, undefined, { todos: true })).map((t) => t.nombre)).toContain('Luis Muñoz')
  })

  it('el supervisor solo administra la nómina de sus faenas', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('admin@andinos.cl')
    const otra = await api.crearServicio({ empresa_id: 1, nombre: 'Faena B', mandante: 'M', lugar: 'L', fecha_inicio: '2026-12-01', fecha_termino: '2026-12-31' })
    const ajeno = await api.crearTrabajador({ empresa_id: 1, nombre: 'Ana Ajena', rut: '11.111.111-1', cargo: '', servicio_id: otra.id })
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    expect(await within(await screen.findByRole('table', { name: 'Nómina' })).findByText('Luis Muñoz')).toBeInTheDocument()
    expect(within(nomina()).queryByText('Ana Ajena')).not.toBeInTheDocument()
    await expect(api.actualizarTrabajador(ajeno.id, { cargo: 'X' })).rejects.toThrow('Solo puedes editar trabajadores de tus faenas')
    await user.click(screen.getByRole('button', { name: 'Agregar trabajador' }))
    const form = screen.getByRole('form', { name: 'Nuevo trabajador' })
    const opciones = within(within(form).getByLabelText('Faena')).getAllByRole('option').map((o) => o.textContent)
    expect(opciones).toEqual(['Elige una de tus faenas', 'Montaje estructural Galpón 3'])
    await user.type(within(form).getByLabelText('Nombre completo'), 'Sin Faena')
    await user.type(within(form).getByLabelText('RUT'), '22.222.222-2')
    await user.click(within(form).getByRole('button', { name: 'Agregar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Indica una de tus faenas')
  })
})
