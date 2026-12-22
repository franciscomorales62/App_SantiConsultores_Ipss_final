import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { LogoMarca } from './Iconos'
import { BotonAvisos, PanelAvisos } from './Avisos'
import { useAvisos } from '../hooks/useAvisos'
import { usePorFirmar } from '../hooks/usePorFirmar'
import { useAuth, useUsuario } from '../auth/AuthContext'
import { NOMBRE_ROL, puedeVer, seccionInicial, type Seccion } from '../auth/permissions'
import { MODO_DEMO } from '../api'

const MENU: { seccion: Seccion; ruta: string; texto: string }[] = [
  { seccion: 'tareas', ruta: '/tareas', texto: 'Tareas del día' },
  { seccion: 'dashboard', ruta: '/dashboard', texto: 'Cumplimiento' },
  { seccion: 'formatos', ruta: '/formatos', texto: 'Formatos' },
  { seccion: 'registros', ruta: '/registros', texto: 'Registros' },
  { seccion: 'empresas', ruta: '/empresas', texto: 'Clientes' },
  { seccion: 'usuarios', ruta: '/usuarios', texto: 'Usuarios' },
  { seccion: 'documentos', ruta: '/documentos', texto: 'Documentos' },
  { seccion: 'requisitos', ruta: '/requisitos', texto: 'Requisitos y alertas' },
  { seccion: 'calendario', ruta: '/calendario', texto: 'Calendario' },
  { seccion: 'faenas', ruta: '/faenas', texto: 'Faenas' },
  { seccion: 'capacitaciones', ruta: '/capacitaciones', texto: 'Capacitaciones' },
  { seccion: 'negativas', ruta: '/negativas', texto: 'Negativas' },
  { seccion: 'bitacora', ruta: '/bitacora', texto: 'Bitácora' },
  { seccion: 'por-firmar', ruta: '/por-firmar', texto: 'Por firmar' },
]

export function Layout() {
  const usuario = useUsuario()
  const { cerrarSesion, cambiarEmpresa } = useAuth()
  const opciones = usuario.empresas_disponibles ?? []
  const actual = opciones.find((o) => o.actual)?.seleccion ?? ''

  async function elegirEmpresa(seleccion: string) {
    const u = await cambiarEmpresa(seleccion)
    navigate(`/${seccionInicial(u.rol)}`, { replace: true })
  }
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const avisos = useAvisos(pathname)
  const porFirmar = usePorFirmar(pathname)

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
            <NavLink key={m.ruta} to={m.ruta}
              aria-label={m.seccion === 'por-firmar' && porFirmar > 0 ? `Por firmar, ${porFirmar} pendientes` : undefined}>
              {m.texto}
              {m.seccion === 'por-firmar' && porFirmar > 0 && <> <span className="badge badge-vencido">{porFirmar}</span></>}
            </NavLink>
          ))}
        </nav>
        <div className="perfil">
          <span className="avatar" aria-hidden>{usuario.nombre.charAt(0)}</span>
          <div>
            <strong>{usuario.nombre}</strong>
            <small>{NOMBRE_ROL[usuario.rol]}</small>
            {opciones.length > 1 && (
              <select className="selector-empresa" aria-label="Cambiar empresa" value={actual}
                onChange={(e) => elegirEmpresa(e.target.value)}>
                {opciones.map((o) => <option key={o.seleccion} value={o.seleccion}>{o.empresa}</option>)}
              </select>
            )}
          </div>
          <BotonAvisos sinLeer={avisos.sinLeer} abierto={avisos.abierto} alternar={() => avisos.setAbierto(!avisos.abierto)} />
          <button className="btn btn-sec" onClick={salir}>
            Cerrar sesión
          </button>
        </div>
      </header>
      {/* key: cada cambio de ruta reinicia la animación de entrada */}
      <main className="contenido entrada" key={pathname}>
        {avisos.abierto && <PanelAvisos avisos={avisos.avisos} cerrar={() => avisos.setAbierto(false)} marcarLeido={avisos.marcarLeido} />}
        <Outlet />
      </main>
    </div>
  )
}
