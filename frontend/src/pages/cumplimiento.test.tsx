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

describe('RF_11 CA1 y CA2 · cumplimiento calculado en el servidor (HR-23)', () => {
  it('requisitos sin documentos dan 0 % rojo; los rechazados y pendientes no suman', async () => {
    const api = crearMockApi(0)
    const { usuario } = await api.login('admin@santi.cl', CLAVE_DEMO)
    const empresa = async (id: number) => (await api.obtenerCumplimiento()).grupos.find((g) => g.empresa_id === id)!
    // La empresa 2 tiene exigidos y ningún documento: antes se veía 100 % verde (H-14).
    expect(await empresa(2)).toMatchObject({ requeridos: 6, cumplidos: 0, faltan: 6, porcentaje: 0, semaforo: 'ROJO', sin_requisitos: false })

    // El F30 que exige el mandante, con aprobación: mientras espera validación queda pendiente y no suma.
    const f30 = (await api.listarTiposDocumento()).find((t) => t.nombre === 'F30')!
    await api.editarTipoDocumento(f30.id, { requiere_aprobacion: true })
    const antes = await empresa(1)
    const carpeta = (await api.listarCarpetas(1))[0]
    await api.cargarDocumentosMasivo(usuario, { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: f30.id, fecha_vencimiento: enDias(200),
      trabajadores: [] }, [archivo('f30.pdf')])
    expect(await empresa(1)).toMatchObject({ requeridos: antes.requeridos, cumplidos: antes.cumplidos, faltan: antes.faltan - 1 })
    const doc = (await api.listarDocumentos(usuario)).find((d) => d.nombre === 'f30')!
    // Rechazado: el requisito de la empresa vuelve a faltar (como en la pantalla de requisitos).
    await api.validarDocumento(doc.id, 'RECHAZADO', 'Ilegible')
    expect(await empresa(1)).toMatchObject({ cumplidos: antes.cumplidos, faltan: antes.faltan })
    // Se carga otro F30 y se aprueba: ahora cumple.
    await api.cargarDocumentosMasivo(usuario, { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: f30.id, fecha_vencimiento: enDias(200),
      trabajadores: [] }, [archivo('f30-corregido.pdf')])
    const corregido = (await api.listarDocumentos(usuario)).find((d) => d.nombre === 'f30-corregido')!
    await api.validarDocumento(corregido.id, 'APROBADO')
    expect(await empresa(1)).toMatchObject({ cumplidos: antes.cumplidos + 1, vigentes: antes.vigentes + 1, faltan: antes.faltan - 1 })

    // Una empresa sin exigencias no está "al 100 %": no tiene porcentaje.
    const nueva = await api.crearEmpresa({ nombre: 'Empresa Nueva SpA', rut: '76.111.111-6', correo: 'n@nueva.cl', telefono: '+56 9 1234 5678', activo: true })
    expect(await empresa(nueva.id)).toMatchObject({ sin_requisitos: true, porcentaje: null, semaforo: null, requeridos: 0 })
  })

  it('agrupa por faena, departamento y carpeta, y cada empresa ve solo lo suyo', async () => {
    const api = crearMockApi(0)
    await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    const faenas = await api.obtenerCumplimiento('faena')
    expect(faenas.grupos.map((g) => g.empresa_id)).toEqual([1])
    expect(faenas.grupos[0]).toMatchObject({ servicio_id: 1, mandante: 'Minera Ficticia Uno', requeridos: 12 })
    const deptos = await api.obtenerCumplimiento('departamento')
    expect(deptos.grupos.map((g) => g.nombre)).toEqual(['Administración General', 'Operaciones', 'Prevención de Riesgos', 'RRHH y Relaciones Laborales'])
    expect(deptos.grupos.find((g) => g.departamento === 'OPE')).toMatchObject({ sin_requisitos: true })
    const carpetas = await api.obtenerCumplimiento('carpeta')
    expect(carpetas.grupos.find((g) => g.nombre === 'Prevención de Riesgos · Sin documento cargado')).toMatchObject({ carpeta_id: null, faltan: 12 })
    expect(carpetas.grupos.find((g) => g.nombre === 'Prevención de Riesgos · Capacitación')).toMatchObject({ porcentaje: 100, semaforo: 'VERDE' })

    await expect(api.obtenerCumplimiento('empresa', { empresa: 2 })).rejects.toMatchObject({ status: 404 })
    await expect(api.obtenerCumplimiento('faena', { servicio: 2 })).rejects.toMatchObject({ status: 404 })
    await expect(api.obtenerCumplimiento('otro' as never)).rejects.toMatchObject({ status: 400 })
    await api.login('trabajador@andinos.cl', CLAVE_DEMO, '76.543.210-3')
    await expect(api.obtenerCumplimiento()).rejects.toMatchObject({ status: 403 })
  })

  it('el dashboard y la lista de empresas muestran el porcentaje del servidor', async () => {
    const api = crearMockApi(0)
    await api.login('admin@santi.cl', CLAVE_DEMO)
    await api.crearEmpresa({ nombre: 'Empresa Nueva SpA', rut: '76.111.111-6', correo: 'n@nueva.cl', telefono: '+56 9 1234 5678', activo: true })
    renderApp('/login', api)
    const user = await ingresar('admin@santi.cl')
    await screen.findByRole('heading', { name: 'Cumplimiento documental' })
    const andinos = (await screen.findByRole('heading', { name: 'Montajes Andinos SpA' })).closest('.indicador')!
    expect(within(andinos as HTMLElement).getByLabelText('Cumplimiento 7 por ciento')).toBeInTheDocument()
    expect(andinos).toHaveClass('semaforo-rojo')
    expect(within(andinos as HTMLElement).getByText('de 15 exigidos', { exact: false })).toBeInTheDocument()
    const nueva = screen.getByRole('heading', { name: 'Empresa Nueva SpA' }).closest('.indicador')!
    expect(within(nueva as HTMLElement).getByText('Sin requisitos')).toBeInTheDocument()
    expect(within(nueva as HTMLElement).getByLabelText('Sin documentos exigidos')).toBeInTheDocument()
    expect(nueva.className).not.toMatch(/semaforo-/)
    // Las empresas inactivas no tienen tarjeta.
    expect(screen.queryByRole('heading', { name: 'Transportes Cordillera SpA' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Clientes' }))
    const fila = (await screen.findByRole('cell', { name: 'Montajes Andinos SpA' })).closest('tr')!
    expect(within(fila).getByText('7%')).toHaveClass('badge-vencido')
    const filaNueva = screen.getByRole('cell', { name: 'Empresa Nueva SpA' }).closest('tr')!
    expect(within(filaNueva).getByText('Sin requisitos')).toHaveClass('badge-faltante')
  })
})
