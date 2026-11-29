import { apiFetch } from '../sesionApi'
import './Usuarios.css'
import { useEffect, useState, type FormEvent } from 'react'

type EmpresaCliente = { id: number; razon_social: string; activa: boolean }
type ContextoUsuarios = {
  empresas: EmpresaCliente[]
  empresa_fija: number | null
  roles_creacion: string[]
}

type Usuario = {
  vinculo_empresa?: { empresa_id: number; empresa: string; rut: string } | null
  id: number
  username: string
  first_name: string
  last_name: string
  email: string
  is_active: boolean
  roles: string[]
  capacidades?: {
    editar: boolean
    cambiar_estado: boolean
    roles_edicion: string[]
    roles_creacion: string[]
  }
}

type Props = {
  token: string
}

const campos = [
  { name: 'username', label: 'Nombre de usuario', type: 'text', maxLength: 150, autoComplete: 'off' },
  { name: 'first_name', label: 'Nombre', type: 'text', maxLength: 150, autoComplete: 'off' },
  { name: 'last_name', label: 'Apellido', type: 'text', maxLength: 150, autoComplete: 'off' },
  { name: 'email', label: 'Correo electrónico', type: 'email', maxLength: 254, autoComplete: 'off' },
  { name: 'password', label: 'Contraseña', type: 'password', minLength: 8, autoComplete: 'new-password' },
] as const

const erroresAPI: Record<string, string> = {
  username: 'Revisa el nombre de usuario. Puede estar registrado o contener caracteres inválidos.',
  first_name: 'Revisa el nombre.',
  last_name: 'Revisa el apellido.',
  email: 'Revisa el correo electrónico. Puede estar registrado o tener un formato inválido.',
  password: 'Elige una contraseña de al menos ocho caracteres que no sea común ni solo numérica.',
  rol: 'Selecciona un rol válido.',
  empresa_id: 'Selecciona una empresa activa.',
  rut: 'Revisa el RUT. Puede ser inválido o estar registrado en esta empresa.',
}

export default function Usuarios({ token }: Props) {
  const [usuarios, setUsuarios] = useState<Usuario[]>([])
  const [contexto, setContexto] = useState<ContextoUsuarios | null>(null)
  const [errorEmpresas, setErrorEmpresas] = useState('')

  useEffect(() => {
    const control = new AbortController()
    setErrorEmpresas('')
    setContexto(null)
    void apiFetch('/api/usuarios/contexto/', {
      headers: { Authorization: 'Bearer ' + token },
      signal: control.signal,
    }).then(async (respuesta) => {
      if (!respuesta.ok) throw new Error('No se pudieron consultar los permisos de tu cuenta.')
      const datos: ContextoUsuarios = await respuesta.json()
      if (!control.signal.aborted) setContexto(datos)
    }).catch(() => {
      if (!control.signal.aborted) setErrorEmpresas('No se pudieron consultar los permisos de tu cuenta.')
    })
    return () => control.abort()
  }, [token])
  const [busqueda, setBusqueda] = useState('')
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')

  const [formularioAbierto, setFormularioAbierto] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [erroresFormulario, setErroresFormulario] = useState<Record<string, string>>({})
  const [confirmacion, setConfirmacion] = useState('')
  const [revision, setRevision] = useState(0)
  const [edicion, setEdicion] = useState<Usuario | null>(null)
  const [pendiente, setPendiente] = useState<Usuario | null>(null)
  const [errorCambio, setErrorCambio] = useState('')
  const roles = contexto?.roles_creacion ?? []
  const empresas = contexto?.empresas ?? []
  const empresaFija = contexto?.empresa_fija ?? null
  const ocupado = guardando || cargando || Boolean(error)
  const hayFormulario = formularioAbierto || Boolean(edicion || pendiente)

  function actualizarListado() {
    setError('')
    setCargando(true)
    setRevision((valor) => valor + 1)
  }

  async function crearUsuario(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (guardando) return

    const formulario = new FormData(evento.currentTarget)
    const datos = {
      username: String(formulario.get('username') ?? '').trim(),
      first_name: String(formulario.get('first_name') ?? '').trim(),
      last_name: String(formulario.get('last_name') ?? '').trim(),
      email: String(formulario.get('email') ?? '').trim(),
      password: String(formulario.get('password') ?? ''),
      rol: String(formulario.get('rol') ?? ''),
    }
    const empresa = String(empresaFija ?? formulario.get('empresa_id') ?? '')
    const rut = String(formulario.get('rut') ?? '').trim()
    const errores: Record<string, string> = {}
    if (rut && !empresa) errores.empresa_id = 'Selecciona la empresa del usuario.'
    if (empresa && !rut) errores.rut = 'Ingresa el RUT del usuario.'
    for (const campo of campos) {
      if (!datos[campo.name].trim()) {
        errores[campo.name] = 'Completa este campo.'
      }
    }
    if (datos.password.trim().length < 8) errores.password = erroresAPI.password
    if (!roles.includes(datos.rol)) errores.rol = erroresAPI.rol

    setConfirmacion('')
    setErroresFormulario(errores)
    if (Object.keys(errores).length > 0) return

    setGuardando(true)
    try {
      const respuesta = await apiFetch('/api/usuarios/', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(empresa ? { ...datos, empresa_id: Number(empresa), rut } : datos),
      })

      if (respuesta.ok) {
        setFormularioAbierto(false)
        setBusqueda('')
        setConfirmacion('Usuario creado correctamente.')
        actualizarListado()
        return
      }

      if (respuesta.status === 401 || respuesta.status === 403) {
        setErroresFormulario({
          general: respuesta.status === 401
            ? 'La sesión expiró. Vuelve a iniciar sesión.'
            : 'Tu cuenta no tiene permiso para crear usuarios.',
        })
        return
      }

      if (respuesta.status === 400) {
        const detalle = await respuesta.json().catch(() => null)
        for (const campo of Object.keys(erroresAPI)) {
          if (detalle?.[campo]) errores[campo] = erroresAPI[campo]
        }
      }
      if (Object.keys(errores).length === 0) {
        errores.general = 'No se pudo confirmar la creación. Revisa el listado antes de volver a intentarlo.'
      }
      setErroresFormulario(errores)
    } catch {
      setErroresFormulario({
        general: 'Se perdió la conexión. Revisa el listado antes de volver a intentarlo.',
      })
    } finally {
      setGuardando(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()

    async function cargarUsuarios() {
      try {
        const respuesta = await apiFetch('/api/usuarios/', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
        })

        if (respuesta.status === 401) {
          throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
        }
        if (respuesta.status === 403) {
          throw new Error('Tu cuenta no tiene permiso para consultar usuarios.')
        }
        if (!respuesta.ok) {
          throw new Error(
            `No fue posible cargar usuarios (HTTP ${respuesta.status})`
          )
        }

        const datos = await respuesta.json()

        if (controller.signal.aborted) return

        setUsuarios(
          Array.isArray(datos) ? datos : datos.results ?? []
        )
      } catch (err) {
        if (controller.signal.aborted) return

        setUsuarios([])
        setError(
          err instanceof Error
            ? err.message
            : 'Error al consultar usuarios'
        )
      } finally {
        if (!controller.signal.aborted) {
          setCargando(false)
        }
      }
    }

    cargarUsuarios()

    return () => controller.abort()
  }, [token, revision])

  const filtrados = usuarios.filter((usuario) => {
    const texto = [
      usuario.username,
      usuario.first_name,
      usuario.last_name,
      usuario.email,
      ...usuario.roles,
    ].join(' ').toLowerCase()

    return texto.includes(busqueda.toLowerCase())
  })

  async function actualizarUsuario(
    usuario: Usuario,
    cambios: Record<string, string | boolean>,
    mensaje: string,
  ) {
    if (ocupado) return
    setGuardando(true)
    setErrorCambio('')
    setConfirmacion('')
    try {
      const respuesta = await apiFetch('/api/usuarios/' + usuario.id + '/', {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(cambios),
      })
      if (!respuesta.ok) {
        if (respuesta.status === 401) throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
        if (respuesta.status === 403) throw new Error('Tu cuenta no tiene permiso para hacer este cambio.')
        if (respuesta.status === 404) throw new Error('La cuenta ya no está disponible. Actualiza el listado.')
        if (respuesta.status === 400) {
          const datos = await respuesta.json().catch(() => null)
          const etiquetas: Record<string, string> = {
            first_name: 'Nombre', last_name: 'Apellido', email: 'Correo',
            rol: 'Rol', is_active: 'Estado', empresa_id: 'Empresa', rut: 'RUT',
          }
          if (datos && typeof datos === 'object') {
            const mensajes = Object.entries(datos).flatMap(([campo, valor]) => {
              const textos = (Array.isArray(valor) ? valor : [valor])
                .filter((texto): texto is string => typeof texto === 'string')
              const etiqueta = etiquetas[campo]
              return textos.map((texto) => etiqueta ? etiqueta + ': ' + texto : texto)
            })
            if (mensajes.length) throw new Error(mensajes.join(' '))
          }
        }
        throw new Error('No se pudo confirmar el cambio. Actualiza el listado antes de reintentar.')
      }
      setEdicion(null)
      setPendiente(null)
      setConfirmacion(mensaje)
      actualizarListado()
    } catch (err) {
      setErrorCambio(err instanceof TypeError
        ? 'Se perdió la conexión. Actualiza el listado antes de reintentar.'
        : err instanceof Error ? err.message : 'No se pudo guardar el cambio.')
    } finally {
      setGuardando(false)
    }
  }

  function guardarEdicion(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!edicion?.capacidades?.editar) return
    const formulario = new FormData(evento.currentTarget)
    const cambios: Record<string, string | boolean> = {}
    for (const campo of ['first_name', 'last_name', 'email'] as const) {
      const valor = String(formulario.get(campo) ?? '').trim()
      if (valor !== edicion[campo]) cambios[campo] = valor
    }
    const empresa = String(formulario.get('empresa_id') ?? '')
    const rut = String(formulario.get('rut') ?? '').trim()
    if (empresa && empresa !== String(edicion.vinculo_empresa?.empresa_id ?? '')) {
      cambios.empresa_id = empresa
    }
    if (rut && rut !== edicion.vinculo_empresa?.rut) cambios.rut = rut
    const rol = formulario.get('rol')
    if (typeof rol === 'string' && edicion.capacidades.roles_edicion.includes(rol)) cambios.rol = rol
    if (!Object.keys(cambios).length) {
      setErrorCambio('No hay cambios para guardar.')
      return
    }
    void actualizarUsuario(edicion, cambios, 'Usuario actualizado correctamente.')
  }

  function cerrarCambio() {
    setEdicion(null)
    setPendiente(null)
    setErrorCambio('')
  }

  return (
    <section className="usuarios-modulo" aria-busy={cargando || guardando}>
      <div className="usuarios-encabezado">
        <div>
          <h2>Gestión de usuarios</h2>
          <p>Usuarios registrados en SantiApp</p>
        </div>
        <div className="usuarios-acciones">
          <span>Total: {usuarios.length}</span>
          <button className="usuarios-boton" type="button"
            disabled={ocupado || hayFormulario || !roles.length}
            onClick={() => {
              setErroresFormulario({})
              setConfirmacion('')
              setFormularioAbierto(true)
            }}>
            Nuevo usuario
          </button>
          <button className="usuarios-boton" type="button"
            disabled={guardando || cargando}
            onClick={() => {
              cerrarCambio()
              actualizarListado()
            }}>
            {cargando ? 'Cargando…' : 'Actualizar listado'}
          </button>
        </div>
      </div>

      {confirmacion && <p className="usuarios-confirmacion" role="status">{confirmacion}</p>}
      {error && <p className="usuarios-error" role="alert">{error}</p>}
      {errorEmpresas && !error && <p className="usuarios-error" role="alert">{errorEmpresas}</p>}

      {formularioAbierto && (
        <form className="usuarios-formulario usuarios-formulario-gestion" onSubmit={crearUsuario}>
          <h3>Nuevo usuario</h3>
          <fieldset disabled={ocupado}>
            {campos.map(({ name, label, ...atributos }) => (
              <label key={name}>
                {label}
                <input name={name} {...atributos} required aria-invalid={Boolean(erroresFormulario[name])} />
                {erroresFormulario[name] && <span role="alert">{erroresFormulario[name]}</span>}
              </label>
            ))}
            <label>
              Rol
              <select name="rol" required defaultValue="" aria-invalid={Boolean(erroresFormulario.rol)}>
                <option value="" disabled>Selecciona un rol</option>
                {roles.map((rol) => <option key={rol}>{rol}</option>)}
              </select>
              {erroresFormulario.rol && <span role="alert">{erroresFormulario.rol}</span>}
            </label>
            <CamposEmpresa empresas={empresas} error={errorEmpresas} empresaFija={empresaFija} />
            {erroresFormulario.empresa_id && <p role="alert">{erroresFormulario.empresa_id}</p>}
            {erroresFormulario.rut && <p role="alert">{erroresFormulario.rut}</p>}
            <button className="usuarios-boton" type="submit">Crear usuario</button>
          </fieldset>
          {erroresFormulario.general && <p role="alert">{erroresFormulario.general}</p>}
          <button className="usuarios-boton" type="button" disabled={guardando}
            onClick={() => setFormularioAbierto(false)}>Cancelar</button>
        </form>
      )}

      {edicion && (
        <form key={edicion.id} className="usuarios-formulario usuarios-formulario-gestion" onSubmit={guardarEdicion}>
          <h3>Editar a {edicion.username}</h3>
          <fieldset disabled={ocupado}>
            <label>Nombre<input name="first_name" maxLength={150} defaultValue={edicion.first_name} /></label>
            <label>Apellido<input name="last_name" maxLength={150} defaultValue={edicion.last_name} /></label>
            <label>Correo electrónico<input name="email" type="email" maxLength={254} defaultValue={edicion.email} /></label>
            {!!edicion.capacidades?.roles_edicion.length && (
              <label>
                Rol
                <select name="rol" defaultValue="">
                  <option value="">Conservar rol actual</option>
                  {edicion.capacidades.roles_edicion.map((rol) => <option key={rol}>{rol}</option>)}
                </select>
              </label>
            )}
            {!!edicion.capacidades?.roles_edicion.length && (
              <CamposEmpresa empresas={empresas} error={errorEmpresas} empresaFija={empresaFija} vinculo={edicion.vinculo_empresa} />
            )}
            <button className="usuarios-boton" type="submit">Guardar cambios</button>
          </fieldset>
          {errorCambio && <p className="usuarios-error" role="alert">{errorCambio}</p>}
          <button className="usuarios-boton" type="button" disabled={guardando} onClick={cerrarCambio}>
            Cancelar
          </button>
        </form>
      )}

      {pendiente && (
        <section className="usuarios-formulario usuarios-formulario-gestion" aria-labelledby="usuarios-confirmar">
          <h3 id="usuarios-confirmar">
            ¿{pendiente.is_active ? 'Desactivar' : 'Activar'} la cuenta de {pendiente.username}?
          </h3>
          <button className="usuarios-boton" type="button" disabled={ocupado}
            onClick={() => {
              if (!pendiente.capacidades?.cambiar_estado) return
              void actualizarUsuario(pendiente, { is_active: !pendiente.is_active },
                pendiente.is_active ? 'Usuario desactivado.' : 'Usuario activado.')
            }}>
            {pendiente.is_active ? 'Confirmar desactivación' : 'Confirmar activación'}
          </button>
          <button className="usuarios-boton" type="button" disabled={guardando} onClick={cerrarCambio}>
            Cancelar
          </button>
          {errorCambio && <p className="usuarios-error" role="alert">{errorCambio}</p>}
        </section>
      )}
      {guardando && <p role="status">Guardando cambios…</p>}

      <label className="usuarios-busqueda">
        Buscar usuarios
        <input type="search" value={busqueda} onChange={(evento) => setBusqueda(evento.target.value)} />
      </label>
      {cargando && <p role="status">Cargando usuarios…</p>}
      {!cargando && !error && (
        filtrados.length ? (
          <div className="usuarios-tabla-contenedor usuarios-tabla-gestion">
            <table className="usuarios-tabla">
              <thead><tr><th>Usuario</th><th>Correo</th><th>Empresa</th><th>Rol</th><th>Estado</th><th>Acciones</th></tr></thead>
              <tbody>
                {filtrados.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.username}</strong>
                      <div>{[u.first_name, u.last_name].filter(Boolean).join(' ')}</div>
                    </td>
                    <td>{u.email || '—'}</td>
                    <td>{u.vinculo_empresa?.empresa ?? '—'}</td>
                    <td>{u.roles.join(', ') || 'Sin rol'}</td>
                    <td>{u.is_active ? 'Activo' : 'Inactivo'}</td>
                    <td>
                      <div className="usuarios-acciones-fila">
                        {u.capacidades?.editar && (
                          <button className="usuarios-boton" type="button"
                            aria-label={'Editar a ' + u.username}
                            disabled={ocupado || hayFormulario} onClick={() => setEdicion(u)}>
                            Editar
                          </button>
                        )}
                        {u.capacidades?.cambiar_estado && (
                          <button className="usuarios-boton" type="button"
                            aria-label={(u.is_active ? 'Desactivar a ' : 'Activar a ') + u.username}
                            disabled={ocupado || hayFormulario} onClick={() => setPendiente(u)}>
                            {u.is_active ? 'Desactivar' : 'Activar'}
                          </button>
                        )}
                        {!u.capacidades?.editar && !u.capacidades?.cambiar_estado && '—'}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p>{busqueda ? 'No hay usuarios que coincidan con la búsqueda.' : 'No hay usuarios registrados.'}</p>
      )}
    </section>
  )
}


function CamposEmpresa({ empresas, error, empresaFija, vinculo }: {
  empresas: EmpresaCliente[]
  error: string
  empresaFija: number | null
  vinculo?: Usuario['vinculo_empresa']
}) {
  const disponibles = empresas.filter((empresa) => empresa.activa || empresa.id === vinculo?.empresa_id)
  if (empresaFija !== null) {
    return (
      <>
        <p>Empresa: {empresas.find((empresa) => empresa.id === empresaFija)?.razon_social}</p>
        <label>
          RUT
          <input name="rut" maxLength={20} defaultValue={vinculo?.rut ?? ''} required />
        </label>
      </>
    )
  }
  return (
    <>
      <label>
        Empresa cliente
        <select name="empresa_id" defaultValue={vinculo?.empresa_id ?? ''}
          disabled={Boolean(error) || (!disponibles.length && !vinculo)}>
          <option value="" disabled={Boolean(vinculo)}>Sin empresa asignada</option>
          {vinculo && !disponibles.some((empresa) => empresa.id === vinculo.empresa_id) && (
            <option value={vinculo.empresa_id}>{vinculo.empresa}</option>
          )}
          {disponibles.map((empresa) => (
            <option key={empresa.id} value={empresa.id}>{empresa.razon_social}</option>
          ))}
        </select>
      </label>
      <label>
        RUT (requerido para cuentas de empresa)
        <input name="rut" maxLength={20} defaultValue={vinculo?.rut ?? ''}
          disabled={Boolean(error) || (!disponibles.length && !vinculo)} />
      </label>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
