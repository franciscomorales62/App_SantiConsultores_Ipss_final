import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeProgramarTareas } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { EventoCalendario, TareaProgramadaInput } from '../types'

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
    () => Promise.all([api.calendario(semana, sumarDias(semana, 6)), api.listarServicios(usuario), api.listarFormatos(), api.listarTareasProgramadas()]),
    [api, usuario, semana],
  )
  const { datos, error, cargando, recargar } = useCarga(cargar, semana)
  const [form, setForm] = useState<TareaProgramadaInput | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)

  if (error) return <p className="error">{error}</p>
  if (cargando || !datos) return <p className="cargando">Cargando…</p>
  const [eventos, servicios, formatos, tareas] = datos
  const publicados = formatos.filter((f) => f.estado === 'PUBLICADO')
  const cambiar = <K extends keyof TareaProgramadaInput>(k: K, v: TareaProgramadaInput[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))

  function nueva() {
    setErrorForm(null)
    setForm({ servicio_id: servicios[0]?.id ?? 0, formato_id: publicados[0]?.id ?? 0, frecuencia: 'DIARIA', fecha_inicio: hoyLocal(), hora: '08:30', responsable: 'SUPERVISOR', fecha_fin: null })
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    try {
      await api.programarTarea(form)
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
          <label>Servicio / faena
            <select value={form.servicio_id} onChange={(e) => cambiar('servicio_id', Number(e.target.value))}>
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
                    <b>{e.hora}</b> {e.codigo}
                    <small>{e.formato} · {e.servicio}</small>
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
              <thead><tr><th>Formato</th><th>Servicio</th><th>Frecuencia</th><th>Desde</th><th>Hasta</th><th>Hora</th><th>Acciones</th></tr></thead>
              <tbody>
                {tareas.map((t) => (
                  <tr key={t.id}>
                    <td>{t.codigo} · {t.formato}</td><td>{t.servicio}</td><td>{t.frecuencia}</td>
                    <td>{t.fecha_inicio}</td><td>{t.fecha_fin ?? '—'}</td><td>{t.hora}</td>
                    <td><button className="btn btn-sec btn-chico" onClick={() => quitar(t.id)}>Quitar</button></td>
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
