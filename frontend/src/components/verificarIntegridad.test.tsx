import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiProvider } from '../api/ApiContext'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO, RUT_EMPRESA_DEMO } from '../api/mock/data'
import type { ApiService } from '../api/types'
import type { Documento, VerificacionDocumento } from '../types'
import { VerificarIntegridad } from './VerificarIntegridad'

// RF_10 CA5 y CA6, RNF_03 (HR-20): la alteración se detecta desde la interfaz.
const doc = { id: 9, nombre: 'Certificado de altura' } as Documento
const H = 'a'.repeat(64)
const base: VerificacionDocumento = {
  id: 9, estado: 'INTEGRO', integro: true, hash_registrado: H, hash_actual: H, registro: null, constancias: [], firmas: null,
}

async function verificarCon(resultado: VerificacionDocumento) {
  const api = { verificarDocumento: async () => resultado } as unknown as ApiService
  render(<ApiProvider api={api}><VerificarIntegridad doc={doc} /></ApiProvider>)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Verificar integridad de Certificado de altura' }))
  return screen.findByRole('status', { name: 'Integridad de Certificado de altura' })
}

describe('Verificar integridad (RF_10 CA5 y CA6, HR-20)', () => {
  it('íntegro, con la huella y las constancias', async () => {
    const r = await verificarCon({ ...base, constancias: [{ solicitud_id: 3, estado: 'INTEGRO', hash_registrado: H, hash_actual: H }] })
    expect(within(r).getByText('Íntegro: el contenido coincide con la huella SHA-256 registrada.')).toHaveClass('aviso', 'aviso-ok')
    expect(within(r).getByText('La constancia de firma coincide con su huella.')).toBeInTheDocument()
    expect(within(r).getByTitle(H)).toHaveTextContent('aaaaaaaaaaaaaaaa…aaaaaaaa')
  })

  it('alterado: dice qué cambió', async () => {
    const r = await verificarCon({
      ...base, estado: 'ALTERADO', integro: false, hash_actual: 'b'.repeat(64),
      registro: { id: 4, estado: 'ALTERADO', hash_registrado: H, hash_actual: 'c'.repeat(64) },
    })
    expect(within(r).getByText('Alterado: el contenido no coincide con la huella registrada.')).toHaveClass('aviso', 'aviso-error')
    expect(within(r).getByText('El archivo cambió después de cargarlo.')).toBeInTheDocument()
    expect(within(r).getByText('Los datos del registro cambiaron después de enviarlo.')).toBeInTheDocument()
  })

  it('sin huella no se afirma que esté íntegro', async () => {
    const r = await verificarCon({ ...base, estado: 'SIN_HUELLA', integro: false, hash_registrado: null })
    expect(within(r).getByText(/^Sin huella registrada/)).toBeInTheDocument()
    expect(within(r).queryByText(/^Íntegro/)).not.toBeInTheDocument()
  })

  it('en el mock: verifica lo cargado y respeta quién ve el documento', async () => {
    const api = crearMockApi(0)
    const prev = (await api.login('prevencion@andinos.cl', CLAVE_DEMO, RUT_EMPRESA_DEMO['prevencion@andinos.cl'])).usuario
    const [d] = (await api.listarDocumentos(prev, 1)).filter((x) => x.fecha_carga)
    expect((await api.verificarDocumento(d.id)).estado).toBe('INTEGRO')
    await api.login('admin@smnorte.cl', CLAVE_DEMO, RUT_EMPRESA_DEMO['admin@smnorte.cl'])
    await expect(api.verificarDocumento(d.id)).rejects.toMatchObject({ status: 404 })
  })
})
