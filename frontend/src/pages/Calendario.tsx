import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeProgramarTareas } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Documento, EventoCalendario, TareaProgramadaInput, TipoDocumento, Trabajador } from '../types'

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
const TEXTO_ESTADO: Record<EventoCalendario['estado'], string> = { PENDIENTE: 'Pendiente', CUMPLIDA: 'Cumplida', ATRASADA: 'Atrasada' }
const CLASE: Record<EventoCalendario['estado'], string> = { PENDIENTE: 'por_vencer', CUMPLIDA: 'vigente', ATRASADA: 'vencido' }

export function sumarDias(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export function lunesDe(iso: string): string {
  const dia = (new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7
  return sumarDias(iso, -dia)
}
const hoyLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)

/** RF_13: calendario semanal de tareas por faena, con su estado (pendiente, cumplida o atrasada). */
export function Calendario() {
  const api = useApi()
  const usuario = useUsuario()
  const programa = puedeProgramarTareas(usuario.rol)
  const [semana, setSemana] = useState(() => lunesDe(hoyLocal()))
  const cargar = useCallback(
    () => Promise.all([
      api.calendario(semana, sumarDias(semana, 6)), api.listarServicios(usuario), api.listarFormatos(), api.listarTareasProgramadas(),
      // RF_13 CA2 (HR-27): datos del formulario (cargos de la nómina, procedimientos y catálogo de tipos).
      programa ? api.listarTrabajadores(usuario) : Promise.resolve<Trabajador[]>([]),
      programa ? api.listarDocumentos(usuario) : Promise.resolve<Documento[]>([]),
      programa ? api.listarTiposDocumento() : Promise.resolve<TipoDocumento[]>([]),
    ]),
    [api, usuario, semana, programa],
  )
  const { datos, error, cargando, recargar } = useCarga(cargar, semana)
  const [form, setForm] = useState<TareaProgramadaInput | null>(null)
  const [otroCargo, setOtroCargo] = useState('')
  const [errorForm, setErrorForm] = useState<string | null>(null)

  if (error) return <p className="error">{error}</p>
  if (cargando || !datos) return <p className="cargando">Cargando…</p>
  const [eventos, servicios, formatos, tareas, trabajadores, documentos, tipos] = datos
  const publicados = formatos.filter((f) => f.estado === 'PUBLICADO')
  const cambiar = <K extends keyof TareaProgramadaInput>(k: K, v: TareaProgramadaInput[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))
  const servicioForm = servicios.find((s) => s.id === form?.servicio_id)
  // Cargos sugeridos: los de la nómina de la faena elegida (y los ya marcados).
  const cargosSugeridos = [...new Set([
    ...trabajadores.filter((t) => t.servicio_id === form?.servicio_id).map((t) => t.cargo.trim()).filter(Boolean),
    ...(form?.cargos ?? []),
  ])].sort((a, b) => a.localeCompare(b))
  // Procedimiento: documentos de la empresa de la faena, de esa faena o de la empresa en general.
  const procedimientos = servicioForm
    ? documentos.filter((d) => d.empresa_id === servicioForm.empresa_id && (d.servicio_id == null || d.servicio_id === servicioForm.id))
    : []
  const alternar = (lista: (number | string)[] | undefined, v: number | string) => (lista ?? []).includes(v) ? (lista ?? []).filter((x) => x !== v) : [...(lista ?? []), v]

  function nueva() {
    setErrorForm(null)
    setOtroCargo('')
    setForm({ servicio_id: servicios[0]?.id ?? 0, formato_id: publicados[0]?.id ?? 0, frecuencia: 'DIARIA', fecha_inicio: hoyLocal(), hora: '08:30', responsable: 'SUPERVISOR', fecha_fin: null,
      nombre: '', cargos: [], procedimiento_id: null, documentos_requeridos: [] })
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    try {
      const cargos = otroCargo.trim() ? [...(form.cargos ?? []), otroCargo.trim()] : form.cargos
      await api.programarTarea({ ...form, cargos })
      setForm(null)
      recargar()
    } catch (err) {
      setErrorForm((err as Error).message)
    }
  }

  async function quitar(id: number) {
    await api.eliminarTareaProgramada(id)
    recargar()
  }

  const total = eventos.length
  const cumplidas = eventos.filter((e) => e.estado === 'CUMPLIDA').length
  const atrasadas = eventos.filter((e) => e.estado === 'ATRASADA').length

  return (
    <section>
      <div className="cabecera">
        <h1>Calendario de faena</h1>
        {programa && !form && <button className="btn" onClick={nueva}>Programar tarea</button>}
      </div>

      {form && (
        <form className="tarjeta formulario" onSubmit={guardar} aria-label="Programar tarea" noValidate>
          <h2>Programar tarea</h2>
          <label>Nombre de la tarea
            <input value={form.nombre ?? ''} maxLength={180} placeholder="Ej.: Izaje de vigas" onChange={(e) => cambiar('nombre', e.target.value)} />
          </label>
          <label>Servicio / faena
            <select value={form.servicio_id} onChange={(e) => setForm({ ...form, servicio_id: Number(e.target.value), cargos: [], procedimiento_id: null })}>
              {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select>
          </label>
          <label>Formato
            <select value={form.formato_id} onChange={(e) => cambiar('formato_id', Number(e.target.value))}>
              {publicados.map((f) => <option key={f.id} value={f.id}>{f.codigo} · {f.nombre}</option>)}
            </select>
          </label>
          <label>Frecuencia
            <select value={form.frecuencia} onChange={(e) => cambiar('frecuencia', e.target.value as TareaProgramadaInput['frecuencia'])}>
              <option value="DIARIA">Diaria</option><option value="SEMANAL">Semanal</option><option value="UNICA">Una vez</option>
            </select>
          </label>
          <label>Desde<input type="date" value={form.fecha_inicio} onChange={(e) => cambiar('fecha_inicio', e.target.value)} /></label>
          <label>Hasta (opcional)<input type="date" value={form.fecha_fin ?? ''} onChange={(e) => cambiar('fecha_fin', e.target.value || null)} /></label>
          <label>Hora<input type="time" value={form.hora} onChange={(e) => cambiar('hora', e.target.value)} /></label>
          <label>Responsable
            <select value={form.responsable} onChange={(e) => cambiar('responsable', e.target.value as TareaProgramadaInput['responsable'])}>
              <option value="SUPERVISOR">Supervisor</option><option value="PREVENCIONISTA">Prevencionista</option>
            </select>
          </label>
          <div className="campo ancho">
            <span className="etq-campo">Cargos que la ejecutan</span>
            {cargosSugeridos.length === 0 && <small>No hay cargos en la nómina de esta faena: escribe uno abajo.</small>}
            {cargosSugeridos.length > 0 && (
              <div className="checklist" role="group" aria-label="Cargos">
                {cargosSugeridos.map((c) => {
                  const activo = (form.cargos ?? []).includes(c)
                  return (
                    <label key={c} className={`check-op${activo ? ' activo' : ''}`}>
                      <input type="checkbox" checked={activo} onChange={() => cambiar('cargos', alternar(form.cargos, c) as string[])} />{c}
                    </label>
                  )
                })}
              </div>
            )}
          </div>
          <label>Otro cargo (opcional)<input value={otroCargo} maxLength={120} onChange={(e) => setOtroCargo(e.target.value)} /></label>
          <label>Procedimiento de trabajo (opcional)
            <select value={form.procedimiento_id ?? ''} onChange={(e) => cambiar('procedimiento_id', e.target.value ? Number(e.target.value) : null)}>
              <option value="">Sin procedimiento</option>
              {procedimientos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
            </select>
          </label>
          {tipos.length > 0 && (
            <div className="campo ancho">
              <span className="etq-campo">Documentos que exige</span>
              <div className="checklist" role="group" aria-label="Documentos que exige">
                {tipos.map((t) => {
                  const activo = (form.documentos_requeridos ?? []).includes(t.id)
                  return (
                    <label key={t.id} className={`check-op${activo ? ' activo' : ''}`}>
                      <input type="checkbox" checked={activo} onChange={() => cambiar('documentos_requeridos', alternar(form.documentos_requeridos, t.id) as number[])} />{t.nombre}
                    </label>
                  )
                })}
              </div>
            </div>
          )}
          {errorForm && <p className="error" role="alert">{errorForm}</p>}
          <div className="acciones">
            <button className="btn" type="submit">Guardar tarea</button>
            <button className="btn btn-sec" type="button" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </form>
      )}

      <div className="filtros calendario-nav">
        <button className="btn btn-sec btn-chico" onClick={() => setSemana(sumarDias(semana, -7))}>← Semana anterior</button>
        <strong>Semana del {semana} al {sumarDias(semana, 6)}</strong>
        <button className="btn btn-sec btn-chico" onClick={() => setSemana(sumarDias(semana, 7))}>Semana siguiente →</button>
      </div>
      <p className="sub-claro">{total} tareas · {cumplidas} cumplidas · {atrasadas} atrasadas</p>

      <div className="calendario">
        {DIAS.map((nombre, i) => {
          const fecha = sumarDias(semana, i)
          const delDia = eventos.filter((e) => e.fecha === fecha).sort((a, b) => a.hora.localeCompare(b.hora))
          return (
            <div key={fecha} className={`tarjeta dia${fecha === hoyLocal() ? ' hoy' : ''}`}>
              <h3>{nombre} <small>{fecha.slice(8)}/{fecha.slice(5, 7)}</small></h3>
              {delDia.length === 0 && <p className="sub-claro">—</p>}
              <ul>
                {delDia.map((e) => (
                  <li key={`${e.tarea_id}-${e.fecha}`}>
                    <span className={`badge badge-${CLASE[e.estado]}`}>{TEXTO_ESTADO[e.estado]}</span>
                    <b>{e.hora}</b> {e.nombre || e.codigo}
                    <small>{e.nombre ? `${e.codigo} · ` : ''}{e.formato} · {e.servicio}</small>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>

      {programa && tareas.length > 0 && (
        <>
          <h2>Tareas programadas ({tareas.length})</h2>
          <div className="tabla-scroll">
            <table>
              <thead><tr><th>Tarea</th><th>Servicio</th><th>Frecuencia</th><th>Desde</th><th>Hasta</th><th>Hora</th><th>Exige</th><th>Creada por</th><th>Acciones</th></tr></thead>
              <tbody>
                {tareas.map((t) => (
                  <tr key={t.id}>
                    <td>
                      {t.nombre ? <><b>{t.nombre}</b><br /><small>{t.codigo} · {t.formato}</small></> : <>{t.codigo} · {t.formato}</>}
                      {t.cargos.length > 0 && <><br /><small className="sub-claro">Cargos: {t.cargos.join(', ')}</small></>}
                    </td>
                    <td>{t.servicio}</td><td>{t.frecuencia}</td>
                    <td>{t.fecha_inicio}</td><td>{t.fecha_fin ?? '—'}</td><td>{t.hora}</td>
                    <td>
                      {t.procedimiento && <small>Procedimiento: {t.procedimiento}<br /></small>}
                      {t.documentos_requeridos.length > 0 ? <small>{t.documentos_requeridos.map((d) => d.nombre).join(', ')}</small> : !t.procedimiento && '—'}
                    </td>
                    <td>{t.creada_por ?? '—'}</td>
                    <td>{t.puede_eliminar
                      ? <button className="btn btn-sec btn-chico" aria-label={`Quitar ${t.nombre || t.codigo}`} onClick={() => quitar(t.id)}>Quitar</button>
                      : <span className="sub-claro">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
