import { apiFetch } from '../sesionApi'
import { useEffect, useState, type FormEvent } from 'react'

type Perfil = {
  especialidad: string
  telefono_laboral: string
  puede_editar: boolean
}

async function consultarPerfil(ruta: string, opciones: RequestInit): Promise<Perfil> {
  const respuesta = await apiFetch(ruta, opciones)
  if (respuesta.status === 401) throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
  if (respuesta.status === 403) throw new Error('Tu cuenta no tiene permiso para realizar esta operación.')
  if (respuesta.status === 404) throw new Error('La cuenta ya no aparece como profesional.')
  if (!respuesta.ok) throw new Error('No se pudo completar la operación (HTTP ' + respuesta.status + ').')
  return respuesta.json()
}

export default function PerfilProfesional({ id, token }: { id: number; token: string }) {
  const [perfil, setPerfil] = useState<Perfil | null>(null)
  const [especialidad, setEspecialidad] = useState('')
  const [telefono, setTelefono] = useState('')
  const [error, setError] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [revision, setRevision] = useState(0)
  const ruta = '/api/usuarios/' + id + '/perfil-profesional/'

  useEffect(() => {
    const control = new AbortController()
    setCargando(true)
    setPerfil(null)
    setError('')
    setConfirmacion('')
    void consultarPerfil(ruta, {
      headers: { Authorization: 'Bearer ' + token },
      signal: control.signal,
    }).then((datos) => {
      if (control.signal.aborted) return
      setPerfil(datos)
      setEspecialidad(datos.especialidad)
      setTelefono(datos.telefono_laboral)
    }).catch((err: unknown) => {
      if (!control.signal.aborted) {
        setError(err instanceof TypeError
          ? 'No se pudo conectar con el servidor.'
          : err instanceof Error ? err.message : 'No se pudo cargar la ficha.')
      }
    }).finally(() => {
      if (!control.signal.aborted) setCargando(false)
    })
    return () => control.abort()
  }, [ruta, token, revision])

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!perfil?.puede_editar || guardando) return
    const cambios: Partial<Omit<Perfil, 'puede_editar'>> = {}
    if (especialidad.trim() !== perfil.especialidad) cambios.especialidad = especialidad.trim()
    if (telefono.trim() !== perfil.telefono_laboral) cambios.telefono_laboral = telefono.trim()
    if (!Object.keys(cambios).length) return
    setGuardando(true)
    setError('')
    setConfirmacion('')
    try {
      const datos = await consultarPerfil(ruta, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(cambios),
      })
      setPerfil(datos)
      setEspecialidad(datos.especialidad)
      setTelefono(datos.telefono_laboral)
      setConfirmacion('Datos profesionales guardados.')
    } catch (err: unknown) {
      setError(err instanceof TypeError
        ? 'Se perdió la conexión. Vuelve a abrir la ficha para comprobar si se guardó.'
        : err instanceof Error ? err.message : 'No se pudieron guardar los cambios.')
    } finally {
      setGuardando(false)
    }
  }

  if (cargando) return <p role="status">Cargando datos profesionales…</p>
  if (!perfil) {
    return (
      <div>
        <p className="usuarios-error" role="alert">{error}</p>
        <button className="usuarios-boton" type="button"
          onClick={() => setRevision((valor) => valor + 1)}>Reintentar</button>
      </div>
    )
  }
  if (!perfil.puede_editar) {
    return (
      <dl>
        <dt>Especialidad</dt><dd>{perfil.especialidad || 'Sin registrar'}</dd>
        <dt>Teléfono laboral</dt><dd>{perfil.telefono_laboral || 'Sin registrar'}</dd>
      </dl>
    )
  }
  const hayCambios = especialidad.trim() !== perfil.especialidad
    || telefono.trim() !== perfil.telefono_laboral

  return (
    <form className="usuarios-formulario-gestion" onSubmit={guardar} aria-busy={guardando}>
      <h4>Datos profesionales</h4>
      <fieldset disabled={guardando}>
        <label>
          Especialidad (opcional)
          <input value={especialidad} maxLength={120}
            onChange={(evento) => setEspecialidad(evento.target.value)} />
        </label>
        <label>
          Teléfono laboral (opcional)
          <input type="tel" value={telefono} maxLength={30}
            onChange={(evento) => setTelefono(evento.target.value)} />
        </label>
      </fieldset>
      <button className="usuarios-boton" type="submit" disabled={guardando || !hayCambios}>
        {guardando ? 'Guardando…' : 'Guardar datos profesionales'}
      </button>
      {error && <p className="usuarios-error" role="alert">{error}</p>}
      {confirmacion && <p className="usuarios-confirmacion" role="status">{confirmacion}</p>}
    </form>
  )
}
