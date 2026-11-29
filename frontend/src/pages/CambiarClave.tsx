import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useAuth } from '../auth/AuthContext'
import { seccionInicial } from '../auth/permissions'
import { LogoMarca } from '../components/Iconos'

/** Cambio de contraseña obligatorio para cuentas creadas con la clave inicial (1234). */
export function CambiarClave() {
  const api = useApi()
  const { usuario, claveCambiada, cerrarSesion } = useAuth()
  const navigate = useNavigate()
  const [actual, setActual] = useState('')
  const [nueva, setNueva] = useState('')
  const [repetir, setRepetir] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  if (!usuario) return <Navigate to="/login" replace />

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (nueva.length < 8 || !/[a-zA-Z]/.test(nueva) || !/\d/.test(nueva)) {
      return setError('La nueva contraseña debe tener al menos 8 caracteres, con letras y números')
    }
    if (nueva !== repetir) return setError('Las contraseñas no coinciden')
    setEnviando(true)
    try {
      await api.cambiarClave(actual, nueva)
      claveCambiada()
      navigate(`/${seccionInicial(usuario!.rol)}`, { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="pantalla-acceso">
      <form className="tarjeta acceso" onSubmit={enviar} noValidate aria-label="Cambiar contraseña">
        <LogoMarca variante="azul" className="logo-form" />
        <span className="eyebrow">Primer ingreso</span>
        <h1>Elige tu contraseña</h1>
        <p className="sub">Hola {usuario.nombre}. Tu cuenta se creó con una clave temporal: cámbiala para continuar.</p>
        <label>Contraseña actual<input type="password" autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} /></label>
        <label>Nueva contraseña<input type="password" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} /></label>
        <label>Repite la nueva contraseña<input type="password" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} /></label>
        <small className="ayuda">Mínimo 8 caracteres, con letras y números.</small>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-cta" type="submit" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar contraseña'}</button>
        <button className="btn btn-sec" type="button" onClick={cerrarSesion}>Salir</button>
      </form>
    </div>
  )
}
