import { screen, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

describe('RF_13 CA1 · faenas creadas desde la app (HR-01)', () => {
  it('el administrador del cliente crea una faena con nombre, mandante, lugar y fechas', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    expect(await screen.findByRole('heading', { name: 'Faenas' })).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'Faenas' })).getByText('Montaje estructural Galpón 3')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Nueva faena' }))
    const form = screen.getByRole('form', { name: 'Nueva faena' })
    await user.click(within(form).getByRole('button', { name: 'Crear faena' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Indica el nombre')
    await user.type(within(form).getByLabelText('Nombre de la faena'), 'Montaje nave 4')
    await user.type(within(form).getByLabelText('Empresa mandante'), 'Minera Ficticia Uno')
    await user.type(within(form).getByLabelText('Lugar'), 'Aguas Blancas')
    await user.type(within(form).getByLabelText('Fecha de inicio'), '2026-12-30')
    await user.type(within(form).getByLabelText('Fecha de término'), '2026-12-01')
    await user.click(within(form).getByRole('button', { name: 'Crear faena' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('anterior a la de inicio')
    await user.clear(within(form).getByLabelText('Fecha de término'))
    await user.type(within(form).getByLabelText('Fecha de término'), '2027-01-30')
    await user.click(within(form).getByRole('button', { name: 'Crear faena' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Faena creada.')
    const fila = (await within(screen.getByRole('table', { name: 'Faenas' })).findByText('Montaje nave 4')).closest('tr')!
    expect(within(fila).getByText('Aguas Blancas')).toBeInTheDocument()
    expect(within(fila).getByText('Activa')).toBeInTheDocument()
  })

  it('desactivar una faena la marca inactiva y deja de recibir registros', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    await user.click(await screen.findByRole('button', { name: 'Desactivar Montaje estructural Galpón 3' }))
    expect(await screen.findByRole('status')).toHaveTextContent('desactivada')
    const tabla = screen.getByRole('table', { name: 'Faenas' })
    expect(within(within(tabla).getByText('Montaje estructural Galpón 3').closest('tr')!).getByText('Inactiva')).toBeInTheDocument()
    const formato = (await api.listarFormatos()).find((f) => f.estado === 'PUBLICADO')!
    const version = formato.versiones.at(-1)!.version
    await expect(api.crearRegistro({ formato_id: formato.id, codigo: formato.codigo, version, empresa_id: 1, servicio_id: 1, usuario_id: 4, valores: {},
      automaticos: { fecha: '2026-12-17', hora: '08:00', usuario: 'x', dispositivo: 'test', version_formato: version, gps: null } })).rejects.toThrow('desactivada')
  })

  it('el supervisor crea una faena, queda asignado y solo ve y edita las suyas', async () => {
    const api = crearMockApi(0)
    // Faena de su empresa creada por la administración, sin asignarle el supervisor.
    const ajena = await api.crearServicio({ empresa_id: 1, nombre: 'Faena ajena', mandante: 'M', lugar: 'L', fecha_inicio: '2026-12-01', fecha_termino: '2026-12-31' })
    renderApp('/login', api)
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    expect(await within(await screen.findByRole('table', { name: 'Faenas' })).findByText('Montaje estructural Galpón 3')).toBeInTheDocument()
    expect(screen.queryByText('Faena ajena')).not.toBeInTheDocument()
    await expect(api.actualizarServicio(ajena.id, { lugar: 'X' })).rejects.toThrow('No puedes editar esta faena')
    await user.click(screen.getByRole('button', { name: 'Nueva faena' }))
    const form = screen.getByRole('form', { name: 'Nueva faena' })
    await user.type(within(form).getByLabelText('Nombre de la faena'), 'Cambio de correas')
    await user.type(within(form).getByLabelText('Empresa mandante'), 'Minera Ficticia Uno')
    await user.type(within(form).getByLabelText('Lugar'), 'Correa 2')
    await user.type(within(form).getByLabelText('Fecha de inicio'), '2026-12-18')
    await user.type(within(form).getByLabelText('Fecha de término'), '2026-12-28')
    await user.click(within(form).getByRole('button', { name: 'Crear faena' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Quedaste asignado')
    await user.click(await screen.findByRole('button', { name: 'Editar Cambio de correas' }))
    const edicion = screen.getByRole('form', { name: 'Editar faena' })
    await user.clear(within(edicion).getByLabelText('Lugar'))
    await user.type(within(edicion).getByLabelText('Lugar'), 'Correa 3')
    await user.click(within(edicion).getByRole('button', { name: 'Guardar cambios' }))
    expect(await within(screen.getByRole('table', { name: 'Faenas' })).findByText('Correa 3')).toBeInTheDocument()
  })

  it.each(['trabajador@andinos.cl', 'revisor@andinos.cl'])('%s no tiene la sección Faenas', async (correo) => {
    renderApp()
    await ingresar(correo)
    expect(within(await screen.findByRole('navigation')).queryByText('Faenas')).not.toBeInTheDocument()
  })
})
