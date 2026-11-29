import { apiFetch } from '../sesionApi'
import { useEffect, useState, type FormEvent } from 'react'
import './Usuarios.css'

type Empresa = {
  id: number
  razon_social: string
  rut: string
  contacto: string
  activa: boolean
}

const ruta = '/api/empresas/'
const campos = [
  { nombre: 'razon_social', etiqueta: 'Razón social', maximo: 180 },
  { nombre: 'rut', etiqueta: 'RUT', maximo: 20 },
  { nombre: 'contacto', etiqueta: 'Contacto', maximo: 180 },
] as const

async function consultar(token: string, destino: string, opciones: RequestInit = {}) {
  const respuesta = await apiFetch(destino, {
    ...opciones,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  })
  if (respuesta.status === 401) throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
  if (respuesta.status === 403) throw new Error('Tu cuenta no tiene permiso para administrar empresas.')
  if (respuesta.status === 400) {
    const errores = await respuesta.json().catch(() => null)
    if (errores && typeof errores === 'object') {
      const textos = campos.flatMap(({ nombre, etiqueta }) => {
        const mensajes = errores[nombre]
        return Array.isArray(mensajes) ? mensajes
          .filter((mensaje): mensaje is string => typeof mensaje === 'string')
          .map((mensaje) => etiqueta + ': ' + mensaje) : []
      })
      if (textos.length) throw new Error(textos.join(' '))
    }
  }
  if (!respuesta.ok) throw new Error('No se pudo completar la operación (HTTP ' + respuesta.status + ').')
  return respuesta.json()
}

export default function Empresas({ token }: { token: string }) {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [edicion, setEdicion] = useState<Empresa | 'nueva' | null>(null)
  const [revision, setRevision] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [errorLista, setErrorLista] = useState('')
  const [errorCambio, setErrorCambio] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [pendiente, setPendiente] = useState<Empresa | null>(null)

  useEffect(() => {
    const control = new AbortController()
    setCargando(true)
    setErrorLista('')
    void consultar(token, ruta, { signal: control.signal })
      .then((datos: Empresa[]) => {
        if (!control.signal.aborted) setEmpresas(datos)
      })
      .catch((error: unknown) => {
        if (!control.signal.aborted) {
          setEmpresas([])
          setErrorLista(error instanceof Error ? error.message : 'No se pudo cargar el listado.')
        }
      })
      .finally(() => { if (!control.signal.aborted) setCargando(false) })
    return () => control.abort()
  }, [token, revision])

  const ocupado = cargando || guardando || Boolean(errorLista)
  const actual = edicion && edicion !== 'nueva' ? edicion : null

  function cerrar() {
    setEdicion(null)
    setPendiente(null)
    setErrorCambio('')
  }

  async function aplicar(empresa: Empresa | null, datos: object, confirmacion: string) {
    if (ocupado) return
    setGuardando(true)
    setErrorCambio('')
    setMensaje('')
    try {
      await consultar(token, empresa ? ruta + empresa.id + '/' : ruta, {
        method: empresa ? 'PATCH' : 'POST',
        body: JSON.stringify(datos),
      })
      cerrar()
      setCargando(true)
      setRevision((valor) => valor + 1)
      setMensaje(confirmacion)
    } catch (error: unknown) {
      setErrorCambio(error instanceof TypeError
        ? 'Se perdió la conexión. Actualiza el listado antes de reintentar.'
        : error instanceof Error ? error.message : 'No se pudo confirmar el cambio.')
    } finally {
      setGuardando(false)
    }
  }

  function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const formulario = new FormData(evento.currentTarget)
    const datos = Object.fromEntries(campos.map(({ nombre }) =>
      [nombre, String(formulario.get(nombre) ?? '').trim()],
    ))
    void aplicar(actual, datos, actual ? 'Empresa actualizada.' : 'Empresa registrada.')
  }

  return (
    <section className="usuarios-modulo" aria-busy={cargando || guardando}>
      <div className="usuarios-encabezado">
        <h2>Empresas clientes</h2>
        <div className="usuarios-acciones">
          <button type="button" className="usuarios-boton" disabled={ocupado || !!edicion || !!pendiente}
            onClick={() => { setMensaje(''); setEdicion('nueva') }}>Nueva empresa</button>
          <button type="button" className="usuarios-boton" disabled={cargando || guardando}
            onClick={() => { cerrar(); setRevision((valor) => valor + 1) }}>Actualizar listado</button>
        </div>
      </div>
      {cargando && <p role="status">Cargando empresas…</p>}
      {guardando && <p role="status">Guardando cambios…</p>}
      {mensaje && <p className="usuarios-confirmacion" role="status">{mensaje}</p>}
      {errorLista && <p className="usuarios-error" role="alert">{errorLista}</p>}
      {errorCambio && <p className="usuarios-error" role="alert">{errorCambio}</p>}
      {edicion && (
        <form className="usuarios-formulario usuarios-formulario-gestion" onSubmit={guardar}>
          <h3>{actual ? 'Editar empresa' : 'Nueva empresa'}</h3>
          <fieldset disabled={ocupado}>
            {campos.map(({ nombre, etiqueta, maximo }) => (
              <label key={nombre}>
                {etiqueta}
                <input name={nombre} maxLength={maximo} defaultValue={actual?.[nombre] ?? ''} required />
              </label>
            ))}
          </fieldset>
          <div className="usuarios-acciones-fila">
            <button type="submit" className="usuarios-boton" disabled={ocupado}>Guardar empresa</button>
            <button type="button" className="usuarios-boton" disabled={guardando} onClick={cerrar}>Cancelar</button>
          </div>
        </form>
      )}
      {pendiente && (
        <section className="usuarios-formulario usuarios-formulario-gestion" aria-labelledby="confirmar-empresa">
          <h3 id="confirmar-empresa">¿{pendiente.activa ? 'Desactivar' : 'Activar'} {pendiente.razon_social}?</h3>
          <div className="usuarios-acciones-fila">
            <button type="button" className="usuarios-boton" disabled={ocupado}
              onClick={() => void aplicar(pendiente, { activa: !pendiente.activa },
                pendiente.activa ? 'Empresa desactivada.' : 'Empresa activada.')}>Confirmar</button>
            <button type="button" className="usuarios-boton" disabled={guardando} onClick={cerrar}>Cancelar</button>
          </div>
        </section>
      )}
      {!cargando && !errorLista && (
        empresas.length ? (
          <div className="usuarios-tabla-gestion">
            <table className="usuarios-tabla">
              <thead><tr><th>Razón social</th><th>RUT</th><th>Contacto</th><th>Estado</th><th>Acciones</th></tr></thead>
              <tbody>
                {empresas.map((empresa) => (
                  <tr key={empresa.id}>
                    <td>{empresa.razon_social}</td><td>{empresa.rut}</td><td>{empresa.contacto}</td>
                    <td>{empresa.activa ? 'Activa' : 'Inactiva'}</td>
                    <td>
                      <div className="usuarios-acciones-fila">
                        <button type="button" className="usuarios-boton" disabled={ocupado || !!edicion || !!pendiente}
                          onClick={() => { setMensaje(''); setEdicion(empresa) }}>Editar</button>
                        <button type="button" className="usuarios-boton" disabled={ocupado || !!edicion || !!pendiente}
                          onClick={() => { setMensaje(''); setPendiente(empresa) }}>
                          {empresa.activa ? 'Desactivar' : 'Activar'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p>Aún no hay empresas registradas.</p>
      )}
    </section>
  )
}
