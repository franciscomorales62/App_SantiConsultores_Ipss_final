// Datos ficticios (pauta, etapa 0: 3 clientes y 20 trabajadores ficticios).
// No contienen información real de personas ni empresas.
import type { Capacitacion, Documento, Empresa, Servicio, TipoDocumento, Trabajador, Usuario } from '../../types'

export const CLAVE_DEMO = 'demo1234'
/** Clave con que parte una cuenta nueva; se cambia en el primer ingreso. */
export const CLAVE_INICIAL = '1234'

/** RUT de la empresa con que inicia sesión cada cuenta de cliente (las de Santi Consultores no lo usan). */
export const RUT_EMPRESA_DEMO: Record<string, string> = {
  'admin@andinos.cl': '76.543.210-3', 'supervisor@andinos.cl': '76.543.210-3', 'prevencion@andinos.cl': '76.543.210-3',
  'trabajador@andinos.cl': '76.543.210-3', 'revisor@andinos.cl': '76.543.210-3', 'admin@smnorte.cl': '77.123.456-9',
}

export const empresasIniciales: Empresa[] = [
  { id: 1, nombre: 'Montajes Andinos SpA', rut: '76.543.210-3', correo: 'contacto@montajesandinos.cl', telefono: '+56 9 1111 2222', activo: true, fecha_creacion: '2026-11-11T10:00:00Z' },
  { id: 2, nombre: 'Servicios Mineros del Norte Ltda.', rut: '77.123.456-9', correo: 'rrhh@smnorte.cl', telefono: '+56 9 3333 4444', activo: true, fecha_creacion: '2026-11-11T10:05:00Z' },
  { id: 3, nombre: 'Transportes Cordillera SpA', rut: '78.900.100-6', correo: 'admin@tcordillera.cl', telefono: '+56 9 5555 6666', activo: false, fecha_creacion: '2026-11-12T09:30:00Z' },
]

export const serviciosIniciales: Servicio[] = [
  { id: 1, empresa_id: 1, nombre: 'Montaje estructural Galpón 3', mandante: 'Minera Ficticia Uno', lugar: 'Planta Aguas Blancas', fecha_inicio: '2026-10-01', fecha_termino: '2027-03-31', activa: true },
  { id: 2, empresa_id: 2, nombre: 'Mantención planta chancado', mandante: 'Minera Ficticia Dos', lugar: 'Planta concentradora', fecha_inicio: '2026-09-15', fecha_termino: null, activa: true },
  { id: 3, empresa_id: 3, nombre: 'Transporte de personal', mandante: 'Minera Ficticia Uno', lugar: 'Ruta Calama – faena', fecha_inicio: '2026-11-01', fecha_termino: null, activa: true },
]

const NOMBRES = [
  'Pedro Rojas', 'Luis Muñoz', 'Carlos Soto', 'Jorge Díaz', 'Andrés Pérez', 'Felipe Vega', 'Rodrigo Silva', 'Matías Castro',
  'Sebastián Reyes', 'Cristián Fuentes', 'Diego Torres', 'Javier Araya', 'Tomás Flores', 'Nicolás Espinoza', 'Camila Morales',
  'Valentina Herrera', 'Francisca Núñez', 'Ignacio Contreras', 'Benjamín Sepúlveda', 'Gabriel Tapia',
]
const CARGOS = ['Maestro mayor', 'Soldador', 'Ayudante', 'Rigger', 'Operador', 'Electricista', 'Jornal']

/** RUT ficticio con dígito verificador válido. */
function rutFicticio(cuerpo: number): string {
  let suma = 0, m = 2
  for (const d of String(cuerpo).split('').reverse()) { suma += Number(d) * m; m = m === 7 ? 2 : m + 1 }
  const r = 11 - (suma % 11)
  const dv = r === 11 ? '0' : r === 10 ? 'K' : String(r)
  return `${String(cuerpo).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`
}

/**
 * 20 trabajadores: 12 en el servicio 1, 6 en el 2 y 2 en el 3.
 * Pedro Rojas tiene el mismo RUT que la cuenta trabajador@andinos.cl: así se vincula su cuenta con su ficha (HR-04).
 */
export const trabajadoresIniciales: Trabajador[] = NOMBRES.map((nombre, i) => {
  const servicio_id = i < 12 ? 1 : i < 18 ? 2 : 3
  const rut = i === 0 ? '16.789.012-1' : rutFicticio(15000000 + i * 137911)
  return { id: i + 1, empresa_id: servicio_id, servicio_id, nombre, rut, cargo: CARGOS[i % CARGOS.length], activo: true }
})

export const usuariosIniciales: Usuario[] = [
  { id: 1, nombre: 'Admin Santi', correo: 'admin@santi.cl', rut: '12.345.678-5', rol: 'SUPER_ADMIN', empresa_id: null, activo: true },
  { id: 2, nombre: 'Admin Andinos', correo: 'admin@andinos.cl', rut: '13.456.789-9', rol: 'ADMIN_CLIENTE', empresa_id: 1, activo: true },
  { id: 3, nombre: 'Supervisor Andinos', correo: 'supervisor@andinos.cl', rut: '14.567.890-0', rol: 'SUPERVISOR', empresa_id: 1, servicio_id: 1, activo: true },
  { id: 4, nombre: 'Prevencionista Andinos', correo: 'prevencion@andinos.cl', rut: '15.678.901-1', rol: 'PREVENCIONISTA', empresa_id: 1, servicio_id: 1, activo: true },
  { id: 5, nombre: 'Pedro Rojas', correo: 'trabajador@andinos.cl', rut: '16.789.012-1', rol: 'TRABAJADOR', empresa_id: 1, servicio_id: 1, activo: true },
  { id: 6, nombre: 'Revisor Mandante', correo: 'revisor@andinos.cl', rut: '17.890.123-0', rol: 'REVISOR', empresa_id: 1, servicio_id: 1, activo: true },
  { id: 7, nombre: 'Admin Norte', correo: 'admin@smnorte.cl', rut: '18.901.234-9', rol: 'ADMIN_CLIENTE', empresa_id: 2, activo: true },
  // La misma prevencionista presta servicios a dos empresas: al ingresar elige a cuál entrar.
  { id: 8, nombre: 'Prevencionista Andinos', correo: 'prevencion@andinos.cl', rut: '15.678.901-1', rol: 'PREVENCIONISTA', empresa_id: 2, activo: true },
]

/** Genera fechas relativas a hoy para que los estados (vigente, por vencer…) se vean siempre. */
function enDias(dias: number): string {
  const d = new Date()
  d.setDate(d.getDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** RF_07 CA1 (HR-07): catálogo global de tipos de documento de la demo (base legal común y tipos adicionales). */
export function tiposDocumentoIniciales(): TipoDocumento[] {
  const tipos: [string, TipoDocumento['departamento'], boolean][] = [
    ['F30', 'ADM', true], ['Seguro', 'ADM', true], ['RIOHS', 'PRP', true], ['Certificado', 'ADM', false],
    ['Contrato', 'RRHH', false], ['Remuneraciones', 'RRHH', false], ['Examen', 'PRP', true],
    ['Capacitación', 'PRP', false], ['Plan', 'OPE', false],
  ]
  return tipos.map(([nombre, departamento, base_legal], i) => ({
    id: i + 1, nombre, departamento, obligatorio: true, vigencia_dias: null, base_legal, requiere_aprobacion: false, activo: true,
    // HR-11: el examen se exige a cada trabajador asignado a una faena; los demás son documentos de la empresa.
    por_trabajador: nombre === 'Examen',
  }))
}

/** Sin `estado`: lo calcula el mock en cada lectura, como el servidor (HR-09). */
export function documentosIniciales(): Omit<Documento, 'estado'>[] {
  return [
    { id: 1, empresa_id: 1, nombre: 'Contrato de trabajo', departamento: 'RRHH', tipo: 'Contrato', carpeta: 'Carpeta de ingreso', trabajador: 'Pedro Rojas', fecha_carga: enDias(-120), fecha_vencimiento: null, obligatorio: true },
    { id: 2, empresa_id: 1, nombre: 'Examen preocupacional', tipo: 'Examen', departamento: 'PRP', carpeta: 'Capacitación', trabajador: 'Pedro Rojas', fecha_carga: enDias(-200), fecha_vencimiento: enDias(15), obligatorio: true },
    { id: 3, empresa_id: 1, nombre: 'SC-PRP-EPP-01 · Entrega de EPP', tipo: 'Registro', departamento: 'PRP', carpeta: 'EPP', trabajador: 'Pedro Rojas', fecha_carga: enDias(-30), fecha_vencimiento: enDias(150), obligatorio: true },
    { id: 4, empresa_id: 1, nombre: 'Inducción ODI / Derecho a Saber', tipo: 'Capacitación', departamento: 'PRP', carpeta: 'Capacitación', trabajador: 'Luis Muñoz', fecha_carga: enDias(-400), fecha_vencimiento: enDias(-5), obligatorio: true },
    { id: 5, empresa_id: 1, nombre: 'Liquidación de sueldo', tipo: 'Remuneraciones', departamento: 'RRHH', carpeta: 'Control documental mensual', trabajador: 'Luis Muñoz', fecha_carga: null, fecha_vencimiento: null, obligatorio: true },
    { id: 6, empresa_id: 1, nombre: 'Certificado F30-1', tipo: 'Certificado', departamento: 'ADM', carpeta: 'Acreditación', trabajador: '—', fecha_carga: enDias(-10), fecha_vencimiento: enDias(20), obligatorio: true },
    { id: 7, empresa_id: 1, nombre: 'Plan de faena', tipo: 'Plan', departamento: 'OPE', carpeta: 'Reportes diarios', trabajador: '—', fecha_carga: enDias(-60), fecha_vencimiento: enDias(300), obligatorio: false, servicio_id: 1 },
    { id: 8, empresa_id: 2, nombre: 'Contrato de trabajo', departamento: 'RRHH', tipo: 'Contrato', carpeta: 'Carpeta de ingreso', trabajador: 'Javier Araya', fecha_carga: enDias(-90), fecha_vencimiento: null, obligatorio: true },
    { id: 9, empresa_id: 2, nombre: 'Examen preocupacional', tipo: 'Examen', departamento: 'PRP', carpeta: 'Capacitación', trabajador: 'Javier Araya', fecha_carga: enDias(-100), fecha_vencimiento: enDias(200), obligatorio: true },
  ]
}

/** RF_09 (HR-37): capacitación de ejemplo de la demo, con su prueba. */
export function capacitacionesIniciales(): Omit<Capacitacion, 'material' | 'puede_editar'>[] {
  return [{
    id: 1, empresa_id: 1, titulo: 'Trabajo seguro en altura', tipo: 'CAPACITACION', material_id: null, puntaje_minimo: 70, activa: true,
    creada_por: 'Santi Consultores',
    contenido: 'Se considera trabajo en altura el que se realiza a 1,8 m o más.\nAntes de subir se revisan el arnés, las líneas de vida y el punto de anclaje.\nSi el equipo está dañado, la tarea no se inicia y se avisa al supervisor.',
    preguntas: [
      { enunciado: '¿Desde qué altura se considera trabajo en altura?', opciones: ['1,0 m', '1,8 m', '3,0 m'], correcta: 1 },
      { enunciado: '¿Cuándo se revisa el arnés?', opciones: ['Antes de cada uso', 'Una vez al año', 'Solo si se cae'], correcta: 0 },
      { enunciado: 'Si la línea de vida está dañada, ¿qué se hace?', opciones: ['Se usa con cuidado', 'No se inicia la tarea y se avisa al supervisor'], correcta: 1 },
    ],
  }]
}
