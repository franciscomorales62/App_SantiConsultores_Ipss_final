// RNF_04 - Manejo de la sesion en el navegador.
// Guarda los tokens en memoria, los renueva cuando el de acceso vence y
// cierra la sesion tras 30 minutos sin actividad del usuario.

export const INACTIVIDAD_MAXIMA_MS = 30 * 60 * 1000

type Tokens = { access: string; refresh: string }

let tokens: Tokens | null = null
let renovacionEnCurso: Promise<boolean> | null = null
let alExpirar: (() => void) | null = null

export function iniciarSesionApi(nuevos: Tokens, expirar: () => void) {
  tokens = nuevos
  alExpirar = expirar
}

export function terminarSesionApi() {
  tokens = null
  renovacionEnCurso = null
  alExpirar = null
}

async function renovar(): Promise<boolean> {
  const refresh = tokens?.refresh
  if (!refresh) return false
  try {
    const respuesta = await fetch('/api/auth/refresh/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh }),
    })
    if (!respuesta.ok) return false
    const datos = await respuesta.json()
    if (!datos.access || !tokens) return false
    tokens = { access: datos.access, refresh: datos.refresh ?? refresh }
    return true
  } catch {
    return false
  }
}

function conAccesoVigente(opciones: RequestInit): RequestInit {
  const headers = new Headers(opciones.headers)
  if (tokens && headers.has('Authorization')) {
    headers.set('Authorization', 'Bearer ' + tokens.access)
  }
  return { ...opciones, headers }
}

// Reemplazo de fetch para las llamadas autenticadas a la API.
// Si la respuesta es 401, renueva el token una vez y repite la solicitud.
export async function apiFetch(ruta: string, opciones: RequestInit = {}): Promise<Response> {
  const respuesta = await fetch(ruta, conAccesoVigente(opciones))
  if (respuesta.status !== 401 || !tokens) return respuesta

  renovacionEnCurso ??= renovar().finally(() => { renovacionEnCurso = null })
  if (!(await renovacionEnCurso)) {
    alExpirar?.()
    return respuesta
  }
  return fetch(ruta, conAccesoVigente(opciones))
}
