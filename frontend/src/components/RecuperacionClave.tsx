import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import './RecuperacionClave.css'

function leerModo() {
  const [ruta, consulta] = window.location.hash.slice(1).split('?', 2)
  if (ruta === 'recuperar') return { modo: 'solicitar', solicitud: '' } as const
  if (ruta === 'restablecer') {
    return { modo: 'cambiar', solicitud: new URLSearchParams(consulta).get('solicitud') ?? '' } as const
  }
  return { modo: 'cerrado', solicitud: '' } as const
}

export default function RecuperacionClave({ children }: { children: ReactNode }) {
  const [ruta, setRuta] = useState(leerModo)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')
  const [completo, setCompleto] = useState(false)
  const [enlaceValidado, setEnlaceValidado] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [verificacion, setVerificacion] = useState<'pendiente' | 'invalido' | 'error'>('pendiente')

  useEffect(() => {
    function cambiarRuta() {
      setEnlaceValidado(null)
      setVerificacion('pendiente')
      setRuta(leerModo())
      setAviso('')
      setError('')
      setCompleto(false)
    }
    window.addEventListener('hashchange', cambiarRuta)
    return () => window.removeEventListener('hashchange', cambiarRuta)
  }, [])

  useEffect(() => {
    if (ruta.modo !== 'cambiar') return
    if (!ruta.solicitud) {
      setVerificacion('invalido')
      return
    }
    const control = new AbortController()
    setVerificacion('pendiente')
    void fetch('/api/auth/verificar-restablecimiento/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ solicitud: ruta.solicitud }),
      signal: control.signal,
    }).then((respuesta) => {
      if (control.signal.aborted) return
      if (respuesta.status === 204) {
        setEnlaceValidado(ruta.solicitud)
      } else {
        setVerificacion(respuesta.status === 400 ? 'invalido' : 'error')
      }
    }).catch(() => {
      if (!control.signal.aborted) setVerificacion('error')
    })
    return () => control.abort()
  }, [ruta.modo, ruta.solicitud, revision])

  const puedeCambiar = ruta.modo === 'cambiar' && enlaceValidado === ruta.solicitud

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (ocupado || completo) return
    const campos = new FormData(evento.currentTarget)
    const cambiando = ruta.modo === 'cambiar'
    if (cambiando && !puedeCambiar) return
    const clave = String(campos.get('password') ?? '')
    if (cambiando && (!ruta.solicitud || clave !== campos.get('repetir'))) {
      setError(ruta.solicitud ? 'Las contraseñas deben coincidir.' : 'Solicita un enlace nuevo.')
      return
    }
    setOcupado(true)
    setAviso('')
    setError('')
    try {
      const respuesta = await fetch(cambiando ? '/api/auth/restablecer/' : '/api/auth/recuperar/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cambiando ? { solicitud: ruta.solicitud, password: clave } : {
          email: String(campos.get('email') ?? '').trim(),
          rut_empresa: String(campos.get('rut_empresa') ?? '').trim(),
        }),
      })
      const datos = await respuesta.json().catch(() => null)
      if (respuesta.status === 429) throw new Error('Hay demasiadas solicitudes. Intenta más tarde.')
      if (!respuesta.ok) {
        if (Array.isArray(datos?.password)) throw new Error(datos.password.join(' '))
        if (cambiando && respuesta.status === 400) {
          setEnlaceValidado(null)
          setVerificacion('invalido')
          return
        }
        throw new Error(typeof datos?.detail === 'string' ? datos.detail : 'Revisa los datos e intenta de nuevo.')
      }
      setAviso(datos.detail)
      setCompleto(true)
    } catch (err: unknown) {
      setError(err instanceof TypeError
        ? 'No se pudo conectar con SantiApp.'
        : err instanceof Error ? err.message : 'No se pudo completar la solicitud.')
    } finally {
      setOcupado(false)
    }
  }

  if (ruta.modo === 'cerrado') {
    return (
      <div className="acceso-rf01">
        {children}
        <p className="acceso-rf01-enlace"><a href="#recuperar">Olvidé mi contraseña</a></p>
      </div>
    )
  }
  return (
    <section className="acceso-rf01" aria-labelledby="titulo-recuperacion-clave">
      <h2 id="titulo-recuperacion-clave">
        {ruta.modo === 'cambiar' ? 'Elige una contraseña nueva' : 'Recupera tu contraseña'}
      </h2>
      {!completo && ruta.modo === 'cambiar' && !puedeCambiar && (
        verificacion === 'pendiente' ? <p role="status">Comprobando enlace…</p>
          : verificacion === 'invalido' ? (
            <p role="alert">El enlace es inválido o venció. Solicita uno nuevo.</p>
          ) : (
            <div>
              <p role="alert">No se pudo comprobar el enlace. Intenta nuevamente en unos minutos.</p>
              <button type="button" onClick={() => setRevision((actual) => actual + 1)}>Reintentar</button>
            </div>
          )
      )}
      {!completo && (ruta.modo === 'solicitar' || puedeCambiar) && (
        <form key={ruta.modo} onSubmit={enviar} aria-busy={ocupado}>
          {ruta.modo === 'cambiar' ? (
            <>
              <label>Nueva contraseña
                <input type="password" name="password" autoComplete="new-password" maxLength={128} required />
              </label>
              <label>Repite la contraseña
                <input type="password" name="repetir" autoComplete="new-password" maxLength={128} required />
              </label>
            </>
          ) : (
            <>
              <label>Correo electrónico
                <input type="email" name="email" autoComplete="email" required />
              </label>
              <label>RUT de la empresa (solo cuentas de cliente)
                <input type="text" name="rut_empresa" maxLength={20} />
              </label>
            </>
          )}
          <button type="submit" disabled={ocupado}>
            {ocupado ? 'Procesando…' : ruta.modo === 'cambiar' ? 'Cambiar contraseña' : 'Enviar enlace'}
          </button>
        </form>
      )}
      {aviso && <p role="status">{aviso}</p>}
      {error && <p role="alert">{error}</p>}
      {ruta.modo === 'cambiar' && !completo && <p><a href="#recuperar">Solicitar otro enlace</a></p>}
      <p className="acceso-rf01-enlace"><a href="#">Volver al inicio de sesión</a></p>
    </section>
  )
}
