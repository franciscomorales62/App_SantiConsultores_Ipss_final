// Motor de reglas de los formatos (pauta SC-PAU-APP-01, sección 4 "Reglas del formato").
// Funciones puras: reciben la configuración del formato y los valores, y devuelven errores.
// No dependen de React, por eso se prueban de forma aislada.
import type { Campo, ValorCampo } from '../types'

export type Respuesta = 'SI' | 'NO' | 'NA'
export type Valores = Record<string, ValorCampo>
export type Errores = Record<string, string>

/** RF_10 CA2 (HR-19): la celda de firma cuyo trabajador firmará después, desde su sesión. Igual en `reglas.py`. */
export const FIRMA_PENDIENTE = 'PENDIENTE_SESION'

/** Celdas con firma pendiente: tabla, fila, etiqueta de la tabla e id del trabajador (como `filas_con_firma_pendiente`). */
export function filasConFirmaPendiente(campos: Campo[], valores: Valores) {
  const pendientes: { campo: string; etiqueta: string; fila: number; trabajador: string | null }[] = []
  for (const campo of campos) {
    if (campo.tipo !== 'tabla') continue
    const colTrab = (campo.columnas ?? []).find((c) => c.tipo === 'trabajador')?.id
    const filas = (Array.isArray(valores[campo.id]) ? valores[campo.id] : []) as Record<string, ValorCampo>[]
    filas.forEach((fila, i) => {
      if ((campo.columnas ?? []).some((c) => c.tipo === 'firma' && fila[c.id] === FIRMA_PENDIENTE)) {
        pendientes.push({ campo: campo.id, etiqueta: campo.etiqueta, fila: i, trabajador: colTrab && fila[colTrab] ? String(fila[colTrab]) : null })
      }
    })
  }
  return pendientes
}

export const clave = {
  obs: (id: string) => `${id}__obs`,
  fotos: (id: string) => `${id}__fotos`,
}

export function estaVacio(campo: Campo, valor: ValorCampo | undefined): boolean {
  if (valor === undefined || valor === null || valor === '') return true
  if (Array.isArray(valor)) return valor.length === 0
  if (campo.tipo === 'sna' && typeof valor === 'object') {
    const r = valor as Record<string, Respuesta>
    return (campo.items ?? []).some((item) => !r[item])
  }
  return false
}

function validarSimple(campo: Campo, valor: ValorCampo | undefined): string | null {
  if (campo.obligatorio && estaVacio(campo, valor)) {
    return campo.tipo === 'sna' ? 'Responde todos los ítems' : campo.tipo === 'firma' ? 'Falta la firma' : 'Campo obligatorio'
  }
  if (campo.tipo === 'numero' && valor !== null && valor !== undefined && valor !== '') {
    const n = Number(valor)
    if (Number.isNaN(n)) return 'Debe ser un número'
    if (campo.min !== undefined && n < campo.min) return `Mínimo ${campo.min}`
    if (campo.max !== undefined && n > campo.max) return `Máximo ${campo.max}`
  }
  if ((campo.tipo === 'foto' || campo.tipo === 'escaneo') && campo.min_fotos && !estaVacio(campo, valor)) {
    const n = Array.isArray(valor) ? valor.length : 0
    if (n < campo.min_fotos) return campo.tipo === 'escaneo' ? `Se requieren al menos ${campo.min_fotos} documentos` : `Se requieren al menos ${campo.min_fotos} fotos`
  }
  return null
}

/** Ítems respondidos con NO en un campo Sí/No/N.A. */
export function itemsEnNo(valor: ValorCampo | undefined): string[] {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return []
  return Object.entries(valor as Record<string, Respuesta>).filter(([, r]) => r === 'NO').map(([i]) => i)
}

/**
 * Valida un registro completo contra la versión del formato.
 * Devuelve un error por id de campo (o `<tabla>.<fila>.<columna>` dentro de tablas).
 */
export function validarRegistro(campos: Campo[], valores: Valores): Errores {
  const errores: Errores = {}

  for (const campo of campos) {
    const valor = valores[campo.id]

    if (campo.tipo === 'tabla') {
      const filas = (Array.isArray(valor) ? valor : []) as Record<string, ValorCampo>[]
      const min = campo.min_filas ?? (campo.obligatorio ? 1 : 0)
      if (filas.length < min) errores[campo.id] = min === 1 ? 'Agrega al menos una fila' : `Agrega al menos ${min} filas`
      const vistos = new Set<string>()
      const colTrab = (campo.columnas ?? []).find((c) => c.tipo === 'trabajador')?.id
      filas.forEach((fila, i) => {
        // RF_10 CA3 (HR-17): una firma sin trabajador en su fila no identifica a nadie. Misma regla en el backend.
        const t = colTrab ? fila[colTrab] : undefined
        if (colTrab && (t === null || t === undefined || t === '') &&
            (campo.columnas ?? []).some((c) => c.tipo === 'firma' && fila[c.id])) {
          errores[`${campo.id}.${i}.${colTrab}`] = 'Elige al trabajador que firma en esta fila'
        }
        for (const col of campo.columnas ?? []) {
          // HR-19: la firma pendiente solo vale en una fila con trabajador (que tenga cuenta lo revisa el servidor).
          let e = col.tipo === 'firma' && fila[col.id] === FIRMA_PENDIENTE
            ? (colTrab ? null : 'Esta firma no puede quedar pendiente')
            : validarSimple(col, fila[col.id])
          // Cada trabajador firma una sola vez por tabla (lista de asistentes). Misma regla en el backend.
          const v = fila[col.id]
          if (!e && col.tipo === 'trabajador' && v !== null && v !== undefined && v !== '') {
            const k = `${col.id}:${String(v)}`
            if (vistos.has(k)) e = 'Este trabajador ya está en la lista'
            vistos.add(k)
          }
          if (e) errores[`${campo.id}.${i}.${col.id}`] ??= e
        }
      })
      continue
    }

    const e = validarSimple(campo, valor)
    if (e) errores[campo.id] = e

    // Regla de la pauta: si una respuesta es "No", exigir foto y observación.
    if (campo.tipo === 'sna' && campo.no_exige_evidencia && itemsEnNo(valor).length > 0) {
      const obs = valores[clave.obs(campo.id)]
      const fotos = valores[clave.fotos(campo.id)]
      if (!obs || String(obs).trim() === '') errores[clave.obs(campo.id)] = 'Hay ítems en NO: describe la observación'
      if (!Array.isArray(fotos) || fotos.length === 0) errores[clave.fotos(campo.id)] = 'Hay ítems en NO: agrega una foto de evidencia'
    }
  }
  return errores
}

export type Resultado = 'APTO' | 'OBS' | 'NO_APTO'

/** Resultado de un check-list (CL-HER-05): un crítico en NO deja el equipo fuera de servicio. */
export function resultadoChecklist(campo: Campo, valor: ValorCampo | undefined): Resultado {
  const enNo = itemsEnNo(valor)
  if (enNo.some((i) => campo.criticos?.includes(i))) return 'NO_APTO'
  return enNo.length > 0 ? 'OBS' : 'APTO'
}

/**
 * RF_08 CA5 (HR-14): pregunta de aptitud del AST. Un ítem crítico en NO deja todo el registro NO APTO (misma regla
 * que `operacion/reglas.py`); solo los formatos con esta pregunta avisan al prevencionista.
 */
export const PREGUNTA_APTITUD = 'Me encuentro en condiciones para trabajar (sin fatiga, alcohol ni drogas)'

/** Resultado de todos los campos Sí/No/N.A. del registro, o null si el formato no tiene. */
export function resultadoRegistro(campos: Campo[], valores: Record<string, ValorCampo>): { resultado: Resultado; criticos: string[] } | null {
  const sna = campos.filter((c) => c.tipo === 'sna')
  if (!sna.length) return null
  let conNo = false
  const criticos: string[] = []
  for (const c of sna) {
    const enNo = itemsEnNo(valores[c.id]).filter((i) => c.items?.includes(i))
    conNo ||= enNo.length > 0
    criticos.push(...enNo.filter((i) => c.criticos?.includes(i)))
  }
  return { resultado: criticos.length ? 'NO_APTO' : conNo ? 'OBS' : 'APTO', criticos }
}

export function evaluaAptitud(campos: Campo[]): boolean {
  return campos.some((c) => c.tipo === 'sna' && (c.items ?? []).includes(PREGUNTA_APTITUD))
}

/** Valor inicial de cada campo al abrir un formato. */
export function valoresIniciales(campos: Campo[], nomina: { id: number }[] = []): Valores {
  const v: Valores = {}
  for (const c of campos) {
    if (c.tipo === 'tabla') {
      v[c.id] = c.precargar_nomina
        ? nomina.map((t) => Object.fromEntries((c.columnas ?? []).map((col) => [col.id, col.tipo === 'trabajador' ? String(t.id) : null])))
        : []
    } else if (c.tipo === 'checklist' || c.tipo === 'foto' || c.tipo === 'escaneo' || c.tipo === 'adjunto') v[c.id] = []
    else if (c.tipo === 'sna') v[c.id] = {}
    else v[c.id] = c.tipo === 'numero' ? null : ''
  }
  return v
}
