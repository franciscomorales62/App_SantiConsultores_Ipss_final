import { screen, within } from '@testing-library/react'
import { CLAVE_DEMO } from '../api/mock/data'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const PDF = 'data:application/pdf;base64,JVBERi0xLjQK'
const archivo = (nombre: string) => ({ nombre, tipo_mime: 'application/pdf', tamano: 10, contenido: PDF })
const enDias = (n: number) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Mock con un tipo que requiere aprobación y dos licencias cargadas por el administrador del cliente. */
async function conLicencias() {
  const api = crearMockApi(0)
  await api.login('admin@santi.cl', CLAVE_DEMO)
  const tipo = await api.crearTipoDocumento({ nombre: 'Licencia de conducir', departamento: 'OPE', obligatorio: true, vigencia_dias: null,
    base_legal: false, requiere_aprobacion: true, activo: true })
  const { usuario } = await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')
  const carpeta = (await api.listarCarpetas(1))[0]
  const base = { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: tipo.id, fecha_vencimiento: enDias(200) }
  const { guardados } = await api.cargarDocumentosMasivo(usuario, base, [archivo('licencia-ana.pdf'), archivo('licencia-luis.pdf')])
  return { api, usuario, carpeta, guardados }
}

describe('RF_07 · estados de documento calculados en el servidor (HR-09)', () => {
  it('el validador aprueba o rechaza con motivo, y el filtro Estado los encuentra', async () => {
    const { api } = await conLicencias()
    renderApp('/login', api)
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    const fila = async (nombre: string) => within((await screen.findByText(nombre)).closest('li')!)
    expect((await fila('licencia-ana')).getByText('Pendiente')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Aprobar licencia-ana' }))
    expect(await (await fila('licencia-ana')).findByText('Vigente')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aprobar licencia-ana' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Rechazar licencia-luis' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar rechazo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indica el motivo del rechazo')
    await user.type(screen.getByLabelText('Motivo del rechazo'), 'Licencia vencida')
    await user.click(screen.getByRole('button', { name: 'Confirmar rechazo' }))
    expect(await screen.findByText(/rechazado: Licencia vencida/)).toBeInTheDocument()
    expect((await fila('licencia-luis')).getByText('Rechazado')).toBeInTheDocument()

    const estados = screen.getByRole('group', { name: 'Estado' })
    await user.click(within(estados).getByRole('checkbox', { name: 'Rechazado' }))
    expect(screen.getByText('licencia-luis')).toBeInTheDocument()
    expect(screen.queryByText('licencia-ana')).not.toBeInTheDocument()
    await user.click(within(estados).getByRole('checkbox', { name: 'Vencido' }))
    expect(screen.getByText('Inducción ODI / Derecho a Saber')).toBeInTheDocument()
    expect(screen.queryByText('Contrato de trabajo')).not.toBeInTheDocument()
  })

  it('el revisor no ve los botones de validación', async () => {
    const { api } = await conLicencias()
    renderApp('/login', api)
    const user = await ingresar('revisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await screen.findByText('licencia-ana')
    expect(screen.queryByRole('button', { name: 'Aprobar licencia-ana' })).not.toBeInTheDocument()
  })

  it('el mock aplica las mismas reglas que el servidor', async () => {
    const { api, usuario, carpeta, guardados } = await conLicencias()
    expect(guardados.map((d) => [d.estado, d.validacion])).toEqual([['PENDIENTE', 'POR_VALIDAR'], ['PENDIENTE', 'POR_VALIDAR']])
    const base = { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: 4 }
    const cargar = async (vence: string | null) =>
      (await api.cargarDocumentosMasivo(usuario, { ...base, fecha_vencimiento: vence }, [archivo('x.pdf')])).guardados[0]
    expect((await cargar(null)).estado).toBe('VIGENTE') // sin vencimiento nunca vence (CA10)
    expect((await cargar(enDias(-1))).estado).toBe('VENCIDO')
    expect((await cargar(enDias(15))).estado).toBe('POR_VENCER')
    const en16 = await cargar(enDias(16))
    expect(en16.estado).toBe('VIGENTE')
    expect((await api.listarAlertas()).some((a) => a.documento_id === en16.id)).toBe(false)

    const examen = await cargar(enDias(30))
    await expect(api.validarDocumento(examen.id, 'APROBADO')).rejects.toThrow('no espera validación')
    await expect(api.validarDocumento(guardados[0].id, 'RECHAZADO', ' ')).rejects.toThrow('motivo')
    await api.login('supervisor@andinos.cl', CLAVE_DEMO)
    await expect(api.validarDocumento(guardados[0].id, 'APROBADO')).rejects.toThrow('Tu rol no puede validar documentos')
    await api.login('prevencion@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    expect((await api.validarDocumento(guardados[0].id, 'APROBADO')).estado).toBe('VIGENTE')
    await expect(api.validarDocumento(guardados[0].id, 'RECHAZADO', 'Tarde')).rejects.toThrow('no espera validación')
  })
})
