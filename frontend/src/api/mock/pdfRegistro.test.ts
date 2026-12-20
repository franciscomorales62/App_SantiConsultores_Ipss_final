import { crearMockApi } from './mockApi'
import { CLAVE_DEMO, RUT_EMPRESA_DEMO } from './data'

/** RF_08 CA4 (HR-13): el documento de un registro trae su PDF guardado y se descarga como cualquier otro. */
describe('HR-13 PDF del registro en su carpeta', () => {
  it('el documento del registro se descarga y no lleva como trabajador a quien lo envió', async () => {
    const api = crearMockApi(0)
    const { usuario } = await api.login('admin@andinos.cl', CLAVE_DEMO, RUT_EMPRESA_DEMO['admin@andinos.cl'])
    const valores = { actividades: 'Montaje', avance: 40, dotacion: 10, clima: '', incidentes: 'No', fotos: ['a', 'b'], adjunto: [], firma_supervisor: 'f' }
    const automaticos = { fecha: '2026-12-20', hora: '08:00', usuario: 'Admin Andinos', dispositivo: 'x', version_formato: 1, gps: null }
    const r = await api.crearRegistro({ formato_id: 6, codigo: 'SC-OPE-RDA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: usuario.id, valores, automaticos })
    const doc = (await api.listarDocumentos(usuario)).find((d) => d.origen === 'FORMATO' && d.nombre.startsWith('SC-OPE-RDA-01'))!
    expect(doc.archivos).toEqual([`/api/documentos/${doc.id}/descargar/`])
    expect(doc.nombre_original).toBe(`SC-OPE-RDA-01_20261220_folio${String(r.id).padStart(6, '0')}.pdf`)
    expect(doc.trabajador).toBe('')
    expect(doc.estado).toBe('PENDIENTE')
  })
})
