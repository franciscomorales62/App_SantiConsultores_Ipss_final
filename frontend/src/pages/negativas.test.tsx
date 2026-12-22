import { screen, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO } from '../api/mock/data'
import type { NegativaInput, ResolucionNegativaInput } from '../types'
import { firmar } from '../test/firma'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const DATOS: NegativaInput = {
  servicio_id: 1, trabajador_id: 2, tarea_id: null, tarea: 'Soldar en altura', riesgo: 'Andamio sin barandas',
  fecha: new Date().toISOString().slice(0, 10), hora: '10:15', evidencias: [],
}
const png = (nombre: string) => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], nombre, { type: 'image/png' })

/** RF_15 CA1 y CA2 (HR-40): registro de la negativa y aviso inmediato al prevencionista. */
describe('HR-40 negativa a realizar una tarea', () => {
  it('el trabajador registra la propia con un respaldo y el prevencionista recibe el aviso', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    let user = await ingresar('trabajador@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Negativas' }))
    await user.click(await screen.findByRole('button', { name: 'Registrar negativa' }))
    const form = await screen.findByRole('form', { name: 'Registrar negativa' })
    expect(within(form).queryByLabelText('Trabajador que se niega')).not.toBeInTheDocument()
    await user.type(within(form).getByLabelText('¿Qué tarea es?'), 'Soldar en altura')
    await user.click(within(form).getByRole('button', { name: 'Registrar y avisar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Describe el riesgo')
    await user.type(within(form).getByLabelText('Riesgo identificado'), 'Andamio sin barandas')
    // Un archivo cuyo contenido no corresponde se rechaza al elegirlo.
    await user.upload(within(form).getByLabelText(/Agregar foto o archivo/), [png('andamio.png'), new File(['hola'], 'falso.png', { type: 'image/png' })])
    expect(await within(form).findByText(/falso\.png: El contenido no corresponde/)).toBeInTheDocument()
    expect(within(form).getByRole('img', { name: 'andamio.png' })).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Registrar y avisar' }))
    expect(await screen.findByText('Negativa registrada. Se avisó al prevencionista.')).toBeInTheDocument()
    const item = await screen.findByRole('listitem', { name: 'Pedro Rojas: Soldar en altura' })
    expect(within(item).getByText('Abierta')).toBeInTheDocument()
    expect(within(item).getByRole('button', { name: 'Descargar andamio.png' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('button', { name: 'Avisos, 1 sin leer' }))
    expect(await screen.findByText(/^Pedro Rojas se negó a realizar "Soldar en altura"/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Negativas' }))
    expect(await screen.findByRole('listitem', { name: 'Pedro Rojas: Soldar en altura' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registrar negativa' })).not.toBeInTheDocument()
  })

  it('el supervisor elige trabajador y tarea del calendario de su faena', async () => {
    const api = crearMockApi(0)
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    const tarea = (await api.opcionesNegativa()).tareas[0]
    renderApp('/login', api)
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Negativas' }))
    await user.click(await screen.findByRole('button', { name: 'Registrar negativa' }))
    const form = await screen.findByRole('form', { name: 'Registrar negativa' })
    await user.selectOptions(within(form).getByLabelText('Tarea'), String(tarea.id))
    expect(within(form).queryByLabelText('¿Qué tarea es?')).not.toBeInTheDocument()
    await user.type(within(form).getByLabelText('Riesgo identificado'), 'Viento fuerte')
    await user.click(within(form).getByRole('button', { name: 'Registrar y avisar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Elige un trabajador')
    await user.selectOptions(within(form).getByLabelText('Trabajador que se niega'), 'Luis Muñoz')
    await user.click(within(form).getByRole('button', { name: 'Registrar y avisar' }))
    expect(await screen.findByRole('listitem', { name: `Luis Muñoz: ${tarea.nombre}` })).toBeInTheDocument()
  })

  it('si la empresa no tiene prevencionista activo, no dice que se avisó', async () => {
    const api = crearMockApi(0)
    const registrar = api.registrarNegativa
    api.registrarNegativa = async (d) => ({ ...await registrar(d), avisados: 0 })
    renderApp('/login', api)
    const user = await ingresar('trabajador@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Negativas' }))
    await user.click(await screen.findByRole('button', { name: 'Registrar negativa' }))
    await user.type(await screen.findByLabelText('¿Qué tarea es?'), 'Soldar')
    await user.type(screen.getByLabelText('Riesgo identificado'), 'Caída')
    await user.click(screen.getByRole('button', { name: 'Registrar y avisar' }))
    expect(await screen.findByText(/no tiene un prevencionista activo/)).toBeInTheDocument()
  })

  it('permisos y aislamiento, igual que el servidor', async () => {
    const api = crearMockApi(0)
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    // Siempre queda a nombre propio.
    expect((await api.registrarNegativa(DATOS)).trabajador).toBe('Pedro Rojas')
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    await api.registrarNegativa(DATOS)
    expect(await api.listarNegativas()).toHaveLength(2)
    await expect(api.registrarNegativa({ ...DATOS, trabajador_id: 19 })).rejects.toMatchObject({ status: 400 })
    await expect(api.registrarNegativa({ ...DATOS, servicio_id: 2 })).rejects.toMatchObject({ status: 400 })
    await expect(api.registrarNegativa({ ...DATOS, fecha: '2999-01-01' })).rejects.toMatchObject({ status: 400 })
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    expect(await api.listarNegativas()).toHaveLength(1)
    for (const correo of ['admin@andinos.cl', 'revisor@andinos.cl', 'admin@santi.cl']) {
      await api.login(correo, CLAVE_DEMO)
      await expect(api.registrarNegativa(DATOS)).rejects.toMatchObject({ status: 403 })
    }
    await api.login('revisor@andinos.cl', CLAVE_DEMO)
    await expect(api.listarNegativas()).rejects.toMatchObject({ status: 403 })
    await api.login('admin@smnorte.cl', CLAVE_DEMO)
    expect(await api.listarNegativas()).toEqual([])
  })
})

/** RF_15 CA3 (HR-41): evaluación, resolución y firmas. */
describe('HR-41 resolución de una negativa', () => {
  const FIRMA = 'data:image/png;base64,AAAA'
  const RESOLUCION: ResolucionNegativaInput = { evaluacion: 'Sin barandas', resolucion: 'DETENIDA', medidas: '', firma: FIRMA, firma_trabajador: null }

  it('el prevencionista resuelve y el trabajador firma después desde su cuenta', async () => {
    const api = crearMockApi(0)
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    await api.registrarNegativa(DATOS)
    renderApp('/login', api)
    let user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Negativas' }))
    await user.click(await screen.findByRole('button', { name: 'Evaluar y resolver' }))
    const form = await screen.findByRole('form', { name: 'Resolver la negativa de Pedro Rojas' })
    const enviar = within(form).getByRole('button', { name: 'Firmar y resolver' })
    await user.type(within(form).getByLabelText('Evaluación'), 'El andamio no cumple')
    await user.click(within(form).getByRole('radio', { name: 'Tarea reanudada con medidas adicionales' }))
    await user.click(enviar)
    expect(within(form).getByRole('alert')).toHaveTextContent('Indica las medidas adicionales')
    await user.type(within(form).getByLabelText('Medidas adicionales'), 'Instalar barandas')
    await user.click(enviar)
    expect(within(form).getByRole('alert')).toHaveTextContent('Falta tu firma')
    await firmar(user, within(form).getByRole('group', { name: 'Tu firma' }))
    await user.click(enviar)
    expect(await screen.findByText(/Falta la firma de Pedro Rojas/)).toBeInTheDocument()
    expect(await screen.findByText('Falta firma')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    user = await ingresar('trabajador@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Negativas' }))
    expect(await screen.findByText('Instalar barandas')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Firmar la resolución' }))
    const propia = await screen.findByRole('form', { name: 'Firma de Pedro Rojas' })
    await firmar(user, propia)
    await user.click(within(propia).getByRole('button', { name: 'Guardar firma' }))
    expect(await screen.findByText(/Registro completo y firmado/)).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Descargar el PDF de Soldar en altura' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Firmar la resolución' })).not.toBeInTheDocument()
  })

  it('con las dos firmas en persona queda completa y no cambia', async () => {
    const api = crearMockApi(0)
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    const { id } = await api.registrarNegativa(DATOS)
    await expect(api.resolverNegativa(id, RESOLUCION)).rejects.toMatchObject({ status: 403 })
    await api.login('prevencion@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    await expect(api.firmarNegativa(id, FIRMA)).rejects.toMatchObject({ status: 409 })
    await expect(api.resolverNegativa(id, { ...RESOLUCION, resolucion: 'REANUDADA' })).rejects.toMatchObject({ status: 400 })
    await expect(api.resolverNegativa(id, { ...RESOLUCION, firma: '' })).rejects.toMatchObject({ status: 400 })
    const n = await api.resolverNegativa(id, { ...RESOLUCION, firma_trabajador: FIRMA })
    expect([n.estado, n.firma_trabajador_pendiente, !!n.documento_archivo]).toEqual(['RESUELTA', false, true])
    await expect(api.resolverNegativa(id, RESOLUCION)).rejects.toMatchObject({ status: 409 })
    await expect(api.firmarNegativa(id, FIRMA)).rejects.toMatchObject({ status: 409 })
  })

  it('nadie más firma por el trabajador ni resuelve en otra empresa', async () => {
    const api = crearMockApi(0)
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    const { id } = await api.registrarNegativa(DATOS)
    await api.login('prevencion@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    await api.resolverNegativa(id, RESOLUCION)
    for (const correo of ['supervisor@andinos.cl', 'admin@andinos.cl']) {
      await api.login(correo, CLAVE_DEMO)
      await expect(api.firmarNegativa(id, FIRMA)).rejects.toMatchObject({ status: 403 })
    }
    await api.login('admin@smnorte.cl', CLAVE_DEMO)
    await expect(api.firmarNegativa(id, FIRMA)).rejects.toMatchObject({ status: 404 })
  })
})
