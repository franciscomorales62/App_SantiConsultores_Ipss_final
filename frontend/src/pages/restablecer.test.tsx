import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CLAVE_DEMO } from '../api/mock/data'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const NUEVA = 'Recuperada2026'

describe('RF_01 CA4 · recuperación de contraseña de punta a punta (HR-05)', () => {
  it('solicitar → abrir el enlace del correo → clave nueva → iniciar sesión con ella', async () => {
    const api = crearMockApi(0)
    const solicitud = renderApp('/recuperar', api)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Correo'), 'supervisor@andinos.cl')
    await user.click(screen.getByRole('button', { name: /Enviar enlace/ }))
    expect(await screen.findByRole('status')).toHaveTextContent('Si el correo está registrado')
    expect(api.buzon).toHaveLength(1)
    const { enlace } = api.buzon[0]
    expect(enlace).toMatch(/^#\/restablecer\?solicitud=/)
    solicitud.unmount()

    const { unmount } = renderApp(enlace.slice(1), api)
    await user.type(await screen.findByLabelText('Nueva contraseña'), 'corta1')
    await user.type(screen.getByLabelText('Repite la nueva contraseña'), 'corta1')
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    expect(screen.getByRole('alert')).toHaveTextContent('al menos 8 caracteres')
    await user.clear(screen.getByLabelText('Nueva contraseña'))
    await user.clear(screen.getByLabelText('Repite la nueva contraseña'))
    await user.type(screen.getByLabelText('Nueva contraseña'), NUEVA)
    await user.type(screen.getByLabelText('Repite la nueva contraseña'), NUEVA)
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Tu contraseña se actualizó')
    await ingresar('supervisor@andinos.cl', NUEVA)
    expect(await screen.findByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
    unmount()

    // El enlace es de un solo uso y la clave anterior ya no sirve.
    renderApp(enlace.slice(1), api)
    expect(await screen.findByRole('alert')).toHaveTextContent('El enlace es inválido o venció')
    expect(screen.getByRole('link', { name: 'Solicitar otro' })).toHaveAttribute('href', '/recuperar')
    await expect(api.login('supervisor@andinos.cl', CLAVE_DEMO)).rejects.toThrow()
  })

  it('un enlace inventado o sin solicitud muestra el aviso de error', async () => {
    renderApp('/restablecer?solicitud=inventada')
    expect(await screen.findByRole('alert')).toHaveTextContent('El enlace es inválido o venció')
    expect(screen.queryByLabelText('Nueva contraseña')).not.toBeInTheDocument()
  })

  it('una persona con cuentas en varias empresas recibe un correo por cuenta, y uno desconocido ninguno', async () => {
    const api = crearMockApi(0)
    await api.recuperarClave('nadie@ejemplo.cl')
    expect(api.buzon).toHaveLength(0)
    await api.recuperarClave('Prevencion@Andinos.cl')
    expect(api.buzon.length).toBeGreaterThan(1)
    expect(new Set(api.buzon.map((c) => c.empresa)).size).toBe(api.buzon.length)
  })
})
