import { vi } from 'vitest'
import { crearHttpApi, empresaDesdeBackend, mensajeDeError, usuarioDesdeBackend } from './httpApi'
import type { Usuario } from '../types'

const sa: Usuario = { id: 1, nombre: 'A', correo: 'a@a.cl', rol: 'SUPER_ADMIN', empresa_id: null }
const admin: Usuario = { id: 2, nombre: 'B', correo: 'b@b.cl', rol: 'ADMIN_CLIENTE', empresa_id: 7 }

function respuesta(status: number, cuerpo?: unknown) {
  return Promise.resolve({
    ok: status < 400, status,
    json: () => (cuerpo === undefined ? Promise.reject(new Error()) : Promise.resolve(cuerpo)),
    blob: () => Promise.resolve(new Blob(['x'])),
  } as Response)
}
const llamadasDe = (f: ReturnType<typeof vi.fn>) => f.mock.calls as unknown as [string, RequestInit][]
const cuerpo = (c: [string, RequestInit]) => JSON.parse(c[1].body as string)

describe('httpApi · contrato con el backend Django (v2.0)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('login: envía email/password/rut_empresa, pide /auth/yo/ con el token y devuelve la sesión', async () => {
    const yo = { id: 5, nombre: 'Sergio', correo: 's@x.cl', rol: 'SUPERVISOR', empresa_id: 1, debe_cambiar_clave: false }
    const fetchMock = vi.fn((url: string) => respuesta(200, url.endsWith('/auth/login/') ? { access: 'A1', refresh: 'R1' } : yo))
    vi.stubGlobal('fetch', fetchMock)
    const sesion = await crearHttpApi('/api', () => null).login(' s@x.cl ', 'clave', '76.111.222-8')
    expect(sesion).toEqual({ token: 'A1', refresh: 'R1', usuario: yo })
    const [login, me] = llamadasDe(fetchMock)
    expect(cuerpo(login)).toEqual({ email: 's@x.cl', password: 'clave', rut_empresa: '76.111.222-8' })
    expect(me[0]).toBe('/api/auth/yo/')
    expect((me[1].headers as Record<string, string>).Authorization).toBe('Bearer A1')
  })

  it('traduce usuarios y empresas del backend a los tipos del frontend', () => {
    expect(usuarioDesdeBackend({
      id: 3, username: 'u', first_name: 'Ana', last_name: 'Soto', email: 'a@x.cl', is_active: false,
      roles: ['Administrador del cliente'], vinculo_empresa: { empresa_id: 1, rut: '11111111-1' },
    })).toEqual({ id: 3, nombre: 'Ana Soto', correo: 'a@x.cl', rol: 'ADMIN_CLIENTE', empresa_id: 1, rut: '11.111.111-1', activo: false })
    expect(usuarioDesdeBackend({ id: 4, username: 'raiz', first_name: '', last_name: '', email: '', is_active: true,
      roles: ['Super administrador'], vinculo_empresa: null })).toMatchObject({ nombre: 'raiz', rol: 'SUPER_ADMIN', empresa_id: null })
    expect(empresaDesdeBackend({ id: 1, razon_social: 'X SpA', rut: '76111222-8', contacto: 'c@x.cl', activa: true }))
      .toEqual({ id: 1, nombre: 'X SpA', rut: '76.111.222-8', correo: 'c@x.cl', telefono: '', activo: true, fecha_creacion: '' })
  })

  it('usuarios: crea sin contraseña (clave inicial en el backend) y edita con PATCH', async () => {
    // Como Django: la respuesta de crear no trae `roles` ni `is_active`.
    const back = { id: 9, username: 'r', first_name: 'Rosa', last_name: 'Fuentes', email: 'r@x.cl',
      vinculo_empresa: { empresa_id: 7, rut: '11111111-1' } }
    const fetchMock = vi.fn(() => respuesta(200, back))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    const datos = { nombre: 'Rosa Fuentes', correo: 'R@x.cl', rut: '11.111.111-1', rol: 'SUPERVISOR' as const, empresa_id: 7, activo: true }
    expect(await api.crearUsuario(admin, datos)).toMatchObject({ nombre: 'Rosa Fuentes', rol: 'SUPERVISOR', activo: true, empresa_id: 7 })
    await api.actualizarUsuario(admin, 9, { ...datos, activo: false })
    await api.actualizarUsuario(sa, 1, { ...datos, rol: 'SUPER_ADMIN', empresa_id: null })
    const [crear, editar, propia] = llamadasDe(fetchMock)
    expect(cuerpo(crear)).toMatchObject({ first_name: 'Rosa', last_name: 'Fuentes', email: 'r@x.cl', rol: 'Supervisor', rut: '11.111.111-1', empresa_id: 7 })
    expect(cuerpo(crear).username).toMatch(/^r_/)
    expect(cuerpo(crear)).not.toHaveProperty('password')
    expect([editar[0], editar[1].method, cuerpo(editar).is_active]).toEqual(['/api/usuarios/9/', 'PATCH', false])
    expect(cuerpo(propia)).not.toHaveProperty('empresa_id')
  })

  it('un cliente obtiene su empresa desde /auth/yo/ (empresas/ es solo del super administrador)', async () => {
    const e = { id: 7, razon_social: 'Propia', rut: '76111222-8', contacto: 'c', activa: true }
    const fetchMock = vi.fn((url: string) => respuesta(200, url.endsWith('/auth/yo/') ? { empresa: e } : [e, { ...e, id: 8 }]))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    expect((await api.listarEmpresas(admin)).map((x) => x.id)).toEqual([7])
    expect((await api.listarEmpresas(sa)).map((x) => x.id)).toEqual([7, 8])
    vi.stubGlobal('fetch', vi.fn(() => respuesta(200, { empresa: null })))
    expect(await api.listarEmpresas(admin)).toEqual([])
  })

  it('empresas usan razon_social/contacto y PATCH', async () => {
    const fetchMock = vi.fn(() => respuesta(200, { id: 5, razon_social: 'X', rut: '1-9', contacto: 'c', activa: true }))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    await api.actualizarEmpresa(5, { nombre: 'X', rut: '1-9', correo: 'c', telefono: '+56', activo: true })
    const [c] = llamadasDe(fetchMock)
    expect([c[0], c[1].method, cuerpo(c)]).toEqual(['/api/empresas/5/', 'PATCH', { razon_social: 'X', rut: '1-9', contacto: 'c', telefono: '+56', activa: true }])
  })

  it('rutas planas de operación (carpetas, documentos, formatos, registros) y carga masiva en multipart', async () => {
    const fetchMock = vi.fn(() => respuesta(200, {}))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    await api.listarCarpetas(1)
    await api.crearCarpeta(admin, { empresa_id: 1, departamento: 'OPE', nombre: 'Planos' })
    await api.renombrarCarpeta(admin, 20, 'Otro', 1)
    await api.eliminarCarpeta(admin, 20, 1)
    await api.cargarDocumentosMasivo(admin, { empresa_id: 1, carpeta_id: 3, tipo_id: 5, fecha_vencimiento: '2027-01-01' },
      [{ nombre: 'a.pdf', tipo_mime: 'application/pdf', tamano: 4, contenido: 'data:application/pdf;base64,JVBERg==' }])
    await api.cambiarClave('1234', 'Nueva2026')
    await api.listarTrabajadores(admin, 2)
    const llamadas = llamadasDe(fetchMock)
    expect(llamadas.map((c) => [c[0], c[1].method ?? 'GET'])).toEqual([
      ['/api/carpetas/?empresa=1', 'GET'], ['/api/carpetas/', 'POST'], ['/api/carpetas/20/', 'PATCH'], ['/api/carpetas/20/?empresa=1', 'DELETE'],
      ['/api/documentos/carga-masiva/', 'POST'], ['/api/auth/cambiar-clave/', 'POST'], ['/api/trabajadores/?servicio=2', 'GET'],
    ])
    const form = llamadas[4][1].body as FormData
    expect([form.get('tipo_id'), form.get('fecha_vencimiento'), (form.get('archivos') as File).name]).toEqual(['5', '2027-01-01', 'a.pdf'])
    expect(llamadas[4][1].headers).not.toHaveProperty('Content-Type')
    expect(cuerpo(llamadas[5])).toEqual({ clave_actual: '1234', clave_nueva: 'Nueva2026' })
  })

  it('renueva el token una vez ante un 401 y repite la solicitud', async () => {
    let token = 'viejo'
    const guardar = vi.fn((t: string) => { token = t })
    const fetchMock = vi.fn((url: string, op: RequestInit) => {
      if (url.endsWith('/auth/refresh/')) return respuesta(200, { access: 'nuevo', refresh: 'R2' })
      return (op.headers as Record<string, string>).Authorization === 'Bearer nuevo' ? respuesta(200, []) : respuesta(401, { detail: 'Token vencido' })
    })
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', { leer: () => ({ token, refresh: 'R1' }), guardar })
    await expect(api.listarFormatos()).resolves.toEqual([])
    expect(guardar).toHaveBeenCalledWith('nuevo', 'R2')
    // Sin refresh token, el 401 llega a la pantalla.
    token = 'viejo'
    const sinRefresh = crearHttpApi('/api', { leer: () => ({ token: 'viejo' }), guardar })
    await expect(sinRefresh.listarFormatos()).rejects.toMatchObject({ status: 401 })
  })

  it('descarga protegida con el token', async () => {
    const fetchMock = vi.fn(() => respuesta(200))
    vi.stubGlobal('fetch', fetchMock)
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    await crearHttpApi('/api', () => 't').descargarArchivo('/api/documentos/4/descargar/', 'a.pdf')
    expect(llamadasDe(fetchMock)[0][0]).toBe('/api/documentos/4/descargar/')
  })

  it('errores: detail de DRF, primer error de campo o mensaje genérico', async () => {
    expect(mensajeDeError({ detail: 'Sin permiso' })).toBe('Sin permiso')
    expect(mensajeDeError({ rut: ['El RUT ya está registrado.'] })).toBe('El RUT ya está registrado.')
    expect(mensajeDeError({ errores: { a: 'Campo obligatorio' } })).toBe('Campo obligatorio')
    vi.stubGlobal('fetch', vi.fn(() => respuesta(500)))
    await expect(crearHttpApi('/api', () => 't').listarEmpresas(sa)).rejects.toThrow('Error 500')
    vi.stubGlobal('fetch', vi.fn(() => respuesta(204)))
    await expect(crearHttpApi('/api', () => null).recuperarClave('a@a.cl')).resolves.toBeUndefined()
  })
})

describe('httpApi · elegir y cambiar empresa', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('el 409 del login trae las empresas y cambiar-empresa devuelve una sesión nueva', async () => {
    const empresas = [{ seleccion: '76111222-8', empresa: 'A', rut: '76111222-8' }, { seleccion: '77333444-7', empresa: 'B', rut: '77333444-7' }]
    vi.stubGlobal('fetch', vi.fn(() => respuesta(409, { detail: 'Elige la empresa a la que quieres ingresar.', codigo: 'elegir_empresa', empresas })))
    const { empresasPorElegir } = await import('./types')
    const error = await crearHttpApi('/api', () => null).login('p@x.cl', 'c').catch((e) => e)
    expect(empresasPorElegir(error)).toEqual(empresas)
    const fetchMock = vi.fn((url: string) => respuesta(200, url.endsWith('/auth/yo/') ? { id: 2, empresa_id: 2 } : { access: 'A2', refresh: 'R2' }))
    vi.stubGlobal('fetch', fetchMock)
    const sesion = await crearHttpApi('/api', () => 'A1').cambiarEmpresa('77333444-7')
    expect(sesion).toMatchObject({ token: 'A2', refresh: 'R2', usuario: { empresa_id: 2 } })
    expect([llamadasDe(fetchMock)[0][0], cuerpo(llamadasDe(fetchMock)[0])]).toEqual(['/api/auth/cambiar-empresa/', { seleccion: '77333444-7' }])
  })

  it('faenas: crea con POST /servicios/ y edita o desactiva con PATCH /servicios/{id}/', async () => {
    const fetchMock = vi.fn(() => respuesta(200, { id: 4 }))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    const datos = { empresa_id: 7, nombre: 'Nave 4', mandante: 'M', lugar: 'L', fecha_inicio: '2026-12-01', fecha_termino: '2026-12-31' }
    await api.crearServicio(datos)
    await api.actualizarServicio(4, { activa: false })
    const [crear, editar] = llamadasDe(fetchMock)
    expect([crear[0], crear[1].method, cuerpo(crear)]).toEqual(['/api/servicios/', 'POST', datos])
    expect([editar[0], editar[1].method, cuerpo(editar)]).toEqual(['/api/servicios/4/', 'PATCH', { activa: false }])
  })

  it('nómina: lista activa o completa, crea con POST /trabajadores/ y edita con PATCH /trabajadores/{id}/', async () => {
    const fetchMock = vi.fn(() => respuesta(200, []))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    await api.listarTrabajadores(admin, 3)
    await api.listarTrabajadores(admin, undefined, { todos: true })
    const datos = { empresa_id: 7, nombre: 'Rosa', rut: '12.345.678-5', cargo: 'Rigger', servicio_id: null }
    await api.crearTrabajador(datos)
    await api.actualizarTrabajador(9, { servicio_id: 3 })
    const [activa, completa, crear, editar] = llamadasDe(fetchMock)
    expect([activa[0], completa[0]]).toEqual(['/api/trabajadores/?servicio=3', '/api/trabajadores/?todos=1'])
    expect([crear[0], crear[1].method, cuerpo(crear)]).toEqual(['/api/trabajadores/', 'POST', datos])
    expect([editar[0], editar[1].method, cuerpo(editar)]).toEqual(['/api/trabajadores/9/', 'PATCH', { servicio_id: 3 }])
  })

  it('supervisores de una faena: GET y PUT /servicios/{id}/supervisores/ (HR-03)', async () => {
    const fetchMock = vi.fn(() => respuesta(200, []))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    await api.listarSupervisoresFaena(4)
    await api.asignarSupervisores(4, [3, 8])
    const [listar, asignar] = llamadasDe(fetchMock)
    expect([listar[0], listar[1].method ?? 'GET']).toEqual(['/api/servicios/4/supervisores/', 'GET'])
    expect([asignar[0], asignar[1].method, cuerpo(asignar)]).toEqual(['/api/servicios/4/supervisores/', 'PUT', { usuario_ids: [3, 8] }])
  })

  it('cerrar sesión revoca el refresh con POST /auth/logout/; sin refresh no llama al servidor (HR-06)', async () => {
    const fetchMock = vi.fn(() => respuesta(204))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    await api.cerrarSesion('R1')
    await api.cerrarSesion(undefined)
    const llamadas = llamadasDe(fetchMock)
    expect(llamadas).toHaveLength(1)
    expect([llamadas[0][0], llamadas[0][1].method, cuerpo(llamadas[0])]).toEqual(['/api/auth/logout/', 'POST', { refresh: 'R1' }])
  })

  it('las solicitudes que reciben 401 a la vez comparten una sola renovación (cada refresh sirve una vez)', async () => {
    let token = 'viejo'
    let refresh = 'R1'
    const fetchMock = vi.fn((url: string, op: RequestInit) => {
      if (url.endsWith('/auth/refresh/')) {
        // Como el backend con lista negra: un refresh ya usado da 401.
        if (JSON.parse(op.body as string).refresh !== 'R1') return respuesta(401, { detail: 'Token en lista negra' })
        return new Promise<Response>((r) => setTimeout(() => r(respuesta(200, { access: 'nuevo', refresh: 'R2' })), 5))
      }
      return (op.headers as Record<string, string>).Authorization === 'Bearer nuevo' ? respuesta(200, []) : respuesta(401, { detail: 'Token vencido' })
    })
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', { leer: () => ({ token, refresh }), guardar: (t, r) => { token = t; refresh = r ?? refresh } })
    await expect(Promise.all([api.listarFormatos(), api.listarCarpetas(), api.listarFormatos()])).resolves.toEqual([[], [], []])
    expect(llamadasDe(fetchMock).filter(([url]) => url.endsWith('/auth/refresh/'))).toHaveLength(1)
    expect(refresh).toBe('R2')
  })

  it('capacitaciones: rutas y métodos (RF_09, HR-37)', async () => {
    const fetchMock = vi.fn(() => respuesta(200, []))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    const datos = { empresa_id: 1, titulo: 'T', tipo: 'CAPACITACION' as const, contenido: 'C', material_id: null, puntaje_minimo: 70, preguntas: [] }
    await api.listarCapacitaciones()
    await api.crearCapacitacion(datos)
    await api.editarCapacitacion(5, { activa: false })
    const [listar, crear, editar] = llamadasDe(fetchMock)
    expect(listar[0]).toBe('/api/capacitaciones/')
    expect([crear[0], crear[1].method, cuerpo(crear)]).toEqual(['/api/capacitaciones/', 'POST', datos])
    expect([editar[0], editar[1].method, cuerpo(editar)]).toEqual(['/api/capacitaciones/5/', 'PATCH', { activa: false }])
  })

  it('realización, prueba propia y reinducciones: rutas y métodos (RF_09, HR-38)', async () => {
    const fetchMock = vi.fn(() => respuesta(200, []))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    const datos = { capacitacion_id: 1, servicio_id: 2, fecha: '2026-12-21', hora: '08:30', lugar: 'Sala', trabajadores: [3], firma: 'data:image/png;base64,AA' }
    await api.listarRealizaciones()
    await api.registrarRealizacion(datos)
    await api.reinduccionesPendientes()
    await api.misCapacitaciones()
    await api.responderPrueba(7, [0, 2], 'data:image/png;base64,BB')
    const [listar, crear, pendientes, mias, responder] = llamadasDe(fetchMock)
    expect([listar[0], pendientes[0], mias[0]]).toEqual(['/api/realizaciones-capacitacion/', '/api/reinducciones-pendientes/', '/api/mis-capacitaciones/'])
    expect([crear[0], crear[1].method, cuerpo(crear)]).toEqual(['/api/realizaciones-capacitacion/', 'POST', datos])
    expect([responder[0], responder[1].method, cuerpo(responder)]).toEqual(['/api/mis-capacitaciones/7/responder/', 'POST', { respuestas: [0, 2], firma: 'data:image/png;base64,BB' }])
  })

  it('negativas: rutas y métodos (RF_15, HR-40 y HR-41)', async () => {
    const fetchMock = vi.fn(() => respuesta(200, []))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => 't')
    const datos = { servicio_id: 1, trabajador_id: 2, tarea_id: null, tarea: 'Soldar', riesgo: 'Caída', fecha: '2026-12-21', hora: '10:15', evidencias: [] }
    await api.listarNegativas()
    await api.opcionesNegativa()
    await api.registrarNegativa(datos)
    const resolucion = { evaluacion: 'E', resolucion: 'DETENIDA' as const, medidas: '', firma: 'AA', firma_trabajador: null }
    await api.resolverNegativa(7, resolucion)
    await api.firmarNegativa(7, 'BB')
    const [listar, opciones, crear, resolver, firmar] = llamadasDe(fetchMock)
    expect([listar[0], opciones[0]]).toEqual(['/api/negativas/', '/api/negativas/opciones/'])
    expect([crear[0], crear[1].method, cuerpo(crear)]).toEqual(['/api/negativas/', 'POST', datos])
    expect([resolver[0], resolver[1].method, cuerpo(resolver)]).toEqual(['/api/negativas/7/resolucion/', 'POST', resolucion])
    expect([firmar[0], firmar[1].method, cuerpo(firmar)]).toEqual(['/api/negativas/7/firmar/', 'POST', { firma: 'BB' }])
  })

  it('restablecer: verifica el enlace y envía la clave nueva sin token (HR-05)', async () => {
    const fetchMock = vi.fn(() => respuesta(204))
    vi.stubGlobal('fetch', fetchMock)
    const api = crearHttpApi('/api', () => null)
    await api.verificarRestablecimiento('abc')
    await api.restablecerClave('abc', 'Nueva2026')
    const [verificar, restablecer] = llamadasDe(fetchMock)
    expect([verificar[0], verificar[1].method, cuerpo(verificar)]).toEqual(['/api/auth/verificar-restablecimiento/', 'POST', { solicitud: 'abc' }])
    expect([restablecer[0], restablecer[1].method, cuerpo(restablecer)]).toEqual(['/api/auth/restablecer/', 'POST', { solicitud: 'abc', password: 'Nueva2026' }])
  })
})
