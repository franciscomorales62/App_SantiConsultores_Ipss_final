import { crearHttpApi } from './httpApi'
import { crearMockApi } from './mock/mockApi'
import type { ApiService } from './types'

// Versión en la clave: al cambiar el formato de la sesión, las guardadas por versiones anteriores se ignoran.
export const CLAVE_SESION = 'santiapp.sesion.v2'

/** Lee el token guardado. Envuelto en try/catch porque el almacenamiento puede no estar disponible. */
export function leerToken(): string | null {
  try {
    const raw = sessionStorage.getItem(CLAVE_SESION)
    return raw ? JSON.parse(raw).token : null
  } catch {
    return null
  }
}

/** Guarda el token renovado en la sesión del navegador. */
export function guardarTokens(token: string, refresh?: string) {
  try {
    const raw = sessionStorage.getItem(CLAVE_SESION)
    if (!raw) return
    sessionStorage.setItem(CLAVE_SESION, JSON.stringify({ ...JSON.parse(raw), token, refresh }))
  } catch {
    /* almacenamiento no disponible */
  }
}

function leerTokens() {
  try {
    const raw = sessionStorage.getItem(CLAVE_SESION)
    if (!raw) return null
    const s = JSON.parse(raw)
    return { token: s.token as string, refresh: s.refresh as string | undefined }
  } catch {
    return null
  }
}

// VITE_USE_MOCK=false conecta con Django; cualquier otro valor usa datos ficticios.
const usarMock = import.meta.env.VITE_USE_MOCK !== 'false'
const baseUrl = import.meta.env.VITE_API_URL ?? '/api'

export const api: ApiService = usarMock ? crearMockApi() : crearHttpApi(baseUrl, { leer: leerTokens, guardar: guardarTokens })
export const MODO_DEMO = usarMock
export type { ApiService } from './types'
export { ApiError } from './types'
