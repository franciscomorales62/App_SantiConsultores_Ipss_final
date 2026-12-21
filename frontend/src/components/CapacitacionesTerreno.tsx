import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeRegistrarCapacitaciones } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Capacitacion, RealizacionInput, Servicio, Trabajador } from '../types'
import { fechaCorta } from '../utils/capacitaciones'
import { faenasParaRegistrar, horaActual, hoyIso } from '../utils/formatos'
import { FirmaPad } from './campos/FirmaPad'
import { InsigniaResultado } from './InsigniaResultado'

/** Registro de una capacitación realizada: qué, dónde, cuándo y quiénes asistieron. */
function FormularioRealizacion({ activas, faenas, nomina, inicial, onListo, cerrar }: {
  activas: Capacitacion[]; faenas: Servicio[]; nomina: Trabajador[]; inicial: Partial<RealizacionInput>; onListo(): void; cerrar(): void
}) {
  const api = useApi()
  const [d, setD] = useState<RealizacionInput>({
    capacitacion_id: activas[0]?.id ?? 0, servicio_id: faenas[0]?.id ?? 0, fecha: hoyIso(), hora: horaActual(), lugar: '', trabajadores: [], firma: '', ...inicial,
  })
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const cambiar = (c: Partial<RealizacionInput>) => setD((x) => ({ ...x, ...c }))
  const deLaFaena = nomina.filter((t) => t.activo && t.servicio_id === d.servicio_id)
  const elegidosSinCuenta = deLaFaena.filter((t) => d.trabajadores.includes(t.id) && !t.con_cuenta)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setEnviando(true)
    try {
      await api.registrarRealizacion(d)
      onListo()
    } catch (err) {
      setError((err as Error).message)
      setEnviando(false)
    }
  }

  return (
    <form className="tarjeta formulario" onSubmit={guardar} aria-label="Registrar capacitación realizada" noValidate>
      <h2>Registrar capacitación realizada</h2>
      <label>Capacitación
        <select value={d.capacitacion_id} onChange={(e) => cambiar({ capacitacion_id: Number(e.target.value) })}>
          {activas.map((c) => <option key={c.id} value={c.id}>{c.titulo}</option>)}
        </select>
      </label>
      <label>Faena
        <select value={d.servicio_id} onChange={(e) => cambiar({ servicio_id: Number(e.target.value), trabajadores: [] })}>
          {faenas.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select>
      </label>
      <label>Fecha<input type="date" value={d.fecha} max={hoyIso()} onChange={(e) => cambiar({ fecha: e.target.value })} /></label>
      <label>Hora<input type="time" value={d.hora} onChange={(e) => cambiar({ hora: e.target.value })} /></label>
      <label>Lugar<input value={d.lugar} maxLength={180} placeholder="Sala de charlas" onChange={(e) => cambiar({ lugar: e.target.value })} /></label>
      <div className="campo ancho" role="group" aria-label="Asistentes">
        <span className="etq-campo">Asistentes ({d.trabajadores.length} de {deLaFaena.length})</span>
        {deLaFaena.length === 0 ? <p className="sub-claro">La faena no tiene trabajadores en su nómina.</p> : (
          <>
            <div className="checklist">
              {deLaFaena.map((t) => {
                const va = d.trabajadores.includes(t.id)
                return (
                  <label key={t.id} className={`check-op${va ? ' activo' : ''}`}>
                    <input type="checkbox" checked={va}
                      onChange={() => cambiar({ trabajadores: va ? d.trabajadores.filter((x) => x !== t.id) : [...d.trabajadores, t.id] })} />
                    {t.nombre}{!t.con_cuenta && ' (sin cuenta)'}
                  </label>
                )
              })}
            </div>
            <div className="acciones">
              <button type="button" className="btn btn-sec btn-chico" onClick={() => cambiar({ trabajadores: d.trabajadores.length === deLaFaena.length ? [] : deLaFaena.map((t) => t.id) })}>
                {d.trabajadores.length === deLaFaena.length ? 'Quitar todos' : 'Marcar todos'}
              </button>
            </div>
          </>
        )}
        {elegidosSinCuenta.length > 0 && (
          <p className="ayuda">
            Sin cuenta: {elegidosSinCuenta.map((t) => t.nombre).join(', ')}. Quedan como asistentes con la prueba pendiente hasta que el
            administrador del cliente les cree una cuenta con el mismo RUT de la nómina.
          </p>
        )}
      </div>
      <div className="campo ancho" role="group" aria-label="Tu firma">
        <span className="etq-campo">Tu firma, como quien realizó la capacitación</span>
        <FirmaPad valor={d.firma || null} onCambio={(firma) => cambiar({ firma: firma ?? '' })} etiqueta="quien realizó la capacitación" />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button className="btn" type="submit" disabled={enviando}>Registrar</button>
        <button className="btn btn-sec" type="button" onClick={cerrar}>Cancelar</button>
      </div>
    </form>
  )
}

/** RF_09 CA2 y CA3 (HR-38): capacitaciones realizadas en faena, resultado de cada asistente y reinducciones pendientes. */
export function CapacitacionesTerreno({ capacitaciones }: { capacitaciones: Capacitacion[] }) {
  const api = useApi()
  const usuario = useUsuario()
  const registra = puedeRegistrarCapacitaciones(usuario.rol)
  const cargar = useCallback(() => Promise.all([
    api.listarRealizaciones(), api.reinduccionesPendientes(),
    registra ? api.listarServicios(usuario) : Promise.resolve<Servicio[]>([]),
    registra ? api.listarTrabajadores(usuario) : Promise.resolve<Trabajador[]>([]),
  ]), [api, usuario, registra])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const [form, setForm] = useState<Partial<RealizacionInput> | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null)

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [realizaciones, reinducciones, servicios, nomina] = datos!
  const activas = capacitaciones.filter((c) => c.activa)
  const faenas = faenasParaRegistrar(servicios, usuario.empresa_id)
  const puedeRegistrar = registra && activas.length > 0 && faenas.length > 0
  const abrir = (inicial: Partial<RealizacionInput>) => { setAviso(null); setForm(inicial) }

  return (
    <>
      <section aria-label="Reinducciones pendientes">
        <div className="cabecera"><h2>Reinducciones pendientes ({reinducciones.length})</h2></div>
        {reinducciones.length === 0 ? <p className="sub-claro">Nadie tiene reinducciones pendientes.</p> : (
          <ul className="lista-alertas">
            {reinducciones.map((r) => (
              <li key={`${r.trabajador_id}-${r.capacitacion_id}`} className="tarjeta alerta alerta-falta">
                <span><strong>{r.trabajador}</strong> · {r.titulo}</span>
                <small>{r.servicio ?? 'Sin faena'} · obtuvo {r.puntaje} % (mínimo {r.puntaje_minimo} %){r.prueba_por_responder ? ' · prueba nueva por responder' : ''}</small>
                {puedeRegistrar && r.capacitacion_activa && !r.prueba_por_responder && faenas.some((f) => f.id === r.servicio_id) && (
                  <button type="button" className="btn-texto" aria-label={`Registrar reinducción de ${r.trabajador} en ${r.titulo}`}
                    onClick={() => abrir({ capacitacion_id: r.capacitacion_id, servicio_id: r.servicio_id!, trabajadores: [r.trabajador_id] })}>
                    Registrar reinducción
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Capacitaciones realizadas">
        <div className="cabecera">
          <h2>Realizadas en faena</h2>
          {puedeRegistrar && !form && <button type="button" className="btn" onClick={() => abrir({})}>Registrar realización</button>}
        </div>
        {aviso && <p className={`aviso ${aviso.ok ? 'aviso-ok' : 'aviso-error'}`} role="status">{aviso.texto}</p>}
        {form && (
          <FormularioRealizacion activas={activas} faenas={faenas} nomina={nomina} inicial={form} cerrar={() => setForm(null)}
            onListo={() => { setForm(null); setAviso({ texto: 'Capacitación registrada. Cada asistente responde y firma su prueba desde su cuenta.', ok: true }); recargar() }} />
        )}
        {realizaciones.length === 0 ? <p className="sub-claro">Todavía no hay capacitaciones realizadas.</p> : (
          <ul className="lista-alertas">
            {realizaciones.map((r) => (
              <li key={r.id} className="tarjeta" aria-label={`${r.titulo}, ${fechaCorta(r.fecha)}`}>
                <strong>{r.titulo}</strong>
                <p className="sub-claro">{r.servicio} · {fechaCorta(r.fecha)} {r.hora} · {r.lugar} · Registró {r.registrada_por}</p>
                <div className="tabla-scroll">
                  <table aria-label={`Asistentes de ${r.titulo}, ${fechaCorta(r.fecha)}`}>
                    <thead><tr><th>Asistente</th><th>Resultado</th><th>Respaldo</th></tr></thead>
                    <tbody>
                      {r.asistentes.map((a) => (
                        <tr key={a.id}>
                          <td>{a.trabajador}</td>
                          <td>
                            <InsigniaResultado resultado={a.resultado} puntaje={a.puntaje} />
                            {a.resultado === 'PENDIENTE' && !a.con_cuenta && <small> Necesita una cuenta para responder</small>}
                          </td>
                          <td>
                            {a.documento_archivo ? (
                              <button type="button" className="btn-texto" aria-label={`Descargar el PDF de ${a.trabajador}`}
                                onClick={() => api.descargarArchivo(a.documento_archivo!, `capacitacion_${a.trabajador}.pdf`)
                                  .catch((e) => setAviso({ texto: (e as Error).message, ok: false }))}>
                                ⇩ PDF
                              </button>
                            ) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
