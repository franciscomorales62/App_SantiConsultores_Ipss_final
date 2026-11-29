import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { seccionInicial } from '../auth/permissions'
import { LogoMarca } from '../components/Iconos'
import { formatearRut } from '../utils/rut'

/** Paso 2 del ingreso: la persona ya se autenticó y trabaja en varias empresas; elige a cuál entrar. */
export function ElegirEmpresa() {
  const { empresasPendientes, elegirEmpresa, cancelarEleccion, cerrarSesion, usuario } = useAuth()
  const navigate = useNavigate()
  const [enviando, setEnviando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Sin una elección en curso (por ejemplo, al recargar la página): al inicio o al login.
  if (!empresasPendientes) return <Navigate to={usuario ? `/${seccionInicial(usuario.rol)}` : '/login'} replace />

  async function elegir(seleccion: string) {
    setEnviando(seleccion)
    setError(null)
    try {
      const u = await elegirEmpresa(seleccion)
      navigate(u.debe_cambiar_clave ? '/cambiar-clave' : `/${seccionInicial(u.rol)}`, { replace: true })
    } catch (e) {
      setError((e as Error).message)
      setEnviando(null)
    }
  }

  function volver() {
    cancelarEleccion()
    if (usuario) cerrarSesion()
    navigate('/login', { replace: true })
  }

  return (
    <div className="pantalla-elegir">
      <header className="elegir-cabecera">
        <LogoMarca variante="azul" />
        <span className="eyebrow">{usuario ? `¡Hola, ${usuario.nombre.split(' ')[0]}!` : '¡Te damos la bienvenida!'}</span>
      </header>
      <main className="elegir-cuerpo">
        <h1>¿A qué empresa quieres ingresar?</h1>
        <p className="sub">
          {empresasPendientes.length > 1
            ? 'Tu cuenta está asociada a varias empresas. Después podrás cambiar de empresa desde el menú.'
            : 'Confirma la empresa con la que vas a trabajar.'}
        </p>
        <div className="lista-empresas" role="group" aria-label="Empresas disponibles">
          {empresasPendientes.map((o) => (
            <button type="button" key={o.seleccion} className="tarjeta empresa-opcion" disabled={enviando !== null}
              onClick={() => elegir(o.seleccion)}>
              <span className="empresa-inicial" aria-hidden>{o.empresa.charAt(0)}</span>
              <span className="empresa-datos">
                <strong>{o.empresa}</strong>
                {o.rut ? <small>RUT {formatearRut(o.rut)}</small> : <small>Equipo Santi Consultores</small>}
              </span>
              <span className="empresa-ir" aria-hidden>{enviando === o.seleccion ? '…' : '→'}</span>
            </button>
          ))}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="button" className="btn-texto" onClick={volver}>← Volver al inicio de sesión</button>
      </main>
    </div>
  )
}
