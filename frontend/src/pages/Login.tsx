import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { seccionInicial } from '../auth/permissions'
import { MODO_DEMO } from '../api'
import { CLAVE_DEMO } from '../api/mock/data'
import { empresasPorElegir } from '../api/types'
import { formatearRut } from '../utils/rut'
import type { OpcionEmpresa } from '../types'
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
  const [opciones, setOpciones] = useState<OpcionEmpresa[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  if (usuario) return <Navigate to={usuario.debe_cambiar_clave ? '/cambiar-clave' : `/${seccionInicial(usuario.rol)}`} replace />

  async function ingresar(seleccion?: string) {
    setError(null)
    setEnviando(true)
    try {
      const u = await iniciarSesion(correo, clave, seleccion)
      navigate(u.debe_cambiar_clave ? '/cambiar-clave' : `/${seccionInicial(u.rol)}`, { replace: true })
    } catch (err) {
      // La persona trabaja en varias empresas: elige a cuál entrar.
      const empresas = empresasPorElegir(err)
      if (empresas) setOpciones(empresas)
      else setError((err as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!correo || !clave) {
      setError('Ingresa tu correo y contraseña')
      return
    }
    ingresar()
  }

  function usarCuenta(c: string) {
    setCorreo(c)
    setClave(CLAVE_DEMO)
    setOpciones(null)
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

      {opciones ? (
        // Paso 2: ya autenticado con correo y clave, elige la empresa a la que quiere entrar.
        <section className="tarjeta acceso" aria-label="Elige la empresa">
          <span className="eyebrow">Acceso · Paso 2 de 2</span>
          <h1>¿A qué empresa quieres ingresar?</h1>
          <p className="sub">Tu cuenta está asociada a varias empresas. Podrás cambiar de empresa después desde el menú.</p>
          <div className="elegir-empresa" role="group" aria-label="Empresas disponibles">
            {opciones.map((o) => (
              <button type="button" key={o.seleccion} className="btn btn-sec opcion-empresa" disabled={enviando} onClick={() => ingresar(o.seleccion)}>
                <strong>{o.empresa}</strong>{o.rut && <small>{formatearRut(o.rut)}</small>}
              </button>
            ))}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="button" className="btn-texto" onClick={() => { setOpciones(null); setClave('') }}>← Volver</button>
        </section>
      ) : (
        <form className="tarjeta acceso" onSubmit={enviar} noValidate>
          <span className="eyebrow">Acceso · Plataforma</span>
          <h1>Iniciar sesión</h1>
          <p className="sub">Entra con tu cuenta para llenar formatos y revisar el cumplimiento.</p>

          <label>
            Correo
            <input type="email" autoComplete="username" placeholder="nombre@empresa.cl" value={correo} onChange={(e) => { setCorreo(e.target.value); setOpciones(null) }} />
          </label>
          <label>
            Contraseña
            <input type="password" autoComplete="current-password" placeholder="••••••••" value={clave} onChange={(e) => { setClave(e.target.value); setOpciones(null) }} />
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
      )}

      <div className="acceso-pie">
        <span className="eyebrow-top">Departamentos</span>
        <div className="deptos">
          <span>PRP · Prevención</span><span>RRHH · Personas</span><span>OPE · Operaciones</span><span>ADM · Administración</span>
        </div>
      </div>
    </div>
  )
}
