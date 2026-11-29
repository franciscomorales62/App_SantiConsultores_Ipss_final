import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { puedeVer, type Seccion } from '../auth/permissions'

/** Exige sesión iniciada y, si se indica, permiso sobre la sección (RF_01, RF_02). */
export function RutaProtegida({ seccion, children }: { seccion?: Seccion; children: ReactNode }) {
  const { usuario } = useAuth()
  if (!usuario) return <Navigate to="/login" replace />
  // Cuenta con la clave inicial: primero debe elegir una contraseña propia.
  if (usuario.debe_cambiar_clave) return <Navigate to="/cambiar-clave" replace />
  if (seccion && !puedeVer(usuario.rol, seccion)) return <Navigate to="/sin-permiso" replace />
  return <>{children}</>
}
