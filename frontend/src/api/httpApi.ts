import type { ApiService } from './types'
import { ApiError } from './types'
import type {
  CambioEstadoDocumento, Carpeta, Documento, DocumentoRequerido, DocumentoInput, Empresa, EmpresaInput, Formato, Registro, RegistroDetalle, ResumenCarga, Rol, Servicio, Sesion, SupervisorFaena,
  Trabajador, Usuario, UsuarioInput,
  Alerta, Capacitacion, Cumplimiento, EntradaBitacora, EventoCalendario, FirmantePosible, Notificacion, Requisito, SolicitudFirma, VerificacionDocumento, VerificacionRegistro, TareaProgramada, TipoDocumento, MiCapacitacion, RealizacionCapacitacion, ReinduccionPendiente, NegativaRegistrada, NegativaTarea, OpcionesNegativa,
} from '../types'
import { formatearRut } from '../utils/rut'

/**
 * Adaptador para la API de Django (repositorio SantiApp-final, contrato v2.0).
 *
 * - Autenticación y usuarios usan los endpoints de la app `usuarios` (SimpleJWT): aquí se traducen los
 *   nombres de campos (email/password, first_name, is_active, razon_social…) a los tipos del frontend.
 * - Carpetas, documentos, formatos, registros, servicios y nómina usan la app `operacion`, que ya responde
 *   con la forma del contrato.
 * - El token de acceso dura 15 minutos: ante un 401 se renueva una vez con el refresh token.
 * El backend aplica el aislamiento por empresa según el token; el usuario no se envía.
 */
export interface AlmacenTokens {
  leer(): { token: string; refresh?: string } | null
  guardar(token: string, refresh?: string): void
}

/** Nombre del grupo en Django ↔ código de rol del frontend (pauta SC-PAU-APP-01). */
export const NOMBRE_ROL_BACKEND: Record<Rol, string> = {
  SUPER_ADMIN: 'Super administrador',
  ADMIN_CLIENTE: 'Administrador del cliente',
  SUPERVISOR: 'Supervisor',
  PREVENCIONISTA: 'Prevencionista',
  TRABAJADOR: 'Trabajador',
  REVISOR: 'Revisor',
}
const ROL_DESDE_BACKEND = Object.fromEntries(Object.entries(NOMBRE_ROL_BACKEND).map(([k, v]) => [v, k])) as Record<string, Rol>

interface UsuarioBackend {
  id: number
  username: string
  first_name: string
  last_name: string
  email: string
  is_active: boolean
  roles: string[]
  vinculo_empresa: { empresa_id: number; rut: string } | null
}

interface EmpresaBackend {
  id: number
  razon_social: string
  rut: string
  contacto: string
  telefono?: string
  activa: boolean
  fecha_creacion?: string | null
}

export function usuarioDesdeBackend(u: UsuarioBackend): Usuario {
  return {
    id: u.id,
    nombre: `${u.first_name} ${u.last_name}`.trim() || u.username,
    correo: u.email,
    rol: ROL_DESDE_BACKEND[u.roles[0]] ?? 'TRABAJADOR',
    empresa_id: u.vinculo_empresa?.empresa_id ?? null,
    rut: u.vinculo_empresa?.rut ? formatearRut(u.vinculo_empresa.rut) : undefined,
    activo: u.is_active,
  }
}

export function empresaDesdeBackend(e: EmpresaBackend): Empresa {
  return {
    id: e.id, nombre: e.razon_social, rut: formatearRut(e.rut), correo: e.contacto, telefono: e.telefono ?? '',
    activo: e.activa, fecha_creacion: e.fecha_creacion ?? '',
  }
}

const empresaHaciaBackend = (d: EmpresaInput) => ({
  razon_social: d.nombre, rut: d.rut, contacto: d.correo || d.nombre, telefono: d.telefono, activa: d.activo,
})

function separarNombre(nombre: string) {
  const partes = nombre.trim().split(/\s+/)
  return { first_name: partes[0] ?? '', last_name: partes.slice(1).join(' ') }
}

/** Primer mensaje legible de un error de DRF: {detail} o {campo: [mensaje]}. */
export function mensajeDeError(cuerpo: unknown): string | null {
  if (!cuerpo || typeof cuerpo !== 'object') return typeof cuerpo === 'string' ? cuerpo : null
  const c = cuerpo as Record<string, unknown>
  if (typeof c.detail === 'string') return c.detail
  for (const valor of Object.values(c)) {
    const m = Array.isArray(valor) ? mensajeDeError(valor[0]) : mensajeDeError(valor)
    if (m) return m
  }
  return null
}

async function aBlob(dataUrl: string): Promise<Blob> {
  const [cabecera, datos] = dataUrl.split(',', 2)
  const tipo = cabecera.slice(5).split(';')[0] || 'application/octet-stream'
  const binario = atob(datos ?? '')
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return new Blob([bytes], { type: tipo })
}

export function crearHttpApi(baseUrl: string, almacen: AlmacenTokens | (() => string | null)): ApiService {
  const tokens: AlmacenTokens = typeof almacen === 'function'
    ? { leer: () => { const t = almacen(); return t ? { token: t } : null }, guardar: () => undefined }
    : almacen

  // Cada refresh sirve una sola vez (HR-06): las solicitudes que reciben 401 a la vez comparten una sola renovación.
  let renovando: Promise<boolean> | null = null
  function renovar(): Promise<boolean> {
    renovando ??= renovarUnaVez().finally(() => { renovando = null })
    return renovando
  }

  async function renovarUnaVez(): Promise<boolean> {
    const refresh = tokens.leer()?.refresh
    if (!refresh) return false
    const resp = await fetch(`${baseUrl}/auth/refresh/`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh }),
    })
    if (!resp.ok) return false
    const nuevo = await resp.json()
    tokens.guardar(nuevo.access, nuevo.refresh ?? refresh)
    return true
  }

  async function enviar(ruta: string, opciones: RequestInit, token?: string | null): Promise<Response> {
    const t = token ?? tokens.leer()?.token
    const esFormulario = opciones.body instanceof FormData
    return fetch(`${baseUrl}${ruta}`, {
      ...opciones,
      headers: {
        ...(esFormulario ? {} : { 'Content-Type': 'application/json' }),
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
        ...opciones.headers,
      },
    })
  }

  async function respuesta(ruta: string, opciones: RequestInit = {}, token?: string | null): Promise<Response> {
    let resp = await enviar(ruta, opciones, token)
    // Token vencido (dura 15 min): se renueva una vez y se repite la solicitud.
    if (resp.status === 401 && !ruta.startsWith('/auth/') && (await renovar())) resp = await enviar(ruta, opciones)
    if (!resp.ok) {
      let mensaje = `Error ${resp.status}`
      let datos: Record<string, unknown> | undefined
      try {
        datos = await resp.json()
        mensaje = mensajeDeError(datos) ?? mensaje
      } catch {
        /* respuesta sin JSON */
      }
      throw new ApiError(mensaje, resp.status, datos)
    }
    return resp
  }

  async function pedir<T>(ruta: string, opciones: RequestInit = {}, token?: string | null): Promise<T> {
    const resp = await respuesta(ruta, opciones, token)
    return resp.status === 204 ? (undefined as T) : resp.json()
  }
  const post = <T>(ruta: string, cuerpo: unknown, method = 'POST') => pedir<T>(ruta, { method, body: JSON.stringify(cuerpo) })

  function usuarioHaciaBackend(solicitante: Usuario, datos: UsuarioInput, idObjetivo?: number) {
    const cuerpo: Record<string, unknown> = {
      ...separarNombre(datos.nombre), email: datos.correo.trim().toLowerCase(), rol: NOMBRE_ROL_BACKEND[datos.rol],
    }
    // El vínculo con la empresa (empresa y RUT) no aplica al super administrador ni a la propia cuenta.
    if (datos.rol !== 'SUPER_ADMIN' && idObjetivo !== solicitante.id) {
      cuerpo.rut = datos.rut
      cuerpo.empresa_id = datos.empresa_id ?? solicitante.empresa_id
    }
    return cuerpo
  }

  async function sesionCon(par: { access: string; refresh: string }): Promise<Sesion> {
    const usuario = await pedir<Usuario>('/auth/yo/', {}, par.access)
    return { token: par.access, refresh: par.refresh, usuario }
  }

  /** Las respuestas de crear/editar no traen `roles` ni siempre `is_active`: se completan con lo enviado. */
  function completar(r: Partial<UsuarioBackend>, datos: UsuarioInput): Usuario {
    return usuarioDesdeBackend({
      id: r.id!, username: r.username ?? '', first_name: r.first_name ?? '', last_name: r.last_name ?? '',
      email: r.email ?? datos.correo, is_active: r.is_active ?? datos.activo,
      roles: r.roles ?? [NOMBRE_ROL_BACKEND[datos.rol]],
      vinculo_empresa: r.vinculo_empresa ?? (datos.empresa_id ? { empresa_id: datos.empresa_id, rut: datos.rut } : null),
    })
  }

  return {
    async login(correo, clave, rutEmpresa) {
      // Sin RUT: si la persona está en varias empresas, el backend responde 409 con la lista (empresasPorElegir).
      const par = await post<{ access: string; refresh: string }>('/auth/login/', {
        email: correo.trim(), password: clave, ...(rutEmpresa ? { rut_empresa: rutEmpresa } : {}),
      })
      return sesionCon(par)
    },
    async cambiarEmpresa(seleccion) {
      return sesionCon(await post<{ access: string; refresh: string }>('/auth/cambiar-empresa/', { seleccion }))
    },
    recuperarClave: (correo) => post<void>('/auth/recuperar/', { email: correo }),
    async cerrarSesion(refresh) {
      if (refresh) await post<void>('/auth/logout/', { refresh })
    },
    verificarRestablecimiento: (solicitud) => post<void>('/auth/verificar-restablecimiento/', { solicitud }),
    restablecerClave: (solicitud, clave) => post<void>('/auth/restablecer/', { solicitud, password: clave }),
    cambiarClave: (actual, nueva) => post<void>('/auth/cambiar-clave/', { clave_actual: actual, clave_nueva: nueva }),

    async listarEmpresas(usuario) {
      // /api/empresas/ es solo del super administrador (matriz RF_02); un cliente recibe su empresa en /auth/yo/.
      if (usuario.rol === 'SUPER_ADMIN') return (await pedir<EmpresaBackend[]>('/empresas/')).map(empresaDesdeBackend)
      const yo = await pedir<{ empresa: EmpresaBackend | null }>('/auth/yo/')
      return yo.empresa ? [empresaDesdeBackend(yo.empresa)] : []
    },
    crearEmpresa: async (datos) => empresaDesdeBackend(await post<EmpresaBackend>('/empresas/', empresaHaciaBackend(datos))),
    actualizarEmpresa: async (id, datos) =>
      empresaDesdeBackend(await post<EmpresaBackend>(`/empresas/${id}/`, empresaHaciaBackend(datos), 'PATCH')),
    listarServicios: () => pedir<Servicio[]>('/servicios/'),
    crearServicio: (datos) => post<Servicio>('/servicios/', datos),
    actualizarServicio: (id, cambios) => post<Servicio>(`/servicios/${id}/`, cambios, 'PATCH'),
    listarSupervisoresFaena: (id) => pedir<SupervisorFaena[]>(`/servicios/${id}/supervisores/`),
    asignarSupervisores: (id, usuarioIds) => post<SupervisorFaena[]>(`/servicios/${id}/supervisores/`, { usuario_ids: usuarioIds }, 'PUT'),
    listarUsuarios: async () => (await pedir<UsuarioBackend[]>('/usuarios/')).map(usuarioDesdeBackend),
    async crearUsuario(solicitante, datos) {
      // Sin contraseña: el backend asigna la clave inicial 1234 y obliga a cambiarla en el primer ingreso.
      const base = datos.correo.trim().toLowerCase().split('@')[0].replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 20) || 'usuario'
      const username = `${base}_${Math.random().toString(36).slice(2, 7)}`
      const r = await post<Partial<UsuarioBackend>>('/usuarios/', { username, ...usuarioHaciaBackend(solicitante, datos) })
      return completar(r, datos)
    },
    async actualizarUsuario(solicitante, id, datos) {
      const cuerpo = { ...usuarioHaciaBackend(solicitante, datos, id), is_active: datos.activo }
      return completar(await post<Partial<UsuarioBackend>>(`/usuarios/${id}/`, cuerpo, 'PATCH'), datos)
    },
    listarTrabajadores(_u, servicioId, opciones) {
      const params = new URLSearchParams()
      if (servicioId) params.set('servicio', String(servicioId))
      if (opciones?.todos) params.set('todos', '1')
      const query = params.toString()
      return pedir<Trabajador[]>(`/trabajadores/${query ? `?${query}` : ''}`)
    },
    crearTrabajador: (datos) => post<Trabajador>('/trabajadores/', datos),
    listarRequeridosTrabajador: (id) => pedir<DocumentoRequerido[]>(`/trabajadores/${id}/requeridos/`),
    listarRequeridosFaena: (id) => pedir<DocumentoRequerido[]>(`/servicios/${id}/requeridos/`),
    actualizarTrabajador: (id, cambios) => post<Trabajador>(`/trabajadores/${id}/`, cambios, 'PATCH'),

    listarCarpetas: (empresaId) => pedir<Carpeta[]>(`/carpetas/${empresaId ? `?empresa=${empresaId}` : ''}`),
    crearCarpeta: (_u, datos) => post<Carpeta>('/carpetas/', datos),
    renombrarCarpeta: (_u, id, nombre, empresaId) => post<Carpeta>(`/carpetas/${id}/`, { nombre, empresa_id: empresaId }, 'PATCH'),
    eliminarCarpeta: (_u, id, empresaId) => pedir<void>(`/carpetas/${id}/?empresa=${empresaId}`, { method: 'DELETE' }),
    async cargarDocumentosMasivo(_u, datos, archivos) {
      // Archivos reales (multipart): 50 archivos de 10 MB en base64 no caben en un JSON razonable.
      const form = new FormData()
      form.append('empresa_id', String(datos.empresa_id))
      form.append('carpeta_id', String(datos.carpeta_id))
      form.append('tipo_id', String(datos.tipo_id))
      if (datos.fecha_vencimiento) form.append('fecha_vencimiento', datos.fecha_vencimiento)
      if (datos.servicio_id) form.append('servicio_id', String(datos.servicio_id))
      for (const t of datos.trabajadores ?? []) form.append('trabajadores', String(t))
      for (const a of archivos) form.append('archivos', await aBlob(a.contenido), a.nombre)
      return pedir<ResumenCarga>('/documentos/carga-masiva/', { method: 'POST', body: form })
    },
    listarDocumentos: (_u, empresaId) => pedir<Documento[]>(`/documentos/${empresaId ? `?empresa=${empresaId}` : ''}`),
    cargarDocumento: (_u, datos: DocumentoInput) => post<Documento>('/documentos/', datos),
    agregarObservacion: (_u, id, datos) => post<Documento>(`/documentos/${id}/observaciones/`, datos),
    validarDocumento: (id, estado, motivo) => post<Documento>(`/documentos/${id}/validacion/`, { estado, motivo }),
    historialDocumento: (id) => pedir<CambioEstadoDocumento[]>(`/documentos/${id}/historial/`),
    async descargarArchivo(ruta, nombre) {
      // La descarga está protegida: se pide con el token y se entrega como archivo local.
      const resp = await respuesta(ruta.replace(/^\/api/, ''))
      const url = URL.createObjectURL(await resp.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = nombre
      a.click()
      URL.revokeObjectURL(url)
    },

    listarFormatos: () => pedir<Formato[]>('/formatos/'),
    crearFormato: (datos) => post<Formato>('/formatos/', datos),
    actualizarDatosFormato: (id, datos) => post<Formato>(`/formatos/${id}/`, datos, 'PATCH'),
    guardarVersion: (id, campos, autor) => post<Formato>(`/formatos/${id}/versiones/`, { campos, autor }),
    cambiarEstadoFormato: (id, estado) => post<Formato>(`/formatos/${id}/estado/`, { estado }),

    crearRegistro: (datos) => post<Registro>('/registros/', datos),
    listarRegistros: () => pedir<Registro[]>('/registros/'),
    obtenerRegistro: (id) => pedir<RegistroDetalle>(`/registros/${id}/`),
    listarTiposDocumento: (todos) => pedir<TipoDocumento[]>(`/tipos-documento/${todos ? '?todos=1' : ''}`),
    crearTipoDocumento: (datos) => post<TipoDocumento>('/tipos-documento/', datos),
    editarTipoDocumento: (id, cambios) => post<TipoDocumento>(`/tipos-documento/${id}/`, cambios, 'PATCH'),
    listarRequisitos: () => pedir<Requisito[]>('/requisitos/'),
    crearRequisito: (datos) => post<Requisito>('/requisitos/', datos),
    desactivarRequisito: (id) => pedir<void>(`/requisitos/${id}/`, { method: 'DELETE' }),
    listarAlertas: () => pedir<Alerta[]>('/alertas/'),
    obtenerCumplimiento: (nivel = 'empresa', filtro = {}) => {
      const params = new URLSearchParams({ nivel })
      if (filtro.empresa) params.set('empresa', String(filtro.empresa))
      if (filtro.servicio) params.set('servicio', String(filtro.servicio))
      return pedir<Cumplimiento>(`/cumplimiento/?${params}`)
    },
    listarNotificaciones: () => pedir<Notificacion[]>('/notificaciones/'),
    marcarNotificacionLeida: (id) => post<Notificacion>(`/notificaciones/${id}/leida/`, {}),
    firmantesPosibles: (id) => pedir<FirmantePosible[]>(`/documentos/${id}/firmantes-posibles/`),
    solicitudesDeDocumento: (id) => pedir<SolicitudFirma[]>(`/documentos/${id}/solicitudes-firma/`),
    solicitarFirma: (id, datos) => post<SolicitudFirma>(`/documentos/${id}/solicitudes-firma/`, datos),
    solicitudesEnviadas: () => pedir<SolicitudFirma[]>('/solicitudes-firma/'),
    porFirmar: () => pedir<SolicitudFirma[]>('/por-firmar/'),
    verificarDocumento: (id) => pedir<VerificacionDocumento>(`/documentos/${id}/verificar/`),
    verificarRegistro: (id) => pedir<VerificacionRegistro>(`/registros/${id}/verificar/`),
    firmarSolicitud: (id, firma) => post<SolicitudFirma>(`/solicitudes-firma/${id}/firmar/`, { firma }),
    rechazarSolicitud: (id, motivo) => post<SolicitudFirma>(`/solicitudes-firma/${id}/rechazar/`, { motivo }),
    anularSolicitud: (id, motivo) => post<SolicitudFirma>(`/solicitudes-firma/${id}/anular/`, { motivo: motivo ?? '' }),
    listarBitacora: () => pedir<EntradaBitacora[]>('/bitacora/'),
    listarTareasProgramadas: () => pedir<TareaProgramada[]>('/tareas-programadas/'),
    programarTarea: (datos) => post<TareaProgramada>('/tareas-programadas/', datos),
    eliminarTareaProgramada: (id) => pedir<void>(`/tareas-programadas/${id}/`, { method: 'DELETE' }),
    calendario: (desde, hasta) => pedir<EventoCalendario[]>(`/calendario/?desde=${desde}&hasta=${hasta}`),
    listarCapacitaciones: () => pedir<Capacitacion[]>('/capacitaciones/'),
    crearCapacitacion: (datos) => post<Capacitacion>('/capacitaciones/', datos),
    editarCapacitacion: (id, cambios) => post<Capacitacion>(`/capacitaciones/${id}/`, cambios, 'PATCH'),
    listarRealizaciones: () => pedir<RealizacionCapacitacion[]>('/realizaciones-capacitacion/'),
    registrarRealizacion: (datos) => post<RealizacionCapacitacion>('/realizaciones-capacitacion/', datos),
    reinduccionesPendientes: () => pedir<ReinduccionPendiente[]>('/reinducciones-pendientes/'),
    misCapacitaciones: () => pedir<MiCapacitacion[]>('/mis-capacitaciones/'),
    responderPrueba: (id, respuestas, firma) => post<MiCapacitacion>(`/mis-capacitaciones/${id}/responder/`, { respuestas, firma }),
    listarNegativas: () => pedir<NegativaTarea[]>('/negativas/'),
    opcionesNegativa: () => pedir<OpcionesNegativa>('/negativas/opciones/'),
    registrarNegativa: (datos) => post<NegativaRegistrada>('/negativas/', datos),
    resolverNegativa: (id, datos) => post<NegativaTarea>(`/negativas/${id}/resolucion/`, datos),
    firmarNegativa: (id, firma) => post<NegativaTarea>(`/negativas/${id}/firmar/`, { firma }),
    validarRegistro: (id, estado, motivo) => post<Registro>(`/registros/${id}/validacion/`, { estado, motivo }),
  }
}
