import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { seccionInicial } from '../auth/permissions'
import { MODO_DEMO } from '../api'
import { CLAVE_DEMO, RUT_EMPRESA_DEMO } from '../api/mock/data'
import { formatearRut } from '../utils/rut'
import { RedDocumental } from '../components/RedDocumental'
import { Flecha, LogoMarca } from '../components/Iconos'

const CUENTAS_DEMO = [
  ['admin@santi.cl', 'Super admin'],
  ['admin@andinos.cl', 'Admin cliente'],
  ['supervisor@andinos.cl', 'Supervisor'],
  ['prevencion@andinos.cl', 'Prevencionista'],
  ['trabajador@andinos.cl', 'Trabajador'],
  ['revisor@andinos.cl', 'Revisor'],
]

/** RF_01: inicio de sesión. */
export function Login() {
  const { usuario, iniciarSesion } = useAuth()
  const navigate = useNavigate()
  const [correo, setCorreo] = useState('')
  const [clave, setClave] = useState('')
  const [rutEmpresa, setRutEmpresa] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  if (usuario) return <Navigate to={usuario.debe_cambiar_clave ? '/cambiar-clave' : `/${seccionInicial(usuario.rol)}`} replace />

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!correo || !clave) {
      setError('Ingresa tu correo y contraseña')
      return
    }
    setEnviando(true)
    try {
      const u = await iniciarSesion(correo, clave, rutEmpresa.trim() || undefined)
      navigate(u.debe_cambiar_clave ? '/cambiar-clave' : `/${seccionInicial(u.rol)}`, { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  function usarCuenta(c: string) {
    setCorreo(c)
    setClave(CLAVE_DEMO)
    setRutEmpresa(RUT_EMPRESA_DEMO[c] ?? '')
  }

  return (
    <div className="pantalla-acceso">
      <div className="acceso-top">
        <span className="en-linea"><i /> Plataforma en línea</span>
        <span className="eyebrow-top">Gestión documental · Supervisión digital</span>
      </div>

      <div className="acceso-hero">
        <div className="marca-hero">
          <LogoMarca variante="eslogan-blanco" className="logo-hero" />
          <span className="descriptor"><b /> SantiApp · Supervisor digital</span>
        </div>
        <p className="hero-titulo">Tus formatos de terreno, <span className="subrayado">sin papel</span>.</p>
        <ul className="hero-chips" aria-label="Lo que resuelve SantiApp">
          <li>Charla diaria firmada</li>
          <li>AST al día</li>
          <li>Carpeta lista para el mandante</li>
        </ul>
        <RedDocumental />
      </div>

      <form className="tarjeta acceso" onSubmit={enviar} noValidate>
        <span className="eyebrow">Acceso · Plataforma</span>
        <h1>Iniciar sesión</h1>
        <p className="sub">Entra con tu cuenta para llenar formatos y revisar el cumplimiento.</p>

        <label>
          Correo
          <input type="email" autoComplete="username" placeholder="nombre@empresa.cl" value={correo} onChange={(e) => setCorreo(e.target.value)} />
        </label>
        <label>
          RUT empresa
          <input inputMode="text" placeholder="76.543.210-3" value={rutEmpresa}
            onChange={(e) => setRutEmpresa(e.target.value)} onBlur={() => rutEmpresa && setRutEmpresa(formatearRut(rutEmpresa))}
            aria-describedby="ayuda-rut" />
        </label>
        <small id="ayuda-rut" className="ayuda">Cuentas de empresas cliente. El equipo de Santi Consultores lo deja vacío.</small>
        <label>
          Contraseña
          <input type="password" autoComplete="current-password" placeholder="••••••••" value={clave} onChange={(e) => setClave(e.target.value)} />
        </label>
        <Link to="/recuperar" className="enlace derecha">¿Olvidaste tu contraseña?</Link>

        {error && <p className="error sacudir" role="alert" key={error}>{error}</p>}

        <button className="btn btn-cta" type="submit" disabled={enviando}>
          {enviando ? <><span className="spinner" aria-hidden /> Ingresando…</> : <>Ingresar <Flecha /></>}
        </button>

        {MODO_DEMO && (
          <div className="ayuda-demo">
            <span className="eyebrow gris">Cuentas de prueba · clave {CLAVE_DEMO}</span>
            <div className="chips">
              {CUENTAS_DEMO.map(([c, r]) => (
                <button type="button" key={c} className="chip" onClick={() => usarCuenta(c)} title={c}>{r}</button>
              ))}
            </div>
          </div>
        )}
      </form>

      <div className="acceso-pie">
        <span className="eyebrow-top">Departamentos</span>
        <div className="deptos">
          <span>PRP · Prevención</span><span>RRHH · Personas</span><span>OPE · Operaciones</span><span>ADM · Administración</span>
        </div>
      </div>
    </div>
  )
}
