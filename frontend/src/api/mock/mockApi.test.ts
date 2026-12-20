import { crearMockApi } from './mockApi'
import { empresasPorElegir } from '../types'
import { CLAVE_DEMO, RUT_EMPRESA_DEMO } from './data'
import type { Usuario } from '../../types'

const nueva = { nombre: 'Nueva SpA', rut: '11.111.111-1', correo: 'n@n.cl', telefono: '', activo: true }

async function sesion(correo: string): Promise<Usuario> {
  return (await crearMockApi(0).login(correo, CLAVE_DEMO, RUT_EMPRESA_DEMO[correo])).usuario
}

describe('mockApi', () => {
  it('inicia sesión con credenciales válidas y rechaza las inválidas (RF_01)', async () => {
    const api = crearMockApi(0)
    const s = await api.login(' ADMIN@santi.cl ', CLAVE_DEMO)
    expect(s.usuario.rol).toBe('SUPER_ADMIN')
    expect(s.token).toMatch(/^mock-token-/)
    await expect(api.login('admin@santi.cl', 'mala')).rejects.toMatchObject({ status: 401 })
    await expect(api.login('nadie@x.cl', CLAVE_DEMO)).rejects.toThrow('incorrectos')
  })

  it('recuperar clave valida el formato del correo', async () => {
    const api = crearMockApi(0)
    await expect(api.recuperarClave('x@x.cl')).resolves.toBeUndefined()
    await expect(api.recuperarClave('sin-arroba')).rejects.toMatchObject({ status: 400 })
  })

  it('aísla empresas y documentos por empresa del usuario (RNF_02)', async () => {
    const api = crearMockApi(0)
    const admin = await sesion('admin@santi.cl')
    const gerente = await sesion('admin@andinos.cl')
    expect(await api.listarEmpresas(admin)).toHaveLength(3)
    const propias = await api.listarEmpresas(gerente)
    expect(propias.map((e) => e.id)).toEqual([1])
    const docs = await api.listarDocumentos(gerente)
    expect(docs.every((d) => d.empresa_id === 1)).toBe(true)
    expect(await api.listarDocumentos(admin, 2)).toHaveLength(2)
    const usuarios = await api.listarUsuarios(gerente)
    expect(usuarios.every((u) => u.empresa_id === 1)).toBe(true)
    expect((await api.listarUsuarios(admin)).length).toBe(8)
  })

  it('crea una empresa con RUT formateado (RF_03)', async () => {
    const api = crearMockApi(0)
    const creada = await api.crearEmpresa({ ...nueva, rut: '111111111' })
    expect(creada).toMatchObject({ id: 4, rut: '11.111.111-1' })
    expect(creada.fecha_creacion).toBeTruthy()
  })

  it('rechaza RUT inválido, repetido o nombre vacío', async () => {
    const api = crearMockApi(0)
    await expect(api.crearEmpresa({ ...nueva, rut: '11.111.111-2' })).rejects.toThrow('RUT no es válido')
    await expect(api.crearEmpresa({ ...nueva, rut: '76.543.210-3' })).rejects.toThrow('Ya existe')
    await expect(api.crearEmpresa({ ...nueva, nombre: '  ' })).rejects.toThrow('nombre')
  })

  it('actualiza una empresa existente y permite conservar su propio RUT', async () => {
    const api = crearMockApi(0)
    const editada = await api.actualizarEmpresa(1, { nombre: 'Montajes Andinos SpA', rut: '76.543.210-3', correo: 'x@x.cl', telefono: '1', activo: false })
    expect(editada.activo).toBe(false)
    await expect(api.actualizarEmpresa(99, nueva)).rejects.toMatchObject({ status: 404 })
  })
})

describe('mockApi · formatos y registros', () => {
  const campos = [{ id: 'a', etiqueta: 'A', tipo: 'texto' as const, obligatorio: true }]
  const datos = {
    codigo: 'SC-OPE-FOT-02', nombre: 'Fotos', departamento: 'OPE' as const, carpeta_id: 13, ola: 2 as const, captura: ['Fo' as const],
    frecuencia: 'POR_TAREA' as const, hora_limite: null, llena: 'S', firma: '', valida: '', evidencia: '',
  }

  it('crea un formato, lo versiona y lo publica', async () => {
    const api = crearMockApi(0)
    const f = await api.crearFormato(datos)
    expect(f.estado).toBe('SIN_CONFIGURAR')
    await expect(api.cambiarEstadoFormato(f.id, 'PUBLICADO')).rejects.toThrow('Configura los campos')
    await expect(api.guardarVersion(f.id, [], 'Admin')).rejects.toThrow('al menos un campo')
    const v1 = await api.guardarVersion(f.id, campos, 'Admin')
    const v2 = await api.guardarVersion(f.id, [...campos, { ...campos[0], id: 'b' }], 'Admin')
    expect(v2.versiones.map((v) => v.version)).toEqual([1, 2])
    expect(v1.estado).toBe('BORRADOR')
    expect((await api.cambiarEstadoFormato(f.id, 'PUBLICADO')).estado).toBe('PUBLICADO')
    expect((await api.listarFormatos()).find((x) => x.id === f.id)?.versiones).toHaveLength(2)
    // Regresión: actualizar la ficha con un objeto Formato completo no pisa estado ni versiones
    const conTodo = { ...v2, estado: 'BORRADOR' as const, versiones: [] }
    const actualizado = await api.actualizarDatosFormato(f.id, conTodo)
    expect(actualizado.estado).toBe('PUBLICADO')
    expect(actualizado.versiones).toHaveLength(2)
  })

  it('rechaza códigos inválidos o repetidos y formatos inexistentes', async () => {
    const api = crearMockApi(0)
    await expect(api.crearFormato({ ...datos, codigo: 'FOT-1' })).rejects.toThrow('Código inválido')
    await expect(api.crearFormato({ ...datos, codigo: 'SC-PRP-CHA-01' })).rejects.toThrow('Ya existe')
    await expect(api.actualizarDatosFormato(1, { ...datos, codigo: 'SC-PRP-AST-01' })).rejects.toThrow('Ya existe')
    expect((await api.actualizarDatosFormato(1, { ...datos, codigo: 'SC-PRP-CHA-01', nombre: 'Charla 5 min' })).nombre).toBe('Charla 5 min')
    await expect(api.guardarVersion(999, campos, 'x')).rejects.toMatchObject({ status: 404 })
  })

  it('guarda registros válidos en la carpeta y los valida con motivo', async () => {
    const api = crearMockApi(0)
    const admin = await sesion('admin@santi.cl')
    const auto = { fecha: '2026-11-15', hora: '08:00', usuario: 'Supervisor', dispositivo: 'x', version_formato: 1, gps: null }
    const base = { formato_id: 6, codigo: 'SC-OPE-RDA-01', version: 1, empresa_id: 1, servicio_id: 1, usuario_id: 3, automaticos: auto }
    await expect(api.crearRegistro({ ...base, valores: {} })).rejects.toThrow('incompletos')
    await expect(api.crearRegistro({ ...base, version: 9, valores: {} })).rejects.toThrow('Versión')
    await api.cambiarEstadoFormato(6, 'PAUSADO')
    await expect(api.crearRegistro({ ...base, valores: {} })).rejects.toThrow('no está publicado')
    await api.cambiarEstadoFormato(6, 'PUBLICADO')

    const valores = { actividades: 'Montaje', avance: 40, dotacion: 10, clima: '', incidentes: 'No', fotos: ['a', 'b'], adjunto: [], firma_supervisor: 'data:f' }
    const r = await api.crearRegistro({ ...base, valores })
    expect(r.estado).toBe('ENVIADO')
    const docs = await api.listarDocumentos(admin, 1)
    expect(docs.some((d) => d.nombre === 'SC-OPE-RDA-01 · Reporte diario de actividades y avance' && d.carpeta === 'Reportes diarios')).toBe(true)

    await expect(api.validarRegistro(r.id, 'RECHAZADO', ' ')).rejects.toThrow('motivo')
    expect((await api.validarRegistro(r.id, 'APROBADO')).estado).toBe('APROBADO')
    await expect(api.validarRegistro(99, 'APROBADO')).rejects.toMatchObject({ status: 404 })
    expect(await api.listarRegistros(await sesion('admin@smnorte.cl'))).toHaveLength(0)
  })

  it('entrega carpetas, servicios y la nómina de 20 trabajadores ficticios', async () => {
    const api = crearMockApi(0)
    const admin = await sesion('admin@santi.cl')
    const sup = await sesion('supervisor@andinos.cl')
    expect(await api.listarTrabajadores(admin)).toHaveLength(20)
    expect(await api.listarTrabajadores(sup, 1)).toHaveLength(12)
    expect(await api.listarServicios(sup)).toHaveLength(1)
    expect((await api.listarCarpetas()).length).toBeGreaterThan(10)
  })

  it('el trabajador ve solo sus propios documentos', async () => {
    const api = crearMockApi(0)
    const docs = await api.listarDocumentos(await sesion('trabajador@andinos.cl'))
    expect(docs.length).toBeGreaterThan(0)
    expect(docs.every((d) => d.trabajador === 'Pedro Rojas')).toBe(true)
  })
})

describe('mockApi · escaneo y observaciones (reunión 23-11)', () => {
  const base = { empresa_id: 1, nombre: 'Contrato escaneado', departamento: 'RRHH' as const, carpeta: 'Carpeta de ingreso', trabajador: 'Pedro Rojas', fecha_vencimiento: null, obligatorio: true, archivos: ['contrato.pdf'] }

  it('carga un documento escaneado en su carpeta', async () => {
    const api = crearMockApi(0)
    const admin = await sesion('admin@andinos.cl')
    const doc = await api.cargarDocumento(admin, base)
    expect(doc).toMatchObject({ origen: 'ESCANEO', carpeta: 'Carpeta de ingreso', fecha_carga: expect.any(String) })
    expect((await api.listarDocumentos(admin)).some((d) => d.id === doc.id)).toBe(true)
  })

  it('valida permisos, empresa y datos del escaneo', async () => {
    const api = crearMockApi(0)
    const admin = await sesion('admin@andinos.cl')
    await expect(api.cargarDocumento(await sesion('revisor@andinos.cl'), base)).rejects.toMatchObject({ status: 403 })
    await expect(api.cargarDocumento(admin, { ...base, empresa_id: 2 })).rejects.toMatchObject({ status: 403 })
    await expect(api.cargarDocumento(admin, { ...base, nombre: ' ' })).rejects.toThrow('nombre')
    await expect(api.cargarDocumento(admin, { ...base, carpeta: '' })).rejects.toThrow('carpeta')
    await expect(api.cargarDocumento(admin, { ...base, archivos: [] })).rejects.toThrow('escaneado')
  })

  it('el revisor deja observaciones con fecha límite; el supervisor no puede', async () => {
    const api = crearMockApi(0)
    const revisor = await sesion('revisor@andinos.cl')
    const doc = await api.agregarObservacion(revisor, 4, { texto: 'Actualizar inducción', actualizar_hasta: '2026-12-15' })
    expect(doc.observaciones?.[0]).toMatchObject({ autor: 'Revisor Mandante', rol: 'REVISOR', actualizar_hasta: '2026-12-15' })
    await expect(api.agregarObservacion(revisor, 4, { texto: ' ', actualizar_hasta: null })).rejects.toThrow('Escribe')
    await expect(api.agregarObservacion(revisor, 8, { texto: 'x', actualizar_hasta: null })).rejects.toMatchObject({ status: 404 })
    await expect(api.agregarObservacion(await sesion('supervisor@andinos.cl'), 4, { texto: 'x', actualizar_hasta: null })).rejects.toMatchObject({ status: 403 })
  })
})

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
const PDF = 'data:application/pdf;base64,JVBERi0xLjQK'

describe('mockApi · RF_01 inicio de sesión con RUT de empresa y bloqueo', () => {
  it('ingresa con correo y clave; con varias empresas pide elegir y luego permite cambiar', async () => {
    const api = crearMockApi(0)
    expect((await api.login('admin@andinos.cl', CLAVE_DEMO)).usuario.empresa_id).toBe(1)
    const error = await api.login('prevencion@andinos.cl', CLAVE_DEMO).catch((e) => e)
    expect(empresasPorElegir(error)?.map((o) => o.empresa)).toEqual(['Montajes Andinos SpA', 'Servicios Mineros del Norte Ltda.'])
    const s = await api.login('prevencion@andinos.cl', CLAVE_DEMO, '77.123.456-9')
    expect(s.usuario.empresa_id).toBe(2)
    expect(s.usuario.empresas_disponibles?.map((o) => o.actual)).toEqual([false, true])
    expect((await api.cambiarEmpresa('765432103')).usuario.empresa_id).toBe(1)
    await expect(api.cambiarEmpresa('111111111')).rejects.toMatchObject({ status: 401 })
    await expect(api.login('admin@andinos.cl', CLAVE_DEMO, '77.123.456-9')).rejects.toThrow('incorrectos')
  })

  it('bloquea la cuenta 15 minutos tras 5 intentos fallidos, aun con la clave correcta', async () => {
    const api = crearMockApi(0)
    for (let i = 0; i < 4; i++) await expect(api.login('admin@santi.cl', 'mala')).rejects.toMatchObject({ status: 401 })
    await expect(api.login('admin@santi.cl', 'mala')).rejects.toMatchObject({ status: 423 })
    await expect(api.login('admin@santi.cl', CLAVE_DEMO)).rejects.toThrow('bloqueada temporalmente')
    // Solo se adelanta el reloj (Date); los temporizadores siguen reales.
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 15 * 60 * 1000 + 1)
      expect((await api.login('admin@santi.cl', CLAVE_DEMO)).usuario.rol).toBe('SUPER_ADMIN')
    } finally {
      vi.useRealTimers()
    }
  })

  it('un ingreso correcto reinicia el contador de intentos', async () => {
    const api = crearMockApi(0)
    for (let i = 0; i < 4; i++) await api.login('admin@santi.cl', 'mala').catch(() => null)
    await api.login('admin@santi.cl', CLAVE_DEMO)
    await expect(api.login('admin@santi.cl', 'mala')).rejects.toMatchObject({ status: 401 })
  })
})

describe('mockApi · RF_04 gestión de usuarios', () => {
  const base = { nombre: 'Ana Pérez', correo: 'ana@andinos.cl', rut: '11.111.111-1', rol: 'TRABAJADOR' as const, empresa_id: 1, activo: true }

  it('el administrador del cliente crea usuarios de su empresa y valida RUT y duplicados', async () => {
    const api = crearMockApi(0)
    const admin = (await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario
    const nuevo = await api.crearUsuario(admin, { ...base, rut: '111111111' })
    expect(nuevo.rut).toBe('11.111.111-1')
    await expect(api.crearUsuario(admin, { ...base, correo: 'otra@andinos.cl' })).rejects.toThrow('RUT')
    await expect(api.crearUsuario(admin, { ...base, rut: '22.222.222-2' })).rejects.toThrow('correo')
    await expect(api.crearUsuario(admin, { ...base, rut: '12.345.678-9' })).rejects.toThrow('no es válido')
    await expect(api.crearUsuario(admin, { ...base, rut: '22.222.222-2', correo: 'x@y.cl', empresa_id: 2 })).rejects.toMatchObject({ status: 403 })
  })

  it('no permite escalar privilegios ni gestionar usuarios sin el rol', async () => {
    const api = crearMockApi(0)
    const admin = (await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario
    await expect(api.crearUsuario(admin, { ...base, rol: 'ADMIN_CLIENTE' })).rejects.toThrow('No puedes asignar ese rol')
    const sup = (await api.login('supervisor@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario
    await expect(api.crearUsuario(sup, base)).rejects.toMatchObject({ status: 403 })
  })

  it('desactivar impide el ingreso; reactivar lo permite', async () => {
    const api = crearMockApi(0)
    const sa = (await api.login('admin@santi.cl', CLAVE_DEMO)).usuario
    const trab = (await api.login('trabajador@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario
    const datos = { nombre: trab.nombre, correo: trab.correo, rut: trab.rut!, rol: trab.rol, empresa_id: trab.empresa_id, activo: false }
    await api.actualizarUsuario(sa, trab.id, datos)
    await expect(api.login('trabajador@andinos.cl', CLAVE_DEMO, '76.543.210-3')).rejects.toThrow('incorrectos')
    await api.actualizarUsuario(sa, trab.id, { ...datos, activo: true })
    expect((await api.login('trabajador@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario.id).toBe(trab.id)
    await expect(api.actualizarUsuario(sa, sa.id, { nombre: sa.nombre, correo: sa.correo, rut: sa.rut!, rol: sa.rol, empresa_id: null, activo: false })).rejects.toThrow('propia cuenta')
  })
})

describe('mockApi · RF_05 carpetas por empresa', () => {
  it('crea, renombra y elimina carpetas propias; las base solo las cambia Santi', async () => {
    const api = crearMockApi(0)
    const admin = (await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario
    const nueva = await api.crearCarpeta(admin, { empresa_id: 1, departamento: 'OPE', nombre: 'Planos' })
    expect((await api.listarCarpetas(1)).some((c) => c.id === nueva.id)).toBe(true)
    expect((await api.listarCarpetas(2)).some((c) => c.id === nueva.id)).toBe(false)
    await expect(api.crearCarpeta(admin, { empresa_id: 1, departamento: 'OPE', nombre: 'planos' })).rejects.toThrow('Ya existe')
    expect((await api.renombrarCarpeta(admin, nueva.id, 'Planos y diagramas', 1)).nombre).toBe('Planos y diagramas')
    await api.eliminarCarpeta(admin, nueva.id, 1)
    expect((await api.listarCarpetas(1)).some((c) => c.id === nueva.id)).toBe(false)
    const baseC = (await api.listarCarpetas(1))[0]
    await expect(api.renombrarCarpeta(admin, baseC.id, 'Otro', 1)).rejects.toThrow('estructura base')
  })

  it('no elimina una carpeta con documentos y renombrar mueve sus documentos', async () => {
    const api = crearMockApi(0)
    const sa = (await api.login('admin@santi.cl', CLAVE_DEMO)).usuario
    const docs = await api.listarDocumentos(sa)
    const c = (await api.listarCarpetas(1)).find((x) => x.nombre === docs[0].carpeta && x.departamento === docs[0].departamento)!
    await expect(api.eliminarCarpeta(sa, c.id, 1)).rejects.toMatchObject({ status: 409 })
    await api.renombrarCarpeta(sa, c.id, 'Renombrada', 1)
    expect((await api.listarDocumentos(sa)).find((d) => d.id === docs[0].id)!.carpeta).toBe('Renombrada')
    const sup = (await api.login('supervisor@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario
    await expect(api.crearCarpeta(sup, { empresa_id: 1, departamento: 'PRP', nombre: 'X' })).rejects.toMatchObject({ status: 403 })
  })
})

describe('mockApi · RF_06 carga masiva', () => {
  it('guarda los archivos válidos y devuelve los rechazados con su motivo', async () => {
    const api = crearMockApi(0)
    const admin = (await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario
    const carpeta = (await api.listarCarpetas(1))[0]
    const certificado = (await api.listarTiposDocumento()).find((t) => t.nombre === 'Certificado')!
    const r = await api.cargarDocumentosMasivo(admin, { empresa_id: 1, carpeta_id: carpeta.id, tipo_id: certificado.id, fecha_vencimiento: '2027-01-31' }, [
      { nombre: 'a.pdf', tipo_mime: 'application/pdf', tamano: 1000, contenido: PDF },
      { nombre: 'b.png', tipo_mime: 'image/png', tamano: 2000, contenido: PNG },
      { nombre: 'falso.pdf', tipo_mime: 'application/pdf', tamano: 1000, contenido: PNG },
      { nombre: 'virus.exe', tipo_mime: 'application/octet-stream', tamano: 10, contenido: PDF },
      { nombre: 'grande.pdf', tipo_mime: 'application/pdf', tamano: 11 * 1024 * 1024, contenido: PDF },
    ])
    expect(r.recibidos).toBe(5)
    expect(r.guardados.map((d) => d.nombre_original)).toEqual(['a.pdf', 'b.png'])
    expect(r.guardados[0]).toMatchObject({ carpeta: carpeta.nombre, tipo: 'Certificado', tipo_documento_id: certificado.id, fecha_vencimiento: '2027-01-31' })
    expect(r.rechazados.map((x) => x.archivo)).toEqual(['falso.pdf', 'virus.exe', 'grande.pdf'])
    expect(r.rechazados[2].motivo).toContain('10 MB')
  })

  it('rechaza lotes vacíos, de más de 50 archivos o sin ningún archivo válido, y roles sin permiso', async () => {
    const api = crearMockApi(0)
    const admin = (await api.login('admin@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario
    const datos = { empresa_id: 1, carpeta_id: (await api.listarCarpetas(1))[0].id, tipo_id: 5, fecha_vencimiento: null }
    const uno = { nombre: 'a.pdf', tipo_mime: 'application/pdf', tamano: 10, contenido: PDF }
    await expect(api.cargarDocumentosMasivo(admin, datos, [])).rejects.toThrow('al menos un archivo')
    await expect(api.cargarDocumentosMasivo(admin, datos, Array(51).fill(uno))).rejects.toThrow('50')
    await expect(api.cargarDocumentosMasivo(admin, datos, [{ ...uno, nombre: 'x.exe' }])).rejects.toThrow('Ningún archivo')
    const rev = (await api.login('revisor@andinos.cl', CLAVE_DEMO, '76.543.210-3')).usuario
    await expect(api.cargarDocumentosMasivo(rev, datos, [uno])).rejects.toMatchObject({ status: 403 })
  })
})
