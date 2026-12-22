import type {
  ArchivoCarga, CambioEstadoDocumento, CargaMasivaInput, DocumentoRequerido, CarpetaInput, ResumenCarga, UsuarioInput,
  Campo, Carpeta, Documento, DocumentoInput, Empresa, EmpresaInput, EstadoFormato, EstadoRegistro, Formato, Registro,
  ObservacionInput, OpcionEmpresa, RegistroDetalle, RegistroInput, Servicio, ServicioCambios, ServicioInput, Sesion, SupervisorFaena, Trabajador, TrabajadorCambios,
  TrabajadorInput, Usuario, ValidacionDocumento,
  Alerta, Capacitacion, CapacitacionCambios, CapacitacionInput, Cumplimiento, EntradaBitacora, EventoCalendario, NivelCumplimiento, FirmantePosible, Notificacion, Requisito, SolicitudFirma, VerificacionDocumento, VerificacionRegistro, RequisitoInput, TareaProgramada, TareaProgramadaInput, TipoDocumento, TipoDocumentoInput, MiCapacitacion, RealizacionCapacitacion, RealizacionInput, ReinduccionPendiente, NegativaInput, NegativaRegistrada, NegativaTarea, OpcionesNegativa, ResolucionNegativaInput,
} from '../types'

/** Datos editables de un formato (la configuración de campos va aparte, como versión). */
export type FormatoDatos = Pick<
  Formato,
  'codigo' | 'codigo_ref' | 'nombre' | 'departamento' | 'carpeta_id' | 'ola' | 'captura' | 'frecuencia' | 'hora_limite' | 'llena' | 'firma' | 'valida' | 'evidencia' | 'tipo_documento_id'
>

export const CAMPOS_DATOS_FORMATO = [
  'codigo', 'codigo_ref', 'nombre', 'departamento', 'carpeta_id', 'ola', 'captura', 'frecuencia', 'hora_limite', 'llena', 'firma', 'valida', 'evidencia', 'tipo_documento_id',
] as const satisfies readonly (keyof FormatoDatos)[]

/** Toma solo los datos editables de la ficha (nunca el estado ni las versiones). */
export function datosDeFormato(f: FormatoDatos): FormatoDatos {
  return Object.fromEntries(CAMPOS_DATOS_FORMATO.map((k) => [k, f[k]])) as unknown as FormatoDatos
}

/**
 * Contrato entre el frontend y el backend. Lo implementan dos adaptadores:
 * - mockApi: datos ficticios en memoria, para probar sin backend.
 * - httpApi: llama a la API REST de Django.
 * Las pantallas solo conocen esta interfaz (principio de inversión de dependencias).
 */
export interface ApiService {
  /** RF_01: las cuentas de empresas cliente ingresan con su correo y el RUT de la empresa. */
  login(correo: string, clave: string, rutEmpresa?: string): Promise<Sesion>
  recuperarClave(correo: string): Promise<void>
  /** RF_01 (HR-06): revoca en el servidor el refresh token de la sesión que se cierra. */
  cerrarSesion(refresh?: string): Promise<void>
  /** RF_01 CA4 (HR-05): comprueba el enlace del correo de recuperación (un solo uso, vence en una hora). */
  verificarRestablecimiento(solicitud: string): Promise<void>
  /** Fija la contraseña nueva con el enlace del correo. Desbloquea la cuenta. */
  restablecerClave(solicitud: string, clave: string): Promise<void>
  /** Cambio de contraseña (obligatorio si la cuenta tiene la clave inicial). */
  cambiarClave(actual: string, nueva: string): Promise<void>
  /** Cambia la sesión a otra empresa de la misma persona, sin pedir la contraseña. */
  cambiarEmpresa(seleccion: string): Promise<Sesion>

  listarEmpresas(usuario: Usuario): Promise<Empresa[]>
  crearEmpresa(datos: EmpresaInput): Promise<Empresa>
  actualizarEmpresa(id: number, datos: EmpresaInput): Promise<Empresa>
  listarServicios(usuario: Usuario): Promise<Servicio[]>
  /** RF_13 CA1: crear y editar faenas. El supervisor que crea una faena queda asignado a ella. */
  crearServicio(datos: ServicioInput): Promise<Servicio>
  actualizarServicio(id: number, cambios: ServicioCambios): Promise<Servicio>
  /** RF_02 CA4 (HR-03): supervisores de la empresa y si están asignados a la faena (el supervisor, solo lectura de las suyas). */
  listarSupervisoresFaena(servicioId: number): Promise<SupervisorFaena[]>
  /** Fija los supervisores asignados a la faena. Solo Santi, el administrador del cliente y el prevencionista. */
  asignarSupervisores(servicioId: number, usuarioIds: number[]): Promise<SupervisorFaena[]>
  listarUsuarios(usuario: Usuario): Promise<Usuario[]>
  /** RF_04: crear y editar usuarios (incluye desactivar y reactivar con `activo`). */
  crearUsuario(usuario: Usuario, datos: UsuarioInput): Promise<Usuario>
  actualizarUsuario(usuario: Usuario, id: number, datos: UsuarioInput): Promise<Usuario>
  /** Nómina activa (para llenar formatos); con `todos` incluye a los desactivados (administración de la nómina). */
  listarTrabajadores(usuario: Usuario, servicioId?: number, opciones?: { todos?: boolean }): Promise<Trabajador[]>
  /** RF_13 CA1 (HR-02): agregar, editar, cambiar de faena y desactivar trabajadores de la nómina. */
  crearTrabajador(datos: TrabajadorInput): Promise<Trabajador>
  /** RF_07 CA2 y CA3 (HR-11): documentos requeridos del trabajador por su faena, con su estado. */
  listarRequeridosTrabajador(trabajadorId: number): Promise<DocumentoRequerido[]>
  /** RF_07 CA2 y CA3 (HR-11): documentos requeridos de la nómina activa de una faena. */
  listarRequeridosFaena(servicioId: number): Promise<DocumentoRequerido[]>
  actualizarTrabajador(id: number, cambios: TrabajadorCambios): Promise<Trabajador>

  /** Carpetas base de la pauta y, si se indica la empresa, también las propias de esa empresa. */
  listarCarpetas(empresaId?: number): Promise<Carpeta[]>
  /** RF_05: carpetas editables. Solo se elimina una carpeta vacía. */
  crearCarpeta(usuario: Usuario, datos: CarpetaInput): Promise<Carpeta>
  renombrarCarpeta(usuario: Usuario, id: number, nombre: string, empresaId: number): Promise<Carpeta>
  eliminarCarpeta(usuario: Usuario, id: number, empresaId: number): Promise<void>
  listarDocumentos(usuario: Usuario, empresaId?: number): Promise<Documento[]>
  /** Carga un documento escaneado (o subido) en una carpeta. */
  cargarDocumento(usuario: Usuario, datos: DocumentoInput): Promise<Documento>
  /** RF_07 (HR-09): aprobar o rechazar (con motivo) un documento cuyo tipo requiere aprobación. */
  validarDocumento(id: number, estado: Exclude<ValidacionDocumento, 'POR_VALIDAR'>, motivo?: string): Promise<Documento>
  /** RF_07 CA9 (HR-10): cambios de estado del documento, del más reciente al más antiguo. */
  historialDocumento(id: number): Promise<CambioEstadoDocumento[]>
  /** El revisor deja una observación sobre un documento, opcionalmente con fecha límite. */
  agregarObservacion(usuario: Usuario, documentoId: number, datos: ObservacionInput): Promise<Documento>
  /** RF_06: carga masiva; cada archivo se valida por separado y se informa el resultado. */
  cargarDocumentosMasivo(usuario: Usuario, datos: CargaMasivaInput, archivos: ArchivoCarga[]): Promise<ResumenCarga>
  /** Descarga un archivo de un documento (ruta protegida del backend o data URL). */
  descargarArchivo(ruta: string, nombre: string): Promise<void>

  // Constructor de formatos
  listarFormatos(): Promise<Formato[]>
  crearFormato(datos: FormatoDatos): Promise<Formato>
  actualizarDatosFormato(id: number, datos: FormatoDatos): Promise<Formato>
  /** Guarda la configuración de campos como una versión nueva. */
  guardarVersion(id: number, campos: Campo[], autor: string): Promise<Formato>
  cambiarEstadoFormato(id: number, estado: EstadoFormato): Promise<Formato>

  // Registros (formatos llenados)
  crearRegistro(datos: RegistroInput): Promise<Registro>
  listarRegistros(usuario: Usuario): Promise<Registro[]>
  /** HR-21: valores, firmas con su constancia, firmas pendientes y huella. El trabajador recibe 403. */
  obtenerRegistro(id: number): Promise<RegistroDetalle>
  validarRegistro(id: number, estado: Exclude<EstadoRegistro, 'ENVIADO'>, motivo?: string): Promise<Registro>

  // RF_07 CA1 (HR-07): catálogo global de tipos de documento. Todos lo leen; solo SUPER_ADMIN lo modifica.
  /** Solo los activos; `todos` incluye los desactivados (solo SUPER_ADMIN). */
  listarTiposDocumento(todos?: boolean): Promise<TipoDocumento[]>
  crearTipoDocumento(datos: TipoDocumentoInput): Promise<TipoDocumento>
  editarTipoDocumento(id: number, cambios: Partial<TipoDocumentoInput>): Promise<TipoDocumento>
  // RF_07: requisitos por mandante y alertas de vencimiento
  listarRequisitos(): Promise<Requisito[]>
  crearRequisito(datos: RequisitoInput): Promise<Requisito>
  desactivarRequisito(id: number): Promise<void>
  listarAlertas(): Promise<Alerta[]>
  /** RF_11 (HR-23): porcentaje de cumplimiento por nivel, calculado en el servidor. */
  obtenerCumplimiento(nivel?: NivelCumplimiento, filtro?: { empresa?: number; servicio?: number }): Promise<Cumplimiento>
  /** HR-14: avisos de la propia cuenta y marcarlos como leídos. */
  listarNotificaciones(): Promise<Notificacion[]>
  marcarNotificacionLeida(id: number): Promise<Notificacion>
  // RF_10 CA1, CA2 y CA5 (HR-18): solicitudes de firma a distancia
  firmantesPosibles(documentoId: number): Promise<FirmantePosible[]>
  solicitudesDeDocumento(documentoId: number): Promise<SolicitudFirma[]>
  solicitarFirma(documentoId: number, datos: { firmantes: number[]; mensaje?: string }): Promise<SolicitudFirma>
  solicitudesEnviadas(): Promise<SolicitudFirma[]>
  porFirmar(): Promise<SolicitudFirma[]>
  /** RF_10 CA5 y CA6 (HR-20): recalcula el SHA-256 y lo compara con la huella registrada. */
  verificarDocumento(id: number): Promise<VerificacionDocumento>
  verificarRegistro(id: number): Promise<VerificacionRegistro>
  firmarSolicitud(id: number, firma: string): Promise<SolicitudFirma>
  rechazarSolicitud(id: number, motivo: string): Promise<SolicitudFirma>
  anularSolicitud(id: number, motivo?: string): Promise<SolicitudFirma>
  // RF_12: bitácora de auditoría (solo lectura)
  listarBitacora(): Promise<EntradaBitacora[]>
  // RF_13: calendario de faena
  listarTareasProgramadas(): Promise<TareaProgramada[]>
  programarTarea(datos: TareaProgramadaInput): Promise<TareaProgramada>
  eliminarTareaProgramada(id: number): Promise<void>
  calendario(desde: string, hasta: string): Promise<EventoCalendario[]>
  // RF_09: capacitaciones con evaluación
  listarCapacitaciones(): Promise<Capacitacion[]>
  crearCapacitacion(datos: CapacitacionInput): Promise<Capacitacion>
  editarCapacitacion(id: number, cambios: CapacitacionCambios): Promise<Capacitacion>
  /** HR-38: realizadas en faena, reinducciones pendientes y la prueba de la propia cuenta. */
  listarRealizaciones(): Promise<RealizacionCapacitacion[]>
  registrarRealizacion(datos: RealizacionInput): Promise<RealizacionCapacitacion>
  reinduccionesPendientes(): Promise<ReinduccionPendiente[]>
  misCapacitaciones(): Promise<MiCapacitacion[]>
  responderPrueba(id: number, respuestas: number[], firma: string): Promise<MiCapacitacion>
  // RF_15 (HR-40): negativa a realizar una tarea
  listarNegativas(): Promise<NegativaTarea[]>
  opcionesNegativa(): Promise<OpcionesNegativa>
  registrarNegativa(datos: NegativaInput): Promise<NegativaRegistrada>
  /** HR-41: solo el prevencionista. */
  resolverNegativa(id: number, datos: ResolucionNegativaInput): Promise<NegativaTarea>
  /** HR-41: el trabajador desde su cuenta, o en persona ante el prevencionista. */
  firmarNegativa(id: number, firma: string): Promise<NegativaTarea>
}

export class ApiError extends Error {
  readonly status: number
  /** Cuerpo de la respuesta (por ejemplo, la lista de empresas cuando hay que elegir una). */
  readonly datos?: Record<string, unknown>
  constructor(message: string, status: number, datos?: Record<string, unknown>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.datos = datos
  }
}

/** La persona tiene cuenta en varias empresas: el login responde 409 con las opciones. */
export function empresasPorElegir(e: unknown): OpcionEmpresa[] | null {
  return e instanceof ApiError && e.status === 409 && Array.isArray(e.datos?.empresas) ? (e.datos!.empresas as OpcionEmpresa[]) : null
}
