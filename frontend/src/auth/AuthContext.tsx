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
  /** Tras autenticarse, la persona debe confirmar la empresa antes de entrar (pantalla /elegir-empresa). */
  eligiendoEmpresa: boolean
  pedirEleccion(): void
}

const AuthContext = createContext<AuthValor | null>(null)

function leerSesion(): Sesion | null {
  try {
    sessionStorage.removeItem('santiapp.sesion') // sesión de la versión anterior
    const raw = sessionStorage.getItem(CLAVE_SESION)
    const sesion = raw ? (JSON.parse(raw) as Sesion) : null
    // Una sesión sin la lista de empresas viene de una versión anterior: se vuelve a iniciar sesión.
    if (sesion && sesion.usuario.rol !== 'SUPER_ADMIN' && !sesion.usuario.empresas_disponibles) {
      sessionStorage.removeItem(CLAVE_SESION)
      return null
    }
    return sesion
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
  const [eligiendo, setEligiendo] = useState(false)
  const [pendiente, setPendiente] = useState<{ correo: string; clave: string; opciones: OpcionEmpresa[] } | null>(null)

  const iniciarSesion = useCallback(
    async (correo: string, clave: string, rutEmpresa?: string) => {
      try {
        const nueva = await api.login(correo, clave, rutEmpresa)
        guardarSesion(nueva)
        setSesion(nueva)
        setPendiente(null)
        // Recién autenticado (cuenta de cliente): confirma la empresa en /elegir-empresa antes de entrar.
        // Se marca junto con la sesión para que ninguna redirección se adelante.
        setEligiendo(nueva.usuario.rol !== 'SUPER_ADMIN' && (nueva.usuario.empresas_disponibles?.length ?? 0) > 0)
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
    // HR-06: primero se pide al servidor revocar el refresh (el guardado tiene la última renovación).
    // Sin esperar la respuesta: si falla, por ejemplo sin red, la sesión local se cierra igual.
    const refresh = leerSesion()?.refresh ?? sesion?.refresh
    api.cerrarSesion(refresh).catch(() => undefined)
    guardarSesion(null)
    setSesion(null)
  }, [api, sesion])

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
      let u: Usuario
      if (pendiente) {
        // Varias cuentas con la misma clave: se entra con la elegida.
        u = await iniciarSesion(pendiente.correo, pendiente.clave, seleccion)
      } else if (sesion) {
        const opcion = sesion.usuario.empresas_disponibles?.find((o) => o.seleccion === seleccion)
        u = opcion?.actual ? sesion.usuario : await cambiarEmpresa(seleccion)
      } else {
        throw new Error('Vuelve a iniciar sesión')
      }
      setEligiendo(false)
      return u
    },
    [pendiente, sesion, iniciarSesion, cambiarEmpresa],
  )
  const cancelarEleccion = useCallback(() => {
    setPendiente(null)
    setEligiendo(false)
  }, [])
  const pedirEleccion = useCallback(() => setEligiendo(true), [])

  const valor = useMemo(
    () => ({
      usuario: sesion?.usuario ?? null, iniciarSesion, cerrarSesion, claveCambiada, cambiarEmpresa,
      empresasPendientes: pendiente?.opciones ?? (eligiendo ? sesion?.usuario.empresas_disponibles ?? null : null),
      elegirEmpresa, cancelarEleccion, eligiendoEmpresa: eligiendo, pedirEleccion,
    }),
    [sesion, iniciarSesion, cerrarSesion, claveCambiada, cambiarEmpresa, pendiente, eligiendo, elegirEmpresa, cancelarEleccion, pedirEleccion],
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
