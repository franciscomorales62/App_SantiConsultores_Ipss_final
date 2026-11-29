import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { Flecha } from '../components/Iconos'

/** RF_01: recuperación de contraseña. */
export function RecuperarClave() {
  const api = useApi()
  const [correo, setCorreo] = useState('')
  const [enviado, setEnviado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    try {
      await api.recuperarClave(correo)
      setEnviado(true)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="pantalla-acceso simple">
      <form className="tarjeta acceso" onSubmit={enviar} noValidate>
        <span className="eyebrow">Acceso · Recuperación</span>
        <h1>Recuperar contraseña</h1>
        {enviado ? (
          <p role="status">Si el correo está registrado, recibirás un enlace para crear una nueva contraseña.</p>
        ) : (
          <>
            <label>
              Correo
              <input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn btn-cta" type="submit">Enviar enlace <Flecha /></button>
          </>
        )}
        <Link to="/login" className="enlace">Volver al inicio de sesión</Link>
      </form>
    </div>
  )
}
