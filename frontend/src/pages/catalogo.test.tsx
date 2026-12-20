import { screen, within } from '@testing-library/react'
import { CLAVE_DEMO } from '../api/mock/data'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const PDF = 'data:application/pdf;base64,JVBERi0xLjQK'

describe('RF_07 CA1 · catálogo de tipos de documento (HR-07)', () => {
  it('el super administrador agrega, edita y desactiva tipos; el desactivado ya no se ofrece', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Requisitos y alertas' }))
    const catalogo = await screen.findByRole('region', { name: 'Catálogo de tipos de documento' })
    await user.click(within(catalogo).getByRole('button', { name: 'Nuevo tipo' }))
    let form = within(catalogo).getByRole('form', { name: 'Nuevo tipo de documento' })
    await user.type(within(form).getByLabelText('Nombre'), 'f30')
    await user.click(within(form).getByRole('button', { name: 'Agregar al catálogo' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Ya existe')
    await user.clear(within(form).getByLabelText('Nombre'))
    await user.type(within(form).getByLabelText('Nombre'), 'Licencia de conducir')
    await user.selectOptions(within(form).getByLabelText('Departamento'), 'OPE')
    await user.type(within(form).getByLabelText('Vigencia en días (opcional)'), '730')
    await user.click(within(form).getByRole('button', { name: 'Agregar al catálogo' }))
    expect(await within(catalogo).findByRole('status')).toHaveTextContent('Licencia de conducir agregado al catálogo')
    expect(within(catalogo).getByText('730 días')).toBeInTheDocument()

    await user.click(within(catalogo).getByRole('button', { name: 'Editar Licencia de conducir' }))
    form = within(catalogo).getByRole('form', { name: 'Editar tipo de documento' })
    await user.click(within(form).getByLabelText('Requiere aprobación'))
    await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    expect(await within(catalogo).findByText('Requiere')).toBeInTheDocument()

    await user.click(within(catalogo).getByRole('button', { name: 'Desactivar Licencia de conducir' }))
    expect(await within(catalogo).findByRole('button', { name: 'Activar Licencia de conducir' })).toBeInTheDocument()
    expect((await api.listarTiposDocumento()).some((t) => t.nombre === 'Licencia de conducir')).toBe(false)
    expect((await api.listarTiposDocumento(true)).some((t) => t.nombre === 'Licencia de conducir')).toBe(true)
  })

  it('el administrador del cliente no ve el catálogo ni puede modificarlo', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Requisitos y alertas' }))
    await screen.findByRole('heading', { name: 'Requisitos y alertas' })
    expect(screen.queryByRole('region', { name: 'Catálogo de tipos de documento' })).not.toBeInTheDocument()
    await expect(api.crearTipoDocumento({ nombre: 'X', departamento: null, obligatorio: true, vigencia_dias: null, base_legal: false,
      requiere_aprobacion: false, activo: true })).rejects.toMatchObject({ status: 403 })
  })

  it('el requisito se cruza con los documentos por el tipo del catálogo y calcula el vencimiento por vigencia', async () => {
    const api = crearMockApi(0)
    await api.login('admin@santi.cl', CLAVE_DEMO)
    const tipo = await api.crearTipoDocumento({ nombre: 'Licencia de conducir', departamento: 'OPE', obligatorio: true, vigencia_dias: 30,
      base_legal: false, requiere_aprobacion: false, activo: true })
    const { usuario } = await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    const req = await api.crearRequisito({ empresa_id: 1, mandante: 'Codelco Demo', nombre: 'Licencia vigente', tipo_id: tipo.id, dias_aviso: 10 })
    expect(req.estado).toBe('FALTA')
    await expect(api.crearRequisito({ empresa_id: 1, mandante: 'Codelco Demo', nombre: 'Otra', tipo_id: tipo.id, dias_aviso: 10 }))
      .rejects.toThrow('ya exige')
    const carpeta = (await api.listarCarpetas(1))[0]
    const r = await api.cargarDocumentosMasivo(usuario, { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: tipo.id, fecha_vencimiento: null },
      [{ nombre: 'licencia.pdf', tipo_mime: 'application/pdf', tamano: 10, contenido: PDF }])
    const hoy = new Date().toISOString().slice(0, 10)
    const en30 = new Date(Date.parse(hoy) + 30 * 86400000).toISOString().slice(0, 10)
    expect(r.guardados[0]).toMatchObject({ tipo: 'Licencia de conducir', tipo_documento_id: tipo.id, fecha_vencimiento: en30 })
    expect((await api.listarRequisitos()).find((x) => x.id === req.id)?.estado).toBe('VIGENTE')
  })

  it('un registro de un formato con tipo cumple su requisito solo al aprobarse', async () => {
    const api = crearMockApi(0)
    await api.login('admin@santi.cl', CLAVE_DEMO)
    const tipo = await api.crearTipoDocumento({ nombre: 'Reporte diario', departamento: 'OPE', obligatorio: true, vigencia_dias: null,
      base_legal: false, requiere_aprobacion: false, activo: true })
    const formato = (await api.listarFormatos()).find((f) => f.codigo === 'SC-OPE-RDA-01')!
    await api.actualizarDatosFormato(formato.id, { ...formato, tipo_documento_id: tipo.id })
    await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    const req = await api.crearRequisito({ empresa_id: 1, mandante: 'Minera Andina Demo', nombre: 'Reporte diario', tipo_id: tipo.id, dias_aviso: 30 })
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    const auto = { fecha: '2026-12-20', hora: '08:00', usuario: 'Supervisor Andinos', dispositivo: 'x', version_formato: 1, gps: null }
    const valores = { actividades: 'Montaje', avance: 40, dotacion: 10, clima: '', incidentes: 'No', fotos: ['a', 'b'], adjunto: [], firma_supervisor: 'f' }
    const registro = await api.crearRegistro({ formato_id: formato.id, codigo: formato.codigo, version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3,
      automaticos: auto, valores })
    await api.login('prevencion@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    // HR-09: enviado y sin aprobar, el requisito queda PENDIENTE.
    expect((await api.listarRequisitos()).find((x) => x.id === req.id)?.estado).toBe('PENDIENTE')
    await api.validarRegistro(registro.id, 'APROBADO')
    expect((await api.listarRequisitos()).find((x) => x.id === req.id)?.estado).toBe('VIGENTE')
  })
})
