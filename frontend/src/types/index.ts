// Tipos del dominio SantiApp. Los nombres de campo siguen el modelo Django
// (snake_case) para que la API se consuma sin transformaciones.
//
// Modelo genérico definido en la pauta SC-PAU-APP-01 (etapa 0):
//   cliente → servicio → carpeta → formato → versión → campo → registro → evidencia

/** Roles de la pauta SC-PAU-APP-01, sección 4. */
export type Rol =
  | 'SUPER_ADMIN'
  | 'ADMIN_CLIENTE'
  | 'SUPERVISOR'
  | 'PREVENCIONISTA'
  | 'TRABAJADOR'
  | 'REVISOR'

export interface Usuario {
  id: number
  nombre: string
  correo: string
  rol: Rol
  /** null solo para el Super administrador de Santi Consultores (ve todas las empresas). */
  empresa_id: number | null
  /** RF_02 CA4: la faena donde registra si hay exactamente una (si no, null). */
  servicio_id?: number | null
  /** Faenas activas donde registra: las asignadas al supervisor; todas las de la empresa al administrador y al prevencionista. */
  servicios?: number[]
  /** RUT de la persona; único dentro de cada empresa (RF_04). */
  rut?: string
  activo?: boolean
  /** La cuenta usa la clave inicial (1234) y debe cambiarla antes de seguir. */
  debe_cambiar_clave?: boolean
  /** Empresas donde la misma persona tiene cuenta (mismo correo y clave): puede cambiar sin reingresar. */
  empresas_disponibles?: OpcionEmpresa[]
}

export type UsuarioInput = Required<Pick<Usuario, 'nombre' | 'correo' | 'rut' | 'rol' | 'empresa_id' | 'activo'>> & { servicio_id?: number | null }

/** Cliente (RF_03), igual a la tabla empresas_empresa del backend. */
export interface Empresa {
  id: number
  nombre: string
  rut: string
  correo: string
  telefono: string
  activo: boolean
  fecha_creacion: string
}

export type EmpresaInput = Omit<Empresa, 'id' | 'fecha_creacion'>

/** Servicio, faena u orden de trabajo de un cliente (RF_13). */
export interface Servicio {
  id: number
  empresa_id: number
  nombre: string
  mandante: string
  lugar: string
  fecha_inicio: string
  fecha_termino: string | null
  /** Una faena no se borra: se desactiva y deja de recibir registros. */
  activa: boolean
  /** La cuenta en sesión puede editarla (el supervisor solo edita las faenas que tiene asignadas). */
  puede_editar?: boolean
}

/** Datos para crear una faena (RF_13 CA1): todos obligatorios. */
export interface ServicioInput {
  empresa_id: number
  nombre: string
  mandante: string
  lugar: string
  fecha_inicio: string
  fecha_termino: string
}

/** Edición parcial de una faena; `activa: false` la desactiva. */
export type ServicioCambios = Partial<Omit<ServicioInput, 'empresa_id'>> & { activa?: boolean }

/** Trabajador de la nómina de un cliente (se selecciona en los formatos). Puede estar sin faena. */
export interface Trabajador {
  id: number
  empresa_id: number
  servicio_id: number | null
  nombre: string
  rut: string
  cargo: string
  /** Un trabajador desactivado no se borra: deja de ofrecerse al llenar formatos. */
  activo: boolean
  /** Si la cuenta en sesión puede editarlo (el supervisor, solo los de sus faenas o sin faena). */
  puede_editar?: boolean
  /** RF_10 CA2 (HR-19): tiene cuenta activa (mismo RUT): puede firmar su fila después, desde su sesión. */
  con_cuenta?: boolean
}

/** RF_13 CA1 (HR-02): datos para agregar un trabajador a la nómina. */
export interface TrabajadorInput {
  empresa_id: number
  nombre: string
  rut: string
  cargo: string
  servicio_id: number | null
}

export type TrabajadorCambios = Partial<Omit<TrabajadorInput, 'empresa_id'>> & { activo?: boolean }

/** Áreas de la codificación SC-[ÁREA]-[TIPO]-[N°]. */
export type Departamento = 'PRP' | 'RRHH' | 'OPE' | 'ADM'

export interface Carpeta {
  id: number
  departamento: Departamento
  nombre: string
  orden: number
  /** null = carpeta base de la pauta, común a todas las empresas; con valor = carpeta propia de una empresa. */
  empresa_id?: number | null
}

export interface CarpetaInput {
  empresa_id: number
  departamento: Departamento
  nombre: string
}

// ---------------------------------------------------------------------------
// Formatos configurables
// ---------------------------------------------------------------------------

/** Tipos de campo que exige el constructor (pauta, sección 4). */
export type TipoCampo =
  | 'texto'
  | 'texto_largo'
  | 'numero'
  | 'fecha'
  | 'hora'
  | 'lista'
  | 'sna'
  | 'checklist'
  | 'foto'
  | 'firma'
  | 'adjunto'
  | 'trabajador'
  | 'tabla'
  | 'escaneo'

export interface Campo {
  id: string
  etiqueta: string
  tipo: TipoCampo
  obligatorio: boolean
  ayuda?: string
  /** lista y checklist: opciones a elegir. */
  opciones?: string[]
  /** sna: preguntas que se responden Sí / No / N.A. */
  items?: string[]
  /** sna: preguntas críticas (si son No, el resultado es NO APTO). */
  criticos?: string[]
  /** sna: regla de la pauta "si una respuesta es No, exigir foto y observación". */
  no_exige_evidencia?: boolean
  /** numero: rango permitido. */
  min?: number
  max?: number
  /** foto: cantidad mínima de fotos. */
  min_fotos?: number
  /** tabla: columnas (sin tablas anidadas) y mínimo de filas. */
  columnas?: Campo[]
  min_filas?: number
  /** tabla con columna trabajador: precarga toda la nómina del servicio. */
  precargar_nomina?: boolean
}

export type Captura = 'F' | 'E' | 'Fo' | 'Fi'
export type Frecuencia = 'DIARIA' | 'SEMANAL' | 'MENSUAL' | 'POR_EVENTO' | 'POR_TAREA' | 'POR_INGRESO' | 'POR_SERVICIO' | 'SEGUN_PROGRAMA'
export type EstadoFormato = 'SIN_CONFIGURAR' | 'BORRADOR' | 'PUBLICADO' | 'PAUSADO' | 'RETIRADO'

export interface VersionFormato {
  version: number
  fecha: string
  autor: string
  campos: Campo[]
}

export interface Formato {
  id: number
  codigo: string
  /** Código interno de Santi Consultores en el formato original (p. ej. CL-HER-05, R-30-SC-SSOMA). */
  codigo_ref?: string
  nombre: string
  departamento: Departamento
  carpeta_id: number
  ola: 1 | 2 | 3
  captura: Captura[]
  frecuencia: Frecuencia
  hora_limite: string | null
  llena: string
  firma: string
  valida: string
  evidencia: string
  /** RF_07 (HR-07): tipo del catálogo que cumple un registro aprobado de este formato. */
  tipo_documento_id?: number | null
  estado: EstadoFormato
  /** Historial: los registros guardan la versión con que se llenaron. */
  versiones: VersionFormato[]
}

/** Datos que agrega el sistema; el usuario no los escribe (pauta, sección 2). */
export interface DatosAutomaticos {
  fecha: string
  hora: string
  usuario: string
  dispositivo: string
  version_formato: number
  gps: string | null
  /** RF_08 CA5 (HR-14): resultado de los campos Sí/No/N.A., calculado por el servidor al recibir el registro. */
  resultado?: 'APTO' | 'OBS' | 'NO_APTO'
  criticos_en_no?: string[]
}

/** Aviso dentro de la app para la propia cuenta (HR-14: AST NO APTO al prevencionista). */
export interface Notificacion {
  id: number
  /** NO_APTO: AST no apto (HR-14). FIRMA: solicitud de firma por firmar, completada o rechazada (HR-18).
   * CAPACITACION: prueba por responder, asistentes sin cuenta o reinducción pendiente (HR-38).
   * NEGATIVA: un trabajador se negó a realizar una tarea (HR-40). */
  tipo: 'NO_APTO' | 'FIRMA' | 'CAPACITACION' | 'NEGATIVA'
  mensaje: string
  registro_id: number | null
  documento_id: number | null
  leida: boolean
  creada: string
}

/** RF_10 CA1, CA2 y CA5 (HR-18): solicitud de firma a distancia, con firmantes en orden. */
export type EstadoSolicitudFirma = 'PENDIENTE' | 'EN_CURSO' | 'COMPLETADA' | 'RECHAZADA' | 'ANULADA'
export type EstadoFirmante = 'ESPERANDO' | 'POR_FIRMAR' | 'FIRMADO' | 'RECHAZADO'

export interface FirmanteSolicitud {
  id: number
  orden: number
  usuario_id: number
  nombre: string
  estado: EstadoFirmante
  motivo: string | null
  respondida: string | null
}

export interface SolicitudFirma {
  id: number
  documento_id: number
  documento: string
  empresa_id: number
  estado: EstadoSolicitudFirma
  /** HR-19: firma posterior de una fila de un registro (null en las solicitudes de documentos). */
  registro_id?: number | null
  fila?: number | null
  mensaje: string | null
  /** Motivo del rechazo o de la anulación. */
  motivo: string | null
  /** SHA-256 del archivo original (no se modifica al firmar). */
  documento_sha256: string
  creada_por_id: number
  creada_por: string
  creada: string
  cerrada: string | null
  firmantes: FirmanteSolicitud[]
  /** Ruta para descargar el documento que se firma (también para el firmante). */
  archivo: string | null
  /** Constancia de firma en PDF (CA5), cuando se completó. */
  constancia: string | null
  constancia_sha256: string | null
  puede_anular: boolean
}

/** RF_10 CA5 y CA6, RNF_03 (HR-20): resultado de recalcular el SHA-256 y compararlo con la huella registrada. */
export type EstadoIntegridad = 'INTEGRO' | 'ALTERADO' | 'SIN_HUELLA' | 'SIN_ARCHIVO'

export interface HuellaVerificada {
  estado: EstadoIntegridad
  hash_registrado: string | null
  hash_actual: string | null
}

export interface VerificacionDocumento extends HuellaVerificada {
  id: number
  integro: boolean
  /** El documento de un registro: la huella de los datos del registro. */
  registro: (HuellaVerificada & { id: number }) | null
  /** Constancias de firma (HR-18) del documento. */
  constancias: (HuellaVerificada & { solicitud_id: number })[]
  /** Firmas a distancia: su imagen frente al hash registrado al firmar. */
  firmas: { revisadas: number; alteradas: (number | null)[] } | null
}

export interface VerificacionRegistro {
  id: number
  integro: boolean
  hash_registrado: string | null
  hash_actual: string
}

export interface FirmantePosible {
  id: number
  nombre: string
  rut: string | null
}

export type ValorCampo =
  | string
  | number
  | null
  | string[]
  | Record<string, 'SI' | 'NO' | 'NA'>
  | Record<string, unknown>[]

export type EstadoRegistro = 'ENVIADO' | 'APROBADO' | 'RECHAZADO'

/** RF_02 CA4 (HR-03): supervisor de la empresa y si está asignado a una faena. */
export interface SupervisorFaena {
  id: number
  nombre: string
  correo: string
  asignado: boolean
}

export interface Registro {
  id: number
  formato_id: number
  codigo: string
  version: number
  empresa_id: number
  /** Faena del registro (RF_02 CA4). El supervisor siempre registra en una de sus faenas; null si no es de una faena. */
  servicio_id: number | null
  usuario_id: number
  /** Valores por id de campo. La evidencia de un ítem en NO va en `<id>__obs` y `<id>__fotos`. */
  valores: Record<string, ValorCampo>
  automaticos: DatosAutomaticos
  estado: EstadoRegistro
  /** RNF_03: huella SHA-256 que el servidor registra al recibir el registro. */
  hash_sha256?: string | null
  /** HR-19: filas cuyo trabajador aún no firma desde su sesión. Con alguna, el registro no se aprueba. */
  firmas_pendientes?: number
  /** Motivo del rechazo. */
  motivo?: string | null
}

/** RF_10 CA4 (HR-16): constancia de una firma del registro, con el mismo texto que muestra el PDF. */
export interface FirmaRegistro {
  id: number
  /** Campo de firma, o la tabla si la firma es de una fila. */
  campo_id: string
  fila: number | null
  etiqueta: string
  firmante: string
  modalidad: 'PRESENCIAL' | 'DISTANCIA'
  identificacion: 'SELECCION_NOMINA' | 'SESION' | 'SIN_DATO'
  capturada_en: string
  imagen_sha256: string
  descripcion: string
  /** Solo las firmas posteriores (HR-19); las presenciales están en los valores del registro. */
  imagen: string | null
}

/** HR-21 (H-10): lo que el validador revisa antes de aprobar o rechazar. */
export interface RegistroDetalle extends Registro {
  /** Nombre del formato. */
  formato: string
  /** Campos de la versión del formato con que se llenó el registro. */
  campos: Campo[]
  servicio: string | null
  enviado_por: string
  creado: string
  validado_por: string | null
  fecha_validacion: string | null
  /** Trabajadores del registro (para mostrar sus nombres en los campos de trabajador). */
  trabajadores: { id: number; nombre: string; rut: string }[]
  firmas: FirmaRegistro[]
  /** HR-19: filas cuyo trabajador aún no firma desde su sesión. */
  pendientes: { campo_id: string; fila: number; trabajador: string | null }[]
}

export type RegistroInput = Omit<Registro, 'id' | 'estado' | 'hash_sha256'>

// ---------------------------------------------------------------------------
// Documentos y cumplimiento
// ---------------------------------------------------------------------------

/** Observación que deja un revisor sobre un documento (reunión con la clienta, 23-11-2026). */
export interface Observacion {
  id: number
  autor: string
  rol: Rol
  texto: string
  fecha: string
  /** Condición: el documento debe actualizarse hasta esta fecha. */
  actualizar_hasta: string | null
}

export type OrigenDocumento = 'CARGA' | 'ESCANEO' | 'FORMATO'

/** Documento de una carpeta (RF_05 y RF_07). Los registros de formatos también generan uno. */
export interface Documento {
  id: number
  empresa_id: number
  nombre: string
  departamento: Departamento
  carpeta: string
  trabajador: string
  fecha_carga: string | null
  fecha_vencimiento: string | null
  obligatorio: boolean
  origen?: OrigenDocumento
  /** Clasificación del documento (contrato, certificado, registro…), usada en la búsqueda (RF_05). */
  tipo?: string
  /** RF_07 CA1 (HR-07): tipo del catálogo; `tipo` es su etiqueta. */
  tipo_documento_id?: number | null
  /** RF_05 CA4 (HR-08): faena del documento (null: documento de la empresa) y trabajadores de la nómina asociados. */
  servicio_id?: number | null
  servicio?: string | null
  trabajadores?: { id: number; nombre: string }[]
  nombre_original?: string
  tamano_bytes?: number
  /** Archivos del documento escaneado (imágenes en base64 o nombres de PDF). */
  archivos?: string[]
  observaciones?: Observacion[]
  /** RF_07 (HR-09): estado calculado en el servidor. */
  estado: EstadoDocumento
  /** HR-09: validación del documento si su tipo requería aprobación al cargarlo (null: no la requiere). */
  validacion?: ValidacionDocumento | null
  /** Motivo del rechazo del documento o de su registro de formato. */
  motivo_rechazo?: string | null
}

/** Datos para cargar un documento escaneado en una carpeta. */
export interface DocumentoInput {
  empresa_id: number
  nombre: string
  departamento: Departamento
  carpeta: string
  trabajador: string
  fecha_vencimiento: string | null
  obligatorio: boolean
  archivos: string[]
  /** Tipo del catálogo (opcional en el escaneo). */
  tipo_id?: number | null
  /** HR-08: faena (null: documento de la empresa) y trabajadores de la nómina. */
  servicio_id?: number | null
  trabajadores?: number[]
}

/** Archivo leído en el navegador para la carga masiva (RF_06). */
export interface ArchivoCarga {
  nombre: string
  tipo_mime: string
  tamano: number
  /** Contenido como data URL; el servidor revisa la firma real del archivo. */
  contenido: string
}

export interface CargaMasivaInput {
  empresa_id: number
  carpeta_id: number
  /** Tipo del catálogo (HR-07). */
  tipo_id: number
  fecha_vencimiento: string | null
  /** HR-08: faena y trabajadores de la nómina, para todo el lote. */
  servicio_id?: number | null
  trabajadores?: number[]
}

export interface ResumenCarga {
  recibidos: number
  guardados: Documento[]
  rechazados: { archivo: string; motivo: string }[]
}

export interface ObservacionInput {
  texto: string
  actualizar_hasta: string | null
}

/** RF_07 (HR-09): PENDIENTE espera validación (o es un requerido sin cargar); RECHAZADO no cuenta como vigente. */
export type EstadoDocumento = 'PENDIENTE' | 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' | 'RECHAZADO'
export type ValidacionDocumento = 'POR_VALIDAR' | 'APROBADO' | 'RECHAZADO'

/**
 * RF_07 CA9 (HR-10): un cambio de estado de un documento. Sin `estado_anterior`, es el estado inicial (carga).
 * Sin `usuario`, lo provocó un proceso (`vencimiento automático`).
 */
export interface CambioEstadoDocumento {
  id: number
  fecha: string
  estado_anterior: EstadoDocumento | null
  estado_nuevo: EstadoDocumento
  usuario: string | null
  proceso: string
}

/** Empresa a la que una persona puede ingresar. `seleccion` es el RUT de la empresa o "SANTI". */
export interface OpcionEmpresa {
  seleccion: string
  empresa: string
  rut: string
  actual?: boolean
}

export interface Sesion {
  token: string
  /** Token para renovar el de acceso (dura 15 minutos en el backend). */
  refresh?: string
  usuario: Usuario
}

// RF_07: requisitos por mandante y alertas
/** HR-09: PENDIENTE cuando solo hay documentos del tipo esperando validación. */
export type EstadoRequisito = 'FALTA' | 'PENDIENTE' | 'VENCIDO' | 'POR_VENCER' | 'VIGENTE'
export interface Requisito {
  id: number
  empresa_id: number
  mandante: string
  nombre: string
  /** Nombre del tipo del catálogo. */
  tipo_documento: string
  tipo_id: number | null
  dias_aviso: number
  activo: boolean
  estado: EstadoRequisito
  documento_id: number | null
  fecha_vencimiento: string | null
}
export interface RequisitoInput {
  empresa_id: number
  mandante: string
  nombre: string
  /** Tipo del catálogo (HR-07): ya no es texto libre. */
  tipo_id: number
  dias_aviso: number
}

/** RF_07 CA1 (HR-07): tipo del catálogo global de documentos (base legal común y tipos adicionales). */
export interface TipoDocumento {
  id: number
  nombre: string
  departamento: Departamento | null
  obligatorio: boolean
  /** Días de vigencia: sin fecha de vencimiento, el documento vence en su fecha + estos días. */
  vigencia_dias: number | null
  base_legal: boolean
  /** RF_07 CA2 (HR-11): se exige a cada trabajador asignado a una faena (no es un documento de la empresa). */
  por_trabajador: boolean
  requiere_aprobacion: boolean
  activo: boolean
}
export type TipoDocumentoInput = Omit<TipoDocumento, 'id' | 'por_trabajador'> & { por_trabajador?: boolean }

/**
 * RF_07 CA2 y CA3 (HR-11): documento que se exige a un trabajador por estar en una faena. Toma el estado del
 * documento que lo cumple; sin documento, PENDIENTE.
 */
export interface DocumentoRequerido {
  id: number
  trabajador_id: number
  trabajador: string
  servicio_id: number
  servicio: string
  tipo_id: number
  tipo: string
  departamento: Departamento | null
  estado: EstadoDocumento
  documento_id: number | null
  documento: string | null
  fecha_vencimiento: string | null
}
export interface Alerta {
  tipo: 'VENCIDO' | 'FALTA' | 'OBSERVACION' | 'POR_VENCER'
  empresa_id: number
  documento_id: number | null
  titulo: string
  fecha: string | null
  detalle: string
}

/** RF_11 (HR-23): niveles del cumplimiento que calcula el servidor. */
export type NivelCumplimiento = 'empresa' | 'faena' | 'departamento' | 'carpeta'
export type Semaforo = 'VERDE' | 'AMARILLO' | 'ROJO'

/**
 * Un grupo del cumplimiento: `cumplidos ÷ requeridos × 100`. Cumplen los vigentes y los por vencer; vencidos,
 * pendientes (esperan validación o firma, o faltan) y rechazados no. Sin requeridos: `sin_requisitos` y sin porcentaje.
 */
export interface GrupoCumplimiento {
  clave: string
  nombre: string
  empresa_id: number
  requeridos: number
  cumplidos: number
  vigentes: number
  por_vencer: number
  vencidos: number
  /** Incluye los que faltan (`faltan`). */
  pendientes: number
  faltan: number
  rechazados: number
  porcentaje: number | null
  semaforo: Semaforo | null
  sin_requisitos: boolean
  /** Nivel empresa y faena. */
  activa?: boolean
  /** Nivel faena. */
  servicio_id?: number
  mandante?: string | null
  /** Nivel departamento y carpeta (null: tipo sin departamento). */
  departamento?: Departamento | null
  /** Nivel carpeta (null: aún sin documento cargado). */
  carpeta_id?: number | null
}

export interface Cumplimiento {
  nivel: NivelCumplimiento
  grupos: GrupoCumplimiento[]
}

// RF_12: bitácora de auditoría
export interface EntradaBitacora {
  id: number
  fecha: string
  empresa_id: number | null
  usuario: string
  rol: string
  accion: string
  objeto: string
  objeto_id: string
  detalle: string
}

// RF_13: calendario de faena
export type FrecuenciaTarea = 'UNICA' | 'DIARIA' | 'SEMANAL'
export interface TareaProgramada {
  id: number
  servicio_id: number
  servicio: string
  formato_id: number
  codigo: string
  formato: string
  frecuencia: FrecuenciaTarea
  fecha_inicio: string
  fecha_fin: string | null
  hora: string
  responsable: 'SUPERVISOR' | 'PREVENCIONISTA'
  /** RF_13 CA2 (HR-27): nombre de la tarea, cargos que la ejecutan, procedimiento y tipos de documento que exige. */
  nombre: string
  cargos: string[]
  procedimiento_id: number | null
  procedimiento: string | null
  documentos_requeridos: { id: number; nombre: string }[]
  /** Quién la programó: recibe el aviso de vencimiento de los documentos que exige (HR-12). */
  creada_por_id: number | null
  creada_por: string | null
  /** El supervisor elimina solo las que creó. */
  puede_eliminar: boolean
}
export type TareaProgramadaInput = Pick<TareaProgramada, 'servicio_id' | 'formato_id' | 'frecuencia' | 'fecha_inicio' | 'hora' | 'responsable'> & {
  fecha_fin?: string | null
  nombre?: string
  cargos?: string[]
  procedimiento_id?: number | null
  /** IDs de tipos del catálogo. */
  documentos_requeridos?: number[]
}
export interface EventoCalendario extends TareaProgramada {
  tarea_id: number
  fecha: string
  estado: 'PENDIENTE' | 'CUMPLIDA' | 'ATRASADA'
}

/** RF_09 CA1 (HR-37): pregunta de selección múltiple. `correcta` (índice de la opción) solo la recibe quien puede editar. */
export interface PreguntaPrueba {
  enunciado: string
  opciones: string[]
  correcta?: number
}
export type TipoCapacitacion = 'CAPACITACION' | 'REINDUCCION'
/** RF_09 (HR-37): capacitación con su contenido, prueba y puntaje mínimo de aprobación (%). */
export interface Capacitacion {
  id: number
  empresa_id: number
  titulo: string
  tipo: TipoCapacitacion
  contenido: string
  /** Documento de apoyo de la empresa (por ejemplo, el PTS). */
  material_id: number | null
  material: string | null
  preguntas: PreguntaPrueba[]
  puntaje_minimo: number
  activa: boolean
  creada_por: string
  puede_editar: boolean
}
export type CapacitacionInput = Pick<Capacitacion, 'empresa_id' | 'titulo' | 'tipo' | 'contenido' | 'material_id' | 'preguntas' | 'puntaje_minimo'>
export type CapacitacionCambios = Partial<Omit<CapacitacionInput, 'empresa_id'> & { activa: boolean }>

/** RF_09 CA3 (HR-38): resultado de la prueba, calculado por el servidor. */
export type ResultadoPrueba = 'PENDIENTE' | 'APROBADO' | 'REPROBADO'
export interface AsistenteCapacitacion {
  id: number
  trabajador_id: number
  trabajador: string
  resultado: ResultadoPrueba
  /** Porcentaje de respuestas correctas, redondeado hacia abajo. */
  puntaje: number | null
  respondida: string | null
  /** PDF de respaldo firmado (HR-39); existe desde que responde. */
  documento_archivo: string | null
  /** Sin cuenta no puede responder: su prueba queda pendiente. */
  con_cuenta: boolean
}
/** RF_09 CA2 (HR-38): capacitación realizada en una faena, con sus asistentes. */
export interface RealizacionCapacitacion {
  id: number
  capacitacion_id: number
  titulo: string
  tipo: TipoCapacitacion
  servicio_id: number
  servicio: string
  fecha: string
  hora: string
  lugar: string
  registrada_por: string
  puntaje_minimo: number
  asistentes: AsistenteCapacitacion[]
}
export type RealizacionInput = Pick<RealizacionCapacitacion, 'capacitacion_id' | 'servicio_id' | 'fecha' | 'hora' | 'lugar'> & {
  trabajadores: number[]
  /** Firma en canvas de quien realizó la capacitación (HR-39). */
  firma: string
}
export interface ReinduccionPendiente {
  trabajador_id: number
  trabajador: string
  servicio_id: number | null
  servicio: string | null
  capacitacion_id: number
  titulo: string
  capacitacion_activa: boolean
  puntaje: number
  puntaje_minimo: number
  respondida: string
  /** Ya se registró de nuevo y falta que responda. */
  prueba_por_responder: boolean
}
/** Capacitación a la que asistió la propia cuenta. Las preguntas nunca traen la respuesta correcta. */
export interface MiCapacitacion {
  id: number
  titulo: string
  tipo: TipoCapacitacion
  contenido: string
  servicio: string
  fecha: string
  hora: string
  lugar: string
  puntaje_minimo: number
  material: string | null
  material_archivo: string | null
  /** Mi PDF de respaldo firmado (HR-39). */
  documento_archivo: string | null
  preguntas: Pick<PreguntaPrueba, 'enunciado' | 'opciones'>[]
  resultado: ResultadoPrueba
  puntaje: number | null
  respondida: string | null
  reinduccion_pendiente: boolean
}

/** RF_15 CA3 (HR-41): decisión del prevencionista sobre la tarea. */
export type ResolucionNegativa = 'DETENIDA' | 'MODIFICADA' | 'REANUDADA'
/** RF_15 (HR-40): negativa a realizar una tarea por un riesgo para la vida o la salud. */
export interface NegativaTarea {
  id: number
  empresa_id: number
  servicio_id: number
  servicio: string
  /** Tarea del calendario; `null` si se escribió o si se eliminó. `tarea` conserva el nombre. */
  tarea_id: number | null
  tarea: string
  trabajador_id: number
  trabajador: string
  riesgo: string
  fecha: string
  hora: string
  estado: 'ABIERTA' | 'RESUELTA'
  registrada_por: string
  creada: string
  /** HR-41: vacíos o `null` mientras está ABIERTA; después no cambian. */
  evaluacion: string
  resolucion: ResolucionNegativa | null
  medidas: string
  resuelta_por: string | null
  resuelta_en: string | null
  /** Resuelta, pero el trabajador aún no firma: el PDF se crea al completarse las dos firmas. */
  firma_trabajador_pendiente: boolean
  documento_archivo: string | null
  /** La negativa es de quien consulta (por su ficha de nómina): la firma desde su cuenta. */
  es_propia: boolean
  evidencias: { id: number; nombre: string; archivo: string }[]
}
/** Si registra un trabajador, el servidor usa siempre su propia ficha y su faena. */
export type NegativaInput = Pick<NegativaTarea, 'servicio_id' | 'tarea_id' | 'tarea' | 'riesgo' | 'fecha' | 'hora'> & {
  trabajador_id: number | null
  /** Fotos o archivos opcionales; `contenido` es un data URL. */
  evidencias: { nombre: string; contenido: string }[]
}
/** `avisados`: cuántos prevencionistas recibieron el aviso (0 si la empresa no tiene ninguno activo). */
export type NegativaRegistrada = NegativaTarea & { avisados: number }
/** Firmas como PNG del canvas (data URL). `firma_trabajador`: solo si firma ahí mismo, en persona. */
export interface ResolucionNegativaInput {
  evaluacion: string
  resolucion: ResolucionNegativa
  /** Obligatorias si la tarea se reanuda. */
  medidas: string
  firma: string
  firma_trabajador: string | null
}
/** Lo que la cuenta puede elegir al registrar una negativa. */
export interface OpcionesNegativa {
  faenas: { id: number; nombre: string }[]
  trabajadores: { id: number; nombre: string; servicio_id: number }[]
  tareas: { id: number; nombre: string; servicio_id: number }[]
}
