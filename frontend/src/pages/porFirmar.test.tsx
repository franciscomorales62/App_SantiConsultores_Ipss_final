import { screen, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO, RUT_EMPRESA_DEMO } from '../api/mock/data'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const FIRMA = 'data:image/png;base64,iVBORw0KGgo='

/** RF_10 CA1, CA2 y CA5 (HR-18): solicitud de firma a distancia con firmantes en orden. */
describe('HR-18 solicitudes de firma', () => {
  it('el supervisor pide firmas en orden; cada firmante las ve en "Por firmar" cuando le toca', async () => {
    const api = crearMockApi(0)
    const vista = renderApp('/login', api)
    let user = await ingresar('supervisor@andinos.cl')
    await user.click(screen.getByRole('link', { name: 'Documentos' }))
    await user.click((await screen.findAllByRole('button', { name: 'Firmas de Contrato de trabajo' }))[0])
    await user.click(await screen.findByRole('button', { name: 'Solicitar firma de Contrato de trabajo' }))
    const form = screen.getByRole('form', { name: 'Solicitar firma de Contrato de trabajo' })
    const elegir = within(form).getByLabelText('Agregar firmante (firman en este orden)')
    await user.selectOptions(elegir, within(elegir).getByRole('option', { name: /^Prevencionista Andinos/ }))
    await user.selectOptions(elegir, within(elegir).getByRole('option', { name: /^Pedro Rojas/ }))
    // El trabajador firma primero.
    await user.click(within(form).getByRole('button', { name: 'Subir a Pedro Rojas' }))
    expect(within(within(form).getByRole('list', { name: 'Firmantes en orden' })).getAllByRole('listitem')
      .map((li) => li.textContent?.split(' ').slice(0, 2).join(' '))).toEqual(['1. Pedro', '2. Prevencionista'])
    await user.click(within(form).getByRole('button', { name: 'Enviar solicitud' }))
    const solicitud = await screen.findByLabelText(/^Solicitud de firma \d+$/)
    expect(within(solicitud).getByText('Pendiente de firma')).toBeInTheDocument()
    expect(within(solicitud).getByText('Pedro Rojas').parentElement).toHaveTextContent('le toca firmar')
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))

    // El prevencionista aún no ve nada por firmar; el trabajador sí, con el contador en el menú.
    user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Por firmar' }))
    expect(await screen.findByText('No tienes documentos por firmar.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    user = await ingresar('trabajador@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Por firmar, 1 pendientes' }))
    const item = await screen.findByRole('listitem', { name: 'Por firmar: Contrato de trabajo' })
    expect(within(item).getByText(/firmas en el lugar 1 de 2/)).toBeInTheDocument()
    // Sin dibujar la firma no se puede firmar.
    expect(within(item).getByRole('button', { name: 'Firmar documento' })).toBeDisabled()
    vista.unmount()
  })

  it('respeta el orden, completa con constancia y el documento queda pendiente mientras tanto (mock)', async () => {
    const api = crearMockApi(0)
    const entrar = (correo: string) => api.login(correo, CLAVE_DEMO, RUT_EMPRESA_DEMO[correo])
    const { usuario: sup } = await entrar('supervisor@andinos.cl')
    const s = await api.solicitarFirma(1, { firmantes: [5, 4] })
    const estado = async () => (await api.listarDocumentos(sup, 1)).find((d) => d.id === 1)!.estado
    expect(await estado()).toBe('PENDIENTE')
    await entrar('prevencion@andinos.cl')
    await expect(api.firmarSolicitud(s.id, FIRMA)).rejects.toThrow('Aún no es tu turno de firmar')
    await entrar('trabajador@andinos.cl')
    await expect(api.firmarSolicitud(s.id, 'data:,')).rejects.toThrow('imagen PNG')
    expect((await api.firmarSolicitud(s.id, FIRMA)).estado).toBe('EN_CURSO')
    await entrar('prevencion@andinos.cl')
    const fin = await api.firmarSolicitud(s.id, FIRMA)
    expect(fin.estado).toBe('COMPLETADA')
    expect(fin.constancia).toMatch(/^data:/)
    await entrar('supervisor@andinos.cl')
    expect(await estado()).not.toBe('PENDIENTE')
    expect((await api.listarNotificaciones()).some((n) => n.tipo === 'FIRMA' && /Se completaron/.test(n.mensaje))).toBe(true)
  })
})
