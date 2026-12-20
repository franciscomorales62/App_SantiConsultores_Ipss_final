import { screen, within } from '@testing-library/react'
import { CLAVE_DEMO } from '../api/mock/data'
import { crearMockApi } from '../api/mock/mockApi'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'

const PDF = 'data:application/pdf;base64,JVBERi0xLjQK'
const archivo = (nombre: string) => ({ nombre, tipo_mime: 'application/pdf', tamano: 10, contenido: PDF })

/** Mock con una licencia (tipo que requiere aprobación) cargada por el administrador del cliente. */
async function conLicencia() {
  const api = crearMockApi(0)
  await api.login('admin@santi.cl', CLAVE_DEMO)
  const tipo = await api.crearTipoDocumento({ nombre: 'Licencia de conducir', departamento: 'OPE', obligatorio: true, vigencia_dias: null,
    base_legal: false, requiere_aprobacion: true, activo: true })
  const { usuario } = await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')
  const carpeta = (await api.listarCarpetas(1))[0]
  const { guardados } = await api.cargarDocumentosMasivo(usuario, { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: tipo.id, fecha_vencimiento: null },
    [archivo('licencia-ana.pdf')])
  return { api, usuario, licencia: guardados[0] }
}

describe('RF_07 CA9 · historial de cambios de estado (HR-10)', () => {
  it('muestra la carga y la aprobación, con fecha, usuario, proceso y cambio', async () => {
    const { api, usuario } = await conLicencia()
    renderApp('/login', api)
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.click(await screen.findByRole('button', { name: 'Historial de licencia-ana' }))
    const lista = await screen.findByRole('list', { name: 'Historial de estados de licencia-ana' })
    expect(within(lista).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(new RegExp(`· ${usuario.nombre} · carga · Pendiente$`)),
    ])

    await user.click(screen.getByRole('button', { name: 'Aprobar licencia-ana' }))
    // La lista abierta se vuelve a pedir al cambiar el estado (se reemplaza); el cambio más reciente va primero.
    expect(await screen.findByText(/aprobación · Pendiente → Vigente$/)).toBeInTheDocument()
    const actual = screen.getByRole('list', { name: 'Historial de estados de licencia-ana' })
    expect(within(actual).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/aprobación · Pendiente → Vigente$/), expect.stringMatching(/carga · Pendiente$/),
    ])

    await user.click(screen.getByRole('button', { name: 'Historial de licencia-ana' }))
    expect(screen.queryByRole('list', { name: 'Historial de estados de licencia-ana' })).not.toBeInTheDocument()
  })

  it('el mock parte el historial de los documentos existentes y respeta quién puede verlos', async () => {
    const { api, licencia } = await conLicencia()
    const { usuario } = await api.login('prevencion@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    const vencido = (await api.listarDocumentos(usuario, 1)).find((d) => d.estado === 'VENCIDO')!
    expect(await api.historialDocumento(vencido.id)).toEqual([
      expect.objectContaining({ estado_anterior: null, estado_nuevo: 'VENCIDO', usuario: null, proceso: 'estado al activar el historial' }),
    ])

    await api.validarDocumento(licencia.id, 'RECHAZADO', 'Ilegible')
    const [rechazo, carga] = await api.historialDocumento(licencia.id)
    expect([rechazo.estado_anterior, rechazo.estado_nuevo, rechazo.proceso, rechazo.usuario]).toEqual(['PENDIENTE', 'RECHAZADO', 'rechazo', usuario.nombre])
    expect([carga.estado_anterior, carga.estado_nuevo, carga.proceso]).toEqual([null, 'PENDIENTE', 'carga'])

    // Otra empresa no lo ve; el trabajador solo ve sus propios documentos.
    await api.login('admin@smnorte.cl', CLAVE_DEMO)
    await expect(api.historialDocumento(licencia.id)).rejects.toThrow('Documento no encontrado')
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    await expect(api.historialDocumento(licencia.id)).rejects.toThrow('Documento no encontrado')
  })
})
