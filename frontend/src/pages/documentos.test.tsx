import { fireEvent, screen, within } from '@testing-library/react'
import { ingresar as entrar } from '../test/login'
import { renderApp } from '../test/renderApp'

async function ingresar(correo: string) {
  const user = await entrar(correo)
  await user.click(await screen.findByRole('link', { name: 'Documentos' }))
  await screen.findByRole('heading', { name: 'Documentos' })
  return user
}

describe('Documentos · observaciones del revisor (reunión 23-11)', () => {
  it('el revisor deja una observación con fecha "actualizar hasta"', async () => {
    renderApp()
    const user = await ingresar('revisor@andinos.cl')
    expect(screen.queryByRole('button', { name: /Subir documento escaneado/ })).not.toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Observar Inducción ODI / Derecho a Saber' }))
    await user.click(screen.getByRole('button', { name: 'Guardar observación' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe la observación')

    await user.type(screen.getByLabelText('Observación'), 'Falta firma del trabajador')
    await user.type(screen.getByLabelText('Actualizar hasta (opcional)'), '2026-12-15')
    await user.click(screen.getByRole('button', { name: 'Guardar observación' }))
    expect(await screen.findByText('Actualizar hasta 2026-12-15')).toBeInTheDocument()
    expect(screen.getByText(/Falta firma del trabajador/)).toBeInTheDocument()
    expect(screen.getByText('Observado')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Observar Contrato de trabajo' }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('button', { name: 'Guardar observación' })).not.toBeInTheDocument()
  })

  it('el trabajador no puede observar ni subir documentos', async () => {
    renderApp()
    await ingresar('trabajador@andinos.cl')
    expect(screen.queryByRole('button', { name: /Observar/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Subir documento/ })).not.toBeInTheDocument()
  })
})

describe('Documentos · escaneo de un documento en papel', () => {
  it('valida, guarda en la carpeta elegida y muestra el documento escaneado', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(screen.getByRole('button', { name: /Subir documento escaneado/ }))
    const form = screen.getByRole('form', { name: 'Subir documento escaneado' })
    await user.click(within(form).getByRole('button', { name: 'Guardar en la carpeta' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('carpeta de destino')

    await user.selectOptions(within(form).getByLabelText('Carpeta de destino'), 'Carpeta de ingreso')
    await user.click(within(form).getByRole('button', { name: 'Guardar en la carpeta' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('nombre')
    await user.type(within(form).getByLabelText('Nombre del documento'), 'Anexo de contrato')
    await user.click(within(form).getByRole('button', { name: 'Guardar en la carpeta' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Escanea')

    // HR-08: faena y trabajadores de la nómina (con la faena elegida se ofrecen sus trabajadores).
    await user.selectOptions(within(form).getByLabelText('Faena'), 'Montaje estructural Galpón 3')
    const trabajadores = within(form).getByRole('group', { name: 'Trabajadores del documento' })
    await user.click(within(trabajadores).getByLabelText('Carlos Soto'))
    await user.click(within(trabajadores).getByLabelText('Pedro Rojas'))
    await user.type(within(form).getByLabelText('Vence el (opcional)'), '2027-06-30')
    await user.click(within(form).getByRole('button', { name: /Escanear documento/ }))
    const escaner = within(form).getByRole('dialog', { name: 'Escáner de documentos' })
    await user.upload(within(escaner).getByLabelText('Subir PDF escaneado'), new File(['%PDF'], 'anexo.pdf', { type: 'application/pdf' }))
    await user.click(within(escaner).getByRole('button', { name: 'Listo: guardar escaneo' }))
    expect(await within(form).findByText(/anexo\.pdf/)).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Guardar en la carpeta' }))

    expect(await screen.findByText('Documento guardado en la carpeta')).toBeInTheDocument()
    expect(screen.getByText('Anexo de contrato')).toBeInTheDocument()
    expect(screen.getByText(/Pedro Rojas, Carlos Soto · faena Montaje estructural Galpón 3 · vence 2027-06-30 · escaneado/)).toBeInTheDocument()
  })

  it('el super administrador elige la empresa y puede cancelar', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    // Sin empresa elegida ve todo, pero no carga: primero elige la empresa.
    expect(screen.queryByRole('button', { name: /Subir documento escaneado/ })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Empresa'), 'Servicios Mineros del Norte Ltda.')
    await user.click(await screen.findByRole('button', { name: /Subir documento escaneado/ }))
    expect(screen.getByRole('form', { name: 'Subir documento escaneado' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('form', { name: 'Subir documento escaneado' })).not.toBeInTheDocument()
  })
})

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

describe('Documentos · RF_05 carpetas y filtros', () => {
  it('el administrador crea, renombra y elimina una carpeta propia; la carpeta vacía se muestra', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(screen.getByRole('button', { name: '+ Nueva carpeta' }))
    const form = screen.getByRole('form', { name: 'Nueva carpeta' })
    await user.selectOptions(within(form).getByLabelText('Departamento de la carpeta'), 'OPE')
    await user.type(within(form).getByLabelText('Nombre de la carpeta'), 'Planos de obra')
    await user.click(within(form).getByRole('button', { name: 'Crear carpeta' }))
    expect(await screen.findByText('Carpeta Planos de obra creada')).toBeInTheDocument()
    const nueva = screen.getByRole('button', { name: 'Renombrar carpeta Planos de obra' }).closest('details')!
    expect(within(nueva).getByText('Carpeta vacía')).toBeInTheDocument()

    vi.spyOn(window, 'prompt').mockReturnValue('Planos aprobados')
    await user.click(screen.getByRole('button', { name: 'Renombrar carpeta Planos de obra' }))
    expect(await screen.findByText('Carpeta renombrada a Planos aprobados')).toBeInTheDocument()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(await screen.findByRole('button', { name: 'Eliminar carpeta Planos aprobados' }))
    expect(await screen.findByText('Carpeta Planos aprobados eliminada')).toBeInTheDocument()
    // Las carpetas base no muestran acciones al administrador del cliente.
    expect(screen.queryByRole('button', { name: 'Eliminar carpeta Carpeta de ingreso' })).not.toBeInTheDocument()
    vi.restoreAllMocks()
  })

  it('filtra por tipo de documento y por rango de fecha de carga', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.selectOptions(screen.getByLabelText('Tipo de documento'), 'Contrato')
    expect(screen.getByText('Contrato de trabajo')).toBeInTheDocument()
    expect(screen.queryByText('Inducción ODI / Derecho a Saber')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Tipo de documento'), '')
    fireEvent.change(screen.getByLabelText('Cargado desde'), { target: { value: '2099-01-01' } })
    expect(await screen.findByText('No se encontraron documentos.')).toBeInTheDocument()
  })

  it('el supervisor no gestiona carpetas', async () => {
    renderApp()
    await ingresar('supervisor@andinos.cl')
    expect(screen.queryByRole('button', { name: '+ Nueva carpeta' })).not.toBeInTheDocument()
  })
})

describe('Documentos · RF_06 carga masiva', () => {
  it('sube varios archivos, informa los rechazados y permite descargar los guardados', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(screen.getByRole('button', { name: '⇪ Carga masiva' }))
    const form = screen.getByRole('form', { name: 'Carga masiva de documentos' })
    await user.click(within(form).getByRole('button', { name: 'Subir archivos' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('carpeta de destino')
    await user.selectOptions(within(form).getByLabelText('Carpeta de destino'), 'Carpeta de ingreso')
    await user.selectOptions(within(form).getByLabelText('Tipo de documento'), 'Certificado')
    await user.click(within(form).getByRole('button', { name: 'Subir archivos' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('al menos un archivo')

    await user.upload(within(form).getByLabelText('Archivos'), [
      new File([PDF], 'cert-afp.pdf', { type: 'application/pdf' }),
      new File([PNG], 'carnet.png', { type: 'image/png' }),
      new File([PNG], 'trucho.pdf', { type: 'application/pdf' }),
    ])
    expect(within(form).getByText('3 archivo(s) seleccionado(s)')).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Subir archivos' }))

    const resumen = await screen.findByRole('status', { name: 'Resumen de la carga' })
    expect(resumen).toHaveTextContent('2 de 3 archivo(s) guardado(s)')
    expect(resumen).toHaveTextContent('trucho.pdf: El contenido no corresponde a un archivo .pdf')
    // El resumen aparece antes de que termine de recargarse la lista: hay que esperar el enlace.
    const descarga = await screen.findByRole('link', { name: 'Descargar cert-afp' })
    expect(descarga).toHaveAttribute('download', 'cert-afp.pdf')
    expect(descarga.getAttribute('href')).toMatch(/^data:application\/pdf;base64,/)
  })
})
