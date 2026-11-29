import { apiFetch } from '../sesionApi'
import { useEffect, useState } from 'react'
import PerfilProfesional from './PerfilProfesional'
import './Usuarios.css'

type Cuenta = {
  id: number
  username: string
  first_name: string
  last_name: string
  email: string
  is_active: boolean
  roles: string[]
}

type PaginaUsuarios = {
  results: Cuenta[]
  next: string | null
}

const rutaUsuarios = '/api/usuarios/'

async function cargarProfesionales(token: string, signal: AbortSignal) {
  const profesionales: Cuenta[] = []
  const visitadas = new Set<string>()
  let ruta: string | null = rutaUsuarios

  while (ruta) {
    if (visitadas.has(ruta)) throw new Error('La API devolvió una página repetida.')
    visitadas.add(ruta)

    const respuesta = await apiFetch(ruta, {
      headers: { Authorization: 'Bearer ' + token },
      signal,
    })
    if (respuesta.status === 401) throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
    if (respuesta.status === 403) throw new Error('Tu cuenta no tiene permiso para consultar el directorio.')
    if (!respuesta.ok) throw new Error('No se pudo cargar el directorio (HTTP ' + respuesta.status + ').')

    const datos: Cuenta[] | PaginaUsuarios = await respuesta.json()
    const cuentas = Array.isArray(datos) ? datos : datos.results
    if (!Array.isArray(cuentas)) throw new Error('La API devolvió un listado inválido.')
    profesionales.push(...cuentas.filter((cuenta) => cuenta.roles.includes('Profesional')))

    if (Array.isArray(datos) || !datos.next) break
    const siguiente = new URL(datos.next, new URL(ruta, window.location.origin))
    if (siguiente.pathname !== rutaUsuarios) throw new Error('La API devolvió una página inválida.')
    ruta = rutaUsuarios + siguiente.search
  }

  return profesionales
}

export default function Profesionales({ token }: { token: string }) {
  const [cuentas, setCuentas] = useState<Cuenta[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [idProfesional, setIdProfesional] = useState<number | null>(null)
  const profesional = cuentas.find((cuenta) => cuenta.id === idProfesional)

  useEffect(() => {
    const controlador = new AbortController()
    setCargando(true)
    setError('')
    setCuentas([])

    void cargarProfesionales(token, controlador.signal)
      .then((resultados) => {
        if (!controlador.signal.aborted) setCuentas(resultados)
      })
      .catch((err: unknown) => {
        if (controlador.signal.aborted) return
        setError(err instanceof TypeError
          ? 'Se perdió la conexión. Intenta actualizar el directorio.'
          : err instanceof Error ? err.message : 'No se pudo cargar el directorio.')
      })
      .finally(() => {
        if (!controlador.signal.aborted) setCargando(false)
      })

    return () => controlador.abort()
  }, [token, revision])

  const consulta = busqueda.trim().toLowerCase()
  const filtradas = cuentas.filter((cuenta) =>
    [cuenta.first_name, cuenta.last_name, cuenta.username, cuenta.email]
      .join(' ').toLowerCase().includes(consulta),
  )

  return (
    <section className="usuarios-modulo" aria-busy={cargando}>
      <div className="usuarios-encabezado">
        <h2>Directorio de profesionales</h2>
        <button className="usuarios-boton" type="button" disabled={cargando}
          onClick={() => setRevision((valor) => valor + 1)}>
          Actualizar directorio
        </button>
      </div>
      <label className="usuarios-busqueda">
        Buscar por nombre, usuario o correo
        <input type="search" value={busqueda} onChange={(evento) => setBusqueda(evento.target.value)} />
      </label>

      {cargando && <p role="status">Cargando profesionales…</p>}
      {error && <p className="usuarios-error" role="alert">{error}</p>}
      {!cargando && !error && profesional && (
        <section className="usuarios-formulario usuarios-formulario-gestion"
          aria-labelledby="titulo-ficha-profesional">
          <div className="usuarios-encabezado">
            <h3 id="titulo-ficha-profesional">Ficha de {profesional.username}</h3>
            <button className="usuarios-boton" type="button"
              onClick={() => {
                document.getElementById('ver-ficha-' + profesional.id)?.focus()
                setIdProfesional(null)
              }}>
              Cerrar ficha
            </button>
          </div>
          <dl>
            <dt>Nombre completo</dt>
            <dd>{[profesional.first_name, profesional.last_name].filter(Boolean).join(' ') || 'Sin registrar'}</dd>
            <dt>Usuario</dt>
            <dd>{profesional.username}</dd>
            <dt>Correo electrónico</dt>
            <dd>{profesional.email || 'Sin registrar'}</dd>
            <dt>Estado</dt>
            <dd>{profesional.is_active ? 'Activo' : 'Inactivo'}</dd>
          </dl>
          <PerfilProfesional key={profesional.id} id={profesional.id} token={token} />
        </section>
      )}
      {!cargando && !error && idProfesional !== null && !profesional && (
        <p role="status">Esta cuenta ya no aparece en el directorio.</p>
      )}
      {!cargando && !error && (
        filtradas.length ? (
          <div className="usuarios-tabla-contenedor usuarios-tabla-gestion">
            <table className="usuarios-tabla">
              <thead>
                <tr><th scope="col">Nombre</th><th scope="col">Usuario</th><th scope="col">Correo</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr>
              </thead>
              <tbody>
                {filtradas.map((cuenta) => (
                  <tr key={cuenta.id}>
                    <td>{[cuenta.first_name, cuenta.last_name].filter(Boolean).join(' ') || '—'}</td>
                    <td>{cuenta.username}</td>
                    <td>{cuenta.email || '—'}</td>
                    <td>{cuenta.is_active ? 'Activo' : 'Inactivo'}</td>
                    <td>
                      <button className="usuarios-boton" type="button"
                        id={'ver-ficha-' + cuenta.id}
                        aria-label={'Ver ficha de ' + cuenta.username}
                        aria-pressed={idProfesional === cuenta.id}
                        onClick={() => setIdProfesional(cuenta.id)}>
                        Ver ficha
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p>{consulta ? 'No hay resultados para esta búsqueda.' : 'Aún no hay cuentas con rol Profesional.'}</p>
      )}
    </section>
  )
}
