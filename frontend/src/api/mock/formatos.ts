// Catálogo inicial de carpetas y formatos, tomado de la pauta SC-PAU-APP-01 (secciones 3, 6 y 7)
// y de los formatos base entregados por Santi Consultores. Esto es solo la carga inicial:
// en la aplicación el administrador lo modifica desde el constructor, sin programar.
import type { Campo, Carpeta, Formato } from '../../types'

export const carpetasIniciales: Carpeta[] = [
  { id: 1, departamento: 'PRP', nombre: 'Charlas y difusión', orden: 1 },
  { id: 2, departamento: 'PRP', nombre: 'AST y planificación', orden: 2 },
  { id: 3, departamento: 'PRP', nombre: 'Inspecciones y check-lists', orden: 3 },
  { id: 4, departamento: 'PRP', nombre: 'EPP', orden: 4 },
  { id: 5, departamento: 'PRP', nombre: 'Permisos de trabajo', orden: 5 },
  { id: 6, departamento: 'PRP', nombre: 'Capacitación', orden: 6 },
  { id: 7, departamento: 'PRP', nombre: 'Incidentes y hallazgos', orden: 7 },
  { id: 8, departamento: 'RRHH', nombre: 'Asistencia', orden: 1 },
  { id: 9, departamento: 'RRHH', nombre: 'Acuses y solicitudes', orden: 2 },
  { id: 10, departamento: 'RRHH', nombre: 'Carpeta de ingreso', orden: 3 },
  { id: 11, departamento: 'RRHH', nombre: 'Control documental mensual', orden: 4 },
  { id: 12, departamento: 'OPE', nombre: 'Reportes diarios', orden: 1 },
  { id: 13, departamento: 'OPE', nombre: 'Registro fotográfico', orden: 2 },
  { id: 14, departamento: 'OPE', nombre: 'Herramientas y actas', orden: 3 },
  { id: 15, departamento: 'ADM', nombre: 'Acreditación', orden: 1 },
  { id: 16, departamento: 'ADM', nombre: 'Rendiciones', orden: 2 },
  { id: 17, departamento: 'ADM', nombre: 'Cierre mensual', orden: 3 },
]

const firma = (id: string, etiqueta: string): Campo => ({ id, etiqueta, tipo: 'firma', obligatorio: true })

/** Verificación previa del AST (formato AST_Analisis_Seguro_de_Trabajo_V002). */
const VERIFICACION_AST = [
  'PTS / procedimiento de la tarea conocido y difundido al equipo',
  'Personal competente, autorizado y con exámenes ocupacionales vigentes',
  'Permisos de trabajo crítico emitidos (altura, caliente, confinado, izaje, eléctrico)',
  'Energías peligrosas aisladas, bloqueadas, etiquetadas y con energía cero verificada',
  'Área segregada y señalizada; accesos despejados',
  'Equipos y herramientas inspeccionados y en buen estado',
  'EPP certificado, en buen estado y adecuado al riesgo',
  'Trabajos simultáneos o de otras empresas identificados y coordinados',
  'Condiciones ambientales permiten trabajar (viento, UV, temperatura, iluminación)',
  'Carga manual ≤ 25 kg o con ayuda mecánica',
  'Punto de encuentro, vía de evacuación y número de emergencia conocidos',
  'Me encuentro en condiciones para trabajar (sin fatiga, alcohol ni drogas)',
]

/** Check-list de esmeril angular (CL-HER-05). Los marcados con ★ en el original son críticos. */
const ITEMS_ESMERIL = [
  'Operador capacitado y autorizado para usar el equipo',
  'EPP requerido disponible y en uso',
  'Careta facial, lentes, guantes y protección auditiva en uso',
  'Guarda de protección instalada y bien orientada',
  'Mango auxiliar instalado',
  'Cable y enchufe sin cortes, empalmes ni conductores a la vista',
  'Interruptor con traba / hombre muerto funciona correctamente',
  'Carcasa íntegra y tornillería completa',
  'Botón de bloqueo del eje operativo',
  'RPM del disco igual o mayor que las RPM del esmeril',
  'Disco adecuado a la tarea, sin fisuras, seco y vigente',
  'Brida y tuerca de ajuste en buen estado, con llave original',
  'Extintor cercano y área sin material combustible',
  'Biombos o pantallas para proteger a terceros',
]
const CRITICOS_ESMERIL = [0, 1, 3, 4, 5, 6, 9, 10].map((i) => ITEMS_ESMERIL[i])

/** Elementos del check-list R-30-SC-SSOMA. */
const ELEMENTOS_EPP = [
  'Casco de seguridad', 'Barbiquejo', 'Legionario / cubrenuca', 'Lentes de seguridad claros',
  'Lentes de seguridad oscuros', 'Antiparras', 'Careta facial', 'Protector auditivo tipo fono',
  'Protector auditivo tipo tapón', 'Respirador con filtro', 'Mascarilla desechable', 'Guante multiflex',
  'Guante anticorte', 'Guante de cuero', 'Guante de nitrilo', 'Calzado de seguridad', 'Ropa de trabajo / buzo',
  'Chaleco de alta visibilidad', 'Arnés de cuerpo completo', 'Doble estrobo con amortiguador', 'Bloqueador solar FPS 50+',
]

const PELIGROS = [
  'Caída de altura (≥ 1,8 m)', 'Caída al mismo / distinto nivel', 'Caída de objetos / carga suspendida',
  'Golpeado por / contra objetos', 'Atrapamiento', 'Proyección de partículas', 'Contacto con elementos cortantes',
  'Contacto eléctrico', 'Contacto térmico', 'Incendio', 'Ruido', 'Polvo / sílice', 'Productos químicos',
  'Radiación UV solar', 'Manejo manual de carga', 'Atropello / interacción equipo–persona',
]

const CONTROLES = [
  'Eliminar o sustituir tarea / material', 'Resguardos y guardas de máquinas', 'Bloqueo y etiquetado',
  'Segregación y señalización del área', 'Charla 5 min / charla integral', 'Permiso de trabajo crítico',
  'Rigger / señalero', 'Kit antiderrame', 'Extintor en el área',
]

const AHORA = '2026-11-10T09:00:00Z'
const v1 = (campos: Campo[]) => [{ version: 1, fecha: AHORA, autor: 'Santi Consultores', campos }]

/** Los 6 formatos de la Ola 1, ya configurados como casos de prueba del constructor. */
const OLA_1: Formato[] = [
  {
    id: 1, codigo: 'SC-PRP-CHA-01', codigo_ref: 'REG. CHARLA', nombre: 'Charla diaria de 5 minutos', departamento: 'PRP', carpeta_id: 1, ola: 1,
    captura: ['F', 'Fi', 'Fo'], frecuencia: 'DIARIA', hora_limite: '09:00',
    llena: 'Supervisor', firma: '1° cada asistente · 2° supervisor', valida: 'Prevencionista', evidencia: '1 foto grupal',
    estado: 'PUBLICADO',
    versiones: v1([
      { id: 'tema', etiqueta: 'Tema', tipo: 'lista', obligatorio: true, opciones: ['Trabajo en altura', 'Uso de EPP', 'Orden y limpieza', 'Herramientas eléctricas', 'Manejo manual de carga', 'Radiación UV', 'Otro'] },
      { id: 'riesgos', etiqueta: 'Riesgos tratados', tipo: 'texto_largo', obligatorio: false },
      { id: 'medidas', etiqueta: 'Medidas de control', tipo: 'texto_largo', obligatorio: false },
      {
        id: 'asistentes', etiqueta: 'Asistentes', tipo: 'tabla', obligatorio: true, min_filas: 1,
        columnas: [
          { id: 'trabajador', etiqueta: 'Trabajador', tipo: 'trabajador', obligatorio: true },
          { id: 'firma', etiqueta: 'Firma', tipo: 'firma', obligatorio: true },
        ],
      },
      { id: 'foto', etiqueta: 'Foto grupal de la charla', tipo: 'foto', obligatorio: true, min_fotos: 1 },
      { id: 'observaciones', etiqueta: 'Observaciones', tipo: 'texto_largo', obligatorio: false },
      firma('firma_supervisor', 'Firma del supervisor'),
    ]),
  },
  {
    id: 2, codigo: 'SC-PRP-AST-01', codigo_ref: 'AST V002', nombre: 'AST: análisis seguro de trabajo', departamento: 'PRP', carpeta_id: 2, ola: 1,
    captura: ['F', 'Fi'], frecuencia: 'DIARIA', hora_limite: null,
    llena: 'Supervisor', firma: 'Cuadrilla · supervisor', valida: 'Prevencionista', evidencia: 'Firmas de la cuadrilla',
    estado: 'PUBLICADO',
    versiones: v1([
      { id: 'tarea', etiqueta: 'Trabajo / tarea', tipo: 'texto', obligatorio: true },
      { id: 'lugar', etiqueta: 'Área / lugar específico', tipo: 'texto', obligatorio: true },
      { id: 'pts', etiqueta: 'PTS / procedimiento N°', tipo: 'texto', obligatorio: false },
      { id: 'tipo_ast', etiqueta: 'Tipo de AST', tipo: 'lista', obligatorio: true, opciones: ['Nueva', 'Revisión por cambio de condiciones'] },
      {
        id: 'verificacion', etiqueta: 'Verificación previa', tipo: 'sna', obligatorio: true, no_exige_evidencia: true,
        ayuda: 'Si alguna respuesta es NO, la tarea no se inicia hasta corregirla.',
        items: VERIFICACION_AST, criticos: VERIFICACION_AST,
      },
      { id: 'peligros', etiqueta: 'Peligros y riesgos presentes', tipo: 'checklist', obligatorio: true, opciones: PELIGROS },
      { id: 'controles', etiqueta: 'Medidas de control', tipo: 'checklist', obligatorio: true, opciones: CONTROLES },
      {
        id: 'pasos', etiqueta: 'Paso a paso de la tarea', tipo: 'tabla', obligatorio: true, min_filas: 1,
        columnas: [
          { id: 'paso', etiqueta: 'Paso', tipo: 'texto', obligatorio: true },
          { id: 'riesgo', etiqueta: 'Riesgo', tipo: 'texto', obligatorio: true },
          { id: 'control', etiqueta: 'Control', tipo: 'texto', obligatorio: true },
        ],
      },
      {
        id: 'cuadrilla', etiqueta: 'Cuadrilla', tipo: 'tabla', obligatorio: true, min_filas: 1,
        columnas: [
          { id: 'trabajador', etiqueta: 'Trabajador', tipo: 'trabajador', obligatorio: true },
          { id: 'firma', etiqueta: 'Firma', tipo: 'firma', obligatorio: true },
        ],
      },
      firma('firma_supervisor', 'Firma del supervisor'),
    ]),
  },
  {
    id: 3, codigo: 'SC-PRP-CHK-01', codigo_ref: 'CL-HER-05', nombre: 'Check-list pre-uso: esmeril angular', departamento: 'PRP', carpeta_id: 3, ola: 1,
    captura: ['F', 'Fo'], frecuencia: 'DIARIA', hora_limite: null,
    llena: 'Trabajador / supervisor', firma: '—', valida: 'Supervisor', evidencia: 'Foto si un ítem es No',
    estado: 'PUBLICADO',
    versiones: v1([
      { id: 'equipo', etiqueta: 'Código del equipo', tipo: 'texto', obligatorio: true },
      { id: 'marca', etiqueta: 'Marca / modelo', tipo: 'texto', obligatorio: false },
      { id: 'operador', etiqueta: 'Operador', tipo: 'trabajador', obligatorio: true },
      {
        id: 'verificacion', etiqueta: 'Verificación del equipo', tipo: 'sna', obligatorio: true, no_exige_evidencia: true,
        ayuda: 'Ítem ★ en NO: el equipo queda fuera de servicio (tarjeta roja).',
        items: ITEMS_ESMERIL, criticos: CRITICOS_ESMERIL,
      },
      { id: 'observaciones', etiqueta: 'Observaciones', tipo: 'texto_largo', obligatorio: false },
    ]),
  },
  {
    id: 4, codigo: 'SC-PRP-EPP-01', codigo_ref: 'R-30-SC-SSOMA', nombre: 'Registro de entrega de EPP', departamento: 'PRP', carpeta_id: 4, ola: 1,
    captura: ['F', 'Fi'], frecuencia: 'POR_EVENTO', hora_limite: null,
    llena: 'Prevencionista', firma: 'Trabajador · prevencionista', valida: 'Prevencionista', evidencia: 'Firma del trabajador',
    estado: 'PUBLICADO',
    versiones: v1([
      { id: 'trabajador', etiqueta: 'Trabajador', tipo: 'trabajador', obligatorio: true },
      { id: 'motivo', etiqueta: 'Motivo de la entrega', tipo: 'lista', obligatorio: true, opciones: ['Ingreso', 'Reposición por desgaste', 'Pérdida', 'Cambio de talla'] },
      {
        id: 'items', etiqueta: 'Elementos entregados', tipo: 'tabla', obligatorio: true, min_filas: 1,
        columnas: [
          { id: 'elemento', etiqueta: 'Elemento', tipo: 'lista', obligatorio: true, opciones: ELEMENTOS_EPP },
          { id: 'cantidad', etiqueta: 'Cantidad', tipo: 'numero', obligatorio: true, min: 1, max: 20 },
          { id: 'reposicion', etiqueta: 'Fecha de reposición', tipo: 'fecha', obligatorio: false },
        ],
      },
      firma('firma_trabajador', 'Firma del trabajador'),
      firma('firma_prevencionista', 'Firma del prevencionista'),
    ]),
  },
  {
    id: 5, codigo: 'SC-RRHH-ASI-01', nombre: 'Registro diario de asistencia en faena', departamento: 'RRHH', carpeta_id: 8, ola: 1,
    captura: ['F', 'Fi'], frecuencia: 'DIARIA', hora_limite: '10:00',
    llena: 'Supervisor', firma: 'Trabajador', valida: 'Administrador del cliente', evidencia: 'Firma de cada presente',
    estado: 'PUBLICADO',
    versiones: v1([
      { id: 'turno', etiqueta: 'Turno', tipo: 'lista', obligatorio: true, opciones: ['Día', 'Noche'] },
      {
        id: 'asistencia', etiqueta: 'Nómina del servicio', tipo: 'tabla', obligatorio: true, min_filas: 1, precargar_nomina: true,
        columnas: [
          { id: 'trabajador', etiqueta: 'Trabajador', tipo: 'trabajador', obligatorio: true },
          { id: 'estado', etiqueta: 'Asistencia', tipo: 'lista', obligatorio: true, opciones: ['Presente', 'Ausente', 'Licencia', 'Permiso'] },
          { id: 'hora', etiqueta: 'Hora de ingreso', tipo: 'hora', obligatorio: false },
          { id: 'firma', etiqueta: 'Firma', tipo: 'firma', obligatorio: false },
        ],
      },
    ]),
  },
  {
    id: 6, codigo: 'SC-OPE-RDA-01', nombre: 'Reporte diario de actividades y avance', departamento: 'OPE', carpeta_id: 12, ola: 1,
    captura: ['F', 'Fo'], frecuencia: 'DIARIA', hora_limite: '20:00',
    llena: 'Supervisor', firma: 'Supervisor', valida: 'Administrador del cliente', evidencia: 'Mínimo 2 fotos del avance',
    estado: 'PUBLICADO',
    versiones: v1([
      { id: 'actividades', etiqueta: 'Actividades realizadas', tipo: 'texto_largo', obligatorio: true },
      { id: 'avance', etiqueta: 'Avance del día (%)', tipo: 'numero', obligatorio: true, min: 0, max: 100 },
      { id: 'dotacion', etiqueta: 'Dotación en faena', tipo: 'numero', obligatorio: true, min: 0, max: 500 },
      { id: 'clima', etiqueta: 'Condiciones del día', tipo: 'lista', obligatorio: false, opciones: ['Normales', 'Viento', 'Lluvia', 'Calor extremo', 'Nieve'] },
      { id: 'incidentes', etiqueta: '¿Hubo incidentes o hallazgos?', tipo: 'lista', obligatorio: true, opciones: ['No', 'Sí'] },
      { id: 'fotos', etiqueta: 'Fotos del avance', tipo: 'foto', obligatorio: true, min_fotos: 2 },
      { id: 'adjunto', etiqueta: 'Adjunto (opcional)', tipo: 'adjunto', obligatorio: false },
      firma('firma_supervisor', 'Firma del supervisor'),
    ]),
  },
]

type Basico = [string, string, Formato['departamento'], number, 2 | 3, Formato['captura'], Formato['frecuencia'], string]

/**
 * HR-15: inspección de área con preguntas **provisorias, de prueba**, mientras la clienta entrega las definitivas
 * (iguales a `semilla_pauta.json`). Sin ítems críticos: un NO deja el registro observado y exige observación y foto.
 */
const CONDICIONES_INSPECCION = [
  'Orden y aseo del área de trabajo',
  'Vías de tránsito y salidas de emergencia despejadas y señalizadas',
  'Iluminación y ventilación adecuadas',
  'Extintores accesibles, señalizados y con carga vigente',
  'Botiquín y lavaojos disponibles',
  'Tableros eléctricos cerrados, rotulados y con protección diferencial',
  'Extensiones y cables sin daños ni empalmes',
  'Trabajos en altura con barandas, línea de vida o arnés',
  'Sustancias peligrosas rotuladas y con su hoja de datos de seguridad (HDS)',
  'Señalización de riesgos y de uso obligatorio de EPP',
  'Personal usando el EPP requerido',
  'Herramientas y equipos en buen estado',
  'Residuos segregados en contenedores rotulados',
]
const INSPECCION: Partial<Formato> = {
  firma: 'Supervisor / prevencionista', valida: 'Prevencionista', evidencia: 'Foto si un ítem es No', estado: 'PUBLICADO',
  versiones: [{
    version: 1, fecha: '2026-12-20T09:00:00Z', autor: 'Santi Consultores (preguntas de prueba)',
    campos: [
      { id: 'area', etiqueta: 'Área o sector inspeccionado', tipo: 'texto', obligatorio: true },
      { id: 'motivo', etiqueta: 'Tipo de inspección', tipo: 'lista', obligatorio: true,
        opciones: ['Planificada (semanal)', 'Seguimiento de un hallazgo anterior', 'Solicitada por el mandante'] },
      { id: 'condiciones', etiqueta: 'Condiciones del área', tipo: 'sna', obligatorio: true, no_exige_evidencia: true,
        ayuda: 'Si un ítem queda en NO, describe el hallazgo y agrega una foto.', items: CONDICIONES_INSPECCION },
      { id: 'medidas', etiqueta: 'Medidas correctivas, responsable y plazo', tipo: 'texto_largo', obligatorio: false },
      { id: 'fotos', etiqueta: 'Fotos generales del área', tipo: 'foto', obligatorio: false },
      firma('firma_inspector', 'Firma de quien inspecciona'),
    ],
  }],
}

/** Olas 2 y 3: quedan en el inventario sin configurar (salvo la inspección, HR-15); se cargan después con el constructor. */
const OLAS_2_Y_3: Basico[] = [
  ['SC-PRP-INS-01', 'Inspección de área y condiciones de trabajo', 'PRP', 3, 2, ['F', 'Fo'], 'SEMANAL', 'Supervisor / prevencionista'],
  ['SC-PRP-PTC-01', 'Permiso de trabajo crítico', 'PRP', 5, 2, ['F', 'Fi', 'Fo'], 'POR_TAREA', 'Supervisor / prevencionista'],
  ['SC-PRP-TCP-01', 'Toma de conocimiento de PTS, PTSE y MIPER', 'PRP', 6, 2, ['F', 'Fi'], 'POR_EVENTO', 'Trabajadores'],
  ['SC-PRP-CAP-01', 'Registro de capacitación con evaluación', 'PRP', 6, 2, ['F', 'Fi', 'E'], 'SEGUN_PROGRAMA', 'Relator / asistentes'],
  ['SC-PRP-DAS-01', 'Derecho a Saber (DS 44)', 'PRP', 6, 2, ['F', 'Fi'], 'POR_INGRESO', 'Prevencionista / trabajador'],
  ['SC-PRP-INC-01', 'Reporte inicial de incidente o accidente', 'PRP', 7, 2, ['F', 'Fo'], 'POR_EVENTO', 'Quien detecta / supervisor'],
  ['SC-PRP-HAL-01', 'Reporte de hallazgo o condición insegura', 'PRP', 7, 3, ['F', 'Fo'], 'POR_EVENTO', 'Cualquier usuario'],
  ['SC-PRP-CHV-01', 'Check-list pre-uso de equipos y vehículos', 'PRP', 3, 3, ['F', 'Fo'], 'DIARIA', 'Operador'],
  ['SC-RRHH-ACU-01', 'Acuse de recibo de documentos', 'RRHH', 9, 2, ['F', 'Fi'], 'POR_EVENTO', 'Trabajador'],
  ['SC-RRHH-SVP-01', 'Solicitud de vacaciones o permiso', 'RRHH', 9, 2, ['F', 'Fi'], 'POR_EVENTO', 'Trabajador / jefatura'],
  ['SC-RRHH-ING-01', 'Check-list de carpeta de ingreso del trabajador', 'RRHH', 10, 2, ['F', 'E'], 'POR_INGRESO', 'RRHH'],
  ['SC-RRHH-AMO-01', 'Registro de conversación o amonestación', 'RRHH', 9, 3, ['F', 'Fi'], 'POR_EVENTO', 'Jefatura / trabajador'],
  ['SC-RRHH-MEN-01', 'Control documental mensual (liquidaciones, Previred, F30 y F30-1)', 'RRHH', 11, 3, ['E'], 'MENSUAL', 'RRHH / administración'],
  ['SC-OPE-FOT-01', 'Registro fotográfico antes, durante y después', 'OPE', 13, 2, ['Fo'], 'POR_TAREA', 'Supervisor'],
  ['SC-OPE-HER-01', 'Control de herramientas y equipos en faena', 'OPE', 14, 3, ['F'], 'SEMANAL', 'Supervisor / bodega'],
  ['SC-OPE-ACT-01', 'Acta de entrega y recepción de trabajo', 'OPE', 14, 3, ['F', 'Fi', 'Fo'], 'POR_TAREA', 'Supervisor / mandante'],
  ['SC-ADM-ACR-01', 'Check-list de acreditación ante mandante', 'ADM', 15, 2, ['F', 'E'], 'POR_SERVICIO', 'Administración'],
  ['SC-ADM-REN-01', 'Rendición de gastos con respaldo', 'ADM', 16, 3, ['F', 'E', 'Fo'], 'SEMANAL', 'Supervisor / administración'],
]

export function formatosIniciales(): Formato[] {
  const resto: Formato[] = OLAS_2_Y_3.map(([codigo, nombre, departamento, carpeta_id, ola, captura, frecuencia, llena], i) => ({
    id: 7 + i, codigo, nombre, departamento, carpeta_id, ola, captura, frecuencia, hora_limite: null,
    llena, firma: '', valida: '', evidencia: '', estado: 'SIN_CONFIGURAR' as const, versiones: [],
    ...(codigo === 'SC-PRP-INS-01' ? INSPECCION : {}),
  }))
  // Copia profunda para que cada instancia de la API mock parta del mismo estado.
  return structuredClone([...OLA_1, ...resto])
}
