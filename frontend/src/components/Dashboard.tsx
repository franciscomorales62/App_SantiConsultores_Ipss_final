import { apiFetch } from '../sesionApi'
import Usuarios from './Usuarios'
import Documentos from './Documentos'
import Empresas from './Empresas'
import Profesionales from './Profesionales'
import { useEffect, useState } from 'react'
import './Dashboard.css'

type DashboardProps = {
  usuario: string
  token: string
  cerrarSesion: () => void
}

type Seccion = 'Inicio' | 'Usuarios' | 'Profesionales' | 'Empresas' | 'Documentos'

export default function Dashboard({
  usuario,
  token,
  cerrarSesion,
}: DashboardProps) {
  const [seccion, setSeccion] = useState<Seccion>('Inicio')
  const [sesion, setSesion] = useState<{
    rol: string
    inicio: Seccion
    secciones: Seccion[]
  } | null>(null)
  const [errorSesion, setErrorSesion] = useState('')
  const [revisionSesion, setRevisionSesion] = useState(0)
  const menu: readonly Seccion[] = sesion?.secciones ?? ['Inicio']
  const adminSanti = menu.includes('Empresas')
  const puedeVerUsuarios = menu.includes('Usuarios')

  useEffect(() => {
    const control = new AbortController()
    setSesion(null)
    setErrorSesion('')
    setSeccion('Inicio')
    void apiFetch('/api/auth/sesion/', {
      headers: { Authorization: 'Bearer ' + token },
      signal: control.signal,
    }).then(async (respuesta) => {
      if (respuesta.status === 401) throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
      if (respuesta.status === 403) throw new Error('La cuenta no está habilitada.')
      if (!respuesta.ok) throw new Error('No se pudo cargar la pantalla de inicio.')
      const datos = await respuesta.json()
      if (control.signal.aborted) return
      setSesion(datos)
      setSeccion(datos.secciones.includes(datos.inicio) ? datos.inicio : 'Inicio')
    }).catch((error: unknown) => {
      if (control.signal.aborted) return
      setErrorSesion(error instanceof TypeError
        ? 'No se pudo conectar con SantiApp.'
        : error instanceof Error ? error.message : 'No se pudo cargar la sesión.')
    })
    return () => control.abort()
  }, [token, revisionSesion])

  return (
    <div className="dashboard">
      <aside className="dashboard-sidebar">
        <h2>SantiApp</h2>
        <p>Gestión tecnológica</p>

        <nav aria-label="Navegación principal">
          {menu.map((item) => (
            <button
              key={item}
              type="button"
              className={
                seccion === item ? 'nav-activo' : ''
              }
              aria-current={
                seccion === item ? 'page' : undefined
              }
              onClick={() => setSeccion(item)}
            >
              {item}
            </button>
          ))}
        </nav>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-header">
          <div>
            <h1>{seccion}</h1>
            <p>Bienvenido, {usuario}</p>
          </div>

          <button
            type="button"
            onClick={cerrarSesion}
            className="dashboard-logout"
          >
            Cerrar sesión
          </button>
        </header>

        {!sesion ? (
        <section className="dashboard-content">
          {errorSesion ? (
            <>
              <p role="alert">{errorSesion}</p>
              <button type="button" onClick={() => setRevisionSesion((actual) => actual + 1)}>
                Reintentar
              </button>
            </>
          ) : <p role="status">Cargando tu pantalla inicial…</p>}
        </section>
      ) : seccion === 'Usuarios' && puedeVerUsuarios ? (
          <Usuarios token={token} />
        ) : seccion === 'Documentos' && menu.includes('Documentos') ? (
        <Documentos token={token} />
      ) : seccion === 'Empresas' && adminSanti ? (
        <Empresas token={token} />
      ) : seccion === 'Profesionales' && menu.includes('Profesionales') ? (
          <Profesionales token={token} />
        ) : seccion === 'Inicio' && !adminSanti ? (
        <section className="dashboard-content">
          <h2>Inicio de {sesion.rol}</h2>
        </section>
      ) : seccion === 'Inicio' ? (
          <>
            <section className="dashboard-cards">
              {[
                'Usuarios',
                'Profesionales',
                'Servicios',
                'Actividad',
              ].map((titulo) => (
                <article
                  className="dashboard-card"
                  key={titulo}
                >
                  <h3>{titulo}</h3>
                  <p>Próximamente</p>
                </article>
              ))}
            </section>

            <section className="dashboard-content">
              <h2>Panel principal de SantiApp</h2>
              <p>
                La plataforma se encuentra en desarrollo.
                Los próximos módulos se conectarán con
                el backend Django REST Framework.
              </p>
            </section>
          </>
        ) : (
          <section className="dashboard-content">
            <h2>Módulo de {seccion}</h2>
            <p>
              Esta sección está preparada para su
              desarrollo e integración con la API.
            </p>
          </section>
        )}
      </main>
    </div>
  )
}
