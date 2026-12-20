import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeCrearFaenas } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Servicio, ServicioInput } from '../types'
import { NominaFaenas } from './NominaFaenas'
import { SupervisoresFaena } from './SupervisoresFaena'

type Edicion = { id: number | null; datos: ServicioInput }

/**
 * RF_13 CA1: faenas creadas desde la app (nombre, mandante, lugar, inicio y término).
 * El supervisor también crea faenas y queda asignado a ellas; solo ve y edita las suyas.
 * Debajo, los supervisores asignados a cada faena (HR-03) y la nómina de trabajadores (HR-02).
 */
export function Faenas() {
  const api = useApi()
  const usuario = useUsuario()
  const esSupervisor = usuario.rol === 'SUPERVISOR'
  const cargar = useCallback(
    () => Promise.all([api.listarServicios(usuario), usuario.rol === 'SUPER_ADMIN' ? api.listarEmpresas(usuario) : Promise.resolve([])]),
    [api, usuario],
  )
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null)

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [todas, empresas] = datos!
  const faenas = esSupervisor ? todas.filter((s) => s.puede_editar) : todas
  const mandantes = [...new Set(todas.map((s) => s.mandante).filter(Boolean))].sort()
  const nombreEmpresa = (id: number) => empresas.find((e) => e.id === id)?.nombre ?? ''

  const vacia: ServicioInput = {
    empresa_id: usuario.empresa_id ?? empresas[0]?.id ?? 0, nombre: '', mandante: '', lugar: '', fecha_inicio: '', fecha_termino: '',
  }
  const abrir = (s?: Servicio) => {
    setErrorForm(null)
    setAviso(null)
    setEdicion(s
      ? { id: s.id, datos: { empresa_id: s.empresa_id, nombre: s.nombre, mandante: s.mandante, lugar: s.lugar, fecha_inicio: s.fecha_inicio, fecha_termino: s.fecha_termino ?? '' } }
      : { id: null, datos: vacia })
  }
  const cambiar = <K extends keyof ServicioInput>(k: K, v: ServicioInput[K]) =>
    setEdicion((e) => (e ? { ...e, datos: { ...e.datos, [k]: v } } : e))

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!edicion) return
    setErrorForm(null)
    const { empresa_id, ...cambios } = edicion.datos
    try {
      if (edicion.id === null) {
        await api.crearServicio({ ...edicion.datos, empresa_id: empresa_id || empresas[0]?.id || 0 })
        setAviso({ texto: esSupervisor ? 'Faena creada. Quedaste asignado a ella.' : 'Faena creada.', ok: true })
      } else {
        await api.actualizarServicio(edicion.id, cambios)
        setAviso({ texto: 'Cambios guardados.', ok: true })
      }
      setEdicion(null)
      recargar()
    } catch (err) {
      setErrorForm((err as Error).message)
    }
  }

  async function cambiarEstado(s: Servicio) {
    setAviso(null)
    try {
      await api.actualizarServicio(s.id, { activa: !s.activa })
      setAviso({ texto: s.activa ? `Faena "${s.nombre}" desactivada: ya no recibe registros nuevos.` : `Faena "${s.nombre}" activada.`, ok: true })
      recargar()
    } catch (err) {
      setAviso({ texto: (err as Error).message, ok: false })
    }
  }

  return (
    <section>
      <div className="cabecera">
        <h1>Faenas</h1>
        {puedeCrearFaenas(usuario.rol) && !edicion && <button className="btn" onClick={() => abrir()}>Nueva faena</button>}
      </div>
      {esSupervisor && <p className="sub-claro">Ves las faenas que tienes asignadas. Si creas una, quedas asignado a ella.</p>}
      {aviso && <p className={`aviso ${aviso.ok ? 'aviso-ok' : 'aviso-error'}`} role="status">{aviso.texto}</p>}

      {edicion && (
        <form className="tarjeta formulario" onSubmit={guardar} aria-label={edicion.id === null ? 'Nueva faena' : 'Editar faena'} noValidate>
          <h2>{edicion.id === null ? 'Nueva faena' : 'Editar faena'}</h2>
          {usuario.rol === 'SUPER_ADMIN' && edicion.id === null && (
            <label>Empresa
              <select value={edicion.datos.empresa_id || empresas[0]?.id || ''} onChange={(e) => cambiar('empresa_id', Number(e.target.value))}>
                {empresas.map((em) => <option key={em.id} value={em.id}>{em.nombre}</option>)}
              </select>
            </label>
          )}
          <label>Nombre de la faena<input value={edicion.datos.nombre} placeholder="Montaje estructural Galpón 3" onChange={(e) => cambiar('nombre', e.target.value)} /></label>
          <label>Empresa mandante
            <input value={edicion.datos.mandante} list="mandantes-faena" placeholder="Elige uno existente o escribe uno nuevo" onChange={(e) => cambiar('mandante', e.target.value)} />
          </label>
          <datalist id="mandantes-faena">{mandantes.map((m) => <option key={m} value={m} />)}</datalist>
          <label>Lugar<input value={edicion.datos.lugar} placeholder="Planta, área o dirección" onChange={(e) => cambiar('lugar', e.target.value)} /></label>
          <label>Fecha de inicio<input type="date" value={edicion.datos.fecha_inicio} onChange={(e) => cambiar('fecha_inicio', e.target.value)} /></label>
          <label>Fecha de término<input type="date" value={edicion.datos.fecha_termino} onChange={(e) => cambiar('fecha_termino', e.target.value)} /></label>
          {errorForm && <p className="error" role="alert">{errorForm}</p>}
          <div className="acciones">
            <button className="btn" type="submit">{edicion.id === null ? 'Crear faena' : 'Guardar cambios'}</button>
            <button className="btn btn-sec" type="button" onClick={() => setEdicion(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {faenas.length === 0 ? (
        <p className="sub-claro">{esSupervisor ? 'No tienes faenas asignadas.' : 'No hay faenas registradas.'}</p>
      ) : (
        <div className="tabla-scroll">
          <table aria-label="Faenas">
            <thead>
              <tr>
                <th>Faena</th>{usuario.rol === 'SUPER_ADMIN' && <th>Empresa</th>}<th>Mandante</th><th>Lugar</th><th>Inicio</th><th>Término</th><th>Estado</th><th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {faenas.map((s) => (
                <tr key={s.id}>
                  <td>{s.nombre}</td>
                  {usuario.rol === 'SUPER_ADMIN' && <td>{nombreEmpresa(s.empresa_id)}</td>}
                  <td>{s.mandante || '—'}</td>
                  <td>{s.lugar || '—'}</td>
                  <td>{s.fecha_inicio}</td>
                  <td>{s.fecha_termino ?? '—'}</td>
                  <td><span className={`badge badge-${s.activa ? 'vigente' : 'vencido'}`}>{s.activa ? 'Activa' : 'Inactiva'}</span></td>
                  <td>
                    {s.puede_editar && (
                      <div className="acciones-fila">
                        <button className="btn btn-sec btn-chico" aria-label={`Editar ${s.nombre}`} onClick={() => abrir(s)}>Editar</button>
                        <button className="btn btn-sec btn-chico" aria-label={`${s.activa ? 'Desactivar' : 'Activar'} ${s.nombre}`} onClick={() => cambiarEstado(s)}>
                          {s.activa ? 'Desactivar' : 'Activar'}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {faenas.length > 0 && <SupervisoresFaena faenas={faenas} nombreEmpresa={usuario.rol === 'SUPER_ADMIN' ? nombreEmpresa : undefined} />}
      <NominaFaenas faenas={faenas} empresas={empresas} />
    </section>
  )
}
