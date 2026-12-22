import type { ApiService } from '../types'
import { ApiError, datosDeFormato } from '../types'
import type {
  NegativaTarea, OpcionesNegativa, AsistenteCapacitacion, MiCapacitacion, PreguntaPrueba, RealizacionCapacitacion, ReinduccionPendiente,
  Alerta, Campo, CambioEstadoDocumento, Capacitacion, Carpeta, Departamento, Documento, GrupoCumplimiento, DocumentoRequerido, Empresa, EstadoDocumento, EstadoRequisito, EmpresaInput, EntradaBitacora, EventoCalendario, FirmaRegistro, Formato, Registro, RegistroDetalle, Requisito, Servicio, ServicioInput,
  FirmantePosible, Notificacion, SolicitudFirma, SupervisorFaena, VerificacionDocumento, VerificacionRegistro, TareaProgramada, TipoDocumento, Trabajador, TrabajadorCambios, Usuario, UsuarioInput, ValorCampo,
} from '../../types'
import {
  puedeAccederEmpresa, puedeCargarDocumentos, puedeEditarCapacitaciones, puedeGestionarCarpetas, puedeGestionarUsuarios, puedeObservar, puedeRegistrarCapacitaciones, puedeRegistrarNegativas, puedeResolverNegativas, puedeValidar, rolesAsignables,
} from '../../auth/permissions'
import { TEXTO_RESOLUCION } from '../../utils/negativas'
import { MAX_ARCHIVOS_LOTE, validarArchivo } from '../../utils/archivos'
import { semaforo } from '../../utils/cumplimiento'
import { NOMBRE_DEPTO } from '../../utils/documentos'
import { formatearRut, limpiarRut, validarRut } from '../../utils/rut'
import { agregarVersion, PATRON_CODIGO, validarConfiguracion, versionActual } from '../../utils/constructor'
import { evaluaAptitud, FIRMA_PENDIENTE, filasConFirmaPendiente, PREGUNTA_APTITUD, resultadoRegistro, validarRegistro as validarValores } from '../../utils/validacion'
import {
  capacitacionesIniciales, CLAVE_DEMO, CLAVE_INICIAL, documentosIniciales, empresasIniciales, serviciosIniciales, tiposDocumentoIniciales, trabajadoresIniciales,
  usuariosIniciales,
} from './data'
import { carpetasIniciales, formatosIniciales } from './formatos'

/** Correo simulado de la demo: el enlace de recuperación que recibiría la persona (RF_01 CA4). */
export interface CorreoMock { para: string; empresa: string; enlace: string }
export type MockApi = ApiService & { buzon: CorreoMock[] }

const ENLACE_INVALIDO = 'El enlace es inválido o venció. Solicita uno nuevo.'

/** Implementación en memoria del contrato de la API, para pruebas sin backend. */
export function crearMockApi(retardoMs = 250): MockApi {
  let empresas: Empresa[] = empresasIniciales.map((e) => ({ ...e }))
  let usuarios: Usuario[] = usuariosIniciales.map((u) => ({ ...u }))
  // Sesión de la demo: cuenta actual y cuentas de la misma persona verificadas con la clave.
  let sesionActual = 0
  let cuentasVerificadas: number[] = []
  const seleccionDe = (u: Usuario) => (u.empresa_id === null ? 'SANTI' : limpiarRut(empresas.find((e) => e.id === u.empresa_id)?.rut ?? ''))
  const opcionDe = (u: Usuario) => {
    const e = empresas.find((x) => x.id === u.empresa_id)
    return { seleccion: seleccionDe(u), empresa: e?.nombre ?? 'Santi Consultores', rut: e?.rut ?? '' }
  }
  function sesionDe(u: Usuario, verificadas: number[]) {
    sesionActual = u.id
    cuentasVerificadas = [...new Set([u.id, ...verificadas])]
    const disponibles = usuarios.filter((x) => cuentasVerificadas.includes(x.id)).map((x) => ({ ...opcionDe(x), actual: x.id === u.id }))
    const faenas = faenasDeSesion(u)
    return { token: `mock-token-${u.id}`, usuario: { ...u, empresas_disponibles: disponibles, servicios: faenas, servicio_id: faenas.length === 1 ? faenas[0] : null } }
  }
  // RF_01 CA4 (HR-05): contraseñas restablecidas, enlaces de recuperación vigentes y buzón simulado.
  const clavesPropias = new Map<number, string>()
  const solicitudes = new Map<string, number>()
  const buzon: CorreoMock[] = []
  let folioSolicitud = 0
  // RF_13: faenas editables y faenas asignadas a cada supervisor (igual que AsignacionServicio del backend).
  let servicios: Servicio[] = serviciosIniciales.map((s) => ({ ...s }))
  const asignaciones: { usuario_id: number; servicio_id: number }[] = usuariosIniciales
    .filter((u) => u.rol === 'SUPERVISOR' && u.servicio_id)
    .map((u) => ({ usuario_id: u.id, servicio_id: u.servicio_id! }))
  /** RF_02 CA4 (HR-03): faenas asignadas al supervisor; null si el rol ve todas las faenas de su empresa. */
  const asignadasDe = (u: Usuario): number[] | null =>
    u.rol === 'SUPERVISOR' ? asignaciones.filter((a) => a.usuario_id === u.id).map((a) => a.servicio_id) : null
  const enSusFaenas = (u: Usuario, servicioId: number | null) => {
    const a = asignadasDe(u)
    return a === null || (servicioId !== null && a.includes(servicioId))
  }
  /** Faenas activas donde registra la cuenta (igual que /api/auth/yo/). */
  const faenasDeSesion = (u: Usuario) => (['SUPERVISOR', 'ADMIN_CLIENTE', 'PREVENCIONISTA'].includes(u.rol)
    ? servicios.filter((s) => s.activa && s.empresa_id === u.empresa_id && enSusFaenas(u, s.id)).map((s) => s.id)
    : [])
  /** Valores de los campos tipo trabajador de un registro, incluidas las celdas de tablas (reglas.trabajadores_del_registro). */
  const trabajadoresDelRegistro = (campos: Campo[], valores: Record<string, ValorCampo>) => campos.flatMap((c): unknown[] => {
    if (c.tipo === 'tabla') {
      const filas = Array.isArray(valores[c.id]) ? (valores[c.id] as unknown as Record<string, unknown>[]) : []
      return filas.flatMap((fila) => (c.columnas ?? []).filter((col) => col.tipo === 'trabajador').map((col) => fila?.[col.id]))
    }
    return c.tipo === 'trabajador' ? [valores[c.id]] : []
  }).filter((v) => v !== null && v !== undefined && v !== '')
  const puedeEditarFaena = (u: Usuario, s: Servicio) =>
    puedeAccederEmpresa(u, s.empresa_id) && (['SUPER_ADMIN', 'ADMIN_CLIENTE', 'PREVENCIONISTA'].includes(u.rol)
      || (u.rol === 'SUPERVISOR' && asignaciones.some((a) => a.usuario_id === u.id && a.servicio_id === s.id)))
  function validarFaena(d: Partial<ServicioInput>, actual?: Servicio) {
    const textos: [keyof ServicioInput, string][] = [['nombre', 'el nombre'], ['mandante', 'la empresa mandante'], ['lugar', 'el lugar']]
    for (const [k, nombre] of textos) {
      if (actual && !(k in d)) continue
      const v = String(d[k] ?? '').trim()
      if (!v) throw new ApiError(`Indica ${nombre} de la faena`, 400)
      if (v.length > 180) throw new ApiError(`El campo ${k} admite hasta 180 caracteres`, 400)
    }
    const fechas: [keyof ServicioInput, string][] = [['fecha_inicio', 'la fecha de inicio'], ['fecha_termino', 'la fecha de término']]
    for (const [k, nombre] of fechas) {
      if (actual && !(k in d)) continue
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d[k] ?? ''))) throw new ApiError(`Indica ${nombre} de la faena`, 400)
    }
    const inicio = d.fecha_inicio ?? actual?.fecha_inicio
    const termino = d.fecha_termino ?? actual?.fecha_termino
    if (inicio && termino && termino < inicio) throw new ApiError('La fecha de término no puede ser anterior a la de inicio', 400)
  }
  // RF_13 CA1 (HR-02): nómina editable, con las mismas reglas que TrabajadoresView del backend.
  let trabajadores: Trabajador[] = trabajadoresIniciales.map((t) => ({ ...t }))
  const administraNomina = (u: Usuario) => ['SUPER_ADMIN', 'ADMIN_CLIENTE', 'PREVENCIONISTA', 'SUPERVISOR'].includes(u.rol)
  /** Supervisores activos de la empresa de la faena, más los ya asignados (ServicioSupervisoresView). */
  const supervisoresDe = (s: Servicio): SupervisorFaena[] => usuarios
    .filter((x) => (x.rol === 'SUPERVISOR' && x.empresa_id === s.empresa_id && x.activo !== false)
      || asignaciones.some((a) => a.usuario_id === x.id && a.servicio_id === s.id))
    .map((x) => ({ id: x.id, nombre: x.nombre, correo: x.correo, asignado: asignaciones.some((a) => a.usuario_id === x.id && a.servicio_id === s.id) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  const puedeEditarTrabajador = (u: Usuario, servicioId: number | null) => administraNomina(u) && (u.rol !== 'SUPERVISOR'
    || servicioId === null || asignaciones.some((a) => a.usuario_id === u.id && a.servicio_id === servicioId))
  function validarTrabajador(u: Usuario, empresaId: number, d: TrabajadorCambios, actual?: Trabajador) {
    if (!actual || 'nombre' in d) {
      const nombre = String(d.nombre ?? '').trim()
      if (!nombre) throw new ApiError('Indica el nombre del trabajador', 400)
      if (nombre.length > 180) throw new ApiError('El nombre admite hasta 180 caracteres', 400)
    }
    if (!actual || 'rut' in d) {
      if (!validarRut(String(d.rut ?? ''))) throw new ApiError('Ingresa un RUT válido.', 400)
      const rut = formatearRut(String(d.rut))
      if (trabajadores.some((t) => t.empresa_id === empresaId && t.rut === rut && t.id !== actual?.id)) {
        throw new ApiError('Ya hay un trabajador con ese RUT en la nómina de la empresa', 400)
      }
    }
    if ('cargo' in d && String(d.cargo ?? '').trim().length > 120) throw new ApiError('El cargo admite hasta 120 caracteres', 400)
    if ('servicio_id' in d && d.servicio_id != null) {
      const s = servicios.find((x) => x.id === d.servicio_id && x.empresa_id === empresaId)
      if (!s) throw new ApiError('La faena no pertenece a la empresa', 400)
      if (!s.activa && actual?.servicio_id !== s.id) throw new ApiError('La faena está desactivada: no se le asignan trabajadores', 400)
    }
    if ('servicio_id' in d && !puedeEditarTrabajador(u, d.servicio_id ?? null)) throw new ApiError('Solo puedes asignar trabajadores a tus faenas', 403)
  }
  let carpetas: Carpeta[] = carpetasIniciales.map((c) => ({ ...c, empresa_id: null }))
  /** Intentos fallidos de inicio de sesión por usuario (RF_01: bloqueo de 15 min tras 5 fallos). */
  const intentos = new Map<number, { fallidos: number; bloqueadoHasta: number }>()
  // RF_07 CA1 (HR-07): catálogo global de tipos; cada documento de la demo se liga a su tipo.
  let tiposDocumento: TipoDocumento[] = tiposDocumentoIniciales()
  const tipoPorNombre = (nombre?: string) => tiposDocumento.find((t) => t.nombre.toLowerCase() === (nombre ?? '').trim().toLowerCase())
  /** HR-08 (igual que la migración 0017): el texto `trabajador` se enlaza con la nómina si el nombre es único en la empresa. */
  const enlazarPorNombre = (d: Omit<Documento, 'estado'>) => {
    const clave = (x: string) => x.trim().replace(/\s+/g, ' ').toLowerCase()
    const candidatos = trabajadoresIniciales.filter((t) => t.empresa_id === d.empresa_id && clave(t.nombre) === clave(d.trabajador))
    return candidatos.length === 1 ? [{ id: candidatos[0].id, nombre: candidatos[0].nombre }] : []
  }
  /** Documento guardado en la demo: el `estado` se calcula al leerlo, como lo guarda el servidor (HR-09). */
  type DocMock = Omit<Documento, 'estado'>
  const documentos: DocMock[] = documentosIniciales().map((d) => ({
    ...d, tipo_documento_id: tipoPorNombre(d.tipo)?.id ?? null, servicio_id: d.servicio_id ?? null,
    servicio: serviciosIniciales.find((s) => s.id === d.servicio_id)?.nombre ?? null, trabajadores: enlazarPorNombre(d),
  }))
  /** Documento de cada registro: un registro de formato solo cumple un requisito si está APROBADO (HR-07). */
  const registroDeDocumento = new Map<number, number>()
  /** Tipo activo del catálogo; `actual` se acepta aunque esté desactivado (ya estaba asignado). */
  function tipoDelCatalogo(id: number | null | undefined, obligatorio: boolean, actual?: number | null): TipoDocumento | undefined {
    if (!id) {
      if (obligatorio) throw new ApiError('Elige el tipo de documento del catálogo', 400)
      return undefined
    }
    const t = tiposDocumento.find((x) => x.id === id)
    if (!t || (!t.activo && id !== actual)) throw new ApiError('El tipo de documento no existe o está desactivado', 400)
    return t
  }
  /** Sin fecha de vencimiento, el documento vence en su fecha + la vigencia del tipo. */
  const vencimiento = (tipo: TipoDocumento | undefined, fecha: string, vence: string | null) =>
    vence ?? (tipo?.vigencia_dias ? sumarDias(fecha, tipo.vigencia_dias) : null)
  let formatos: Formato[] = formatosIniciales()
  /** HR-21: el mock guarda también quién validó y cuándo (el backend los tiene en el modelo). */
  type RegistroMock = Registro & { validado_por?: string; fecha_validacion?: string }
  let registros: RegistroMock[] = []
  /** RF_02 CA3 (HR-04): ficha de nómina de la cuenta, por el RUT de la cuenta dentro de su empresa. */
  const nominaDe = (u: Usuario) => trabajadores.find((t) => t.empresa_id === u.empresa_id && !!u.rut && limpiarRut(t.rut) === limpiarRut(u.rut))

  /**
   * RF_02 CA3 y CA4: el trabajador ve solo los documentos asociados a su ficha de nómina (HR-08) o de los registros
   * donde participa; el supervisor, los de sus faenas y los de la empresa sin faena.
   */
  const documentoVisible = (u: Usuario, d: DocMock) => {
    if (u.rol === 'TRABAJADOR') {
      const ficha = nominaDe(u)
      return !!ficha && !!d.trabajadores?.some((t) => t.id === ficha.id)
    }
    return d.servicio_id == null || enSusFaenas(u, d.servicio_id)
  }
  /** RF_05 CA4 (HR-08): faena y trabajadores de un documento nuevo, validados contra la empresa. */
  const faenaYTrabajadores = (u: Usuario, empresaId: number, servicioId?: number | null, ids: number[] = []) => {
    let faena: Servicio | undefined
    if (servicioId == null) {
      if (asignadasDe(u)) throw new ApiError('Elige una de tus faenas para el documento', 400)
    } else {
      faena = servicios.find((s) => s.id === servicioId && s.empresa_id === empresaId)
      if (!faena) throw new ApiError('La faena no pertenece a la empresa', 400)
      if (!enSusFaenas(u, faena.id)) throw new ApiError('No tienes asignada esa faena', 403)
    }
    const unicos = [...new Set(ids)]
    const elegidos = trabajadores.filter((t) => t.empresa_id === empresaId && unicos.includes(t.id))
    if (elegidos.length !== unicos.length) throw new ApiError('Los trabajadores deben ser de la nómina de la empresa', 400)
    return {
      servicio_id: faena?.id ?? null, servicio: faena?.nombre ?? null,
      trabajadores: elegidos.map((t) => ({ id: t.id, nombre: t.nombre })),
      ...(elegidos.length ? { trabajador: elegidos.map((t) => t.nombre).join(', ') } : {}),
    }
  }

  // RF_07, RF_12 y RF_13 (datos de la demo sin backend)
  const usuarioActual = () => usuarios.find((u) => u.id === sesionActual) ?? usuarios[0]
  const hoyIso = () => new Date().toISOString().slice(0, 10)
  const sumarDias = (iso: string, n: number) => {
    const d = new Date(iso + 'T12:00:00Z')
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }
  /** RF_07 (HR-09): mismas reglas que `operacion/estados.py`; "por vencer" a 15 días. */
  const DIAS_AVISO = 15
  const estadoPorFecha = (vence: string | null, hoy: string, dias = DIAS_AVISO): 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' =>
    !vence ? 'VIGENTE' : vence < hoy ? 'VENCIDO' : vence <= sumarDias(hoy, dias) ? 'POR_VENCER' : 'VIGENTE'
  const registroDe = (d: DocMock) => registros.find((x) => x.id === registroDeDocumento.get(d.id))
  /** HR-18: solicitudes de firma a distancia, como `operacion/solicitudes.py`. La imagen de cada firma va aparte. */
  type SolicitudMock = Omit<SolicitudFirma, 'puede_anular'>
  const solicitudesFirma: SolicitudMock[] = []
  /** HR-19 y HR-21: imagen y fecha de cada firma posterior de una fila de registro, por solicitud. */
  const firmasPosteriores = new Map<number, { imagen: string; cuando: string; nombre: string; rut: string | null }>()
  const ABIERTAS: SolicitudFirma['estado'][] = ['PENDIENTE', 'EN_CURSO']
  const solicitudAbierta = (docId: number) => solicitudesFirma.some((s) => s.documento_id === docId && ABIERTAS.includes(s.estado))
  const estadoDoc = (d: DocMock): EstadoDocumento => {
    const registro = registroDe(d)?.estado
    if (registro === 'RECHAZADO' || d.validacion === 'RECHAZADO') return 'RECHAZADO'
    // Espera validación, o es un documento requerido aún sin cargar (en la demo, sin fecha de carga), o tiene una
    // solicitud de firma abierta (HR-18).
    if (!d.fecha_carga || registro === 'ENVIADO' || d.validacion === 'POR_VALIDAR' || solicitudAbierta(d.id)) return 'PENDIENTE'
    return estadoPorFecha(d.fecha_vencimiento, hoyIso())
  }
  const conEstadoDoc = (d: DocMock): Documento => ({ ...d, estado: estadoDoc(d) })
  /** RF_07 CA9 (HR-10): cambios de estado de cada documento, como `HistorialEstadoDocumento` (del más antiguo al más reciente). */
  const historialEstados = new Map<number, CambioEstadoDocumento[]>()
  let idCambio = 0
  /**
   * Deja una fila si el estado cambió; con `inicial` (recién cargado), siempre y sin estado anterior. Un documento sin
   * historial lo parte con su estado actual, como la migración 0011. Sin usuario, lo provocó el paso del tiempo.
   */
  function anotarEstado(d: DocMock, proceso = 'vencimiento automático', usuario: string | null = null, inicial = false) {
    const filas = historialEstados.get(d.id) ?? []
    historialEstados.set(d.id, filas)
    const nuevo = estadoDoc(d)
    const anterior = filas[filas.length - 1]?.estado_nuevo ?? null
    if (!inicial && anterior === nuevo) return
    const base = !inicial && anterior === null
    filas.push({
      id: ++idCambio, fecha: new Date().toISOString(), estado_anterior: inicial ? null : anterior, estado_nuevo: nuevo,
      usuario: base ? null : usuario, proceso: base ? 'estado al activar el historial' : proceso,
    })
  }
  const lunes = (() => { const d = new Date(); const dia = (d.getDay() + 6) % 7; return sumarDias(d.toISOString().slice(0, 10), -dia) })()
  const empresaDeServicio = (id: number) => servicios.find((s) => s.id === id)?.empresa_id ?? -1
  const ocurreEl = (t: Pick<TareaProgramada, 'fecha_inicio' | 'fecha_fin' | 'frecuencia'>, dia: string) => {
    if (dia < t.fecha_inicio || (t.fecha_fin && dia > t.fecha_fin)) return false
    if (t.frecuencia === 'UNICA') return dia === t.fecha_inicio
    if (t.frecuencia === 'SEMANAL') return new Date(dia + 'T12:00:00Z').getUTCDay() === new Date(t.fecha_inicio + 'T12:00:00Z').getUTCDay()
    return true
  }
  const requisitos: Omit<Requisito, 'estado' | 'documento_id' | 'fecha_vencimiento'>[] = [
    ['Certificado F30 de antecedentes laborales', 'F30'], ['Póliza de seguro de accidentes (Ley 16.744)', 'Seguro'],
    ['Reglamento interno de orden, higiene y seguridad', 'RIOHS'],
  ].map(([nombre, tipo], i) => ({ id: i + 1, empresa_id: 1, mandante: 'Minera Andina Demo', nombre, tipo_documento: tipo,
    tipo_id: tipoPorNombre(tipo)?.id ?? null, dias_aviso: 15, activo: true }))
  function conEstado(r: Omit<Requisito, 'estado' | 'documento_id' | 'fecha_vencimiento'>): Requisito {
    // HR-07: el cruce usa el tipo del catálogo, no el texto. HR-09: PENDIENTE y RECHAZADO no cumplen.
    const docs = documentos.filter((d) => d.empresa_id === r.empresa_id && r.tipo_id !== null && d.tipo_documento_id === r.tipo_id)
    const d = docs.filter((x) => ['VIGENTE', 'POR_VENCER', 'VENCIDO'].includes(estadoDoc(x)))
      .sort((a, b) => (b.fecha_vencimiento ?? '9999').localeCompare(a.fecha_vencimiento ?? '9999'))[0]
    const estado: EstadoRequisito = d ? estadoPorFecha(d.fecha_vencimiento, hoyIso(), r.dias_aviso)
      : docs.some((x) => estadoDoc(x) === 'PENDIENTE') ? 'PENDIENTE' : 'FALTA'
    return { ...r, estado, documento_id: d?.id ?? null, fecha_vencimiento: d?.fecha_vencimiento ?? null }
  }
  /**
   * RF_07 CA2 y CA3 (HR-11): documentos requeridos por trabajador, como `operacion/requeridos.py`. Se exigen los
   * tipos `por_trabajador` de la base legal y de los requisitos del mandante de la faena; solo se agregan.
   */
  let requeridos: { id: number; trabajador_id: number; servicio_id: number; tipo_id: number }[] = []
  const normalizar = (x: string) => x.trim().replace(/\s+/g, ' ').toLowerCase()
  const PRIORIDAD: Record<EstadoDocumento, number> = { VIGENTE: 0, POR_VENCER: 0, PENDIENTE: 1, VENCIDO: 2, RECHAZADO: 3 }
  function sincronizarRequeridos(lista: Trabajador[]) {
    const personal = (id: number | null) => tiposDocumento.some((x) => x.id === id && x.activo && x.por_trabajador)
    const base = tiposDocumento.filter((t) => t.base_legal && personal(t.id)).map((t) => t.id)
    for (const t of lista) {
      const faena = servicios.find((s) => s.id === t.servicio_id)
      if (!t.activo || !faena) continue
      const mandante = normalizar(faena.mandante)
      const delMandante = mandante
        ? requisitos.filter((r) => r.activo && r.empresa_id === t.empresa_id && normalizar(r.mandante) === mandante && personal(r.tipo_id)).map((r) => r.tipo_id!)
        : []
      for (const tipo_id of new Set([...base, ...delMandante])) {
        if (!requeridos.some((r) => r.trabajador_id === t.id && r.servicio_id === faena.id && r.tipo_id === tipo_id)) {
          requeridos.push({ id: Math.max(0, ...requeridos.map((r) => r.id)) + 1, trabajador_id: t.id, servicio_id: faena.id, tipo_id })
        }
      }
    }
  }
  /** Al asignar, cambiar o quitar la faena, o al reactivar: se van los de otras faenas y se generan los de la actual. */
  function alCambiarFaena(t: Trabajador) {
    requeridos = requeridos.filter((r) => r.trabajador_id !== t.id || r.servicio_id === t.servicio_id)
    sincronizarRequeridos([t])
  }
  /** Lo cumple el mejor documento del tipo asociado al trabajador (vigente, pendiente, vencido, rechazado; luego el más reciente). */
  function requeridosJson(lista: typeof requeridos): DocumentoRequerido[] {
    return lista.flatMap((r) => {
      const tipo = tiposDocumento.find((x) => x.id === r.tipo_id)
      const t = trabajadores.find((x) => x.id === r.trabajador_id)
      if (!tipo || !tipo.activo || !tipo.por_trabajador || !t) return []
      const [mejor] = documentos
        .filter((d) => d.tipo_documento_id === r.tipo_id && d.trabajadores?.some((x) => x.id === r.trabajador_id))
        .map((d) => ({ d, estado: estadoDoc(d) }))
        .sort((a, b) => PRIORIDAD[a.estado] - PRIORIDAD[b.estado] || (b.d.fecha_carga ?? '').localeCompare(a.d.fecha_carga ?? '') || b.d.id - a.d.id)
      return [{
        id: r.id, trabajador_id: t.id, trabajador: t.nombre, servicio_id: r.servicio_id,
        servicio: servicios.find((s) => s.id === r.servicio_id)?.nombre ?? '', tipo_id: tipo.id, tipo: tipo.nombre,
        departamento: tipo.departamento, estado: mejor?.estado ?? 'PENDIENTE', documento_id: mejor?.d.id ?? null,
        documento: mejor?.d.nombre ?? null, fecha_vencimiento: mejor?.d.fecha_vencimiento ?? null,
      }]
    }).sort((a, b) => a.trabajador.localeCompare(b.trabajador, 'es') || a.tipo.localeCompare(b.tipo, 'es'))
  }
  sincronizarRequeridos(trabajadores)  // la demo parte con la lista de cada trabajador asignado
  const bitacora: EntradaBitacora[] = []
  function auditar(accion: string, objeto: string, detalle: string, empresaId: number | null) {
    const u = usuarios.find((x) => x.id === sesionActual)
    bitacora.push({ id: bitacora.length + 1, fecha: new Date().toISOString(), empresa_id: empresaId, usuario: u?.nombre ?? 'anónimo',
      rol: u?.rol ?? '', accion, objeto, objeto_id: '', detalle })
  }
  // RF_09 CA1 (HR-37): capacitaciones con su prueba. La respuesta correcta solo la recibe quien puede editar.
  type CapacitacionMock = Omit<Capacitacion, 'material' | 'puede_editar'>
  let capacitaciones: CapacitacionMock[] = capacitacionesIniciales()
  const textoLimpio = (x: unknown) => (typeof x === 'string' ? x.trim().replace(/\s+/g, ' ') : '')
  const capacitacionesVisibles = (u: Usuario) => {
    if (u.rol === 'TRABAJADOR' || u.rol === 'REVISOR') throw new ApiError('Tu rol no puede ver las capacitaciones de la empresa', 403)
    return capacitaciones.filter((c) => puedeAccederEmpresa(u, c.empresa_id) && (c.activa || u.rol !== 'SUPERVISOR'))
  }
  const capacitacionPara = (u: Usuario, c: CapacitacionMock): Capacitacion => {
    const edita = puedeEditarCapacitaciones(u.rol)
    return {
      ...c, puede_editar: edita, material: documentos.find((d) => d.id === c.material_id)?.nombre ?? null,
      preguntas: c.preguntas.map(({ enunciado, opciones, correcta }) => ({ enunciado, opciones: [...opciones], ...(edita ? { correcta } : {}) })),
    }
  }
  // RF_15 (HR-40): negativas a realizar una tarea.
  const negativas: NegativaTarea[] = []
  const negativaVisible = (u: Usuario, n: NegativaTarea) => puedeAccederEmpresa(u, n.empresa_id) && u.rol !== 'REVISOR'
    && (n.trabajador_id === nominaDe(u)?.id || (u.rol !== 'TRABAJADOR' && enSusFaenas(u, n.servicio_id)))
  const negativaPara = (u: Usuario, n: NegativaTarea): NegativaTarea => ({ ...n, es_propia: n.trabajador_id === nominaDe(u)?.id })
  const negativaDe = (u: Usuario, id: number) => {
    const n = negativas.find((x) => x.id === id && negativaVisible(u, x))
    if (!n) throw new ApiError('Negativa no encontrada', 404)
    return n
  }
  /** HR-41: con las dos firmas queda el PDF en "Incidentes y hallazgos" (en el mock no hay PDF real). */
  const completarNegativa = (u: Usuario, n: NegativaTarea) => {
    const id = documentos.length + 100
    n.firma_trabajador_pendiente = false
    n.documento_archivo = `/api/documentos/${id}/descargar/`
    const doc: DocMock = {
      id, empresa_id: n.empresa_id, nombre: `Negativa a realizar una tarea · ${n.tarea}`, departamento: 'PRP', carpeta: 'Incidentes y hallazgos',
      trabajador: n.trabajador, archivos: [n.documento_archivo], nombre_original: `negativa_${n.fecha.replaceAll('-', '')}_${String(n.id).padStart(6, '0')}.pdf`,
      fecha_carga: hoyIso(), fecha_vencimiento: null, obligatorio: false, origen: 'FORMATO', tipo: 'Negativa', tipo_documento_id: null,
      servicio_id: n.servicio_id, servicio: n.servicio, trabajadores: [{ id: n.trabajador_id, nombre: n.trabajador }],
    }
    documentos.push(doc)
    anotarEstado(doc, 'negativa firmada', u.nombre, true)
  }
  const fichaParaNegativa = (u: Usuario) => {
    const ficha = nominaDe(u)
    if (!ficha?.activo) throw new ApiError('Tu cuenta no está vinculada a un trabajador activo de la nómina: avisa a tu supervisor', 400)
    const faena = servicios.find((s) => s.id === ficha.servicio_id && s.activa)
    if (!faena) throw new ApiError('No tienes una faena activa asignada: avisa a tu supervisor', 400)
    return { ficha, faena }
  }
  const tareasDeFaenas = (ids: number[]) => tareas
    .filter((t) => ids.includes(t.servicio_id) && (!t.fecha_fin || t.fecha_fin >= hoyIso()))
    .map((t) => ({ id: t.id, nombre: t.nombre || t.formato, servicio_id: t.servicio_id }))
  // RF_09 CA2 y CA3 (HR-38): cada realización guarda la prueba de ese día; el resultado se calcula al responder.
  type AsistenteMock = Omit<AsistenteCapacitacion, 'con_cuenta'> & { orden?: number }
  const exigirFirma = (firma: string) => {
    if (!firma) throw new ApiError('Falta la firma', 400)
    if (!firma.startsWith('data:image/png;base64,')) throw new ApiError('La firma debe ser una imagen PNG dibujada en pantalla', 400)
  }
  type RealizacionMock = Omit<RealizacionCapacitacion, 'asistentes'> & {
    empresa_id: number; contenido: string; material_id: number | null; preguntas: PreguntaPrueba[]; registrada_por_id: number; asistentes: AsistenteMock[]
  }
  const realizaciones: RealizacionMock[] = []
  let respondidas = 0
  const asistencias = () => realizaciones.flatMap((r) => r.asistentes.map((a) => ({ a, r })))
  const realizacionPara = (r: RealizacionMock): RealizacionCapacitacion => ({
    id: r.id, capacitacion_id: r.capacitacion_id, titulo: r.titulo, tipo: r.tipo, servicio_id: r.servicio_id, servicio: r.servicio, fecha: r.fecha,
    hora: r.hora, lugar: r.lugar, registrada_por: r.registrada_por, puntaje_minimo: r.puntaje_minimo,
    asistentes: r.asistentes.map((a) => {
      const t = trabajadores.find((x) => x.id === a.trabajador_id)
      return { id: a.id, trabajador_id: a.trabajador_id, trabajador: a.trabajador, resultado: a.resultado, puntaje: a.puntaje, respondida: a.respondida, documento_archivo: a.documento_archivo, con_cuenta: !!t && !!cuentaDe(t) }
    }),
  })
  /** La última prueba respondida de ese trabajador en esa capacitación, si la reprobó: tiene la reinducción pendiente. */
  const reprobadaVigente = (a: AsistenteMock) => {
    const cap = asistencias().find((x) => x.a.id === a.id)!.r.capacitacion_id
    return a.resultado === 'REPROBADO'
      && !asistencias().some((x) => x.a.trabajador_id === a.trabajador_id && x.r.capacitacion_id === cap && (x.a.orden ?? 0) > a.orden!)
  }
  const propias = (u: Usuario) => {
    const ficha = nominaDe(u)
    return ficha ? asistencias().filter(({ a }) => a.trabajador_id === ficha.id) : []
  }
  const miaPara = ({ a, r }: { a: AsistenteMock; r: RealizacionMock }): MiCapacitacion => {
    const material = documentos.find((d) => d.id === r.material_id)
    return {
      id: a.id, titulo: r.titulo, tipo: r.tipo, contenido: r.contenido, servicio: r.servicio, fecha: r.fecha, hora: r.hora, lugar: r.lugar,
      puntaje_minimo: r.puntaje_minimo, material: material?.nombre ?? null, material_archivo: material?.archivos?.[0] ?? null, documento_archivo: a.documento_archivo,
      preguntas: r.preguntas.map(({ enunciado, opciones }) => ({ enunciado, opciones: [...opciones] })),
      resultado: a.resultado, puntaje: a.puntaje, respondida: a.respondida, reinduccion_pendiente: reprobadaVigente(a),
    }
  }
  function validarCapacitacion(u: Usuario, c: CapacitacionMock): CapacitacionMock {
    const falla = (m: string) => new ApiError(m, 400)
    const titulo = textoLimpio(c.titulo)
    if (!titulo) throw falla('Indica el título de la capacitación')
    if (titulo.length > 180) throw falla('El título admite hasta 180 caracteres')
    if (c.tipo !== 'CAPACITACION' && c.tipo !== 'REINDUCCION') throw falla('Elige si es una capacitación o una reinducción')
    const contenido = c.contenido.trim()
    if (!contenido) throw falla('Escribe el contenido de la capacitación')
    if (contenido.length > 20000) throw falla('El contenido admite hasta 20000 caracteres')
    if (!Number.isInteger(c.puntaje_minimo) || c.puntaje_minimo < 1 || c.puntaje_minimo > 100) throw falla('El puntaje mínimo debe ser un número entero entre 1 y 100')
    if (c.preguntas.length === 0) throw falla('Agrega al menos una pregunta a la prueba')
    if (c.preguntas.length > 50) throw falla('La prueba admite hasta 50 preguntas')
    const preguntas = c.preguntas.map((p, i) => {
      const n = i + 1
      const enunciado = textoLimpio(p.enunciado)
      if (!enunciado) throw falla(`Pregunta ${n}: escribe el enunciado`)
      if (enunciado.length > 500) throw falla(`Pregunta ${n}: el enunciado admite hasta 500 caracteres`)
      if (p.opciones.length < 2 || p.opciones.length > 6) throw falla(`Pregunta ${n}: indica de 2 a 6 opciones`)
      const opciones = p.opciones.map(textoLimpio)
      if (opciones.some((o) => !o)) throw falla(`Pregunta ${n}: hay una opción vacía`)
      if (opciones.some((o) => o.length > 300)) throw falla(`Pregunta ${n}: cada opción admite hasta 300 caracteres`)
      if (new Set(opciones.map((o) => o.toLowerCase())).size !== opciones.length) throw falla(`Pregunta ${n}: hay opciones repetidas`)
      if (p.correcta === undefined || !Number.isInteger(p.correcta) || p.correcta < 0 || p.correcta >= opciones.length) throw falla(`Pregunta ${n}: marca la respuesta correcta`)
      return { enunciado, opciones, correcta: p.correcta }
    })
    const material_id = c.material_id || null
    if (material_id && !documentos.some((d) => d.id === material_id && d.empresa_id === c.empresa_id && documentoVisible(u, d))) {
      throw falla('El material debe ser un documento de la empresa')
    }
    return { ...c, titulo, contenido, preguntas, material_id }
  }
  /** Tarea guardada; `puede_eliminar` depende de quién la consulta (HR-27). */
  type TareaMock = Omit<TareaProgramada, 'puede_eliminar'>
  const tareas: TareaMock[] = formatos.filter((f) => f.estado === 'PUBLICADO').slice(0, 3).map((f, i) => ({
    id: i + 1, servicio_id: serviciosIniciales[0].id, servicio: serviciosIniciales[0].nombre, formato_id: f.id, codigo: f.codigo,
    formato: f.nombre, frecuencia: 'DIARIA', fecha_inicio: lunes, fecha_fin: null, hora: f.hora_limite ?? '09:00', responsable: 'SUPERVISOR',
    nombre: '', cargos: [], procedimiento_id: null, procedimiento: null, documentos_requeridos: [], creada_por_id: null, creada_por: null,
  }))
  const ROLES_PROGRAMAN = ['SUPER_ADMIN', 'ADMIN_CLIENTE', 'PREVENCIONISTA', 'SUPERVISOR']
  /** HR-14: avisos dentro de la app, por cuenta. */
  const notificaciones: (Notificacion & { usuario_id: number })[] = []
  const avisar = (usuarioId: number, tipo: Notificacion['tipo'], mensaje: string, documentoId: number | null = null) =>
    notificaciones.unshift({ id: notificaciones.length + 1, usuario_id: usuarioId, tipo, mensaje, registro_id: null,
      documento_id: documentoId, leida: false, creada: new Date().toISOString() })
  const conAnular = (u: Usuario, s: SolicitudMock): SolicitudFirma => ({
    ...s, firmantes: s.firmantes.map((f) => ({ ...f })),
    // HR-19: la firma de una fila de registro se anula al rechazar el registro, no por separado.
    puede_anular: !s.registro_id && ABIERTAS.includes(s.estado) && (s.creada_por_id === u.id || u.rol === 'SUPER_ADMIN' || u.rol === 'ADMIN_CLIENTE'),
  })
  /** HR-19: cuenta activa de la empresa con el mismo RUT que la ficha de nómina (vínculo de HR-04). */
  const cuentaDe = (t: Trabajador) =>
    usuarios.find((x) => x.empresa_id === t.empresa_id && x.activo !== false && !!x.rut && limpiarRut(x.rut) === limpiarRut(t.rut))
  /** Como el backend: una fila rechazada por el trabajador sigue sin firma (el registro se rechaza, no se aprueba). */
  const pendientesDe = (registroId: number) =>
    solicitudesFirma.filter((s) => s.registro_id === registroId && s.estado !== 'COMPLETADA' && s.estado !== 'ANULADA').length
  const conPendientes = (r: Registro): Registro => ({ ...r, firmas_pendientes: pendientesDe(r.id) })
  const firmantesPosiblesDe = (empresaId: number) =>
    usuarios.filter((x) => x.empresa_id === empresaId && x.activo !== false && x.rol !== 'SUPER_ADMIN')
  /** Fila del firmante en su turno; mismos errores que `solicitudes.turno_de`. */
  const turnoDe = (id: number) => {
    const u = usuarioActual()
    const s = solicitudesFirma.find((x) => x.id === id && puedeAccederEmpresa(u, x.empresa_id))
    const f = s?.firmantes.find((x) => x.usuario_id === u.id)
    if (!s || !f) throw new ApiError('Solicitud no encontrada', 404)
    if (!ABIERTAS.includes(s.estado)) throw new ApiError('La solicitud ya está cerrada', 409)
    if (f.estado !== 'POR_FIRMAR') throw new ApiError(f.estado === 'ESPERANDO' ? 'Aún no es tu turno de firmar' : 'Ya respondiste esta solicitud', 409)
    return { u, s, f }
  }
  const docDeSolicitud = (s: SolicitudMock) => documentos.find((d) => d.id === s.documento_id)!
  /** HR-27: el supervisor elimina solo las tareas que creó; los demás roles que programan, cualquiera. */
  const conPermiso = (u: Usuario, t: TareaMock): TareaProgramada => ({
    ...t, puede_eliminar: u.rol === 'SUPERVISOR' ? t.creada_por_id === u.id : ROLES_PROGRAMAN.includes(u.rol),
  })
  const tareasVisibles = (u: Usuario) => tareas.filter((t) => puedeAccederEmpresa(u, empresaDeServicio(t.servicio_id)) && enSusFaenas(u, t.servicio_id))

  const esperar = <T>(valor: T): Promise<T> =>
    new Promise((resolve) => setTimeout(() => resolve(structuredClone(valor)), retardoMs))

  // Los formatos son comunes a todas las empresas: solo Santi Consultores los modifica (igual que el backend).
  const soloSanti = () => {
    if (usuarioActual().rol !== 'SUPER_ADMIN') throw new ApiError('Solo Santi Consultores modifica los formatos, que son comunes a todas las empresas', 403)
  }
  /** RF_07 CA1 (HR-07): solo el super administrador modifica el catálogo; mismas validaciones que el backend. */
  function validarTipo(t: Omit<TipoDocumento, 'por_trabajador'> & { por_trabajador?: boolean }): TipoDocumento {
    if (usuarioActual().rol !== 'SUPER_ADMIN') throw new ApiError('Solo Santi Consultores administra el catálogo de tipos de documento', 403)
    const nombre = t.nombre.trim().replace(/\s+/g, ' ')
    if (!nombre) throw new ApiError('Indica el nombre del tipo de documento', 400)
    if (nombre.length > 100) throw new ApiError('El nombre puede tener hasta 100 caracteres', 400)
    if (t.vigencia_dias !== null && !(t.vigencia_dias >= 1 && t.vigencia_dias <= 3650)) throw new ApiError('La vigencia debe estar entre 1 y 3650 días', 400)
    if (tiposDocumento.some((x) => x.id !== t.id && x.nombre.toLowerCase() === nombre.toLowerCase())) throw new ApiError('Ya existe un tipo de documento con ese nombre', 400)
    return { ...t, nombre, por_trabajador: !!t.por_trabajador }
  }
  // RF_02: el trabajador ve solo lo suyo; no recibe datos de toda la empresa (igual que el backend).
  const negarTrabajador = (u: Usuario, mensaje: string) => {
    if (u.rol === 'TRABAJADOR') throw new ApiError(mensaje, 403)
  }
  const buscarFormato = (id: number) => {
    const f = formatos.find((x) => x.id === id)
    if (!f) throw new ApiError('Formato no encontrado', 404)
    return f
  }
  const reemplazar = (f: Formato) => {
    formatos = formatos.map((x) => (x.id === f.id ? f : x))
    return esperar(f)
  }

  function validarEmpresa(datos: EmpresaInput, idActual?: number) {
    if (!datos.nombre.trim()) throw new ApiError('El nombre es obligatorio', 400)
    if (!validarRut(datos.rut)) throw new ApiError('El RUT no es válido', 400)
    const repetido = empresas.some((e) => limpiarRut(e.rut) === limpiarRut(datos.rut) && e.id !== idActual)
    if (repetido) throw new ApiError('Ya existe una empresa con ese RUT', 400)
  }

  function validarUsuario(solicitante: Usuario, d: UsuarioInput, idActual?: number) {
    if (!puedeGestionarUsuarios(solicitante.rol)) throw new ApiError('Tu rol no puede gestionar usuarios', 403)
    if (!rolesAsignables(solicitante.rol).includes(d.rol)) throw new ApiError('No puedes asignar ese rol', 403)
    if (solicitante.rol !== 'SUPER_ADMIN' && d.empresa_id !== solicitante.empresa_id) throw new ApiError('Solo puedes gestionar usuarios de tu empresa', 403)
    if ((d.rol === 'SUPER_ADMIN') !== (d.empresa_id === null)) throw new ApiError('Solo el super administrador no pertenece a una empresa', 400)
    if (!d.nombre.trim()) throw new ApiError('Indica el nombre', 400)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.correo.trim())) throw new ApiError('Correo no válido', 400)
    if (!validarRut(d.rut)) throw new ApiError('El RUT de la persona no es válido', 400)
    const misma = usuarios.filter((u) => u.empresa_id === d.empresa_id && u.id !== idActual)
    if (misma.some((u) => u.rut && limpiarRut(u.rut) === limpiarRut(d.rut))) throw new ApiError('Ya existe un usuario con ese RUT en la empresa', 400)
    if (misma.some((u) => u.correo === d.correo.trim().toLowerCase())) throw new ApiError('Ya existe un usuario con ese correo en la empresa', 400)
  }

  function carpetaRepetida(nombre: string, departamento: Carpeta['departamento'], empresaId: number, idActual?: number) {
    return carpetas.some((c) => c.id !== idActual && c.departamento === departamento
      && (c.empresa_id === null || c.empresa_id === empresaId) && c.nombre.toLowerCase() === nombre.toLowerCase())
  }

  /** Las carpetas base solo las modifica el super administrador; las propias, también el administrador de esa empresa. */
  function carpetaEditable(usuario: Usuario, id: number, empresaId: number) {
    const c = carpetas.find((x) => x.id === id)
    if (!c) throw new ApiError('Carpeta no encontrada', 404)
    if (!puedeGestionarCarpetas(usuario.rol) || !puedeAccederEmpresa(usuario, empresaId)) throw new ApiError('Tu rol no puede gestionar carpetas', 403)
    if (c.empresa_id === null ? usuario.rol !== 'SUPER_ADMIN' : c.empresa_id !== empresaId) {
      throw new ApiError('Esta carpeta es parte de la estructura base; solo Santi Consultores puede modificarla', 403)
    }
    return c
  }

  function validarCodigo(codigo: string, idActual?: number) {
    if (!PATRON_CODIGO.test(codigo)) throw new ApiError('Código inválido: use SC-[ÁREA]-[TIPO]-[N°]', 400)
    if (formatos.some((f) => f.codigo === codigo && f.id !== idActual)) throw new ApiError('Ya existe un formato con ese código', 400)
  }

  const api: ApiService = {
    async login(correo, clave, rutEmpresa) {
      const incorrecto = new ApiError('Correo o contraseña incorrectos', 401)
      const c = correo.trim().toLowerCase()
      const claveDe = (u: Usuario) => clavesPropias.get(u.id) ?? (u.debe_cambiar_clave ? CLAVE_INICIAL : CLAVE_DEMO)
      const candidatas = usuarios.filter((u) => u.correo === c && u.activo !== false)
      let usuario: Usuario | undefined
      if (rutEmpresa) {
        usuario = candidatas.find((u) => seleccionDe(u) === (rutEmpresa === 'SANTI' ? 'SANTI' : limpiarRut(rutEmpresa)))
      } else if (candidatas.length > 1) {
        // Ingreso con correo y clave: si la persona está en varias empresas, elige una.
        const validas = candidatas.filter((u) => clave === claveDe(u))
        if (validas.length > 1) {
          throw new ApiError('Elige la empresa a la que quieres ingresar.', 409, { codigo: 'elegir_empresa', empresas: validas.map(opcionDe) })
        }
        usuario = validas[0] ?? candidatas[0]
      } else {
        usuario = usuarios.find((u) => u.correo === c)
      }
      if (!usuario) throw incorrecto
      const ahora = Date.now()
      const reg = intentos.get(usuario.id) ?? { fallidos: 0, bloqueadoHasta: 0 }
      if (reg.bloqueadoHasta > ahora) {
        throw new ApiError('Cuenta bloqueada temporalmente por intentos fallidos. Intenta nuevamente en 15 minutos.', 423)
      }
      const claveValida = clave === claveDe(usuario)
      if (!claveValida || usuario.activo === false) {
        reg.fallidos = reg.bloqueadoHasta && reg.bloqueadoHasta <= ahora ? 1 : reg.fallidos + 1
        reg.bloqueadoHasta = reg.fallidos >= 5 ? ahora + 15 * 60 * 1000 : 0
        intentos.set(usuario.id, reg)
        if (reg.bloqueadoHasta) throw new ApiError('Cuenta bloqueada temporalmente por intentos fallidos. Intenta nuevamente en 15 minutos.', 423)
        throw incorrecto
      }
      intentos.delete(usuario.id)
      return esperar(sesionDe(usuario, usuarios.filter((u) => u.correo === c && clave === claveDe(u)).map((u) => u.id)))
    },

    async cambiarEmpresa(seleccion) {
      const actual = usuarios.find((u) => u.id === sesionActual)
      const destino = usuarios.find((u) => cuentasVerificadas.includes(u.id) && seleccionDe(u) === seleccion)
      if (!actual || !destino) throw new ApiError('No tienes acceso a esa empresa', 401)
      return esperar(sesionDe(destino, cuentasVerificadas))
    },

    async cambiarClave(actual, nueva) {
      if (actual !== CLAVE_DEMO && actual !== CLAVE_INICIAL) throw new ApiError('La contraseña actual no es correcta', 400)
      if (nueva.length < 8 || !/[a-zA-Z]/.test(nueva) || !/\d/.test(nueva)) {
        throw new ApiError('La contraseña debe tener al menos 8 caracteres, con letras y números', 400)
      }
      return esperar(undefined)
    },

    async cerrarSesion() {
      // Sin tokens reales en la demo: no hay nada que revocar.
      return esperar(undefined)
    },

    async recuperarClave(correo) {
      if (!correo.includes('@')) throw new ApiError('Correo no válido', 400)
      // Igual que el backend: un correo por cada cuenta habilitada de la persona (Santi y cada empresa cliente).
      const c = correo.trim().toLowerCase()
      for (const u of usuarios.filter((x) => x.correo === c && x.activo !== false)) {
        if (u.empresa_id !== null && empresas.find((e) => e.id === u.empresa_id)?.activo === false) continue
        const solicitud = `rst-${u.id}-${++folioSolicitud}`
        solicitudes.set(solicitud, u.id)
        buzon.push({ para: u.correo, empresa: opcionDe(u).empresa, enlace: `#/restablecer?solicitud=${solicitud}` })
      }
      // Por seguridad la respuesta es la misma exista o no el correo.
      return esperar(undefined)
    },

    async verificarRestablecimiento(solicitud) {
      if (!solicitudes.has(solicitud)) throw new ApiError(ENLACE_INVALIDO, 400)
      return esperar(undefined)
    },

    async restablecerClave(solicitud, clave) {
      const id = solicitudes.get(solicitud)
      if (id === undefined) throw new ApiError(ENLACE_INVALIDO, 400)
      if (clave.length < 8 || !/[a-zA-Z]/.test(clave) || !/\d/.test(clave)) {
        throw new ApiError('La contraseña debe tener al menos 8 caracteres, con letras y números', 400)
      }
      clavesPropias.set(id, clave)
      // La clave nueva invalida todos los enlaces de esa cuenta (un solo uso), la desbloquea y quita la clave inicial.
      for (const [s, u] of [...solicitudes]) if (u === id) solicitudes.delete(s)
      intentos.delete(id)
      usuarios = usuarios.map((u) => (u.id === id ? { ...u, debe_cambiar_clave: false } : u))
      return esperar(undefined)
    },

    async listarEmpresas(usuario) {
      return esperar(empresas.filter((e) => puedeAccederEmpresa(usuario, e.id)))
    },

    async crearEmpresa(datos) {
      validarEmpresa(datos)
      const nueva: Empresa = {
        ...datos, rut: formatearRut(datos.rut),
        id: Math.max(0, ...empresas.map((e) => e.id)) + 1, fecha_creacion: new Date().toISOString(),
      }
      empresas = [...empresas, nueva]
      return esperar(nueva)
    },

    async actualizarEmpresa(id, datos) {
      const actual = empresas.find((e) => e.id === id)
      if (!actual) throw new ApiError('Empresa no encontrada', 404)
      validarEmpresa(datos, id)
      const editada: Empresa = { ...actual, ...datos, rut: formatearRut(datos.rut) }
      empresas = empresas.map((e) => (e.id === id ? editada : e))
      return esperar(editada)
    },

    async listarServicios(usuario) {
      return esperar(servicios.filter((s) => puedeAccederEmpresa(usuario, s.empresa_id) && enSusFaenas(usuario, s.id))
        .map((s) => ({ ...s, puede_editar: puedeEditarFaena(usuario, s) })))
    },

    async crearServicio(datos) {
      const u = usuarioActual()
      if (!['SUPER_ADMIN', 'ADMIN_CLIENTE', 'PREVENCIONISTA', 'SUPERVISOR'].includes(u.rol)) throw new ApiError('Tu rol no puede crear faenas', 403)
      if (!puedeAccederEmpresa(u, datos.empresa_id)) throw new ApiError('No tienes acceso a esa empresa', 403)
      validarFaena(datos)
      const nueva: Servicio = {
        id: Math.max(0, ...servicios.map((s) => s.id)) + 1, empresa_id: datos.empresa_id, nombre: datos.nombre.trim(),
        mandante: datos.mandante.trim(), lugar: datos.lugar.trim(), fecha_inicio: datos.fecha_inicio, fecha_termino: datos.fecha_termino, activa: true,
      }
      servicios = [...servicios, nueva]
      if (u.rol === 'SUPERVISOR') asignaciones.push({ usuario_id: u.id, servicio_id: nueva.id })
      auditar('CREAR', 'faena', `${nueva.nombre} (${nueva.mandante}, ${nueva.lugar})`, nueva.empresa_id)
      return esperar({ ...nueva, puede_editar: true })
    },

    async actualizarServicio(id, cambios) {
      const u = usuarioActual()
      const actual = servicios.find((s) => s.id === id && puedeAccederEmpresa(u, s.empresa_id))
      if (!actual) throw new ApiError('Faena no encontrada', 404)
      if (!puedeEditarFaena(u, actual)) throw new ApiError(u.rol === 'SUPERVISOR' ? 'No puedes editar esta faena' : 'Tu rol no puede editar faenas', 403)
      if (Object.keys(cambios).length === 0) throw new ApiError('No hay cambios que guardar', 400)
      validarFaena(cambios, actual)
      const limpios = Object.fromEntries(Object.entries(cambios).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]))
      const editada: Servicio = { ...actual, ...limpios }
      servicios = servicios.map((s) => (s.id === id ? editada : s))
      // HR-11: el nuevo mandante agrega sus requeridos a la nómina de la faena (no quita los anteriores).
      if (normalizar(editada.mandante) !== normalizar(actual.mandante)) sincronizarRequeridos(trabajadores.filter((t) => t.servicio_id === id))
      const accion = Object.keys(cambios).length === 1 && 'activa' in cambios ? (editada.activa ? 'ACTIVAR' : 'DESACTIVAR') : 'EDITAR'
      auditar(accion, 'faena', editada.nombre, editada.empresa_id)
      return esperar({ ...editada, puede_editar: true })
    },

    async listarSupervisoresFaena(id) {
      const u = usuarioActual()
      const s = servicios.find((x) => x.id === id && puedeAccederEmpresa(u, x.empresa_id))
      if (!s) throw new ApiError('Faena no encontrada', 404)
      if (u.rol === 'SUPERVISOR' && !enSusFaenas(u, s.id)) throw new ApiError('No tienes asignada esta faena', 403)
      if (!['SUPER_ADMIN', 'ADMIN_CLIENTE', 'PREVENCIONISTA', 'SUPERVISOR'].includes(u.rol)) throw new ApiError('Tu rol no puede ver los supervisores de la faena', 403)
      return esperar(supervisoresDe(s))
    },

    async asignarSupervisores(id, usuarioIds) {
      const u = usuarioActual()
      const s = servicios.find((x) => x.id === id && puedeAccederEmpresa(u, x.empresa_id))
      if (!s) throw new ApiError('Faena no encontrada', 404)
      if (!['SUPER_ADMIN', 'ADMIN_CLIENTE', 'PREVENCIONISTA'].includes(u.rol)) throw new ApiError('Tu rol no puede asignar supervisores', 403)
      const validos = supervisoresDe(s)
      if (usuarioIds.some((i) => !validos.some((v) => v.id === i))) throw new ApiError('Elige supervisores de la empresa de la faena', 400)
      for (const v of validos) {
        const quiere = usuarioIds.includes(v.id)
        if (quiere === v.asignado) continue
        if (quiere) asignaciones.push({ usuario_id: v.id, servicio_id: s.id })
        else asignaciones.splice(asignaciones.findIndex((a) => a.usuario_id === v.id && a.servicio_id === s.id), 1)
        auditar(quiere ? 'ASIGNAR' : 'DESASIGNAR', 'faena', `${v.nombre} (${v.correo}) en ${s.nombre}`, s.empresa_id)
      }
      return esperar(supervisoresDe(s))
    },

    async listarUsuarios(usuario) {
      return esperar(usuarios.filter((u) => usuario.rol === 'SUPER_ADMIN' || u.empresa_id === usuario.empresa_id))
    },

    async crearUsuario(usuario, datos) {
      validarUsuario(usuario, datos)
      const nuevo: Usuario = { ...datos, correo: datos.correo.trim().toLowerCase(), rut: formatearRut(datos.rut), id: Math.max(0, ...usuarios.map((u) => u.id)) + 1, debe_cambiar_clave: true }
      usuarios = [...usuarios, nuevo]
      return esperar(nuevo)
    },

    async actualizarUsuario(usuario, id, datos) {
      const actual = usuarios.find((u) => u.id === id)
      if (!actual || !puedeAccederEmpresa(usuario, actual.empresa_id ?? -1) && usuario.rol !== 'SUPER_ADMIN') throw new ApiError('Usuario no encontrado', 404)
      if (id === usuario.id && !datos.activo) throw new ApiError('No puedes desactivar tu propia cuenta', 400)
      validarUsuario(usuario, datos, id)
      const editado: Usuario = { ...actual, ...datos, correo: datos.correo.trim().toLowerCase(), rut: formatearRut(datos.rut) }
      usuarios = usuarios.map((u) => (u.id === id ? editado : u))
      return esperar(editado)
    },

    async listarTrabajadores(usuario, servicioId, opciones) {
      // El trabajador no recibe la nómina (RUT y cargo de todos), igual que el backend.
      if (usuario.rol === 'TRABAJADOR') return esperar([])
      return esperar(
        trabajadores
          // El supervisor ve la nómina de sus faenas y a quienes aún no tienen faena.
          .filter((t) => puedeAccederEmpresa(usuario, t.empresa_id) && (t.servicio_id === null || enSusFaenas(usuario, t.servicio_id))
            && (!servicioId || t.servicio_id === servicioId) && (opciones?.todos || t.activo))
          .map((t) => ({ ...t, puede_editar: puedeEditarTrabajador(usuario, t.servicio_id), con_cuenta: !!cuentaDe(t) })),
      )
    },

    async crearTrabajador(datos) {
      const u = usuarioActual()
      if (!administraNomina(u)) throw new ApiError('Tu rol no puede administrar la nómina', 403)
      if (!puedeAccederEmpresa(u, datos.empresa_id)) throw new ApiError('No tienes acceso a esa empresa', 403)
      validarTrabajador(u, datos.empresa_id, datos)
      if (u.rol === 'SUPERVISOR' && datos.servicio_id == null) throw new ApiError('Indica una de tus faenas para el trabajador', 400)
      const nuevo: Trabajador = {
        id: Math.max(0, ...trabajadores.map((t) => t.id)) + 1, empresa_id: datos.empresa_id, servicio_id: datos.servicio_id ?? null,
        nombre: datos.nombre.trim(), rut: formatearRut(datos.rut), cargo: (datos.cargo ?? '').trim(), activo: true,
      }
      trabajadores = [...trabajadores, nuevo]
      if (nuevo.servicio_id) alCambiarFaena(nuevo)
      const faena = servicios.find((s) => s.id === nuevo.servicio_id)
      auditar('CREAR', 'trabajador', `${nuevo.nombre} (${nuevo.rut})${faena ? ` en ${faena.nombre}` : ' sin faena'}`, nuevo.empresa_id)
      return esperar({ ...nuevo, puede_editar: true })
    },

    async listarRequeridosTrabajador(id) {
      const u = usuarioActual()
      const t = trabajadores.find((x) => x.id === id && puedeAccederEmpresa(u, x.empresa_id))
      // Mismas reglas que la nómina; el trabajador ve solo su propia ficha.
      const visible = t && (u.rol === 'TRABAJADOR' ? nominaDe(u)?.id === t.id : t.servicio_id === null || enSusFaenas(u, t.servicio_id))
      if (!visible) throw new ApiError('Trabajador no encontrado', 404)
      return esperar(requeridosJson(requeridos.filter((r) => r.trabajador_id === id)))
    },

    async listarRequeridosFaena(id) {
      const u = usuarioActual()
      negarTrabajador(u, 'Tu rol no puede ver la nómina de la faena')
      if (!servicios.some((s) => s.id === id && puedeAccederEmpresa(u, s.empresa_id) && enSusFaenas(u, s.id))) throw new ApiError('Faena no encontrada', 404)
      const activos = new Set(trabajadores.filter((t) => t.activo && t.servicio_id === id).map((t) => t.id))
      return esperar(requeridosJson(requeridos.filter((r) => r.servicio_id === id && activos.has(r.trabajador_id))))
    },

    async actualizarTrabajador(id, cambios) {
      const u = usuarioActual()
      const actual = trabajadores.find((t) => t.id === id && puedeAccederEmpresa(u, t.empresa_id))
      if (!actual) throw new ApiError('Trabajador no encontrado', 404)
      if (!administraNomina(u)) throw new ApiError('Tu rol no puede administrar la nómina', 403)
      if (!puedeEditarTrabajador(u, actual.servicio_id)) throw new ApiError('Solo puedes editar trabajadores de tus faenas', 403)
      if (Object.keys(cambios).length === 0) throw new ApiError('No hay cambios que guardar', 400)
      validarTrabajador(u, actual.empresa_id, cambios, actual)
      const limpios: TrabajadorCambios = { ...cambios }
      if (limpios.nombre !== undefined) limpios.nombre = limpios.nombre.trim()
      if (limpios.cargo !== undefined) limpios.cargo = limpios.cargo.trim()
      if (limpios.rut !== undefined) limpios.rut = formatearRut(limpios.rut)
      const editado: Trabajador = { ...actual, ...limpios, servicio_id: 'servicio_id' in cambios ? cambios.servicio_id ?? null : actual.servicio_id }
      trabajadores = trabajadores.map((t) => (t.id === id ? editado : t))
      if (editado.servicio_id !== actual.servicio_id || cambios.activo === true) alCambiarFaena(editado)
      const nombreFaena = (sid: number | null) => servicios.find((s) => s.id === sid)?.nombre ?? 'sin faena'
      if (editado.servicio_id !== actual.servicio_id) {
        auditar('ASIGNAR_FAENA', 'trabajador', `${editado.nombre}: ${nombreFaena(actual.servicio_id)} → ${nombreFaena(editado.servicio_id)}`, editado.empresa_id)
      }
      if (Object.keys(cambios).length === 1 && 'activo' in cambios) auditar(editado.activo ? 'ACTIVAR' : 'DESACTIVAR', 'trabajador', `${editado.nombre} (${editado.rut})`, editado.empresa_id)
      else if (Object.keys(cambios).some((k) => k !== 'servicio_id')) auditar('EDITAR', 'trabajador', editado.nombre, editado.empresa_id)
      return esperar({ ...editado, puede_editar: puedeEditarTrabajador(u, editado.servicio_id) })
    },

    async listarCarpetas(empresaId) {
      return esperar(carpetas.filter((c) => c.empresa_id === null || (empresaId !== undefined && c.empresa_id === empresaId)))
    },

    async crearCarpeta(usuario, datos) {
      if (!puedeGestionarCarpetas(usuario.rol) || !puedeAccederEmpresa(usuario, datos.empresa_id)) throw new ApiError('Tu rol no puede gestionar carpetas', 403)
      const nombre = datos.nombre.trim()
      if (!nombre) throw new ApiError('Escribe el nombre de la carpeta', 400)
      if (carpetaRepetida(nombre, datos.departamento, datos.empresa_id)) throw new ApiError('Ya existe una carpeta con ese nombre en el departamento', 400)
      const nueva: Carpeta = { id: Math.max(0, ...carpetas.map((c) => c.id)) + 1, departamento: datos.departamento, nombre, orden: 99, empresa_id: datos.empresa_id }
      carpetas = [...carpetas, nueva]
      return esperar(nueva)
    },

    async renombrarCarpeta(usuario, id, nombre, empresaId) {
      const c = carpetaEditable(usuario, id, empresaId)
      const limpio = nombre.trim()
      if (!limpio) throw new ApiError('Escribe el nombre de la carpeta', 400)
      if (carpetaRepetida(limpio, c.departamento, empresaId, id)) throw new ApiError('Ya existe una carpeta con ese nombre en el departamento', 400)
      // Los documentos apuntan a la carpeta por nombre: se actualizan en el mismo cambio.
      for (const d of documentos) if (d.carpeta === c.nombre && d.departamento === c.departamento && (c.empresa_id === null || d.empresa_id === empresaId)) d.carpeta = limpio
      const editada = { ...c, nombre: limpio }
      carpetas = carpetas.map((x) => (x.id === id ? editada : x))
      return esperar(editada)
    },

    async eliminarCarpeta(usuario, id, empresaId) {
      const c = carpetaEditable(usuario, id, empresaId)
      const usada = documentos.some((d) => d.carpeta === c.nombre && d.departamento === c.departamento && (c.empresa_id === null || d.empresa_id === empresaId))
      if (usada) throw new ApiError('La carpeta tiene documentos; solo se puede eliminar vacía', 409)
      carpetas = carpetas.filter((x) => x.id !== id)
      return esperar(undefined)
    },

    async listarDocumentos(usuario, empresaId) {
      const visibles = documentos.filter((d) => puedeAccederEmpresa(usuario, d.empresa_id))
      const propios = visibles.filter((d) => documentoVisible(usuario, d))
      propios.forEach((d) => anotarEstado(d))  // la lectura aplica el paso del tiempo (HR-10)
      return esperar((empresaId ? propios.filter((d) => d.empresa_id === empresaId) : propios).map(conEstadoDoc))
    },

    async cargarDocumento(usuario, datos) {
      if (!puedeCargarDocumentos(usuario.rol)) throw new ApiError('Tu rol no puede cargar documentos', 403)
      if (!puedeAccederEmpresa(usuario, datos.empresa_id)) throw new ApiError('No tienes acceso a esa empresa', 403)
      if (!datos.nombre.trim()) throw new ApiError('Indica el nombre del documento', 400)
      if (!datos.carpeta) throw new ApiError('Elige la carpeta de destino', 400)
      if (!datos.archivos.length) throw new ApiError('Adjunta el documento escaneado', 400)
      const tipo = tipoDelCatalogo(datos.tipo_id, false)
      const asociacion = faenaYTrabajadores(usuario, datos.empresa_id, datos.servicio_id, datos.trabajadores)
      const hoy = hoyIso()
      const { tipo_id: _tipo, servicio_id: _faena, trabajadores: _trab, ...resto } = datos
      const doc: DocMock = {
        ...resto, id: Math.max(0, ...documentos.map((d) => d.id)) + 1, nombre: datos.nombre.trim(),
        tipo: tipo?.nombre ?? 'Escaneo', tipo_documento_id: tipo?.id ?? null,
        fecha_vencimiento: vencimiento(tipo, hoy, datos.fecha_vencimiento),
        fecha_carga: hoy, origen: 'ESCANEO', observaciones: [], ...asociacion,
        // HR-09: si el tipo exige aprobación, el documento queda esperando validación.
        validacion: tipo?.requiere_aprobacion ? 'POR_VALIDAR' : null,
      }
      documentos.push(doc)
      anotarEstado(doc, 'carga', usuario.nombre, true)
      return esperar(conEstadoDoc(doc))
    },

    async cargarDocumentosMasivo(usuario, datos, archivos) {
      if (!puedeCargarDocumentos(usuario.rol) || !puedeAccederEmpresa(usuario, datos.empresa_id)) throw new ApiError('Tu rol no puede cargar documentos', 403)
      if (!archivos.length) throw new ApiError('Selecciona al menos un archivo', 400)
      if (archivos.length > MAX_ARCHIVOS_LOTE) throw new ApiError(`Máximo ${MAX_ARCHIVOS_LOTE} archivos por carga`, 400)
      const carpeta = carpetas.find((c) => c.id === datos.carpeta_id && (c.empresa_id === null || c.empresa_id === datos.empresa_id))
      if (!carpeta) throw new ApiError('Elige la carpeta de destino', 400)
      const tipo = tipoDelCatalogo(datos.tipo_id, true)!
      // HR-08: la faena y los trabajadores se aplican a todo el lote.
      const asociacion = faenaYTrabajadores(usuario, datos.empresa_id, datos.servicio_id, datos.trabajadores)
      const hoy = hoyIso()
      const guardados: Documento[] = []
      const rechazados: { archivo: string; motivo: string }[] = []
      for (const a of archivos) {
        const motivo = validarArchivo(a)
        if (motivo) { rechazados.push({ archivo: a.nombre, motivo }); continue }
        const doc: DocMock = {
          id: Math.max(0, ...documentos.map((d) => d.id)) + 1, empresa_id: datos.empresa_id,
          nombre: a.nombre.replace(/\.[^.]+$/, ''), nombre_original: a.nombre, tamano_bytes: a.tamano,
          departamento: carpeta.departamento, carpeta: carpeta.nombre, trabajador: '—', tipo: tipo.nombre, tipo_documento_id: tipo.id,
          fecha_carga: hoy, fecha_vencimiento: vencimiento(tipo, hoy, datos.fecha_vencimiento),
          obligatorio: true, origen: 'CARGA', archivos: [a.contenido], observaciones: [], ...asociacion,
          validacion: tipo.requiere_aprobacion ? 'POR_VALIDAR' : null,
        }
        documentos.push(doc)
        anotarEstado(doc, 'carga', usuario.nombre, true)
        guardados.push(conEstadoDoc(doc))
      }
      if (!guardados.length) throw new ApiError(`Ningún archivo es válido: ${rechazados[0].motivo}`, 400)
      return esperar({ recibidos: archivos.length, guardados, rechazados })
    },

    async descargarArchivo(ruta, nombre) {
      const a = document.createElement('a')
      a.href = ruta
      a.download = nombre
      a.click()
      return esperar(undefined)
    },

    async agregarObservacion(usuario, documentoId, datos) {
      if (!puedeObservar(usuario.rol)) throw new ApiError('Tu rol no puede dejar observaciones', 403)
      const doc = documentos.find((d) => d.id === documentoId)
      if (!doc || !puedeAccederEmpresa(usuario, doc.empresa_id)) throw new ApiError('Documento no encontrado', 404)
      if (!datos.texto.trim()) throw new ApiError('Escribe la observación', 400)
      const obs = {
        id: Date.now(), autor: usuario.nombre, rol: usuario.rol, texto: datos.texto.trim(),
        fecha: new Date().toISOString(), actualizar_hasta: datos.actualizar_hasta || null,
      }
      doc.observaciones = [...(doc.observaciones ?? []), obs]
      return esperar(conEstadoDoc(doc))
    },

    async validarDocumento(id, estado, motivo) {
      const u = usuarioActual()
      if (!puedeValidar(u.rol)) throw new ApiError('Tu rol no puede validar documentos', 403)
      const doc = documentos.find((d) => d.id === id)
      if (!doc || !puedeAccederEmpresa(u, doc.empresa_id) || !documentoVisible(u, doc)) throw new ApiError('Documento no encontrado', 404)
      if (estado !== 'APROBADO' && estado !== 'RECHAZADO') throw new ApiError('Estado no válido', 400)
      if (estado === 'RECHAZADO' && !motivo?.trim()) throw new ApiError('Indica el motivo del rechazo', 400)
      if (registroDeDocumento.has(doc.id)) throw new ApiError('Este documento se valida desde su registro', 409)
      if (doc.validacion !== 'POR_VALIDAR') throw new ApiError('El documento no espera validación', 409)
      anotarEstado(doc)
      doc.validacion = estado
      doc.motivo_rechazo = estado === 'RECHAZADO' ? motivo!.trim() : null
      anotarEstado(doc, estado === 'APROBADO' ? 'aprobación' : 'rechazo', u.nombre)
      auditar(estado, 'documento', motivo?.trim() || doc.nombre, doc.empresa_id)
      return esperar(conEstadoDoc(doc))
    },

    async historialDocumento(id) {
      const u = usuarioActual()
      const doc = documentos.find((d) => d.id === id)
      if (!doc || !puedeAccederEmpresa(u, doc.empresa_id) || !documentoVisible(u, doc)) throw new ApiError('Documento no encontrado', 404)
      anotarEstado(doc)
      return esperar([...(historialEstados.get(id) ?? [])].reverse())
    },

    async listarFormatos() {
      return esperar(formatos)
    },

    async crearFormato(datos) {
      soloSanti()
      validarCodigo(datos.codigo)
      tipoDelCatalogo(datos.tipo_documento_id, false)
      const nuevo: Formato = {
        ...datosDeFormato(datos), id: Math.max(0, ...formatos.map((f) => f.id)) + 1, estado: 'SIN_CONFIGURAR', versiones: [],
      }
      formatos = [...formatos, nuevo]
      return esperar(nuevo)
    },

    async actualizarDatosFormato(id, datos) {
      soloSanti()
      const f = buscarFormato(id)
      validarCodigo(datos.codigo, id)
      tipoDelCatalogo(datos.tipo_documento_id, false, f.tipo_documento_id)
      return reemplazar({ ...f, ...datosDeFormato(datos) })
    },

    async guardarVersion(id, campos, autor) {
      soloSanti()
      const f = buscarFormato(id)
      const errores = validarConfiguracion(f, campos)
      if (errores.length) throw new ApiError(errores[0], 400)
      return reemplazar(agregarVersion(f, campos, autor))
    },

    async cambiarEstadoFormato(id, estado) {
      soloSanti()
      const f = buscarFormato(id)
      if (estado === 'PUBLICADO' && !versionActual(f)) throw new ApiError('Configura los campos antes de publicar', 400)
      return reemplazar({ ...f, estado })
    },

    async crearRegistro(datos) {
      const f = buscarFormato(datos.formato_id)
      if (f.estado !== 'PUBLICADO') throw new ApiError('El formato no está publicado', 400)
      const version = f.versiones.find((v) => v.version === datos.version)
      if (!version) throw new ApiError('Versión de formato inexistente', 400)
      // RF_02 CA4: el supervisor registra siempre en una de sus faenas; los demás, en una faena de la empresa o sin faena.
      const asignadas = asignadasDe(usuarioActual())
      let faena: Servicio | undefined
      if (datos.servicio_id == null) {
        if (asignadas) throw new ApiError('Elige una de tus faenas para el registro', 400)
      } else {
        faena = servicios.find((s) => s.id === datos.servicio_id && s.empresa_id === datos.empresa_id)
        if (!faena) throw new ApiError('La faena no pertenece a la empresa', 400)
        if (asignadas && !asignadas.includes(faena.id)) throw new ApiError('No tienes asignada esa faena', 403)
        if (!faena.activa) throw new ApiError('La faena está desactivada: no recibe registros nuevos', 400)
      }
      // El backend vuelve a validar: no confía en la validación del navegador.
      const errores = validarValores(version.campos, datos.valores)
      if (Object.keys(errores).length) throw new ApiError('El registro tiene campos incompletos', 400)
      const nomina = trabajadores.filter((t) => t.empresa_id === datos.empresa_id && t.activo && (!faena || t.servicio_id === faena.id)).map((t) => String(t.id))
      if (trabajadoresDelRegistro(version.campos, datos.valores).some((v) => !nomina.includes(String(v)))) {
        throw new ApiError(`El trabajador no pertenece a la nómina de la ${faena ? 'faena' : 'empresa'}`, 400)
      }
      // RF_10 CA2 (HR-19): solo deja su firma pendiente quien tiene cuenta.
      const pendientes = filasConFirmaPendiente(version.campos, datos.valores).map((p) => {
        const t = trabajadores.find((x) => String(x.id) === p.trabajador && x.empresa_id === datos.empresa_id)
        const cuenta = t && cuentaDe(t)
        if (!t || !cuenta) throw new ApiError('El registro tiene campos incompletos: un trabajador sin cuenta debe firmar aquí', 400)
        return { ...p, cuenta }
      })

      // RF_08 CA5 (HR-14): el resultado Sí/No/N.A. lo calcula el servidor; se ignora el que envía el cliente.
      const { resultado: _r, criticos_en_no: _c, ...automaticosCliente } = datos.automaticos
      void _r; void _c
      const calculado = resultadoRegistro(version.campos, datos.valores)
      const automaticos = calculado ? { ...automaticosCliente, resultado: calculado.resultado, criticos_en_no: calculado.criticos } : automaticosCliente
      const registro: Registro = { ...datos, automaticos, id: registros.length + 1, estado: 'ENVIADO' }
      registros = [...registros, registro]
      if (calculado?.resultado === 'NO_APTO' && evaluaAptitud(version.campos)) {
        const aptitud = calculado.criticos.includes(PREGUNTA_APTITUD) ? 'Un trabajador declaró NO estar en condiciones para trabajar (fatiga, alcohol o drogas). ' : ''
        const mensaje = `AST NO APTO en ${faena?.nombre ?? 'sin faena'} el ${automaticos.fecha} ${automaticos.hora}, registrado por ${usuarioActual().nombre}. `
          + `${aptitud}Ítems en No: ${calculado.criticos.join('; ')}. La tarea no se inicia hasta corregirlo.`
        for (const p of usuarios.filter((u) => u.rol === 'PREVENCIONISTA' && u.empresa_id === datos.empresa_id && u.activo !== false)) {
          notificaciones.unshift({ id: notificaciones.length + 1, usuario_id: p.id, tipo: 'NO_APTO', mensaje, registro_id: registro.id,
            documento_id: null, leida: false, creada: new Date().toISOString() })
        }
        auditar('NO_APTO', 'registro', `${f.codigo}: ${calculado.criticos.join('; ')}`, datos.empresa_id)
      }
      // El registro queda guardado en la carpeta del formato.
      const carpeta = carpetas.find((c) => c.id === f.carpeta_id)
      const idDocumento = documentos.length + 100
      const ids = new Set(trabajadoresDelRegistro(version.campos, datos.valores).map(Number))
      registroDeDocumento.set(idDocumento, registro.id)
      const tipo = tiposDocumento.find((t) => t.id === f.tipo_documento_id)
      // HR-13: el texto "trabajador" son los trabajadores del registro (no quien lo envió), y el PDF queda guardado
      // como archivo del documento (en el mock no hay PDF real: la descarga es la misma ruta que en el backend).
      const nombres = trabajadores.filter((t) => ids.has(t.id)).map((t) => t.nombre).sort((a, b) => a.localeCompare(b)).join(', ')
      const docRegistro: DocMock = {
        id: idDocumento, empresa_id: datos.empresa_id, nombre: `${f.codigo} · ${f.nombre}`,
        departamento: f.departamento, carpeta: carpeta?.nombre ?? 'Sin carpeta', trabajador: nombres.slice(0, 180),
        archivos: [`/api/documentos/${idDocumento}/descargar/`],
        nombre_original: `${f.codigo}_${datos.automaticos.fecha.replaceAll('-', '')}_folio${String(registro.id).padStart(6, '0')}.pdf`,
        fecha_carga: datos.automaticos.fecha, fecha_vencimiento: vencimiento(tipo, datos.automaticos.fecha, null), obligatorio: true,
        origen: 'FORMATO', tipo: tipo?.nombre ?? 'Registro', tipo_documento_id: tipo?.id ?? null,
        // HR-08: el documento del registro toma la faena y los trabajadores del registro.
        servicio_id: faena?.id ?? null, servicio: faena?.nombre ?? null,
        trabajadores: trabajadores.filter((t) => ids.has(t.id)).map((t) => ({ id: t.id, nombre: t.nombre })),
      }
      documentos.push(docRegistro)
      anotarEstado(docRegistro, 'envío de registro', usuarioActual().nombre, true)
      // HR-19: cada fila pendiente llega a la bandeja "Por firmar" del trabajador.
      for (const p of pendientes) {
        const s: SolicitudMock = {
          id: Math.max(0, ...solicitudesFirma.map((x) => x.id)) + 1, documento_id: idDocumento, documento: docRegistro.nombre,
          empresa_id: datos.empresa_id, estado: 'PENDIENTE', registro_id: registro.id, fila: p.fila,
          mensaje: `Tu firma en "${p.etiqueta}", fila ${p.fila + 1}, del registro folio ${String(registro.id).padStart(6, '0')}.`,
          motivo: null, documento_sha256: 'demo', creada_por_id: usuarioActual().id, creada_por: usuarioActual().nombre,
          creada: new Date().toISOString(), cerrada: null, archivo: `/api/documentos/${idDocumento}/descargar/`, constancia: null,
          constancia_sha256: null,
          firmantes: [{ id: 1, orden: 1, usuario_id: p.cuenta.id, nombre: p.cuenta.nombre, estado: 'POR_FIRMAR', motivo: null, respondida: null }],
        }
        solicitudesFirma.unshift(s)
        avisar(p.cuenta.id, 'FIRMA', `${s.creada_por} te pide firmar "${s.documento}". Está en tu bandeja Por firmar.`, idDocumento)
        auditar('SOLICITAR_FIRMA', 'solicitud_firma', s.mensaje ?? '', datos.empresa_id)
      }
      return esperar(conPendientes(registro))
    },

    async listarRegistros(usuario) {
      negarTrabajador(usuario, 'Tu rol no puede ver los registros de la empresa')
      // El supervisor ve los registros de sus faenas y los que él mismo envió.
      // Como el backend: los más recientes primero.
      return esperar(registros.filter((r) => puedeAccederEmpresa(usuario, r.empresa_id) && (enSusFaenas(usuario, r.servicio_id) || r.usuario_id === usuario.id))
        .map(conPendientes).reverse())
    },

    async obtenerRegistro(id) {
      // HR-21: mismas reglas que la lista; el trabajador ve el registro como documento PDF.
      const u = usuarioActual()
      negarTrabajador(u, 'Tu rol no puede descargar registros')
      const r = registros.find((x) => x.id === id && puedeAccederEmpresa(u, x.empresa_id) && (enSusFaenas(u, x.servicio_id) || x.usuario_id === u.id))
      if (!r) throw new ApiError('Registro no encontrado', 404)
      const f = buscarFormato(r.formato_id)
      const campos = f.versiones.find((v) => v.version === r.version)?.campos ?? []
      const ids = new Set(trabajadoresDelRegistro(campos, r.valores).map(Number))
      const delRegistro = trabajadores.filter((t) => ids.has(t.id))
      const enviado = `${r.automaticos.fecha}T${r.automaticos.hora}`
      // Hora local, como el backend (las fechas del mock con 'Z' están en UTC).
      const texto = (iso: string) => {
        const dos = (n: number) => String(n).padStart(2, '0')
        const f = iso.endsWith('Z') ? new Date(iso) : null
        if (f) return `${dos(f.getDate())}-${dos(f.getMonth() + 1)}-${f.getFullYear()} ${dos(f.getHours())}:${dos(f.getMinutes())}:${dos(f.getSeconds())}`
        const [d, h] = iso.split('T')
        return `${d.split('-').reverse().join('-')} ${`${h}:00`.slice(0, 8)}`
      }
      const firmas: FirmaRegistro[] = []
      const presencial = (campo_id: string, fila: number | null, etiqueta: string, t?: Trabajador) => {
        const firmante = t ? `${t.nombre} (RUT ${t.rut})`
          : /supervisor|prevencionista/i.test(campo_id) ? r.automaticos.usuario : 'firmante no identificado en el sistema'
        firmas.push({
          id: r.id * 100 + firmas.length + 1, campo_id, fila, etiqueta, firmante, modalidad: 'PRESENCIAL', identificacion: 'SELECCION_NOMINA',
          capturada_en: enviado, imagen_sha256: 'demo', imagen: null,
          descripcion: `Firmó: ${firmante} · ${texto(enviado)} · presencial${t ? `. Identidad verificada presencialmente por: ${r.automaticos.usuario}` : ''}`,
        })
      }
      for (const c of campos) {
        if (c.tipo === 'firma' && r.valores[c.id]) presencial(c.id, null, c.etiqueta)
        if (c.tipo !== 'tabla') continue
        const colTrab = c.columnas?.find((x) => x.tipo === 'trabajador')?.id
        const filas = (Array.isArray(r.valores[c.id]) ? r.valores[c.id] : []) as Record<string, ValorCampo>[]
        filas.forEach((fila, i) => {
          for (const col of c.columnas ?? []) {
            if (col.tipo !== 'firma' || !fila[col.id] || fila[col.id] === FIRMA_PENDIENTE) continue
            presencial(c.id, i, `${c.etiqueta} · fila ${i + 1}`, colTrab ? delRegistro.find((t) => String(t.id) === String(fila[colTrab])) : undefined)
          }
        })
      }
      // HR-19: las filas firmadas después desde la sesión del trabajador.
      const marcadas = filasConFirmaPendiente(campos, r.valores)
      const firmadas = solicitudesFirma.filter((s) => s.registro_id === id && s.estado === 'COMPLETADA')
      for (const s of firmadas) {
        const p = firmasPosteriores.get(s.id)
        const fila = marcadas.find((x) => x.fila === s.fila)
        if (!p || !fila) continue
        const firmante = p.rut ? `${p.nombre} (RUT ${p.rut})` : p.nombre
        firmas.push({
          id: r.id * 100 + firmas.length + 1, campo_id: fila.campo, fila: fila.fila, etiqueta: `${fila.etiqueta} · fila ${fila.fila + 1}`, firmante,
          modalidad: 'DISTANCIA', identificacion: 'SESION', capturada_en: p.cuando, imagen_sha256: 'demo', imagen: p.imagen,
          descripcion: `Firmó: ${firmante} · ${texto(p.cuando)} · a distancia · identificado por su sesión en SantiApp`,
        })
      }
      const detalle: RegistroDetalle = {
        ...conPendientes(r), formato: f.nombre, campos, servicio: servicios.find((s) => s.id === r.servicio_id)?.nombre ?? null,
        enviado_por: r.automaticos.usuario, creado: enviado, validado_por: r.validado_por ?? null, fecha_validacion: r.fecha_validacion ?? null,
        trabajadores: delRegistro.map((t) => ({ id: t.id, nombre: t.nombre, rut: t.rut })),
        firmas,
        // Como el backend: filas marcadas que aún no tienen su firma posterior.
        pendientes: marcadas.filter((m) => !firmadas.some((s) => s.fila === m.fila && firmasPosteriores.has(s.id)))
          .map((m) => ({ campo_id: m.campo, fila: m.fila, trabajador: delRegistro.find((t) => String(t.id) === m.trabajador)?.nombre ?? null })),
      }
      return esperar(detalle)
    },

    async validarRegistro(id, estado, motivo) {
      const r = registros.find((x) => x.id === id)
      if (!r) throw new ApiError('Registro no encontrado', 404)
      if (estado === 'RECHAZADO' && !motivo?.trim()) throw new ApiError('Indica el motivo del rechazo', 400)
      if (r.estado !== 'ENVIADO') throw new ApiError('El registro ya fue validado', 409)
      // HR-19: no se aprueba con firmas pendientes; al rechazarlo se anulan.
      if (estado === 'APROBADO' && pendientesDe(id)) throw new ApiError('El registro tiene firmas pendientes de trabajadores', 409)
      if (estado === 'RECHAZADO') {
        for (const s of solicitudesFirma.filter((x) => x.registro_id === id && ABIERTAS.includes(x.estado))) {
          Object.assign(s, { estado: 'ANULADA', motivo: `Registro rechazado: ${motivo!.trim()}`, cerrada: new Date().toISOString() })
        }
      }
      const doc = documentos.find((d) => registroDeDocumento.get(d.id) === id)
      if (doc) anotarEstado(doc)
      const actualizado: RegistroMock = { ...r, estado, motivo: estado === 'RECHAZADO' ? motivo!.trim() : null,
        validado_por: usuarioActual().nombre, fecha_validacion: new Date().toISOString() }
      registros = registros.map((x) => (x.id === id ? actualizado : x))
      // HR-09: el documento del registro sigue su validación; si se rechaza, guarda el motivo.
      if (doc) {
        doc.motivo_rechazo = estado === 'RECHAZADO' ? motivo!.trim() : null
        anotarEstado(doc, estado === 'APROBADO' ? 'aprobación del registro' : 'rechazo del registro', usuarioActual().nombre)
      }
      auditar(estado, 'registro', motivo ?? '', r.empresa_id)
      return esperar(actualizado)
    },

    // RF_07 CA1 (HR-07): catálogo global de tipos de documento
    async listarTiposDocumento(todos) {
      const u = usuarioActual()
      return esperar(tiposDocumento.filter((t) => t.activo || (todos && u.rol === 'SUPER_ADMIN')))
    },
    async crearTipoDocumento(datos) {
      const t = validarTipo({ ...datos, id: Math.max(0, ...tiposDocumento.map((x) => x.id)) + 1 })
      tiposDocumento = [...tiposDocumento, t]
      if (t.activo && t.por_trabajador) sincronizarRequeridos(trabajadores)
      auditar('CREAR', 'tipo_documento', t.nombre, null)
      return esperar(t)
    },
    async editarTipoDocumento(id, cambios) {
      const antes = tiposDocumento.find((x) => x.id === id)
      if (!antes) throw new ApiError('Tipo de documento no encontrado', 404)
      const t = validarTipo({ ...antes, ...cambios })
      tiposDocumento = tiposDocumento.map((x) => (x.id === id ? t : x))
      if (t.activo && t.por_trabajador) sincronizarRequeridos(trabajadores)
      auditar(antes.activo && !t.activo ? 'DESACTIVAR' : !antes.activo && t.activo ? 'ACTIVAR' : 'EDITAR', 'tipo_documento', t.nombre, null)
      return esperar(t)
    },

    // RF_07: requisitos por mandante y alertas
    async listarRequisitos() {
      const u = usuarioActual()
      negarTrabajador(u, 'Tu rol no puede ver los requisitos de la empresa')
      return esperar(requisitos.filter((r) => r.activo && puedeAccederEmpresa(u, r.empresa_id)).map(conEstado))
    },
    async crearRequisito(datos) {
      const u = usuarioActual()
      if (u.rol !== 'SUPER_ADMIN' && u.rol !== 'ADMIN_CLIENTE') throw new ApiError('Tu rol no puede definir requisitos', 403)
      if (!puedeAccederEmpresa(u, datos.empresa_id)) throw new ApiError('No tienes acceso a esa empresa', 403)
      if (!datos.mandante.trim() || !datos.nombre.trim()) throw new ApiError('Indica mandante y nombre del requisito', 400)
      const tipo = tipoDelCatalogo(datos.tipo_id, true)!
      if (!(datos.dias_aviso >= 1 && datos.dias_aviso <= 365)) throw new ApiError('Los días de aviso deben estar entre 1 y 365', 400)
      if (requisitos.some((x) => x.activo && x.empresa_id === datos.empresa_id && x.mandante === datos.mandante.trim() && x.tipo_id === tipo.id)) {
        throw new ApiError('Ese mandante ya exige ese tipo de documento', 400)
      }
      const r = { ...datos, mandante: datos.mandante.trim(), nombre: datos.nombre.trim(), tipo_documento: tipo.nombre,
        id: Math.max(0, ...requisitos.map((x) => x.id)) + 1, activo: true }
      requisitos.push(r)
      sincronizarRequeridos(trabajadores.filter((t) => t.empresa_id === r.empresa_id))
      auditar('CREAR', 'requisito', r.nombre, r.empresa_id)
      return esperar(conEstado(r))
    },
    async desactivarRequisito(id) {
      const r = requisitos.find((x) => x.id === id)
      if (!r) throw new ApiError('Requisito no encontrado', 404)
      r.activo = false
      auditar('DESACTIVAR', 'requisito', r.nombre, r.empresa_id)
      return esperar(undefined)
    },
    async listarNotificaciones() {
      const u = usuarioActual()
      return esperar(notificaciones.filter((n) => n.usuario_id === u.id).map(({ usuario_id: _u, ...n }) => { void _u; return n }))
    },
    async marcarNotificacionLeida(id) {
      const n = notificaciones.find((x) => x.id === id && x.usuario_id === usuarioActual().id)
      if (!n) throw new ApiError('Aviso no encontrado', 404)
      n.leida = true
      const { usuario_id: _u, ...datos } = n
      void _u
      return esperar(datos)
    },
    // RF_10 CA1, CA2 y CA5 (HR-18): solicitudes de firma a distancia
    async firmantesPosibles(documentoId) {
      const u = usuarioActual()
      const doc = documentos.find((d) => d.id === documentoId)
      if (!doc || !puedeCargarDocumentos(u.rol) || !puedeAccederEmpresa(u, doc.empresa_id) || !documentoVisible(u, doc)) {
        throw new ApiError('Documento no encontrado', 404)
      }
      return esperar(firmantesPosiblesDe(doc.empresa_id).map((x): FirmantePosible => ({ id: x.id, nombre: x.nombre, rut: x.rut ?? null })))
    },
    async solicitudesDeDocumento(documentoId) {
      const u = usuarioActual()
      const doc = documentos.find((d) => d.id === documentoId)
      if (!doc || !puedeAccederEmpresa(u, doc.empresa_id) || !documentoVisible(u, doc)) throw new ApiError('Documento no encontrado', 404)
      return esperar(solicitudesFirma.filter((s) => s.documento_id === documentoId).map((s) => conAnular(u, s)))
    },
    async solicitarFirma(documentoId, datos) {
      const u = usuarioActual()
      if (!puedeCargarDocumentos(u.rol)) throw new ApiError('Tu rol no puede solicitar firmas', 403)
      const doc = documentos.find((d) => d.id === documentoId)
      if (!doc || !puedeAccederEmpresa(u, doc.empresa_id) || !documentoVisible(u, doc)) throw new ApiError('Documento no encontrado', 404)
      if (!doc.fecha_carga) throw new ApiError('El documento no tiene un archivo para firmar', 400)
      if (registroDeDocumento.has(doc.id)) throw new ApiError('Los registros de formatos se firman al llenarlos', 409)
      const ids = datos.firmantes
      if (!ids.length) throw new ApiError('Elige al menos un firmante', 400)
      if (new Set(ids).size !== ids.length) throw new ApiError('Un firmante aparece dos veces', 400)
      const posibles = firmantesPosiblesDe(doc.empresa_id)
      if (ids.some((i) => !posibles.some((p) => p.id === i))) throw new ApiError('Los firmantes deben ser cuentas activas de la empresa del documento', 400)
      if (solicitudAbierta(doc.id)) throw new ApiError('El documento ya tiene una solicitud de firma abierta', 409)
      anotarEstado(doc)
      const s: SolicitudMock = {
        id: Math.max(0, ...solicitudesFirma.map((x) => x.id)) + 1, documento_id: doc.id, documento: doc.nombre, empresa_id: doc.empresa_id,
        estado: 'PENDIENTE', mensaje: datos.mensaje?.trim() || null, motivo: null, documento_sha256: 'demo-sin-archivo-real',
        creada_por_id: u.id, creada_por: u.nombre, creada: new Date().toISOString(), cerrada: null,
        firmantes: ids.map((i, n) => ({ id: doc.id * 100 + n + 1, orden: n + 1, usuario_id: i, nombre: posibles.find((p) => p.id === i)!.nombre,
          estado: n === 0 ? 'POR_FIRMAR' : 'ESPERANDO', motivo: null, respondida: null })),
        archivo: doc.archivos?.[0] ?? null, constancia: null, constancia_sha256: null,
      }
      solicitudesFirma.unshift(s)
      anotarEstado(doc, 'solicitud de firma', u.nombre)
      avisar(ids[0], 'FIRMA', `${u.nombre} te pide firmar "${doc.nombre}". Está en tu bandeja Por firmar.`, doc.id)
      auditar('SOLICITAR_FIRMA', 'solicitud_firma', doc.nombre, doc.empresa_id)
      return esperar(conAnular(u, s))
    },
    async solicitudesEnviadas() {
      const u = usuarioActual()
      return esperar(solicitudesFirma.filter((s) => s.creada_por_id === u.id && puedeAccederEmpresa(u, s.empresa_id)).map((s) => conAnular(u, s)))
    },
    // RF_10 CA5 y CA6 (HR-20): el mock no guarda archivos reales; lo cargado está íntegro y la huella es ficticia.
    async verificarDocumento(id) {
      const u = usuarioActual()
      const doc = documentos.find((d) => d.id === id)
      if (!doc || !puedeAccederEmpresa(u, doc.empresa_id) || !documentoVisible(u, doc)) throw new ApiError('Documento no encontrado', 404)
      const huella = (n: number) => n.toString(16).padStart(64, '0')
      const estado = doc.fecha_carga ? 'INTEGRO' : 'SIN_ARCHIVO'
      const registro = registroDe(doc)
      const propias = solicitudesFirma.filter((s) => s.documento_id === id && !s.registro_id)
      const firmadas = propias.flatMap((s) => s.firmantes).filter((f) => f.estado === 'FIRMADO').length
      const resultado: VerificacionDocumento = {
        id, estado, integro: estado === 'INTEGRO', hash_registrado: doc.fecha_carga ? huella(id) : null, hash_actual: doc.fecha_carga ? huella(id) : null,
        registro: registro ? { id: registro.id, estado: 'INTEGRO', hash_registrado: huella(registro.id + 1000), hash_actual: huella(registro.id + 1000) } : null,
        constancias: propias.filter((s) => s.constancia).map((s) => ({ solicitud_id: s.id, estado: 'INTEGRO', hash_registrado: huella(s.id + 2000), hash_actual: huella(s.id + 2000) })),
        firmas: firmadas ? { revisadas: firmadas, alteradas: [] } : null,
      }
      auditar('VERIFICAR', 'documento', `${doc.nombre}: ${estado}`, doc.empresa_id)
      return esperar(resultado)
    },
    async verificarRegistro(id) {
      const u = usuarioActual()
      negarTrabajador(u, 'Tu rol no puede descargar registros')
      const r = registros.find((x) => x.id === id && puedeAccederEmpresa(u, x.empresa_id))
      if (!r) throw new ApiError('Registro no encontrado', 404)
      const huella = (id + 1000).toString(16).padStart(64, '0')
      auditar('VERIFICAR', 'registro', 'íntegro', r.empresa_id)
      return esperar<VerificacionRegistro>({ id, integro: true, hash_registrado: huella, hash_actual: huella })
    },
    async porFirmar() {
      const u = usuarioActual()
      return esperar(solicitudesFirma.filter((s) => ABIERTAS.includes(s.estado) && puedeAccederEmpresa(u, s.empresa_id)
        && s.firmantes.some((f) => f.usuario_id === u.id && f.estado === 'POR_FIRMAR')).map((s) => conAnular(u, s)))
    },
    async firmarSolicitud(id, firma) {
      if (!firma?.startsWith('data:image/png;base64,')) throw new ApiError('La firma debe ser una imagen PNG dibujada en pantalla', 400)
      const { u, s, f } = turnoDe(id)
      const ahora = new Date().toISOString()
      Object.assign(f, { estado: 'FIRMADO', respondida: ahora })
      auditar('FIRMAR', 'firma', `${s.documento} · firmante ${f.orden} · a distancia`, s.empresa_id)
      const siguiente = s.firmantes.find((x) => x.estado === 'ESPERANDO')
      const doc = docDeSolicitud(s)
      if (s.registro_id) {
        // HR-19: firma posterior de una fila: sin constancia aparte (la muestra el PDF del registro).
        Object.assign(s, { estado: 'COMPLETADA', cerrada: ahora })
        firmasPosteriores.set(s.id, { imagen: firma, cuando: ahora, nombre: u.nombre, rut: u.rut ?? null })
        auditar('FIRMA_POSTERIOR', 'registro', `Folio ${String(s.registro_id).padStart(6, '0')} · fila ${(s.fila ?? 0) + 1}`, s.empresa_id)
        avisar(s.creada_por_id, 'FIRMA', `${u.nombre} firmó desde su sesión el registro folio ${String(s.registro_id).padStart(6, '0')}.`, s.documento_id)
      } else if (siguiente) {
        siguiente.estado = 'POR_FIRMAR'
        s.estado = 'EN_CURSO'
        avisar(siguiente.usuario_id, 'FIRMA', `${s.creada_por} te pide firmar "${s.documento}". Está en tu bandeja Por firmar.`, s.documento_id)
      } else {
        anotarEstado(doc)
        Object.assign(s, { estado: 'COMPLETADA', cerrada: ahora, constancia_sha256: 'demo' })
        const lineas = [`Constancia de firma · solicitud ${s.id}`, `Documento: ${s.documento}`, `SHA-256 del original: ${s.documento_sha256}`,
          ...s.firmantes.map((x) => `${x.orden}. ${x.nombre} · ${x.respondida} · a distancia · identificado por su sesión`)]
        s.constancia = `data:text/plain;charset=utf-8,${encodeURIComponent(lineas.join('\n'))}`
        anotarEstado(doc, 'firmas completadas', u.nombre)
        avisar(s.creada_por_id, 'FIRMA', `Se completaron las firmas de "${s.documento}". La constancia está en el documento.`, s.documento_id)
      }
      return esperar(conAnular(u, s))
    },
    async rechazarSolicitud(id, motivo) {
      if (!motivo?.trim()) throw new ApiError('Indica el motivo del rechazo', 400)
      const { u, s, f } = turnoDe(id)
      const ahora = new Date().toISOString()
      const doc = docDeSolicitud(s)
      anotarEstado(doc)
      Object.assign(f, { estado: 'RECHAZADO', motivo: motivo.trim(), respondida: ahora })
      Object.assign(s, { estado: 'RECHAZADA', motivo: motivo.trim(), cerrada: ahora })
      anotarEstado(doc, 'firma rechazada', u.nombre)
      avisar(s.creada_por_id, 'FIRMA', `${u.nombre} rechazó firmar "${s.documento}": ${motivo.trim()}`, s.documento_id)
      auditar('RECHAZAR_FIRMA', 'solicitud_firma', `${s.documento} · ${motivo.trim()}`, s.empresa_id)
      return esperar(conAnular(u, s))
    },
    async anularSolicitud(id, motivo) {
      const u = usuarioActual()
      const s = solicitudesFirma.find((x) => x.id === id && puedeAccederEmpresa(u, x.empresa_id))
      if (!s) throw new ApiError('Solicitud no encontrada', 404)
      if (!ABIERTAS.includes(s.estado)) throw new ApiError('La solicitud ya está cerrada', 409)
      if (s.registro_id) throw new ApiError('La firma de un registro se anula al rechazar el registro', 409)
      if (!conAnular(u, s).puede_anular) throw new ApiError('Solo quien creó la solicitud puede anularla', 403)
      const doc = docDeSolicitud(s)
      anotarEstado(doc)
      Object.assign(s, { estado: 'ANULADA', motivo: motivo?.trim() || null, cerrada: new Date().toISOString() })
      anotarEstado(doc, 'solicitud de firma anulada', u.nombre)
      auditar('ANULAR_FIRMA', 'solicitud_firma', s.documento, s.empresa_id)
      return esperar(conAnular(u, s))
    },
    async listarAlertas() {
      const u = usuarioActual()
      negarTrabajador(u, 'Tu rol no puede ver las alertas de la empresa')
      const alertas: Alerta[] = []
      for (const d of documentos) {
        // HR-09: el estado manda ("por vencer" a 15 días); lo que espera validación no genera alerta de vencimiento.
        const estado = estadoDoc(d)
        if (!puedeAccederEmpresa(u, d.empresa_id) || !documentoVisible(u, d) || (estado !== 'VENCIDO' && estado !== 'POR_VENCER')) continue
        alertas.push({ tipo: estado, empresa_id: d.empresa_id, documento_id: d.id, titulo: d.nombre,
          fecha: d.fecha_vencimiento, detalle: estado === 'VENCIDO' ? 'Documento vencido' : 'Documento por vencer' })
      }
      // El supervisor ve los requisitos de los mandantes de sus faenas.
      const asignadas = asignadasDe(u)
      const mandantes = asignadas && servicios.filter((s) => asignadas.includes(s.id)).map((s) => s.mandante)
      for (const r of requisitos.filter((x) => x.activo && puedeAccederEmpresa(u, x.empresa_id) && (!mandantes || mandantes.includes(x.mandante))).map(conEstado)) {
        if (r.estado === 'FALTA') alertas.push({ tipo: 'FALTA', empresa_id: r.empresa_id, documento_id: null, titulo: r.nombre, fecha: null, detalle: `Exigido por ${r.mandante}; sin documento` })
      }
      const orden = { VENCIDO: 0, FALTA: 1, OBSERVACION: 2, POR_VENCER: 3 }
      return esperar(alertas.sort((a, b) => orden[a.tipo] - orden[b.tipo] || (a.fecha ?? '').localeCompare(b.fecha ?? '')))
    },
    // RF_11 (HR-23): como `operacion/cumplimiento.py`.
    async obtenerCumplimiento(nivel = 'empresa', filtro = {}) {
      const u = usuarioActual()
      negarTrabajador(u, 'Tu rol no puede ver el cumplimiento de la empresa')
      if (!['empresa', 'faena', 'departamento', 'carpeta'].includes(nivel)) throw new ApiError('Nivel no válido: empresa, faena, departamento o carpeta', 400)
      let visibles = empresas.filter((e) => puedeAccederEmpresa(u, e.id))
      if (filtro.empresa) {
        visibles = visibles.filter((e) => e.id === filtro.empresa)
        if (!visibles.length) throw new ApiError('Empresa no encontrada', 404)
      }
      const faena = filtro.servicio ? servicios.find((s) => s.id === filtro.servicio && visibles.some((e) => e.id === s.empresa_id)) : undefined
      if (filtro.servicio && !faena) throw new ApiError('Faena no encontrada', 404)
      if (faena) visibles = visibles.filter((e) => e.id === faena.empresa_id)
      const ids = visibles.map((e) => e.id)
      type Unidad = { empresa_id: number; faenas: number[]; departamento: Departamento | null; doc: DocMock | undefined; estado: EstadoDocumento | 'FALTA' }
      const unidades: Unidad[] = []
      // Requeridos de trabajadores activos (HR-11) y requisitos de la empresa cuyo tipo no es por trabajador.
      for (const r of requeridosJson(requeridos)) {
        const t = trabajadores.find((x) => x.id === r.trabajador_id)
        if (!t?.activo || !ids.includes(t.empresa_id) || (faena && r.servicio_id !== faena.id)) continue
        const doc = documentos.find((d) => d.id === r.documento_id)
        unidades.push({ empresa_id: t.empresa_id, faenas: [r.servicio_id], departamento: r.departamento, doc, estado: doc ? r.estado : 'FALTA' })
      }
      for (const r of requisitos.filter((x) => x.activo && ids.includes(x.empresa_id))) {
        const tipo = tiposDocumento.find((x) => x.id === r.tipo_id)
        if (tipo?.por_trabajador) continue
        const mandante = normalizar(r.mandante)
        if (faena && (!mandante || normalizar(faena.mandante) !== mandante)) continue
        const j = conEstado(r)
        const docs = documentos.filter((d) => d.empresa_id === r.empresa_id && r.tipo_id !== null && d.tipo_documento_id === r.tipo_id)
        const doc = docs.find((d) => d.id === j.documento_id) ?? docs.find((d) => estadoDoc(d) === 'PENDIENTE') ?? docs[0]
        const faenas = faena ? [faena.id] : mandante ? servicios.filter((s) => s.empresa_id === r.empresa_id && normalizar(s.mandante) === mandante).map((s) => s.id) : []
        unidades.push({ empresa_id: r.empresa_id, faenas, departamento: tipo?.departamento ?? null, doc, estado: j.estado })
      }
      const grupos = new Map<string, GrupoCumplimiento>()
      const grupo = (clave: string, nombre: string, empresa_id: number, extra: Partial<GrupoCumplimiento> = {}) => {
        if (!grupos.has(clave)) {
          grupos.set(clave, { clave, nombre, empresa_id, ...extra, requeridos: 0, cumplidos: 0, vigentes: 0, por_vencer: 0, vencidos: 0,
            pendientes: 0, faltan: 0, rechazados: 0, porcentaje: null, semaforo: null, sin_requisitos: true })
        }
        return grupos.get(clave)!
      }
      const sumar = (g: GrupoCumplimiento, estado: Unidad['estado']) => {
        g.requeridos++
        if (estado === 'VIGENTE') g.vigentes++
        else if (estado === 'POR_VENCER') g.por_vencer++
        else if (estado === 'VENCIDO') g.vencidos++
        else if (estado === 'RECHAZADO') g.rechazados++
        else { g.pendientes++; if (estado === 'FALTA') g.faltan++ }
      }
      const nombreDepto = (d: Departamento | null) => (d ? NOMBRE_DEPTO[d] : 'Sin departamento')
      if (nivel === 'empresa') visibles.forEach((e) => grupo(`empresa-${e.id}`, e.nombre, e.id, { activa: e.activo }))
      if (nivel === 'faena') {
        for (const s of faena ? [faena] : servicios.filter((x) => ids.includes(x.empresa_id))) {
          grupo(`faena-${s.id}`, s.nombre, s.empresa_id, { servicio_id: s.id, mandante: s.mandante || null, activa: s.activa })
        }
      }
      if (nivel === 'departamento') {
        for (const e of visibles) for (const d of Object.keys(NOMBRE_DEPTO) as Departamento[]) grupo(`departamento-${e.id}-${d}`, NOMBRE_DEPTO[d], e.id, { departamento: d })
      }
      for (const x of unidades) {
        const e = x.empresa_id
        if (nivel === 'empresa') sumar(grupos.get(`empresa-${e}`)!, x.estado)
        else if (nivel === 'faena') x.faenas.forEach((s) => grupos.has(`faena-${s}`) && sumar(grupos.get(`faena-${s}`)!, x.estado))
        else if (nivel === 'departamento') sumar(grupo(`departamento-${e}-${x.departamento ?? ''}`, nombreDepto(x.departamento), e, { departamento: x.departamento }), x.estado)
        else if (!x.doc) sumar(grupo(`carpeta-${e}-sin-${x.departamento ?? ''}`, `${nombreDepto(x.departamento)} · Sin documento cargado`, e, { carpeta_id: null, departamento: x.departamento }), x.estado)
        else {
          const d = x.doc
          const c = carpetas.find((k) => k.departamento === d.departamento && k.nombre === d.carpeta && (k.empresa_id === null || k.empresa_id === d.empresa_id))
          const clave = `carpeta-${e}-${c?.id ?? `${d.departamento}-${d.carpeta}`}`
          sumar(grupo(clave, `${NOMBRE_DEPTO[d.departamento]} · ${d.carpeta}`, e, { carpeta_id: c?.id ?? null, departamento: d.departamento }), x.estado)
        }
      }
      const lista = [...grupos.values()].map((g) => {
        g.cumplidos = g.vigentes + g.por_vencer
        g.sin_requisitos = g.requeridos === 0
        g.porcentaje = g.requeridos ? Math.round((g.cumplidos / g.requeridos) * 100) : null
        g.semaforo = g.porcentaje === null ? null : semaforo(g.porcentaje)
        return g
      })
      const nombreEmpresa = (id: number) => empresas.find((e) => e.id === id)?.nombre ?? ''
      return esperar({ nivel, grupos: lista.sort((a, b) => nombreEmpresa(a.empresa_id).localeCompare(nombreEmpresa(b.empresa_id), 'es') || a.empresa_id - b.empresa_id || a.nombre.localeCompare(b.nombre, 'es')) })
    },
    // RF_12
    async listarBitacora() {
      const u = usuarioActual()
      if (!['SUPER_ADMIN', 'ADMIN_CLIENTE', 'REVISOR'].includes(u.rol)) throw new ApiError('Tu rol no puede consultar la bitácora', 403)
      return esperar(bitacora.filter((b) => u.rol === 'SUPER_ADMIN' || b.empresa_id === u.empresa_id).slice().reverse())
    },
    // RF_13
    async listarTareasProgramadas() {
      const u = usuarioActual()
      negarTrabajador(u, 'Tu rol no puede ver el calendario de faena')
      return esperar(tareasVisibles(u).map((t) => conPermiso(u, t)))
    },
    async programarTarea(datos) {
      const u = usuarioActual()
      if (!ROLES_PROGRAMAN.includes(u.rol)) throw new ApiError('Tu rol no puede programar tareas', 403)
      const servicio = servicios.find((x) => x.id === datos.servicio_id)
      if (!servicio || !puedeAccederEmpresa(u, servicio.empresa_id)) throw new ApiError('Elige un servicio de tu empresa', 400)
      if (!enSusFaenas(u, servicio.id)) throw new ApiError('Solo puedes programar tareas en tus faenas', 403)
      const f = formatos.find((x) => x.id === datos.formato_id && x.estado === 'PUBLICADO')
      if (!f) throw new ApiError('Elige un formato publicado', 400)
      if (!datos.fecha_inicio) throw new ApiError('Indica la fecha de inicio', 400)
      if (datos.fecha_fin && datos.fecha_fin < datos.fecha_inicio) throw new ApiError('La fecha de término es anterior al inicio', 400)
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(datos.hora)) throw new ApiError('Hora no válida (HH:MM)', 400)
      // RF_13 CA2 (HR-27): nombre, cargos, procedimiento y documentos requeridos.
      const nombre = (datos.nombre ?? '').trim().replace(/\s+/g, ' ')
      if (nombre.length > 180) throw new ApiError('El nombre de la tarea admite hasta 180 caracteres', 400)
      const cargos: string[] = []
      for (const c of (datos.cargos ?? []).map((x) => x.trim().replace(/\s+/g, ' '))) {
        if (c.length > 120) throw new ApiError('Cada cargo admite hasta 120 caracteres', 400)
        if (c && !cargos.some((x) => x.toLowerCase() === c.toLowerCase())) cargos.push(c)
      }
      if (cargos.length > 20) throw new ApiError('Máximo 20 cargos por tarea', 400)
      const procedimiento = datos.procedimiento_id
        ? documentos.find((d) => d.id === datos.procedimiento_id && d.empresa_id === servicio.empresa_id && documentoVisible(u, d))
        : undefined
      if (datos.procedimiento_id && !procedimiento) throw new ApiError('El procedimiento debe ser un documento de la empresa de la faena', 400)
      const requeridos = [...new Set(datos.documentos_requeridos ?? [])].map((id) => tipoDelCatalogo(id, true)!)
      const t: TareaMock = {
        id: Math.max(0, ...tareas.map((x) => x.id)) + 1, servicio_id: servicio.id, servicio: servicio.nombre, formato_id: f.id,
        codigo: f.codigo, formato: f.nombre, frecuencia: datos.frecuencia, fecha_inicio: datos.fecha_inicio,
        fecha_fin: datos.fecha_fin ?? null, hora: datos.hora, responsable: datos.responsable, nombre, cargos,
        procedimiento_id: procedimiento?.id ?? null, procedimiento: procedimiento?.nombre ?? null,
        documentos_requeridos: requeridos.map((x) => ({ id: x.id, nombre: x.nombre })), creada_por_id: u.id, creada_por: u.nombre,
      }
      tareas.push(t)
      auditar('PROGRAMAR', 'tarea', `${nombre || f.codigo} (${f.codigo}) en ${servicio.nombre}`, servicio.empresa_id)
      return esperar(conPermiso(u, t))
    },
    async eliminarTareaProgramada(id) {
      const u = usuarioActual()
      if (!ROLES_PROGRAMAN.includes(u.rol)) throw new ApiError('Tu rol no puede programar tareas', 403)
      const t = tareasVisibles(u).find((x) => x.id === id)
      if (!t) throw new ApiError('Tarea no encontrada', 404)
      if (!conPermiso(u, t).puede_eliminar) throw new ApiError('Solo puedes eliminar las tareas que creaste', 403)
      tareas.splice(tareas.indexOf(t), 1)
      auditar('ELIMINAR', 'tarea', t.codigo, empresaDeServicio(t.servicio_id))
      return esperar(undefined)
    },
    async calendario(desde, hasta) {
      const u = usuarioActual()
      negarTrabajador(u, 'Tu rol no puede ver el calendario de faena')
      const hoy = hoyIso()
      const eventos: EventoCalendario[] = []
      for (let dia = desde; dia <= hasta; dia = sumarDias(dia, 1)) {
        for (const t of tareasVisibles(u)) {
          if (!ocurreEl(t, dia)) continue
          const hecho = registros.some((r) => r.formato_id === t.formato_id && r.servicio_id === t.servicio_id && r.automaticos.fecha === dia)
          eventos.push({ ...conPermiso(u, t), tarea_id: t.id, fecha: dia, estado: hecho ? 'CUMPLIDA' : dia < hoy ? 'ATRASADA' : 'PENDIENTE' })
        }
      }
      return esperar(eventos)
    },

    // RF_09 (HR-37)
    async listarCapacitaciones() {
      const u = usuarioActual()
      return esperar(capacitacionesVisibles(u).map((c) => capacitacionPara(u, c)).sort((a, b) => b.id - a.id))
    },
    async crearCapacitacion(datos) {
      const u = usuarioActual()
      if (!puedeEditarCapacitaciones(u.rol)) throw new ApiError('Tu rol no puede crear capacitaciones', 403)
      if (!puedeAccederEmpresa(u, datos.empresa_id)) throw new ApiError('No tienes acceso a esa empresa', 403)
      const c = validarCapacitacion(u, { ...datos, id: Math.max(0, ...capacitaciones.map((x) => x.id)) + 1, activa: true, creada_por: u.nombre })
      capacitaciones = [...capacitaciones, c]
      auditar('CREAR', 'capacitacion', `${c.titulo} (${c.preguntas.length} preguntas, mínimo ${c.puntaje_minimo} %)`, c.empresa_id)
      return esperar(capacitacionPara(u, c))
    },
    async editarCapacitacion(id, cambios) {
      const u = usuarioActual()
      const antes = capacitacionesVisibles(u).find((x) => x.id === id)
      if (!antes) throw new ApiError('Capacitación no encontrada', 404)
      if (!puedeEditarCapacitaciones(u.rol)) throw new ApiError('Tu rol no puede modificar capacitaciones', 403)
      const c = validarCapacitacion(u, { ...antes, ...cambios, id, empresa_id: antes.empresa_id })
      capacitaciones = capacitaciones.map((x) => (x.id === id ? c : x))
      auditar(antes.activa === c.activa ? 'EDITAR' : c.activa ? 'ACTIVAR' : 'DESACTIVAR', 'capacitacion', c.titulo, c.empresa_id)
      return esperar(capacitacionPara(u, c))
    },

    // RF_09 CA2 y CA3 (HR-38)
    async listarRealizaciones() {
      const u = usuarioActual()
      capacitacionesVisibles(u)  // 403 para trabajador y revisor
      return esperar(realizaciones.filter((r) => puedeAccederEmpresa(u, r.empresa_id) && enSusFaenas(u, r.servicio_id))
        .sort((a, b) => `${b.fecha}${b.hora}`.localeCompare(`${a.fecha}${a.hora}`) || b.id - a.id).map(realizacionPara))
    },
    async registrarRealizacion(datos) {
      const u = usuarioActual()
      const falla = (m: string) => new ApiError(m, 400)
      if (!puedeRegistrarCapacitaciones(u.rol)) throw new ApiError('Tu rol no puede registrar capacitaciones en terreno', 403)
      const c = capacitacionesVisibles(u).find((x) => x.id === datos.capacitacion_id && x.activa)
      if (!c) throw falla('Elige una capacitación activa de tu empresa')
      const faena = servicios.find((s) => s.id === datos.servicio_id && s.empresa_id === c.empresa_id && s.activa)
      if (!faena) throw falla('Elige la faena donde se realizó')
      if (!enSusFaenas(u, faena.id)) throw new ApiError('No tienes asignada esa faena', 403)
      if (!datos.fecha) throw falla('Indica la fecha')
      if (datos.fecha > hoyIso()) throw falla('La fecha no puede ser futura')
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(datos.hora)) throw falla('Hora no válida (HH:MM)')
      const lugar = textoLimpio(datos.lugar)
      if (!lugar) throw falla('Indica el lugar')
      const ids = [...new Set(datos.trabajadores)]
      if (!ids.length) throw falla('Elige al menos un asistente')
      const elegidos = trabajadores.filter((t) => ids.includes(t.id) && t.servicio_id === faena.id && t.activo)
      if (elegidos.length !== ids.length) throw falla('Los asistentes deben ser trabajadores activos de la nómina de la faena')
      exigirFirma(datos.firma)
      const siguiente = realizaciones.reduce((n, r) => n + r.asistentes.length, 0) + 1
      const r: RealizacionMock = {
        id: realizaciones.length + 1, empresa_id: c.empresa_id, capacitacion_id: c.id, titulo: c.titulo, tipo: c.tipo, contenido: c.contenido,
        material_id: c.material_id, preguntas: c.preguntas, puntaje_minimo: c.puntaje_minimo, servicio_id: faena.id, servicio: faena.nombre,
        fecha: datos.fecha, hora: datos.hora, lugar, registrada_por: u.nombre, registrada_por_id: u.id,
        asistentes: elegidos.map((t, i) => ({ id: siguiente + i, trabajador_id: t.id, trabajador: t.nombre, resultado: 'PENDIENTE', puntaje: null, respondida: null, documento_archivo: null })),
      }
      realizaciones.push(r)
      for (const t of elegidos) {
        const cuenta = cuentaDe(t)
        if (cuenta) avisar(cuenta.id, 'CAPACITACION', `Tienes una prueba por responder: "${r.titulo}". Está en Capacitaciones.`)
      }
      const sinCuenta = elegidos.filter((t) => !cuentaDe(t)).map((t) => t.nombre).sort()
      if (sinCuenta.length) {
        for (const a of usuarios.filter((x) => x.rol === 'ADMIN_CLIENTE' && x.empresa_id === c.empresa_id && x.activo !== false)) {
          avisar(a.id, 'CAPACITACION', `Sin cuenta para responder la prueba de "${r.titulo}" (${faena.nombre}): ${sinCuenta.join(', ')}. Crea su cuenta en Usuarios con el mismo RUT de la nómina.`)
        }
      }
      auditar('REGISTRAR', 'realizacion_capacitacion', `${r.titulo} en ${faena.nombre}: ${elegidos.length} asistentes, ${sinCuenta.length} sin cuenta`, c.empresa_id)
      return esperar(realizacionPara(r))
    },
    async reinduccionesPendientes() {
      const u = usuarioActual()
      capacitacionesVisibles(u)
      return esperar(asistencias().filter(({ a }) => reprobadaVigente(a)).flatMap(({ a, r }): ReinduccionPendiente[] => {
        const t = trabajadores.find((x) => x.id === a.trabajador_id)
        if (!t?.activo || !puedeAccederEmpresa(u, t.empresa_id) || !enSusFaenas(u, t.servicio_id)) return []
        const c = capacitaciones.find((x) => x.id === r.capacitacion_id)!
        return [{
          trabajador_id: t.id, trabajador: t.nombre, servicio_id: t.servicio_id, servicio: servicios.find((s) => s.id === t.servicio_id)?.nombre ?? null,
          capacitacion_id: c.id, titulo: c.titulo, capacitacion_activa: c.activa, puntaje: a.puntaje!, puntaje_minimo: r.puntaje_minimo, respondida: a.respondida!,
          prueba_por_responder: asistencias().some((x) => x.a.trabajador_id === t.id && x.r.capacitacion_id === c.id && x.a.resultado === 'PENDIENTE'),
        }]
      }).sort((x, y) => x.trabajador.localeCompare(y.trabajador, 'es') || x.titulo.localeCompare(y.titulo, 'es')))
    },
    async misCapacitaciones() {
      return esperar(propias(usuarioActual()).sort((x, y) => `${y.r.fecha}${y.r.hora}`.localeCompare(`${x.r.fecha}${x.r.hora}`) || y.a.id - x.a.id).map(miaPara))
    },
    async responderPrueba(id, respuestas, firma) {
      const u = usuarioActual()
      const mia = propias(u).find(({ a }) => a.id === id)
      if (!mia) throw new ApiError('Prueba no encontrada', 404)
      const { a, r } = mia
      if (a.resultado !== 'PENDIENTE') throw new ApiError('Ya respondiste esta prueba', 409)
      if (respuestas.length !== r.preguntas.length) throw new ApiError('Responde todas las preguntas', 400)
      r.preguntas.forEach((p, i) => {
        if (!Number.isInteger(respuestas[i]) || respuestas[i] < 0 || respuestas[i] >= p.opciones.length) throw new ApiError(`Responde la pregunta ${i + 1}`, 400)
      })
      exigirFirma(firma)
      a.puntaje = Math.floor((r.preguntas.filter((p, i) => p.correcta === respuestas[i]).length * 100) / r.preguntas.length)
      a.resultado = a.puntaje >= r.puntaje_minimo ? 'APROBADO' : 'REPROBADO'
      a.respondida = new Date().toISOString()
      a.orden = ++respondidas
      // HR-39: su PDF firmado queda en la carpeta Capacitación (en el mock no hay PDF real: es la ruta del backend).
      const idDocumento = documentos.length + 100
      a.documento_archivo = `/api/documentos/${idDocumento}/descargar/`
      const doc: DocMock = {
        id: idDocumento, empresa_id: r.empresa_id, nombre: `${r.tipo === 'REINDUCCION' ? 'Reinducción' : 'Capacitación'} · ${r.titulo}`,
        departamento: 'PRP', carpeta: 'Capacitación', trabajador: a.trabajador, archivos: [a.documento_archivo],
        nombre_original: `capacitacion_${r.fecha.replaceAll('-', '')}_${String(a.id).padStart(6, '0')}.pdf`, fecha_carga: hoyIso(),
        fecha_vencimiento: null, obligatorio: false, origen: 'FORMATO', tipo: 'Capacitación', tipo_documento_id: null,
        servicio_id: r.servicio_id, servicio: r.servicio, trabajadores: [{ id: a.trabajador_id, nombre: a.trabajador }],
      }
      documentos.push(doc)
      anotarEstado(doc, 'capacitación respondida', u.nombre, true)
      if (a.resultado === 'REPROBADO') {
        const destinos = usuarios.filter((x) => x.rol === 'PREVENCIONISTA' && x.empresa_id === r.empresa_id && x.activo !== false).map((x) => x.id)
        for (const d of new Set([r.registrada_por_id, ...destinos])) {
          avisar(d, 'CAPACITACION', `${a.trabajador} obtuvo ${a.puntaje} % en "${r.titulo}" (mínimo ${r.puntaje_minimo} %). Queda pendiente una nueva reinducción.`)
        }
      }
      auditar('RESPONDER_PRUEBA', 'realizacion_capacitacion', `${a.trabajador}: ${a.puntaje} % en ${r.titulo}, ${a.resultado}`, r.empresa_id)
      return esperar(miaPara(mia))
    },

    // RF_15 (HR-40)
    async listarNegativas() {
      const u = usuarioActual()
      if (u.rol === 'REVISOR') throw new ApiError('Tu rol no puede ver las negativas', 403)
      return esperar(negativas.filter((n) => negativaVisible(u, n)).map((n) => negativaPara(u, n))
        .sort((a, b) => `${b.fecha}${b.hora}`.localeCompare(`${a.fecha}${a.hora}`) || b.id - a.id))
    },
    async opcionesNegativa(): Promise<OpcionesNegativa> {
      const u = usuarioActual()
      if (!puedeRegistrarNegativas(u.rol)) throw new ApiError('Solo el trabajador o el supervisor registran una negativa', 403)
      const propia = u.rol === 'TRABAJADOR' ? fichaParaNegativa(u) : null
      const faenas = propia ? [propia.faena] : servicios.filter((s) => s.activa && s.empresa_id === u.empresa_id && enSusFaenas(u, s.id))
      const ids = faenas.map((s) => s.id)
      return esperar({
        faenas: faenas.map((s) => ({ id: s.id, nombre: s.nombre })),
        trabajadores: (propia ? [propia.ficha] : trabajadores.filter((t) => t.activo && t.servicio_id !== null && ids.includes(t.servicio_id)))
          .map((t) => ({ id: t.id, nombre: t.nombre, servicio_id: t.servicio_id! })),
        tareas: tareasDeFaenas(ids),
      })
    },
    async registrarNegativa(datos) {
      const u = usuarioActual()
      const falla = (m: string) => new ApiError(m, 400)
      if (!puedeRegistrarNegativas(u.rol)) throw new ApiError('Solo el trabajador o el supervisor registran una negativa', 403)
      const propia = u.rol === 'TRABAJADOR' ? fichaParaNegativa(u) : null
      const faena = propia?.faena ?? servicios.find((s) => s.id === datos.servicio_id && s.empresa_id === u.empresa_id)
      if (!faena) throw falla('La faena no pertenece a la empresa')
      if (!propia && !enSusFaenas(u, faena.id)) throw new ApiError('No tienes asignada esa faena', 403)
      const t = propia?.ficha ?? trabajadores.find((x) => x.id === datos.trabajador_id && x.servicio_id === faena.id && x.activo)
      if (!t) throw falla('Elige un trabajador activo de la nómina de la faena')
      const programada = tareasDeFaenas([faena.id]).find((x) => x.id === datos.tarea_id)
      if (datos.tarea_id !== null && !programada) throw falla('La tarea no está en el calendario de la faena')
      const tarea = programada?.nombre ?? textoLimpio(datos.tarea)
      if (!tarea) throw falla('Indica la tarea')
      const riesgo = datos.riesgo.trim()
      if (!riesgo) throw falla('Describe el riesgo identificado')
      if (!datos.fecha) throw falla('Indica la fecha')
      if (datos.fecha > hoyIso()) throw falla('La fecha no puede ser futura')
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(datos.hora)) throw falla('Hora no válida (HH:MM)')
      if (datos.evidencias.length > 10) throw falla('Máximo 10 archivos de respaldo')
      const n: NegativaTarea = {
        id: negativas.length + 1, empresa_id: faena.empresa_id, servicio_id: faena.id, servicio: faena.nombre, tarea_id: programada?.id ?? null, tarea,
        trabajador_id: t.id, trabajador: t.nombre, riesgo, fecha: datos.fecha, hora: datos.hora, estado: 'ABIERTA', registrada_por: u.nombre,
        creada: new Date().toISOString(), evidencias: [], evaluacion: '', resolucion: null, medidas: '', resuelta_por: null, resuelta_en: null,
        firma_trabajador_pendiente: false, documento_archivo: null, es_propia: false,
      }
      for (const e of datos.evidencias) {
        const id = documentos.length + 100
        const doc: DocMock = {
          id, empresa_id: n.empresa_id, nombre: `Respaldo de negativa · ${e.nombre.replace(/\.[^.]*$/, '')}`, departamento: 'PRP', carpeta: 'Incidentes y hallazgos',
          trabajador: t.nombre, archivos: [e.contenido], nombre_original: e.nombre, fecha_carga: hoyIso(), fecha_vencimiento: null, obligatorio: false,
          origen: 'CARGA', tipo: 'Respaldo de negativa', tipo_documento_id: null, servicio_id: faena.id, servicio: faena.nombre, trabajadores: [{ id: t.id, nombre: t.nombre }],
        }
        documentos.push(doc)
        anotarEstado(doc, 'carga', u.nombre, true)
        n.evidencias.push({ id, nombre: e.nombre, archivo: e.contenido })
      }
      negativas.push(n)
      const destinos = usuarios.filter((x) => x.rol === 'PREVENCIONISTA' && x.empresa_id === n.empresa_id && x.activo !== false)
      for (const p of destinos) {
        avisar(p.id, 'NEGATIVA', `${n.trabajador} se negó a realizar "${tarea}" en ${n.servicio} el ${n.fecha.split('-').reverse().join('-')} a las ${n.hora}. Riesgo identificado: ${riesgo}`)
      }
      auditar('REGISTRAR', 'negativa_tarea', `${n.trabajador} · ${tarea} · ${n.servicio}. Respaldos: ${n.evidencias.length}. Avisados: ${destinos.length} prevencionista(s).`, n.empresa_id)
      return esperar({ ...negativaPara(u, n), avisados: destinos.length })
    },
    async resolverNegativa(id, datos) {
      const u = usuarioActual()
      if (!puedeResolverNegativas(u.rol)) throw new ApiError('Solo el prevencionista resuelve una negativa', 403)
      const n = negativaDe(u, id)
      if (n.trabajador_id === nominaDe(u)?.id) throw new ApiError('No puedes resolver tu propia negativa', 403)
      if (n.estado !== 'ABIERTA') throw new ApiError('Esta negativa ya está resuelta', 409)
      const evaluacion = datos.evaluacion.trim()
      const medidas = datos.medidas.trim()
      if (!evaluacion) throw new ApiError('Escribe la evaluación', 400)
      if (!(datos.resolucion in TEXTO_RESOLUCION)) throw new ApiError('Elige la resolución: detenida, modificada o reanudada con medidas adicionales', 400)
      if (datos.resolucion === 'REANUDADA' && !medidas) throw new ApiError('Indica las medidas adicionales para reanudar la tarea', 400)
      exigirFirma(datos.firma)
      if (datos.firma_trabajador) exigirFirma(datos.firma_trabajador)
      Object.assign(n, { evaluacion, medidas, resolucion: datos.resolucion, estado: 'RESUELTA', resuelta_por: u.nombre, resuelta_en: new Date().toISOString(), firma_trabajador_pendiente: true })
      if (datos.firma_trabajador) completarNegativa(u, n)
      const mensaje = `${u.nombre} resolvió la negativa de ${n.trabajador} a realizar "${n.tarea}" en ${n.servicio}: ${TEXTO_RESOLUCION[datos.resolucion].toLowerCase()}.${medidas ? ` Medidas: ${medidas}` : ''}`
      const ficha = trabajadores.find((t) => t.id === n.trabajador_id)
      const cuenta = ficha && cuentaDe(ficha)
      const supervisores = usuarios.filter((x) => x.rol === 'SUPERVISOR' && x.activo !== false && x.empresa_id === n.empresa_id && enSusFaenas(x, n.servicio_id))
      for (const s of supervisores) if (s.id !== cuenta?.id) avisar(s.id, 'NEGATIVA', mensaje)
      if (cuenta) avisar(cuenta.id, 'NEGATIVA', mensaje + (n.firma_trabajador_pendiente ? ' Falta tu firma: está en Negativas.' : ''))
      auditar('RESOLVER', 'negativa_tarea', `${n.trabajador} · ${n.tarea}: ${TEXTO_RESOLUCION[datos.resolucion]}`, n.empresa_id)
      return esperar(negativaPara(u, n))
    },
    async firmarNegativa(id, firma) {
      const u = usuarioActual()
      const n = negativaDe(u, id)
      const propia = n.trabajador_id === nominaDe(u)?.id
      if (!propia && !puedeResolverNegativas(u.rol)) throw new ApiError('Firma el trabajador desde su cuenta, o en persona ante el prevencionista', 403)
      if (!n.firma_trabajador_pendiente) throw new ApiError(n.estado === 'ABIERTA' ? 'Esta negativa aún no está resuelta' : 'Esta negativa ya está firmada', 409)
      exigirFirma(firma)
      completarNegativa(u, n)
      if (propia) {
        const prev = usuarios.find((x) => x.empresa_id === n.empresa_id && x.nombre === n.resuelta_por)
        if (prev) avisar(prev.id, 'NEGATIVA', `${n.trabajador} firmó la resolución de su negativa a realizar "${n.tarea}". El PDF está en Incidentes y hallazgos.`)
      }
      auditar('FIRMAR', 'firma', `Negativa N.º ${String(n.id).padStart(6, '0')} · Trabajador · ${n.trabajador}`, n.empresa_id)
      return esperar(negativaPara(u, n))
    },
  }
  return Object.assign(api, { buzon })
}
