import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { LogoMarca } from '../components/Iconos'

/** Aviso que el login muestra después de restablecer la contraseña. */
export const AVISO_CLAVE_RESTABLECIDA = 'Tu contraseña se actualizó. Ya puedes iniciar sesión.'

/** RF_01 CA4 (HR-05): elegir una contraseña nueva con el enlace del correo de recuperación. */
export function RestablecerClave() {
  const api = useApi()
  const navigate = useNavigate()
  const solicitud = useSearchParams()[0].get('solicitud') ?? ''
  const [estado, setEstado] = useState<'verificando' | 'valido' | 'invalido'>(solicitud ? 'verificando' : 'invalido')
  const [motivo, setMotivo] = useState('El enlace es inválido o venció. Solicita uno nuevo.')
  const [nueva, setNueva] = useState('')
  const [repetir, setRepetir] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    if (!solicitud) return
    let vigente = true
    api.verificarRestablecimiento(solicitud)
      .then(() => vigente && setEstado('valido'))
      .catch((err) => {
        if (!vigente) return
        setMotivo((err as Error).message)
        setEstado('invalido')
      })
    return () => { vigente = false }
  }, [api, solicitud])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (nueva.length < 8 || !/[a-zA-Z]/.test(nueva) || !/\d/.test(nueva)) {
      return setError('La nueva contraseña debe tener al menos 8 caracteres, con letras y números')
    }
    if (nueva !== repetir) return setError('Las contraseñas no coinciden')
    setEnviando(true)
    try {
      await api.restablecerClave(solicitud, nueva)
      navigate('/login', { replace: true, state: { aviso: AVISO_CLAVE_RESTABLECIDA } })
    } catch (err) {
      setError((err as Error).message)
      setEnviando(false)
    }
  }

  return (
    <div className="pantalla-acceso simple">
      <form className="tarjeta acceso" onSubmit={enviar} noValidate aria-label="Restablecer contraseña">
        <LogoMarca variante="azul" className="logo-form" />
        <span className="eyebrow">Acceso · Recuperación</span>
        <h1>Elige una contraseña nueva</h1>
        {estado === 'verificando' && <p className="sub" role="status">Comprobando el enlace…</p>}
        {estado === 'invalido' && (
          <>
            <p className="aviso aviso-error" role="alert">{motivo}</p>
            <Link to="/recuperar" className="enlace">Solicitar otro</Link>
          </>
        )}
        {estado === 'valido' && (
          <>
            <label>Nueva contraseña<input type="password" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} /></label>
            <label>Repite la nueva contraseña<input type="password" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} /></label>
            <small className="ayuda">Mínimo 8 caracteres, con letras y números.</small>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn btn-cta" type="submit" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar contraseña'}</button>
          </>
        )}
        <Link to="/login" className="enlace">Volver al inicio de sesión</Link>
      </form>
    </div>
  )
}
