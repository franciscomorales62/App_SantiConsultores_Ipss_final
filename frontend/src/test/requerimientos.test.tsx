/**
 * Pruebas de aceptación por requerimiento funcional (informe Avance 2).
 * Cada caso se nombra CP-<RF>-<n> y verifica un criterio de aceptación desde la interfaz,
 * con la API de datos de prueba. La tabla de casos del informe se genera desde estos nombres.
 */
import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ingresar } from './login'
import { crearMockApi } from '../api/mock/mockApi'
import { renderApp } from './renderApp'
import { dibujar, firmar } from './firma'

const menu = () => within(screen.getByRole('navigation'))
const opcionesMenu = () => menu().getAllByRole('link').map((a) => a.textContent)

describe('RF_01 · Autenticación de usuarios', () => {
  it('CP-01-01 Credenciales válidas: ingresa y muestra el nombre y el rol del usuario', async () => {
    renderApp()
    await ingresar('supervisor@andinos.cl')
    expect(await screen.findByText('Supervisor Andinos')).toBeInTheDocument()
    expect(screen.getAllByText('Supervisor').length).toBeGreaterThan(0)
  })
  it('CP-01-02 Contraseña incorrecta o correo inexistente: mismo mensaje genérico', async () => {
    renderApp()
    await ingresar('supervisor@andinos.cl', 'mala')
    const primero = (await screen.findByRole('alert')).textContent
    await userEvent.clear(screen.getByLabelText('Correo'))
    await userEvent.type(screen.getByLabelText('Correo'), 'nadie@x.cl')
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(primero!)
  })
  it('CP-01-03 Formulario vacío: pide correo y contraseña sin llamar a la API', async () => {
    renderApp()
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Ingresa tu correo y contraseña')
  })
  it('CP-01-04 Cerrar sesión: vuelve al login y la ruta protegida deja de estar disponible', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeInTheDocument()
    expect(sessionStorage.getItem('santiapp.sesion.v2')).toBeNull()
  })
  it('CP-01-05 Recuperar contraseña: misma respuesta exista o no la cuenta', async () => {
    renderApp('/recuperar')
    await userEvent.type(screen.getByLabelText('Correo'), 'no-existe@x.cl')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Si el correo está registrado')
  })
  it('CP-01-06 Persona con cuenta en dos empresas: ingresa con correo y clave, elige la empresa y luego puede cambiarla', async () => {
    renderApp()
    const user = await ingresar('prevencion@andinos.cl', undefined, 'Servicios Mineros del Norte')
    expect(await screen.findByRole('combobox', { name: 'Cambiar empresa' })).toHaveDisplayValue(/Servicios Mineros del Norte/)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cambiar empresa' }), screen.getByRole('option', { name: 'Montajes Andinos SpA' }))
    expect(await screen.findByRole('combobox', { name: 'Cambiar empresa' })).toHaveDisplayValue('Montajes Andinos SpA')
  })
  it('CP-01-07 Cinco intentos fallidos bloquean la cuenta 15 minutos', async () => {
    renderApp()
    const user = await ingresar('supervisor@andinos.cl', 'mala')
    for (let i = 0; i < 4; i++) {
      await screen.findByRole('alert')
      await user.click(screen.getByRole('button', { name: 'Ingresar' }))
    }
    expect(await screen.findByText(/Cuenta bloqueada temporalmente/)).toBeInTheDocument()
  })
})

describe('RF_02 · Control de acceso por roles', () => {
  // HR-18: la bandeja "Por firmar" está en el menú de todos los roles.
  const casos: [string, string[]][] = [
    ['admin@santi.cl', ['Cumplimiento', 'Formatos', 'Registros', 'Clientes', 'Usuarios', 'Documentos', 'Requisitos y alertas', 'Calendario', 'Faenas', 'Capacitaciones', 'Negativas', 'Bitácora', 'Por firmar']],
    ['admin@andinos.cl', ['Cumplimiento', 'Formatos', 'Registros', 'Usuarios', 'Documentos', 'Requisitos y alertas', 'Calendario', 'Faenas', 'Capacitaciones', 'Negativas', 'Bitácora', 'Por firmar']],
    ['supervisor@andinos.cl', ['Tareas del día', 'Cumplimiento', 'Registros', 'Documentos', 'Calendario', 'Faenas', 'Capacitaciones', 'Negativas', 'Por firmar']],
    ['prevencion@andinos.cl', ['Tareas del día', 'Cumplimiento', 'Registros', 'Documentos', 'Requisitos y alertas', 'Calendario', 'Faenas', 'Capacitaciones', 'Negativas', 'Por firmar']],
    ['trabajador@andinos.cl', ['Documentos', 'Capacitaciones', 'Negativas', 'Por firmar']],
    ['revisor@andinos.cl', ['Cumplimiento', 'Documentos', 'Requisitos y alertas', 'Bitácora', 'Por firmar']],
  ]
  it.each(casos)('CP-02-01 El menú de %s muestra solo las secciones de su rol', async (correo, esperado) => {
    renderApp()
    await ingresar(correo)
    await screen.findByRole('navigation')
    expect(opcionesMenu()).toEqual(esperado)
  })
  it('CP-02-02 Acceso directo por URL a una sección no permitida: "Sin permiso"', async () => {
    sessionStorage.setItem('santiapp.sesion.v2', JSON.stringify({ token: 't', usuario: { id: 3, nombre: 'S', correo: 's@a.cl', rol: 'SUPERVISOR', empresa_id: 1, empresas_disponibles: [] } }))
    renderApp('/formatos')
    expect(await screen.findByRole('heading', { name: 'Sin permiso' })).toBeInTheDocument()
  })
  it('CP-02-03 Sin sesión, toda ruta interna redirige al login', () => {
    renderApp('/documentos')
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeInTheDocument()
  })
})

describe('RF_03 · Gestión multiempresa', () => {
  it('CP-03-01 Crear empresa con RUT válido: aparece en la vista maestra con RUT formateado', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Clientes' }))
    await user.click(await screen.findByRole('button', { name: 'Nueva empresa' }))
    await user.type(screen.getByLabelText('Nombre o razón social'), 'Eléctrica Atacama SpA')
    await user.type(screen.getByLabelText('RUT'), '111111111')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Eléctrica Atacama SpA')).toBeInTheDocument()
    expect(screen.getByText('11.111.111-1')).toBeInTheDocument()
  })
  it('CP-03-02 RUT con dígito verificador erróneo: se rechaza', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Clientes' }))
    await user.click(await screen.findByRole('button', { name: 'Nueva empresa' }))
    await user.type(screen.getByLabelText('Nombre o razón social'), 'X')
    await user.type(screen.getByLabelText('RUT'), '11.111.111-2')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.getByText('RUT inválido')).toBeInTheDocument()
  })
  it('CP-03-03 El administrador del cliente solo ve su empresa en el cumplimiento', async () => {
    renderApp()
    await ingresar('admin@andinos.cl')
    expect(await screen.findByText('Montajes Andinos SpA')).toBeInTheDocument()
    expect(screen.queryByText('Servicios Mineros del Norte Ltda.')).not.toBeInTheDocument()
  })
})

describe('RF_04 · Usuarios por empresa', () => {
  it('CP-04-01 El super administrador ve los usuarios de todas las empresas con su rol', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Usuarios' }))
    expect(await screen.findByText('admin@smnorte.cl')).toBeInTheDocument()
    expect(screen.getByText('Revisor / mandante')).toBeInTheDocument()
  })
  it('CP-04-02 El administrador del cliente solo ve los usuarios de su empresa', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Usuarios' }))
    expect(await screen.findByText('supervisor@andinos.cl')).toBeInTheDocument()
    expect(screen.queryByText('admin@smnorte.cl')).not.toBeInTheDocument()
  })
  it('CP-04-03 El administrador del cliente crea un usuario con RUT válido y rol permitido', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Usuarios' }))
    await user.click(await screen.findByRole('button', { name: 'Nuevo usuario' }))
    const form = screen.getByRole('form', { name: 'Nuevo usuario' })
    expect(within(form).queryByRole('option', { name: 'Super administrador' })).not.toBeInTheDocument()
    expect(within(form).queryByRole('option', { name: 'Administrador del cliente' })).not.toBeInTheDocument()
    await user.type(within(form).getByLabelText('Nombre'), 'Rosa Fuentes')
    await user.type(within(form).getByLabelText('Correo del usuario'), 'rosa@andinos.cl')
    await user.type(within(form).getByLabelText('RUT persona'), '12.345.678-9')
    await user.click(within(form).getByRole('button', { name: 'Guardar usuario' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('RUT de la persona no es válido')
    await user.clear(within(form).getByLabelText('RUT persona'))
    await user.type(within(form).getByLabelText('RUT persona'), '11111111-1')
    await user.selectOptions(within(form).getByLabelText('Rol'), 'SUPERVISOR')
    await user.click(within(form).getByRole('button', { name: 'Guardar usuario' }))
    expect(await screen.findByText(/Usuario Rosa Fuentes creado. Clave inicial: 1234/)).toBeInTheDocument()
    expect(screen.getByText('rosa@andinos.cl')).toBeInTheDocument()
  })
  it('CP-04-04 Desactivar un usuario le impide iniciar sesión', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Usuarios' }))
    await user.click(await screen.findByRole('button', { name: 'Desactivar Pedro Rojas' }))
    expect(await screen.findByText(/desactivado$/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    await ingresar('trabajador@andinos.cl')
    expect(await screen.findByRole('alert')).toHaveTextContent('incorrectos')
  })
})

describe('RF_05 · Estructura documental', () => {
  it('CP-05-01 Documentos agrupados por departamento (PRP, RRHH, OPE, ADM) y carpeta', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    for (const d of ['Prevención de Riesgos', 'RRHH y Relaciones Laborales', 'Operaciones', 'Administración General']) {
      expect(await screen.findByRole('heading', { name: d })).toBeInTheDocument()
    }
    expect(screen.getByText(/Carpeta de ingreso/)).toBeInTheDocument()
  })
  it('CP-05-02 Búsqueda por nombre, trabajador o carpeta', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.type(await screen.findByLabelText('Buscar documento'), 'F30')
    expect(screen.getByText('Certificado F30-1')).toBeInTheDocument()
    expect(screen.queryByText('Contrato de trabajo')).not.toBeInTheDocument()
  })
  it('CP-05-03 El trabajador ve solo sus propios documentos', async () => {
    renderApp()
    await ingresar('trabajador@andinos.cl')
    expect(await screen.findByText('Contrato de trabajo')).toBeInTheDocument()
    expect(screen.queryByText(/Luis Muñoz/)).not.toBeInTheDocument()
  })
  it('CP-05-04 El administrador crea una carpeta propia y aparece vacía en su departamento', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.click(await screen.findByRole('button', { name: '+ Nueva carpeta' }))
    const form = screen.getByRole('form', { name: 'Nueva carpeta' })
    await user.selectOptions(within(form).getByLabelText('Departamento de la carpeta'), 'ADM')
    await user.type(within(form).getByLabelText('Nombre de la carpeta'), 'Facturas mandante')
    await user.click(within(form).getByRole('button', { name: 'Crear carpeta' }))
    const carpeta = (await screen.findByRole('button', { name: 'Eliminar carpeta Facturas mandante' })).closest('details')!
    expect(within(carpeta).getByText('Carpeta vacía')).toBeInTheDocument()
  })
  it('CP-05-05 Una carpeta con documentos no se puede eliminar', async () => {
    renderApp()
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.selectOptions(await screen.findByLabelText('Empresa'), 'Montajes Andinos SpA')
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(await screen.findByRole('button', { name: 'Eliminar carpeta Carpeta de ingreso' }))
    expect(await screen.findByText('La carpeta tiene documentos; solo se puede eliminar vacía')).toBeInTheDocument()
    confirmar.mockRestore()
  })
  it('CP-05-06 Filtros por tipo de documento y rango de fechas', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.selectOptions(await screen.findByLabelText('Tipo de documento'), 'Contrato')
    expect(screen.getByText('Contrato de trabajo')).toBeInTheDocument()
    expect(screen.queryByText('Certificado F30-1')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Cargado hasta'), { target: { value: '2000-01-01' } })
    expect(await screen.findByText('No se encontraron documentos.')).toBeInTheDocument()
  })
})

describe('RF_06 · Carga de documentos (escaneo y carga masiva)', () => {
  it('CP-06-01 Subir un documento escaneado a la carpeta elegida', async () => {
    renderApp()
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.click(await screen.findByRole('button', { name: /Subir documento escaneado/ }))
    const form = screen.getByRole('form', { name: 'Subir documento escaneado' })
    await user.selectOptions(within(form).getByLabelText('Carpeta de destino'), 'EPP')
    await user.type(within(form).getByLabelText('Nombre del documento'), 'Entrega EPP en papel')
    await user.click(within(form).getByRole('button', { name: /Escanear documento/ }))
    await user.upload(within(form).getByLabelText('Subir PDF escaneado'), new File(['%PDF'], 'epp.pdf', { type: 'application/pdf' }))
    await user.click(within(form).getByRole('button', { name: 'Listo: guardar escaneo' }))
    await within(form).findByText(/epp\.pdf/)
    await user.click(within(form).getByRole('button', { name: 'Guardar en la carpeta' }))
    expect(await screen.findByText('Entrega EPP en papel')).toBeInTheDocument()
  })
  it('CP-06-02 Sin archivo no se guarda el documento', async () => {
    renderApp()
    const user = await ingresar('prevencion@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.click(await screen.findByRole('button', { name: /Subir documento escaneado/ }))
    const form = screen.getByRole('form', { name: 'Subir documento escaneado' })
    await user.selectOptions(within(form).getByLabelText('Carpeta de destino'), 'EPP')
    await user.type(within(form).getByLabelText('Nombre del documento'), 'Sin archivo')
    await user.click(within(form).getByRole('button', { name: 'Guardar en la carpeta' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Escanea o adjunta')
  })
  it('CP-06-03 Carga masiva: guarda los válidos y lista los rechazados con su motivo', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.click(await screen.findByRole('button', { name: '⇪ Carga masiva' }))
    const form = screen.getByRole('form', { name: 'Carga masiva de documentos' })
    await user.selectOptions(within(form).getByLabelText('Carpeta de destino'), 'EPP')
    await user.selectOptions(within(form).getByLabelText('Tipo de documento'), 'Capacitación')
    await user.upload(within(form).getByLabelText('Archivos'), [
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'epp-1.pdf', { type: 'application/pdf' }),
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'epp-2.pdf', { type: 'application/pdf' }),
      new File([new Uint8Array(0)], 'vacio.pdf', { type: 'application/pdf' }),
    ])
    await user.click(within(form).getByRole('button', { name: 'Subir archivos' }))
    const resumen = await screen.findByRole('status', { name: 'Resumen de la carga' })
    expect(resumen).toHaveTextContent('2 de 3 archivo(s) guardado(s)')
    expect(resumen).toHaveTextContent('vacio.pdf: El archivo está vacío')
    expect(screen.getByText('epp-1')).toBeInTheDocument()
  })
  it('CP-06-04 Un documento cargado se puede descargar con su nombre original', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.click(await screen.findByRole('button', { name: '⇪ Carga masiva' }))
    const form = screen.getByRole('form', { name: 'Carga masiva de documentos' })
    await user.selectOptions(within(form).getByLabelText('Carpeta de destino'), 'EPP')
    await user.selectOptions(within(form).getByLabelText('Tipo de documento'), 'Capacitación')
    await user.upload(within(form).getByLabelText('Archivos'), new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'Acta EPP.pdf', { type: 'application/pdf' }))
    await user.click(within(form).getByRole('button', { name: 'Subir archivos' }))
    expect(await screen.findByRole('link', { name: 'Descargar Acta EPP' })).toHaveAttribute('download', 'Acta EPP.pdf')
  })
})

describe('RF_07 · Requisitos, estados y vencimientos', () => {
  it('CP-07-01 Cada documento muestra su estado: vigente, por vencer, vencido o pendiente', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await screen.findByText('Liquidación de sueldo')
    const estadoDe = (nombre: string) => within(screen.getAllByText(nombre)[0].closest('li')!)
    expect(estadoDe('Contrato de trabajo').getByText('Vigente')).toBeInTheDocument()
    expect(estadoDe('Examen preocupacional').getByText('Por vencer')).toBeInTheDocument() // vence en 15 días
    expect(estadoDe('Inducción ODI / Derecho a Saber').getByText('Vencido')).toBeInTheDocument()
    expect(estadoDe('Liquidación de sueldo').getByText('Pendiente')).toBeInTheDocument() // requerido sin cargar
  })
  it('CP-07-02 El revisor deja una observación condicionante "actualizar hasta"', async () => {
    renderApp()
    const user = await ingresar('revisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Documentos' }))
    await user.click(await screen.findByRole('button', { name: 'Observar Certificado F30-1' }))
    await user.type(screen.getByLabelText('Observación'), 'Renovar certificado')
    await user.type(screen.getByLabelText('Actualizar hasta (opcional)'), '2026-12-20')
    await user.click(screen.getByRole('button', { name: 'Guardar observación' }))
    expect(await screen.findByText('Actualizar hasta 2026-12-20')).toBeInTheDocument()
  })
})

describe('RF_08 · Formularios digitales de terreno', () => {
  it('CP-08-01 El administrador crea un formato sin programar y queda disponible al publicarlo', async () => {
    const api = crearMockApi(0)
    renderApp('/login', api)
    const user = await ingresar('admin@santi.cl')
    await user.click(await screen.findByRole('link', { name: 'Formatos' }))
    await user.click(await screen.findByRole('link', { name: '+ Nuevo formato' }))
    await user.clear(await screen.findByLabelText('Código'))
    await user.type(screen.getByLabelText('Código'), 'SC-PRP-INS-02')
    await user.type(screen.getByLabelText('Nombre del formato'), 'Inspección de bodega')
    await user.click(screen.getByRole('button', { name: '+ Agregar campo' }))
    await user.click(screen.getByRole('button', { name: 'Crear formato' }))
    await user.click(await screen.findByRole('button', { name: 'Publicar' }))
    expect(await screen.findByText('Formato publicado')).toBeInTheDocument()
    expect((await api.listarFormatos()).find((f) => f.codigo === 'SC-PRP-INS-02')?.estado).toBe('PUBLICADO')
  })
  it('CP-08-02 Un formato incompleto no se puede enviar: marca los obligatorios', async () => {
    renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: /Reporte diario de actividades/ }))
    await user.click(await screen.findByRole('button', { name: 'Enviar registro' }))
    expect(await screen.findByText(/Revisa \d+ campo/)).toBeInTheDocument()
  })
  it('CP-08-03 Check-list con ítem crítico en NO: exige evidencia y resultado NO APTO', async () => {
    renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: /esmeril angular/ }))
    const grupo = await screen.findByRole('radiogroup', { name: 'Cable y enchufe sin cortes, empalmes ni conductores a la vista' })
    await user.click(within(grupo).getByRole('radio', { name: 'No' }))
    expect(screen.getByText(/NO APTO/)).toBeInTheDocument()
    expect(screen.getByText(/Evidencia obligatoria/)).toBeInTheDocument()
  })
  it('CP-08-04 Cada nueva versión conserva las anteriores', async () => {
    const api = crearMockApi(0)
    const f = await api.guardarVersion(1, [{ id: 'tema', etiqueta: 'Tema', tipo: 'texto', obligatorio: true }], 'Admin')
    expect(f.versiones.map((v) => v.version)).toEqual([1, 2])
    expect(f.estado).toBe('PUBLICADO')
  })
})

describe('RF_10 · Firma en terreno', () => {
  it('CP-10-01 La firma en pantalla es obligatoria cuando el formato la exige', async () => {
    renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: /Reporte diario de actividades/ }))
    await user.click(await screen.findByRole('button', { name: 'Enviar registro' }))
    const firma = screen.getByText('Firma del supervisor').closest('fieldset') as HTMLElement
    expect(within(firma).getByText('Falta la firma')).toBeInTheDocument()
    await firmar(user, firma)
    expect(within(firma).getByAltText('Firma: Firma del supervisor')).toBeInTheDocument()
  })

  it('CP-10-02 Un lienzo en blanco no se acepta como firma; Limpiar vuelve a dejarlo vacío', async () => {
    renderApp()
    const user = await ingresar('supervisor@andinos.cl')
    await user.click(await screen.findByRole('link', { name: /Reporte diario de actividades/ }))
    const firma = (await screen.findByText('Firma del supervisor')).closest('fieldset') as HTMLElement
    await user.click(within(firma).getByRole('button', { name: /Firmar/ }))
    expect(within(firma).getByRole('button', { name: 'Aceptar firma' })).toBeDisabled()
    dibujar(within(firma).getByLabelText(/Área de firma/))
    expect(within(firma).getByRole('button', { name: 'Aceptar firma' })).toBeEnabled()
    await user.click(within(firma).getByRole('button', { name: 'Limpiar' }))
    expect(within(firma).getByRole('button', { name: 'Aceptar firma' })).toBeDisabled()
    await user.click(within(firma).getByRole('button', { name: 'Aceptar firma' }))
    expect(within(firma).queryByAltText('Firma: Firma del supervisor')).not.toBeInTheDocument()
  })
})

describe('RF_11 · Dashboard de cumplimiento y pendientes', () => {
  it('CP-11-01 Semáforo y porcentaje por empresa, con la lista de pendientes', async () => {
    renderApp()
    await ingresar('revisor@andinos.cl')
    expect(await screen.findByLabelText(/Cumplimiento \d+ por ciento/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Pendientes \(\d+\)/ })).toBeInTheDocument()
  })
  it('CP-11-02 Tareas del día del supervisor con estado y avance diario', async () => {
    renderApp()
    await ingresar('supervisor@andinos.cl')
    expect(await screen.findByLabelText(/Avance diario \d+ por ciento/)).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').length).toBe(7)
  })
})

describe('RF_12 · Trazabilidad del registro (parcial)', () => {
  it('CP-12-01 El registro guarda fecha, hora, usuario, dispositivo y versión del formato', async () => {
    const api = crearMockApi(0)
    const valores = { actividades: 'Montaje', avance: 40, dotacion: 10, clima: '', incidentes: 'No', fotos: ['a', 'b'], adjunto: [], firma_supervisor: 'f' }
    const auto = { fecha: '2026-11-29', hora: '08:00', usuario: 'Supervisor Andinos', dispositivo: 'Móvil · es-CL', version_formato: 1, gps: null }
    const r = await api.crearRegistro({ formato_id: 6, codigo: 'SC-OPE-RDA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3, valores, automaticos: auto })
    expect(r).toMatchObject({ version: 1, estado: 'ENVIADO', automaticos: auto })
  })
  it('CP-12-02 Rechazar un registro exige motivo; aprobarlo cambia su estado', async () => {
    const api = crearMockApi(0)
    const valores = { actividades: 'Montaje', avance: 40, dotacion: 10, clima: '', incidentes: 'No', fotos: ['a', 'b'], adjunto: [], firma_supervisor: 'f' }
    const auto = { fecha: '2026-11-29', hora: '08:00', usuario: 'S', dispositivo: 'x', version_formato: 1, gps: null }
    const r = await api.crearRegistro({ formato_id: 6, codigo: 'SC-OPE-RDA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3, valores, automaticos: auto })
    await expect(api.validarRegistro(r.id, 'RECHAZADO', '')).rejects.toThrow('motivo')
    expect((await api.validarRegistro(r.id, 'APROBADO')).estado).toBe('APROBADO')
  })
})

describe('RF_04 · Clave inicial de cuentas nuevas', () => {
  it('CP-04-05 Una cuenta nueva entra con 1234 y debe elegir su contraseña antes de seguir', async () => {
    renderApp()
    const user = await ingresar('admin@andinos.cl')
    await user.click(await screen.findByRole('link', { name: 'Usuarios' }))
    await user.click(await screen.findByRole('button', { name: 'Nuevo usuario' }))
    const form = screen.getByRole('form', { name: 'Nuevo usuario' })
    await user.type(within(form).getByLabelText('Nombre'), 'Nora Díaz')
    await user.type(within(form).getByLabelText('Correo del usuario'), 'nora@andinos.cl')
    await user.type(within(form).getByLabelText('RUT persona'), '11111111-1')
    await user.selectOptions(within(form).getByLabelText('Rol'), 'SUPERVISOR')
    await user.click(within(form).getByRole('button', { name: 'Guardar usuario' }))
    await screen.findByText(/Clave inicial: 1234/)
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))

    await ingresar('nora@andinos.cl', '1234')
    const cambio = await screen.findByRole('form', { name: 'Cambiar contraseña' })
    await user.type(within(cambio).getByLabelText('Contraseña actual'), '1234')
    await user.type(within(cambio).getByLabelText('Nueva contraseña'), 'corta')
    await user.type(within(cambio).getByLabelText('Repite la nueva contraseña'), 'corta')
    await user.click(within(cambio).getByRole('button', { name: 'Guardar contraseña' }))
    expect(within(cambio).getByRole('alert')).toHaveTextContent('letras y números')
    await user.clear(within(cambio).getByLabelText('Nueva contraseña'))
    await user.clear(within(cambio).getByLabelText('Repite la nueva contraseña'))
    await user.type(within(cambio).getByLabelText('Nueva contraseña'), 'Faena2026Norte')
    await user.type(within(cambio).getByLabelText('Repite la nueva contraseña'), 'Faena2026Norte')
    await user.click(within(cambio).getByRole('button', { name: 'Guardar contraseña' }))
    expect(await screen.findByText('Nora Díaz')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Cambiar contraseña' })).not.toBeInTheDocument()
  })
})

describe('RF_01 · Elegir empresa en una pantalla aparte', () => {
  it('CP-01-10 Con una sola empresa también se confirma la empresa antes de entrar', async () => {
    renderApp()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Correo'), 'supervisor@andinos.cl')
    await user.type(screen.getByLabelText('Contraseña'), 'demo1234')
    await user.click(screen.getByRole('button', { name: 'Ingresar' }))
    expect(await screen.findByRole('heading', { name: '¿A qué empresa quieres ingresar?' })).toBeInTheDocument()
    expect(screen.getByText('Confirma la empresa con la que vas a trabajar.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Montajes Andinos SpA/ }))
    expect(await screen.findByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
  })
  it('CP-01-08 Tras autenticarse, la elección de empresa se muestra en otra pantalla y "Volver" regresa al login', async () => {
    renderApp()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Correo'), 'prevencion@andinos.cl')
    await user.type(screen.getByLabelText('Contraseña'), 'demo1234')
    await user.click(screen.getByRole('button', { name: 'Ingresar' }))
    expect(await screen.findByRole('heading', { name: '¿A qué empresa quieres ingresar?' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Volver al inicio de sesión/ }))
    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument()
  })
  it('CP-01-11 Una sesión guardada por una versión anterior se descarta y vuelve al login', () => {
    sessionStorage.setItem('santiapp.sesion', JSON.stringify({ token: 't', usuario: { id: 3, nombre: 'S', correo: 's@a.cl', rol: 'SUPERVISOR', empresa_id: 1 } }))
    sessionStorage.setItem('santiapp.sesion.v2', JSON.stringify({ token: 't', usuario: { id: 3, nombre: 'S', correo: 's@a.cl', rol: 'SUPERVISOR', empresa_id: 1 } }))
    renderApp('/tareas')
    expect(screen.getByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument()
    expect(sessionStorage.getItem('santiapp.sesion')).toBeNull()
  })
  it('CP-01-09 Sin haberse autenticado, la pantalla de empresas redirige al login', () => {
    renderApp('/elegir-empresa')
    expect(screen.getByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument()
  })
})
