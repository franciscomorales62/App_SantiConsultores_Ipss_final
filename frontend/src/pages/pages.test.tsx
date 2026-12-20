import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'


describe('Inicio de sesión (RF_01)', () => {
  it('pide los datos si el formulario está vacío', async () => {
    renderApp()
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Ingresa tu correo')
  })

  it('muestra error con contraseña incorrecta', async () => {
    renderApp()
    await ingresar('admin@santi.cl', 'mala')
    expect(await screen.findByRole('alert')).toHaveTextContent('incorrectos')
  })

  it('el administrador entra al dashboard y ve todo el menú', async () => {
    renderApp()
    await ingresar('admin@santi.cl')
    expect(await screen.findByRole('heading', { name: 'Cumplimiento documental' })).toBeInTheDocument()
    const menu = screen.getByRole('navigation')
    expect(within(menu).getByText('Clientes')).toBeInTheDocument()
    expect(within(menu).getByText('Usuarios')).toBeInTheDocument()
  })

  it('cierra sesión y vuelve al login', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeInTheDocument()
  })

  it('al salir pide revocar el refresh en el servidor y, aunque falle (sin red), cierra la sesión local (HR-06)', async () => {
    const api = crearMockApi(0)
    const login = api.login
    api.login = async (...datos) => ({ ...(await login(...datos)), refresh: 'R-sesion' })
    const revocar = vi.spyOn(api, 'cerrarSesion').mockRejectedValue(new Error('Failed to fetch'))
    renderApp('/login', api)
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    expect(revocar).toHaveBeenCalledWith('R-sesion')
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeInTheDocument()
    expect(sessionStorage.length).toBe(0)
  })

  it('sin sesión redirige al login', () => {
    renderApp('/empresas')
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeInTheDocument()
  })

  it('recupera la contraseña', async () => {
    renderApp('/recuperar')
    await userEvent.type(screen.getByLabelText('Correo'), 'x@x.cl')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))
    expect(await screen.findByRole('status')).toHaveTextContent('recibirás un enlace')
  })

  it('recuperar contraseña muestra error con correo inválido', async () => {
    renderApp('/recuperar')
    await userEvent.type(screen.getByLabelText('Correo'), 'malo')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('no válido')
  })
})

describe('Control de acceso por rol (RF_02)', () => {
  it('el trabajador entra a documentos y no ve empresas', async () => {
    renderApp()
    await ingresar('trabajador@andinos.cl')
    expect(await screen.findByRole('heading', { name: 'Documentos' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation')).queryByText('Clientes')).not.toBeInTheDocument()
  })

  it('un administrador del cliente que entra a /empresas ve "Sin permiso"', async () => {
    sessionStorage.setItem('santiapp.sesion.v2', JSON.stringify({
      token: 't', usuario: { id: 2, nombre: 'G', correo: 'g@a.cl', rol: 'ADMIN_CLIENTE', empresa_id: 1, empresas_disponibles: [] },
    }))
    renderApp('/empresas')
    expect(await screen.findByRole('heading', { name: 'Sin permiso' })).toBeInTheDocument()
  })
})

describe('Empresas (RF_03, RF_04)', () => {
  it('valida el formulario y crea una empresa nueva', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Clientes' }))
    await user.click(await screen.findByRole('button', { name: 'Nueva empresa' }))
    const form = screen.getByRole('form', { name: 'Formulario de empresa' })

    await user.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(within(form).getByText('Ingresa el nombre')).toBeInTheDocument()
    expect(within(form).getByText('RUT inválido')).toBeInTheDocument()

    await user.type(within(form).getByLabelText('Nombre o razón social'), 'Faena Sur SpA')
    await user.type(within(form).getByLabelText('RUT'), '111111111')
    await user.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Faena Sur SpA')).toBeInTheDocument()
    expect(screen.getByText('11.111.111-1')).toBeInTheDocument()
  })

  it('muestra el error del backend si el RUT ya existe y permite cancelar', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Clientes' }))
    await user.click(await screen.findByRole('button', { name: 'Nueva empresa' }))
    const form = screen.getByRole('form', { name: 'Formulario de empresa' })
    await user.type(within(form).getByLabelText('Nombre o razón social'), 'Copia')
    await user.type(within(form).getByLabelText('RUT'), '76.543.210-3')
    await user.type(within(form).getByLabelText('Correo'), 'malo')
    await user.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(within(form).getByText('Correo inválido')).toBeInTheDocument()
    await user.clear(within(form).getByLabelText('Correo'))
    await user.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Ya existe')
    await user.click(within(form).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })

  it('edita una empresa y filtra la lista', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Clientes' }))
    const fila = (await screen.findByText('Transportes Cordillera SpA')).closest('tr')!
    await user.click(within(fila).getByRole('button', { name: 'Editar' }))
    const form = screen.getByRole('form', { name: 'Formulario de empresa' })
    await user.click(within(form).getByLabelText(/Activa/))
    await user.click(within(form).getByRole('button', { name: 'Guardar' }))
    const filaEditada = (await screen.findByText('Transportes Cordillera SpA')).closest('tr')!
    expect(within(filaEditada).getByText('Activa')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Buscar empresa'), 'norte')
    expect(screen.queryByText('Montajes Andinos SpA')).not.toBeInTheDocument()
    expect(screen.getByText('Servicios Mineros del Norte Ltda.')).toBeInTheDocument()
  })
})

describe('Usuarios, documentos y dashboard', () => {
  it('lista usuarios con su rol', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Usuarios' }))
    expect(await screen.findByText('supervisor@andinos.cl')).toBeInTheDocument()
    expect(screen.getAllByText('Santi Consultores')).toHaveLength(1)
  })

  it('agrupa documentos por departamento y filtra (RF_05)', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    expect(await screen.findByRole('heading', { name: 'RRHH y Relaciones Laborales' })).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Departamento'), 'PRP')
    expect(screen.queryByRole('heading', { name: 'RRHH y Relaciones Laborales' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Buscar documento'), 'zzz')
    expect(screen.getByText('No se encontraron documentos.')).toBeInTheDocument()
  })

  it('el dashboard muestra los pendientes de la empresa (RF_11)', async () => {
    renderApp()
    await ingresar('revisor@andinos.cl')
    expect(await screen.findByText('Montajes Andinos SpA')).toBeInTheDocument()
    // HR-09: "por vencer" a 15 días; el F30 (vence en 20) ya no está pendiente.
    expect(screen.getByRole('heading', { name: /Pendientes \(3\)/ })).toBeInTheDocument()
    expect(screen.getByText('Liquidación de sueldo')).toBeInTheDocument()
  })
})
