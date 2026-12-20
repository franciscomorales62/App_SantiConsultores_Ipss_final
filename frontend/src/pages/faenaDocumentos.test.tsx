import { screen, within } from '@testing-library/react'
import { CLAVE_DEMO } from '../api/mock/data'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const PDF = 'data:application/pdf;base64,JVBERi0xLjQK'
const archivo = (nombre: string) => ({ nombre, tipo_mime: 'application/pdf', tamano: 10, contenido: PDF })

describe('RF_05 CA3 y CA4 · documento asociado a faena y trabajadores (HR-08)', () => {
  it('la carga masiva asocia la faena y varios trabajadores, y el filtro Faena los encuentra', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.click(await screen.findByRole('button', { name: '⇪ Carga masiva' }))
    const form = screen.getByRole('form', { name: 'Carga masiva de documentos' })
    await user.selectOptions(within(form).getByLabelText('Carpeta de destino'), 'Carpeta de ingreso')
    await user.selectOptions(within(form).getByLabelText('Tipo de documento'), 'Certificado')
    await user.selectOptions(within(form).getByLabelText('Faena'), 'Montaje estructural Galpón 3')
    const grupo = within(form).getByRole('group', { name: 'Trabajadores del documento' })
    await user.click(within(grupo).getByLabelText('Luis Muñoz'))
    await user.click(within(grupo).getByLabelText('Jorge Díaz'))
    await user.upload(within(form).getByLabelText('Archivos'), new File(['%PDF-1.4'], 'cert-altura.pdf', { type: 'application/pdf' }))
    await user.click(within(form).getByRole('button', { name: 'Subir archivos' }))
    expect(await screen.findByRole('status', { name: 'Resumen de la carga' })).toHaveTextContent('1 de 1')
    expect(screen.getByText(/Luis Muñoz, Jorge Díaz · faena Montaje estructural Galpón 3/)).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Faena'), 'Sin faena (empresa)')
    expect(screen.queryByText('cert-altura')).not.toBeInTheDocument()
    expect(screen.getByText('Certificado F30-1')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Faena'), 'Montaje estructural Galpón 3')
    expect(screen.getByText('cert-altura')).toBeInTheDocument()
    expect(screen.getByText('Plan de faena')).toBeInTheDocument()
    expect(screen.queryByText('Certificado F30-1')).not.toBeInTheDocument()
  })

  it('rechaza faenas y trabajadores de otra empresa, y el supervisor debe elegir una de sus faenas', async () => {
    const api = crearMockApi(0)
    const { usuario } = await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    const carpeta = (await api.listarCarpetas(1))[0]
    const base = { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: 4, fecha_vencimiento: null }
    await expect(api.cargarDocumentosMasivo(usuario, { ...base, servicio_id: 2 }, [archivo('a.pdf')]))
      .rejects.toThrow('La faena no pertenece a la empresa')
    // La ficha 13 es de la nómina de la empresa 2 (Servicios Mineros del Norte).
    await expect(api.cargarDocumentosMasivo(usuario, { ...base, trabajadores: [1, 13] }, [archivo('a.pdf')]))
      .rejects.toThrow('nómina de la empresa')

    const { usuario: supervisor } = await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    await expect(api.cargarDocumentosMasivo(supervisor, base, [archivo('a.pdf')])).rejects.toThrow('Elige una de tus faenas')
    const r = await api.cargarDocumentosMasivo(supervisor, { ...base, servicio_id: 1 }, [archivo('a.pdf')])
    expect(r.guardados[0]).toMatchObject({ servicio_id: 1, servicio: 'Montaje estructural Galpón 3' })
  })

  it('el trabajador ve los documentos asociados a su ficha y no los de otros', async () => {
    const api = crearMockApi(0)
    const { usuario } = await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    const carpeta = (await api.listarCarpetas(1))[0]
    const base = { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: 4, fecha_vencimiento: null }
    const suyo = (await api.cargarDocumentosMasivo(usuario, { ...base, trabajadores: [1, 2] }, [archivo('suyo.pdf')])).guardados[0]
    const ajeno = (await api.cargarDocumentosMasivo(usuario, { ...base, trabajadores: [2] }, [archivo('ajeno.pdf')])).guardados[0]
    const { usuario: trabajador } = await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    const visibles = (await api.listarDocumentos(trabajador)).map((d) => d.id)
    expect(visibles).toContain(suyo.id)
    expect(visibles).not.toContain(ajeno.id)
    expect(visibles).toContain(1) // contrato de la demo, enlazado por su nombre único en la nómina
  })
})
