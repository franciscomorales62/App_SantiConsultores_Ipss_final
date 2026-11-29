import RecuperacionClave from './components/RecuperacionClave'
import Dashboard from './components/Dashboard'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { INACTIVIDAD_MAXIMA_MS, iniciarSesionApi, terminarSesionApi } from './sesionApi'
import './App.css'

const EVENTOS_ACTIVIDAD = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const

type Sesion = {
  usuario: string
  access: string
}

function App() {
  const [usuario, setUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [sesion, setSesion] = useState<Sesion | null>(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const [rutEmpresa, setRutEmpresa] = useState('')
  const [usarUsuario, setUsarUsuario] = useState(false)
  const usaCorreo = usuario.trim().includes('@') && !usarUsuario

  const finalizarSesion = useCallback((motivo = '') => {
    terminarSesionApi()
    setSesion(null)
    setUsuario('')
    setPassword('')
    setError(motivo)
  }, [])

  // RNF_04: cierre automatico tras 30 minutos sin actividad.
  useEffect(() => {
    if (!sesion) return
    let temporizador = 0
    const reiniciar = () => {
      window.clearTimeout(temporizador)
      temporizador = window.setTimeout(() => {
        finalizarSesion('La sesión se cerró por 30 minutos de inactividad.')
      }, INACTIVIDAD_MAXIMA_MS)
    }
    reiniciar()
    EVENTOS_ACTIVIDAD.forEach((evento) => window.addEventListener(evento, reiniciar, { passive: true }))
    return () => {
      window.clearTimeout(temporizador)
      EVENTOS_ACTIVIDAD.forEach((evento) => window.removeEventListener(evento, reiniciar))
    }
  }, [sesion, finalizarSesion])

  async function iniciarSesion(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setCargando(true)

    try {
      const respuesta = await fetch('/api/auth/login/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...(usaCorreo
            ? { email: usuario.trim(), rut_empresa: rutEmpresa.trim() }
            : { username: usuario.trim() }),
          password,
        }),
      })

      if (!respuesta.ok) {
        const detalle = await respuesta.json().catch(() => null)

        if (
          respuesta.status === 401 &&
          detalle?.codigo === 'cuenta_bloqueada'
        ) {
          throw new Error(
            'Cuenta bloqueada temporalmente por múltiples intentos fallidos. ' +
            'Por seguridad, espera a que finalice el período de bloqueo de 15 minutos.'
          )
        }

        if (respuesta.status >= 500) {
          throw new Error(
            'El servicio no está disponible. Intenta nuevamente más tarde.'
          )
        }

        throw new Error('Usuario o contraseña incorrectos')
      }

      const datos = await respuesta.json()

      if (!datos.access || !datos.refresh) {
        throw new Error('No se recibió el token de acceso')
      }

      iniciarSesionApi(
        { access: datos.access, refresh: datos.refresh },
        () => finalizarSesion('La sesión expiró. Vuelve a iniciar sesión.'),
      )
      setSesion({
        usuario,
        access: datos.access,
      })

      setPassword('')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No fue posible iniciar sesión'
      )
    } finally {
      setCargando(false)
    }
  }

  if (sesion) {
    return (
      <Dashboard
        usuario={sesion.usuario}
        token={sesion.access}
        cerrarSesion={() => finalizarSesion()}
      />
    )
  }

  return (
    <main className="login-container">
      <section className="login-card">
        <div className="logo">S</div>

        <h1 className="acceso-rf01-titulo">SantiApp</h1>
        <p className="subtitulo">
          Plataforma de gestión tecnológica
        </p>

        <RecuperacionClave>
      <form onSubmit={iniciarSesion}>
          <label htmlFor="usuario">Correo electrónico o usuario</label>
          <input
            id="usuario"
            type="text" inputMode="email"
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
            placeholder="Ingrese su usuario"
            autoComplete="username"
            required
          />
        {usuario.trim().includes('@') && (
          <label>
            <input type="checkbox" checked={usarUsuario}
              onChange={(evento) => setUsarUsuario(evento.target.checked)} />
            Usar este dato como nombre de usuario
          </label>
        )}
        {usaCorreo && (
          <label>
            RUT de la empresa (solo cuentas de cliente)
            <input type="text" value={rutEmpresa} maxLength={20}
              onChange={(evento) => setRutEmpresa(evento.target.value)} />
          </label>
        )}

          <label htmlFor="password">Contraseña</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Ingrese su contraseña"
            autoComplete="current-password"
            required
          />

          {error && (
            <p className="error" role="alert">{error}</p>
          )}

          <button type="submit" disabled={cargando}>
            {cargando ? 'Ingresando...' : 'Iniciar sesión'}
          </button>
        </form>
      </RecuperacionClave>

        <p className="footer">
          SantiApp - Prototipo académico 2026
        </p>
      </section>
    </main>
  )
}

export default App
