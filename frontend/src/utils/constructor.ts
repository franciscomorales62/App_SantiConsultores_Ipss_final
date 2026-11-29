// Reglas del constructor de formatos: crear y ordenar campos, validar la configuración y versionar.
import type { Campo, Formato, TipoCampo } from '../types'

export const NOMBRE_TIPO: Record<TipoCampo, string> = {
  texto: 'Texto corto',
  texto_largo: 'Texto largo',
  numero: 'Número',
  fecha: 'Fecha',
  hora: 'Hora',
  lista: 'Lista desplegable',
  sna: 'Sí / No / N.A.',
  checklist: 'Check-list (varias opciones)',
  foto: 'Foto',
  firma: 'Firma en pantalla',
  adjunto: 'Adjunto',
  trabajador: 'Trabajador de la nómina',
  tabla: 'Tabla repetible',
  escaneo: 'Escaneo de documento',
}

/** Tipos que se pueden usar como columna de una tabla repetible. */
export const TIPOS_COLUMNA: TipoCampo[] = ['texto', 'numero', 'fecha', 'hora', 'lista', 'trabajador', 'firma']

/** Patrón SC-[ÁREA]-[TIPO]-[N°] de la pauta. */
export const PATRON_CODIGO = /^SC-(PRP|RRHH|OPE|ADM)-[A-Z]{3}-\d{2}$/

export function idDesdeEtiqueta(etiqueta: string, existentes: string[]): string {
  const base =
    etiqueta
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 30) || 'campo'
  let id = base
  let n = 2
  while (existentes.includes(id)) id = `${base}_${n++}`
  return id
}

export function crearCampo(tipo: TipoCampo, existentes: string[]): Campo {
  const etiqueta = NOMBRE_TIPO[tipo]
  const campo: Campo = { id: idDesdeEtiqueta(etiqueta, existentes), etiqueta, tipo, obligatorio: false }
  if (tipo === 'lista' || tipo === 'checklist') campo.opciones = ['Opción 1', 'Opción 2']
  if (tipo === 'sna') campo.items = ['Ítem 1']
  if (tipo === 'foto' || tipo === 'escaneo') campo.min_fotos = 1
  if (tipo === 'tabla') {
    campo.columnas = [{ id: 'trabajador', etiqueta: 'Trabajador', tipo: 'trabajador', obligatorio: true }]
    campo.min_filas = 1
  }
  return campo
}

export function moverCampo(campos: Campo[], indice: number, delta: -1 | 1): Campo[] {
  const destino = indice + delta
  if (destino < 0 || destino >= campos.length) return campos
  const copia = [...campos]
  ;[copia[indice], copia[destino]] = [copia[destino], copia[indice]]
  return copia
}

/** Errores que impiden guardar una versión del formato. */
export function validarConfiguracion(f: Pick<Formato, 'codigo' | 'nombre'>, campos: Campo[]): string[] {
  const errores: string[] = []
  if (!PATRON_CODIGO.test(f.codigo)) errores.push('El código debe seguir el patrón SC-[ÁREA]-[TIPO]-[N°], por ejemplo SC-PRP-CHA-01')
  if (!f.nombre.trim()) errores.push('El formato necesita un nombre')
  if (campos.length === 0) errores.push('Agrega al menos un campo')
  const ids = new Set<string>()
  for (const c of campos) {
    const nombre = c.etiqueta.trim() || '(sin nombre)'
    if (!c.etiqueta.trim()) errores.push('Hay un campo sin etiqueta')
    if (ids.has(c.id)) errores.push(`El identificador "${c.id}" está repetido`)
    ids.add(c.id)
    if ((c.tipo === 'lista' || c.tipo === 'checklist') && !(c.opciones ?? []).some((o) => o.trim())) errores.push(`"${nombre}" necesita opciones`)
    if (c.tipo === 'sna' && !(c.items ?? []).some((o) => o.trim())) errores.push(`"${nombre}" necesita al menos un ítem`)
    if (c.tipo === 'tabla' && !(c.columnas ?? []).length) errores.push(`"${nombre}" necesita columnas`)
    if (c.tipo === 'numero' && c.min !== undefined && c.max !== undefined && c.min > c.max) errores.push(`"${nombre}": el mínimo es mayor que el máximo`)
  }
  return errores
}

export function versionActual(f: Formato) {
  return f.versiones[f.versiones.length - 1] ?? null
}

/** Al modificar un formato se crea una versión nueva; las anteriores se conservan. */
export function agregarVersion(f: Formato, campos: Campo[], autor: string, fecha = new Date().toISOString()): Formato {
  const numero = (versionActual(f)?.version ?? 0) + 1
  return {
    ...f,
    estado: f.estado === 'SIN_CONFIGURAR' ? 'BORRADOR' : f.estado,
    versiones: [...f.versiones, { version: numero, fecha, autor, campos: structuredClone(campos) }],
  }
}

/** Convierte un texto con una opción por línea en lista (y al revés). */
export const lineas = {
  aLista: (texto: string) => texto.split('\n').map((l) => l.trim()).filter(Boolean),
  aTexto: (lista?: string[]) => (lista ?? []).join('\n'),
}
