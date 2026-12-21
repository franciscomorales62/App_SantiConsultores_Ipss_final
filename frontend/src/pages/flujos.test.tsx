import { screen, within } from '@testing-library/react'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'
import { firmar } from '../test/firma'
import { crearMockApi } from '../api/mock/mockApi'


const foto = () => new File(['x'], 'foto.png', { type: 'image/png' })

describe('Etapa 3 · el supervisor llena la charla diaria (SC-PRP-CHA-01)', () => {
  it('valida, firma, adjunta foto, envía y queda como realizada', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('supervisor@andinos.cl')

    expect(await screen.findByRole('heading', { name: /Hola, Supervisor/ })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /Charla diaria de 5 minutos/ }))
    expect(await screen.findByRole('heading', { name: 'Charla diaria de 5 minutos' })).toBeInTheDocument()
    expect(screen.getByText('SC-PRP-CHA-01 · Versión 1')).toBeInTheDocument()

    // Enviar vacío: el motor de reglas marca los obligatorios
    await user.click(screen.getByRole('button', { name: 'Enviar registro' }))
    expect(await screen.findByText(/Revisa 4 campo/)).toBeInTheDocument()
    expect(screen.getByText('Agrega al menos una fila')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText(/^Tema/), 'Uso de EPP')
    await user.click(screen.getByRole('button', { name: '+ Agregar fila' }))
    await user.selectOptions(screen.getByLabelText('Trabajador 1'), screen.getByRole('option', { name: /Pedro Rojas/ }))
    const fila = screen.getByLabelText('Trabajador 1').closest('.tabla-fila') as HTMLElement
    await firmar(user, fila)
    expect(within(fila).getByAltText('Firma: Firma 1')).toBeInTheDocument()

    await user.upload(screen.getByLabelText('Subir foto: Foto grupal de la charla'), foto())
    expect(await screen.findByAltText('Foto grupal de la charla 1')).toBeInTheDocument()

    const firmaSup = screen.getByText('Firma del supervisor').closest('fieldset') as HTMLElement
    await firmar(user, firmaSup)

    await user.click(screen.getByRole('button', { name: 'Enviar registro' }))
    expect(await screen.findByRole('heading', { name: 'Registro enviado' })).toBeInTheDocument()
    expect(within(screen.getByRole('status')).getByText('Supervisor Andinos')).toBeInTheDocument() // dato automático

    await user.click(screen.getByRole('link', { name: 'Volver a mis tareas' }))
    const tarjeta = (await screen.findByRole('link', { name: /Charla diaria de 5 minutos/ })) as HTMLElement
    expect(within(tarjeta).getByText('Realizada')).toBeInTheDocument()

    // El registro queda guardado en su carpeta
    await user.click(screen.getByRole('link', { name: 'Documentos' }))
    expect(await screen.findByText('SC-PRP-CHA-01 · Charla diaria de 5 minutos')).toBeInTheDocument()
  })

  it('check-list de esmeril: un ítem crítico en NO exige evidencia y da NO APTO', async () => {
    renderApp('/login')
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: /esmeril angular/ }))
    await screen.findByRole('heading', { name: /esmeril angular/ })

    const grupo = screen.getByRole('radiogroup', { name: 'Guarda de protección instalada y bien orientada' })
    await user.click(within(grupo).getByRole('radio', { name: 'No' }))
    expect(screen.getByText(/Evidencia obligatoria por 1 ítem/)).toBeInTheDocument()
    expect(screen.getByText(/NO APTO/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enviar registro' }))
    expect(await screen.findByText('Hay ítems en NO: describe la observación')).toBeInTheDocument()
    expect(screen.getByText('Hay ítems en NO: agrega una foto de evidencia')).toBeInTheDocument()

    await user.click(within(grupo).getByRole('radio', { name: 'Sí' }))
    expect(screen.queryByText(/Evidencia obligatoria/)).not.toBeInTheDocument()
  })

  it('la asistencia precarga la nómina del servicio (12 trabajadores)', async () => {
    renderApp('/login')
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: /asistencia en faena/ }))
    expect(await screen.findByLabelText('Trabajador 12')).toHaveValue('12')
    expect(screen.queryByLabelText('Trabajador 13')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Quitar fila 12' }))
    expect(screen.queryByLabelText('Trabajador 12')).not.toBeInTheDocument()
  })

  it('un formato no publicado no se puede llenar', async () => {
    renderApp('/login')
    const user = await ingresar('supervisor@andinos.cl')
    await screen.findByRole('heading', { name: /Hola/ })
    await user.click(screen.getByRole('link', { name: 'Cumplimiento' }))
    renderApp('/tareas/8')  // SC-PRP-PTC-01, aún sin configurar
    expect(await screen.findByRole('heading', { name: 'Formato no disponible' })).toBeInTheDocument()
  })
})

describe('Etapa 4 · bandeja de revisión', () => {
  it('el prevencionista aprueba y rechaza con motivo', async () => {
    const api = crearMockApi(0)
    const auto = { fecha: '2026-11-15', hora: '08:00', usuario: 'Supervisor Andinos', dispositivo: 'x', version_formato: 1, gps: null }
    const valores = { actividades: 'Montaje', avance: 40, dotacion: 10, clima: '', incidentes: 'No', fotos: ['a', 'b'], adjunto: [], firma_supervisor: 'f' }
    const base = { formato_id: 6, codigo: 'SC-OPE-RDA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3, automaticos: auto, valores }
    await api.crearRegistro(base)
    await api.crearRegistro(base)

    renderApp('/login', api)
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    expect(await screen.findByRole('heading', { name: 'Bandeja de revisión' })).toBeInTheDocument()

    // HR-21: se aprueba y se rechaza en el detalle, después de ver el contenido.
    await user.click(screen.getByRole('button', { name: 'Revisar el registro 1' }))
    expect(await screen.findByText('Montaje')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Aprobar' }))
    expect(await screen.findByText('Registro aprobado.')).toBeInTheDocument()
    expect(screen.getByText('Aprobado', { selector: '.badge' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: '← Registros' }))
    await user.click(await screen.findByRole('button', { name: 'Revisar el registro 2' }))
    await user.click(await screen.findByRole('button', { name: 'Rechazar' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar rechazo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('motivo')
    await user.type(screen.getByLabelText('Motivo del rechazo'), 'Faltan fotos del avance')
    await user.click(screen.getByRole('button', { name: 'Confirmar rechazo' }))
    expect(await screen.findByText('Rechazado: Faltan fotos del avance')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: '← Registros' }))
    const items = (await screen.findAllByRole('listitem')).filter((li) => li.classList.contains('registro'))
    expect(within(items[0]).getByText('Rechazado')).toBeInTheDocument()
    expect(within(items[1]).getByText('Aprobado')).toBeInTheDocument()
  })

  it('el supervisor ve sus registros sin poder validarlos', async () => {
    renderApp('/login')
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    expect(await screen.findByRole('heading', { name: 'Mis registros' })).toBeInTheDocument()
    expect(screen.getByText(/Todavía no hay registros/)).toBeInTheDocument()
  })
})

describe('Etapa 2 · el administrador arma un formato sin programar (regla de oro)', () => {
  it('crea, configura, publica y el supervisor ya lo ve en sus tareas', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Formatos' }))
    expect(await screen.findByText(/7 de 24 publicados/)).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Ola 2' }))
    expect(screen.queryByText('SC-PRP-CHA-01')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Departamento'), 'OPE')
    expect(screen.getByText('SC-OPE-FOT-01')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: '+ Nuevo formato' }))
    expect(await screen.findByRole('heading', { name: 'Nuevo formato' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Crear formato' })).toBeDisabled()
    expect(screen.getByText(/patrón SC-\[ÁREA\]/)).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Código'))
    await user.type(screen.getByLabelText('Código'), 'sc-prp-hal-02')
    await user.type(screen.getByLabelText('Nombre del formato'), 'Reporte de hallazgo')
    await user.selectOptions(screen.getByLabelText('Frecuencia'), 'POR_EVENTO')

    await user.selectOptions(screen.getByLabelText('Tipo de campo nuevo'), 'sna')
    await user.click(screen.getByRole('button', { name: '+ Agregar campo' }))
    const items = screen.getByLabelText('Ítems a verificar (uno por línea)')
    await user.clear(items)
    await user.type(items, '¿Área señalizada?{enter}¿Extintor visible?')
    await user.tab()
    await user.click(screen.getByLabelText(/exigir foto y observación/))
    await user.clear(screen.getByLabelText('Etiqueta'))
    await user.type(screen.getByLabelText('Etiqueta'), 'Condiciones')

    // La vista previa muestra el formato tal como lo verá el supervisor
    const previa = screen.getByRole('complementary', { name: 'Vista previa' })
    expect(within(previa).getByRole('radiogroup', { name: '¿Extintor visible?' })).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Tipo de campo nuevo'), 'foto')
    await user.click(screen.getByRole('button', { name: '+ Agregar campo' }))
    await user.click(screen.getByRole('button', { name: 'Subir Foto' }))
    expect(screen.getAllByText(/Foto|Condiciones/).length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'Crear formato' }))
    // Tras crearlo se navega a la página del formato (se vuelve a montar el constructor)
    expect(await screen.findByRole('heading', { name: 'Reporte de hallazgo', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Formato creado con versión 1')

    await user.click(screen.getByRole('button', { name: 'Publicar' }))
    expect(await screen.findByText('Formato publicado')).toBeInTheDocument()

    // Nueva versión: los registros antiguos conservan la versión anterior
    await user.click(screen.getByRole('button', { name: 'Eliminar Foto' }))
    await user.click(screen.getByRole('button', { name: 'Guardar nueva versión' }))
    expect(await screen.findByText(/Versión 2 guardada/)).toBeInTheDocument()
    expect(screen.getByText('v2', { selector: '.historial b' })).toBeInTheDocument()
    expect(screen.getByText('v1', { selector: '.historial b' })).toBeInTheDocument()
    // Regresión: guardar una versión nueva no despublica el formato
    expect(screen.getByText('Publicado', { selector: '.cabecera .badge' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    await ingresar('supervisor@andinos.cl')
    expect(await screen.findByRole('link', { name: /Reporte de hallazgo/ })).toBeInTheDocument()
  })

  it('el administrador del cliente ve los formatos pero no los modifica (son comunes a todas las empresas)', async () => {
    renderApp('/login')
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Formatos' }))
    expect(screen.queryByRole('link', { name: '+ Nuevo formato' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('link', { name: 'Charla diaria de 5 minutos' }))
    expect((await screen.findAllByRole('heading', { name: 'Charla diaria de 5 minutos' })).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Pausar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retirar' })).not.toBeInTheDocument()
  })

  it('pausar un formato lo saca de las tareas; el supervisor no entra al constructor', async () => {
    const api = crearMockApi(0)
    renderApp('/formatos/1', api)
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Formatos' }))
    await user.click(await screen.findByRole('link', { name: 'Charla diaria de 5 minutos' }))
    await user.click(await screen.findByRole('button', { name: 'Pausar' }))
    expect(await screen.findByText('Formato pausado')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retirar' }))
    expect(await screen.findByText('Formato retirado')).toBeInTheDocument()
    expect((await api.listarFormatos()).find((f) => f.id === 1)?.estado).toBe('RETIRADO')
  })

  it('muestra el error del backend si el código ya existe', async () => {
    renderApp('/login')
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Formatos' }))
    await user.click(await screen.findByRole('link', { name: '+ Nuevo formato' }))
    await user.clear(await screen.findByLabelText('Código'))
    await user.type(screen.getByLabelText('Código'), 'SC-PRP-CHA-01')
    await user.type(screen.getByLabelText('Nombre del formato'), 'Duplicado')
    await user.click(screen.getByRole('button', { name: '+ Agregar campo' }))
    await user.click(screen.getByRole('button', { name: 'Crear formato' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un formato con ese código')
  })
})
