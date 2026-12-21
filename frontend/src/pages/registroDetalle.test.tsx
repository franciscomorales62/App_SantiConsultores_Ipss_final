import { screen, within } from '@testing-library/react'
import { crearMockApi } from '../api/mock/mockApi'
import { CLAVE_DEMO, RUT_EMPRESA_DEMO } from '../api/mock/data'
import { ingresar } from '../test/login'
import { renderApp } from '../test/renderApp'
import type { ValorCampo } from '../types'
import { FIRMA_PENDIENTE } from '../utils/validacion'

// HR-21 (H-10): el validador ve el contenido del registro (valores, fotos y firmas) antes de aprobar o rechazar.
const FIRMA = 'data:image/png;base64,iVBORw0KGgo='
const POSTERIOR = 'data:image/png;base64,UE9TVEVSSU9S'
const sesion = async (api: ReturnType<typeof crearMockApi>, correo: string) =>
  (await api.login(correo, CLAVE_DEMO, RUT_EMPRESA_DEMO[correo])).usuario

async function preparar() {
  const api = crearMockApi(0)
  const sup = await sesion(api, 'supervisor@andinos.cl')
  const base = {
    formato_id: 1, codigo: 'SC-PRP-CHA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: sup.id,
    automaticos: { fecha: '2026-12-20', hora: '08:00', usuario: sup.nombre, dispositivo: 'x', version_formato: 1, gps: null },
  }
  const valores = (fila: Record<string, ValorCampo>) => ({ tema: 'Uso de EPP', asistentes: [fila], foto: [FIRMA], firma_supervisor: FIRMA })
  // Folio 1: Pedro Rojas firmará desde su sesión y aún no firma. Folio 2: ya firmó desde su sesión.
  await api.crearRegistro({ ...base, valores: valores({ trabajador: '1', firma: FIRMA_PENDIENTE }) })
  await api.crearRegistro({ ...base, valores: valores({ trabajador: '1', firma: FIRMA_PENDIENTE }) })
  await sesion(api, 'trabajador@andinos.cl')
  const s = (await api.porFirmar()).find((x) => x.registro_id === 2)!
  await api.firmarSolicitud(s.id, POSTERIOR)
  return api
}

describe('Detalle del registro antes de validar (HR-21)', () => {
  it('la lista muestra los más recientes primero y cada uno enlaza a su detalle', async () => {
    renderApp('/login', await preparar())
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))
    const items = (await screen.findAllByRole('listitem')).filter((li) => li.classList.contains('registro'))
    expect(items.map((li) => within(li).getByRole('button', { name: /^(Revisar|Ver) el registro/ }).getAttribute('aria-label')))
      .toEqual(['Revisar el registro 2', 'Revisar el registro 1'])
    // Aprobar y rechazar ya no están en la lista.
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument()
  })

  it('el validador ve las firmas con su constancia y la firma pendiente antes de aprobar', async () => {
    renderApp('/login', await preparar())
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Registros' }))

    await user.click(await screen.findByRole('button', { name: 'Revisar el registro 1' }))
    expect(await screen.findByText('Uso de EPP')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Charla/ })).toBeInTheDocument()
    expect(screen.getByText('Firma pendiente: Pedro Rojas firmará desde su sesión.')).toBeInTheDocument()
    expect(screen.getByText(/Falta 1 firma de trabajadores que firman desde su sesión \(Pedro Rojas\)/)).toBeInTheDocument()
    // La firma del supervisor, con su constancia.
    const firmaSup = screen.getAllByRole('img').find((img) => img.getAttribute('alt')?.startsWith('Firma: Firma'))!
    expect(firmaSup).toHaveAttribute('src', FIRMA)
    expect(screen.getByText(/^Firmó: Supervisor Andinos · 20-12-2026 08:00:00 · presencial$/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Aprobar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Verificar integridad/ })).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: '← Registros' }))
    await user.click(await screen.findByRole('button', { name: 'Revisar el registro 2' }))
    expect(await screen.findByAltText('Firma: Firma 1')).toHaveAttribute('src', POSTERIOR)
    expect(screen.getByText(/· a distancia · identificado por su sesión en SantiApp$/)).toBeInTheDocument()
    expect(screen.queryByText(/Firma pendiente/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Aprobar' }))
    expect(await screen.findByText('Registro aprobado.')).toBeInTheDocument()
    expect(screen.getByText(/Validó/).nextElementSibling).toHaveTextContent('Prevencionista')

    // Rechazado el folio 1, la fila pendiente ya no espera la firma.
    await user.click(screen.getByRole('link', { name: '← Registros' }))
    await user.click(await screen.findByRole('button', { name: 'Revisar el registro 1' }))
    await user.click(await screen.findByRole('button', { name: 'Rechazar' }))
    await user.type(screen.getByLabelText('Motivo del rechazo'), 'Falta la firma de Pedro')
    await user.click(screen.getByRole('button', { name: 'Confirmar rechazo' }))
    expect(await screen.findByText('Sin firma: el registro se rechazó antes de que Pedro Rojas firmara.')).toBeInTheDocument()
  })

  it('el trabajador no ve el detalle: lo ve como documento PDF', async () => {
    const api = await preparar()
    await sesion(api, 'trabajador@andinos.cl')
    await expect(api.obtenerRegistro(1)).rejects.toThrow('Tu rol no puede descargar registros')
    await sesion(api, 'prevencion@andinos.cl')
    await expect(api.obtenerRegistro(99)).rejects.toThrow('Registro no encontrado')
  })
})
