import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import type { ApiService } from '../api/types'
import { CLAVE_SESION } from '../api'
import type { OpcionEmpresa, Sesion, Usuario } from '../types'
import { empresasPorElegir } from '../api/types'

interface AuthValor {
  usuario: Usuario | null
  iniciarSesion(correo: string, clave: string, rutEmpresa?: string): Promise<Usuario>
  cerrarSesion(): void
  /** Tras cambiar la clave inicial, la cuenta ya no queda marcada. */
  claveCambiada(): void
  /** Cambia a otra empresa de la misma persona sin pedir la contraseña. */
  cambiarEmpresa(seleccion: string): Promise<Usuario>
  /** Empresas por elegir tras autenticarse (la persona trabaja en varias). Null si no hay elección pendiente. */
  empresasPendientes: OpcionEmpresa[] | null
  elegirEmpresa(seleccion: string): Promise<Usuario>
  cancelarEleccion(): void
}

const AuthContext = createContext<AuthValor | null>(null)

function leerSesion(): Sesion | null {
  try {
    const raw = sessionStorage.getItem(CLAVE_SESION)
    return raw ? (JSON.parse(raw) as Sesion) : null
  } catch {
    return null
  }
}

function guardarSesion(sesion: Sesion | null) {
  try {
    if (sesion) sessionStorage.setItem(CLAVE_SESION, JSON.stringify(sesion))
    else sessionStorage.removeItem(CLAVE_SESION)
  } catch {
    /* almacenamiento no disponible: la sesión vive solo en memoria */
  }
}

export function AuthProvider({ api, children }: { api: ApiService; children: ReactNode }) {
  const [sesion, setSesion] = useState<Sesion | null>(leerSesion)
  // Credenciales ya verificadas mientras la persona elige empresa (solo en memoria, nunca en el almacenamiento).
  const [pendiente, setPendiente] = useState<{ correo: string; clave: string; opciones: OpcionEmpresa[] } | null>(null)

  const iniciarSesion = useCallback(
    async (correo: string, clave: string, rutEmpresa?: string) => {
      try {
        const nueva = await api.login(correo, clave, rutEmpresa)
        guardarSesion(nueva)
        setSesion(nueva)
        setPendiente(null)
        return nueva.usuario
      } catch (e) {
        const opciones = empresasPorElegir(e)
        if (opciones) setPendiente({ correo, clave, opciones })
        throw e
      }
    },
    [api],
  )

  const cerrarSesion = useCallback(() => {
    guardarSesion(null)
    setSesion(null)
  }, [])

  const claveCambiada = useCallback(() => {
    setSesion((s) => {
      if (!s) return s
      // Conserva el token que haya renovado el adaptador HTTP.
      const actual = leerSesion() ?? s
      const nueva = { ...actual, usuario: { ...s.usuario, debe_cambiar_clave: false } }
      guardarSesion(nueva)
      return nueva
    })
  }, [])

  const cambiarEmpresa = useCallback(
    async (seleccion: string) => {
      const nueva = await api.cambiarEmpresa(seleccion)
      guardarSesion(nueva)
      setSesion(nueva)
      return nueva.usuario
    },
    [api],
  )

  const elegirEmpresa = useCallback(
    async (seleccion: string) => {
      if (!pendiente) throw new Error('Vuelve a iniciar sesión')
      return iniciarSesion(pendiente.correo, pendiente.clave, seleccion)
    },
    [pendiente, iniciarSesion],
  )
  const cancelarEleccion = useCallback(() => setPendiente(null), [])

  const valor = useMemo(
    () => ({
      usuario: sesion?.usuario ?? null, iniciarSesion, cerrarSesion, claveCambiada, cambiarEmpresa,
      empresasPendientes: pendiente?.opciones ?? null, elegirEmpresa, cancelarEleccion,
    }),
    [sesion, iniciarSesion, cerrarSesion, claveCambiada, cambiarEmpresa, pendiente, elegirEmpresa, cancelarEleccion],
  )
  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValor {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}

/** Para pantallas que ya están protegidas por RutaProtegida. */
export function useUsuario(): Usuario {
  const { usuario } = useAuth()
  if (!usuario) throw new Error('No hay sesión activa')
  return usuario
}
