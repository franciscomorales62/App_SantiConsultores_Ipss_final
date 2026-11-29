import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { LogoMarca } from './Iconos'
import { useAuth, useUsuario } from '../auth/AuthContext'
import { NOMBRE_ROL, puedeVer, type Seccion } from '../auth/permissions'
import { MODO_DEMO } from '../api'

const MENU: { seccion: Seccion; ruta: string; texto: string }[] = [
  { seccion: 'tareas', ruta: '/tareas', texto: 'Tareas del día' },
  { seccion: 'dashboard', ruta: '/dashboard', texto: 'Cumplimiento' },
  { seccion: 'formatos', ruta: '/formatos', texto: 'Formatos' },
  { seccion: 'registros', ruta: '/registros', texto: 'Registros' },
  { seccion: 'empresas', ruta: '/empresas', texto: 'Clientes' },
  { seccion: 'usuarios', ruta: '/usuarios', texto: 'Usuarios' },
  { seccion: 'documentos', ruta: '/documentos', texto: 'Documentos' },
]

export function Layout() {
  const usuario = useUsuario()
  const { cerrarSesion } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  function salir() {
    cerrarSesion()
    navigate('/login', { replace: true })
  }

  return (
    <div className="app">
      <div className="franja">
        <span>Santi Consultores · Profesionales a tu medida</span>
        <span>Prevención · RRHH · Operaciones</span>
      </div>
      <header className="barra">
        <div className="marca">
          <LogoMarca variante="azul" />
          <span className="marca-app">SantiApp</span>
          {MODO_DEMO && <span className="chip-demo">Datos de prueba</span>}
        </div>
        <nav className="menu" aria-label="Principal">
          {MENU.filter((m) => puedeVer(usuario.rol, m.seccion)).map((m) => (
            <NavLink key={m.ruta} to={m.ruta}>
              {m.texto}
            </NavLink>
          ))}
        </nav>
        <div className="perfil">
          <span className="avatar" aria-hidden>{usuario.nombre.charAt(0)}</span>
          <div>
            <strong>{usuario.nombre}</strong>
            <small>{NOMBRE_ROL[usuario.rol]}</small>
          </div>
          <button className="btn btn-sec" onClick={salir}>
            Cerrar sesión
          </button>
        </div>
      </header>
      {/* key: cada cambio de ruta reinicia la animación de entrada */}
      <main className="contenido entrada" key={pathname}>
        <Outlet />
      </main>
    </div>
  )
}
