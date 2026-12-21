import { screen, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO } from '../api/mock/data'
import { ingresar } from '../test/login'
import { firmar } from '../test/firma'
import { renderApp } from '../test/renderApp'

const FIRMA_PRUEBA = 'data:image/png;base64,iVBORw0KGgo='
const HOY = new Date().toISOString().slice(0, 10)
// Pedro Rojas (id 1) tiene cuenta; el trabajador 2 no. Las respuestas correctas del ejemplo son 1, 0, 1.
const DATOS = { capacitacion_id: 1, servicio_id: 1, fecha: HOY, hora: '08:30', lugar: 'Sala', trabajadores: [1, 2], firma: FIRMA_PRUEBA }

/** RF_09 CA2 y CA3 (HR-38): realización en faena, prueba desde la cuenta del trabajador y reinducción pendiente. */
describe('HR-38 realización y prueba', () => {
  it('el supervisor registra la capacitación y se le advierte quién no tiene cuenta', async () => {
    renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Capacitaciones' }))
    await user.click(await screen.findByRole('button', { name: 'Registrar realización' }))
    const form = screen.getByRole('form', { name: 'Registrar capacitación realizada' })
    await user.type(within(form).getByLabelText('Lugar'), 'Sala de charlas')
    await user.click(within(form).getByRole('button', { name: 'Registrar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('al menos un asistente')
    await user.click(within(form).getByLabelText('Pedro Rojas'))
    expect(within(form).queryByText(/^Sin cuenta:/)).not.toBeInTheDocument()
    await user.click(within(form).getAllByLabelText(/\(sin cuenta\)/)[0])
    expect(within(form).getByText(/^Sin cuenta:/)).toHaveTextContent('prueba pendiente')
    // HR-39: sin su firma no se registra.
    await user.click(within(form).getByRole('button', { name: 'Registrar' }))
    expect(await within(form).findByText('Falta la firma')).toBeInTheDocument()
    await firmar(user, within(form).getByRole('group', { name: 'Tu firma' }))
    await user.click(within(form).getByRole('button', { name: 'Registrar' }))
    expect(await screen.findByText(/^Capacitación registrada/)).toBeInTheDocument()
    const tabla = screen.getByRole('table', { name: /^Asistentes de Trabajo seguro en altura/ })
    expect(within(tabla).getAllByText('Prueba pendiente')).toHaveLength(2)
    expect(within(tabla).getAllByText(/Necesita una cuenta/)).toHaveLength(1)
  })

  it('el trabajador responde desde su cuenta y ve su resultado', async () => {
    const api = crearMockApi(0)
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    await api.registrarRealizacion(DATOS)
    renderApp('/', api)
    const user = await ingresar('trabajador@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Capacitaciones' }))
    await user.click(await screen.findByRole('button', { name: 'Responder la prueba de Trabajo seguro en altura' }))
    const prueba = screen.getByRole('form', { name: 'Prueba de Trabajo seguro en altura' })
    await user.click(within(prueba).getByLabelText('1,0 m'))
    await user.click(within(prueba).getByLabelText('Antes de cada uso'))
    await user.click(within(prueba).getByRole('button', { name: 'Firmar y enviar' }))
    expect(within(prueba).getByRole('alert')).toHaveTextContent('Falta 1 pregunta')
    await user.click(within(prueba).getByLabelText(/No se inicia la tarea/))
    await user.click(within(prueba).getByRole('button', { name: 'Firmar y enviar' }))
    expect(within(prueba).getByRole('alert')).toHaveTextContent('Falta tu firma')
    await firmar(user, within(prueba).getByRole('group', { name: 'Tu firma' }))
    await user.click(within(prueba).getByRole('button', { name: 'Firmar y enviar' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Obtuviste 66 %')
    expect(await screen.findByText('Reprobado · 66 %')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Responder la prueba/ })).not.toBeInTheDocument()
    // HR-39: descarga su PDF y lo ve en sus documentos.
    expect(screen.getByRole('button', { name: 'Descargar el PDF de Trabajo seguro en altura' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Documentos' }))
    expect((await screen.findAllByText(/^Capacitación · Trabajo seguro en altura/)).length).toBeGreaterThan(0)
  })

  it('la reinducción queda pendiente, el supervisor la registra de nuevo y se cierra al aprobar', async () => {
    const api = crearMockApi(0)
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    await api.registrarRealizacion(DATOS)
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    await api.responderPrueba((await api.misCapacitaciones())[0].id, [0, 0, 1], FIRMA_PRUEBA)
    renderApp('/', api)
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Capacitaciones' }))
    expect(await screen.findByText('Reinducciones pendientes (1)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Registrar reinducción de Pedro Rojas/ }))
    const form = screen.getByRole('form', { name: 'Registrar capacitación realizada' })
    expect(within(form).getByLabelText('Pedro Rojas')).toBeChecked()
    await user.type(within(form).getByLabelText('Lugar'), 'Patio')
    await firmar(user, within(form).getByRole('group', { name: 'Tu firma' }))
    await user.click(within(form).getByRole('button', { name: 'Registrar' }))
    expect(await screen.findByText(/prueba nueva por responder/)).toBeInTheDocument()

    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    const pendiente = (await api.misCapacitaciones()).find((c) => c.resultado === 'PENDIENTE')!
    expect(await api.responderPrueba(pendiente.id, [1, 0, 1], FIRMA_PRUEBA)).toMatchObject({ puntaje: 100, resultado: 'APROBADO' })
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    expect(await api.reinduccionesPendientes()).toEqual([])
  })

  it('permisos, avisos y prueba única, igual que el servidor', async () => {
    const api = crearMockApi(0)
    for (const correo of ['admin@andinos.cl', 'trabajador@andinos.cl', 'revisor@andinos.cl']) {
      await api.login(correo, CLAVE_DEMO)
      await expect(api.registrarRealizacion(DATOS)).rejects.toMatchObject({ status: 403 })
    }
    await expect(api.listarRealizaciones()).rejects.toMatchObject({ status: 403 })
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    await expect(api.registrarRealizacion({ ...DATOS, trabajadores: [19] })).rejects.toMatchObject({ status: 400 })
    await expect(api.registrarRealizacion({ ...DATOS, firma: '' })).rejects.toMatchObject({ status: 400 })
    await expect(api.registrarRealizacion({ ...DATOS, fecha: '2999-01-01' })).rejects.toMatchObject({ status: 400 })
    const { asistentes } = await api.registrarRealizacion(DATOS)
    await expect(api.responderPrueba(asistentes[0].id, [1, 0, 1], FIRMA_PRUEBA)).rejects.toMatchObject({ status: 404 })
    await api.login('admin@andinos.cl', CLAVE_DEMO)
    expect((await api.listarNotificaciones())[0].mensaje).toContain('Sin cuenta para responder')
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    const mias = await api.misCapacitaciones()
    expect(mias).toHaveLength(1)
    expect(JSON.stringify(mias)).not.toContain('"correcta"')
    await expect(api.responderPrueba(mias[0].id, [1, 0, 1], '')).rejects.toMatchObject({ status: 400 })
    await api.responderPrueba(mias[0].id, [1, 0, 1], FIRMA_PRUEBA)
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    expect((await api.listarRealizaciones())[0].asistentes.map((a) => !!a.documento_archivo)).toEqual([true, false])
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    await expect(api.responderPrueba(mias[0].id, [1, 0, 1], FIRMA_PRUEBA)).rejects.toMatchObject({ status: 409 })
    await expect(api.responderPrueba(asistentes[1].id, [1, 0, 1], FIRMA_PRUEBA)).rejects.toMatchObject({ status: 404 })
  })
})
