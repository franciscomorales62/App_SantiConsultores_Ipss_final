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

describe('RF_07 CA2, CA3 y CA6 · documentos requeridos por trabajador (HR-11)', () => {
  it('la ficha de la nómina muestra los requeridos con su estado y se filtran por estado', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Faenas' }))
    await user.click(await screen.findByRole('button', { name: 'Documentos requeridos de Pedro Rojas' }))
    const ficha = await screen.findByRole('region', { name: 'Documentos requeridos de Pedro Rojas' })
    // La demo exige el examen (base legal, por trabajador); el de Pedro vence en 15 días.
    const fila = (await within(ficha).findByText('Examen')).closest('li')!
    expect(within(fila).getByText('Por vencer')).toBeInTheDocument()
    expect(within(fila).getByText(/Examen preocupacional · vence/)).toBeInTheDocument()

    await user.click(within(within(ficha).getByRole('group', { name: 'Estado' })).getByRole('checkbox', { name: 'Pendiente' }))
    expect(within(ficha).getByText('Ningún documento requerido con ese estado.')).toBeInTheDocument()
    await user.click(within(ficha).getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('region', { name: 'Documentos requeridos de Pedro Rojas' })).not.toBeInTheDocument()

    // Luis Muñoz no tiene examen cargado: su requerido queda pendiente (CA3).
    await user.click(screen.getByRole('button', { name: 'Documentos requeridos de Luis Muñoz' }))
    const otra = await screen.findByRole('region', { name: 'Documentos requeridos de Luis Muñoz' })
    const pendiente = within((await within(otra).findByText('Examen')).closest('li')!)
    expect(pendiente.getByText('Sin documento cargado · faena Montaje estructural Galpón 3')).toBeInTheDocument()
    expect(pendiente.getByText('Pendiente')).toBeInTheDocument()
  })

  it('el mock genera, enlaza y aísla los requeridos como el servidor', async () => {
    const api = crearMockApi(0)
    await api.login('admin@santi.cl', CLAVE_DEMO)
    const licencia = await api.crearTipoDocumento({ nombre: 'Licencia de conducir', departamento: 'OPE', obligatorio: true, vigencia_dias: null,
      base_legal: false, por_trabajador: true, requiere_aprobacion: false, activo: true })
    const { usuario } = await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    const rosa = await api.crearTrabajador({ empresa_id: 1, nombre: 'Rosa Fuentes', rut: '12.345.678-5', cargo: 'Rigger', servicio_id: 1 })
    const tipos = async (id = rosa.id) => Object.fromEntries((await api.listarRequeridosTrabajador(id)).map((r) => [r.tipo, r.estado]))
    expect(await tipos()).toEqual({ Examen: 'PENDIENTE' })

    // El mandante de la faena exige la licencia (comparando sin mayúsculas ni espacios).
    await api.crearRequisito({ empresa_id: 1, mandante: '  minera ficticia UNO', nombre: 'Licencia', tipo_id: licencia.id, dias_aviso: 15 })
    expect(await tipos()).toEqual({ Examen: 'PENDIENTE', 'Licencia de conducir': 'PENDIENTE' })

    // Cargar el documento asociado al trabajador lo cumple.
    const carpeta = (await api.listarCarpetas(1))[0]
    await api.cargarDocumentosMasivo(usuario, { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: licencia.id, fecha_vencimiento: enDias(100),
      trabajadores: [rosa.id] }, [archivo('licencia-rosa.pdf')])
    const [requerido] = (await api.listarRequeridosTrabajador(rosa.id)).filter((r) => r.tipo === 'Licencia de conducir')
    expect([requerido.estado, requerido.documento, requerido.fecha_vencimiento]).toEqual(['VIGENTE', 'licencia-rosa', enDias(100)])

    // Al cambiar de faena se van los de la anterior; la lista de la faena muestra solo su nómina activa.
    expect((await api.listarRequeridosFaena(1)).some((r) => r.trabajador === 'Rosa Fuentes')).toBe(true)
    await api.actualizarTrabajador(rosa.id, { servicio_id: null })
    expect(await tipos()).toEqual({})
    expect((await api.listarRequeridosFaena(1)).some((r) => r.trabajador === 'Rosa Fuentes')).toBe(false)

    // El trabajador ve solo su ficha y no la lista de la faena; otra empresa no ve nada.
    await api.login('trabajador@andinos.cl', CLAVE_DEMO)
    expect(Object.keys(await tipos(1))).toEqual(['Examen', 'Licencia de conducir'])  // Pedro está en la misma faena
    await expect(api.listarRequeridosTrabajador(2)).rejects.toThrow('Trabajador no encontrado')
    await expect(api.listarRequeridosFaena(1)).rejects.toThrow('Tu rol no puede ver la nómina de la faena')
    await api.login('admin@smnorte.cl', CLAVE_DEMO)
    await expect(api.listarRequeridosTrabajador(1)).rejects.toThrow('Trabajador no encontrado')
    await expect(api.listarRequeridosFaena(1)).rejects.toThrow('Faena no encontrada')
  })
})
