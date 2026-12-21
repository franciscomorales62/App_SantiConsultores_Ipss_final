import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeEditarCapacitaciones } from '../auth/permissions'
import { CapacitacionesTerreno } from '../components/CapacitacionesTerreno'
import { useCarga } from '../hooks/useCarga'
import type { Capacitacion, CapacitacionInput, Documento, PreguntaPrueba, TipoCapacitacion } from '../types'
import { TEXTO_TIPO_CAPACITACION } from '../utils/capacitaciones'
import { MisCapacitaciones } from './MisCapacitaciones'

const MAX_PREGUNTAS = 50
const MAX_OPCIONES = 6
const preguntaVacia = (): PreguntaPrueba => ({ enunciado: '', opciones: ['', ''] })

/** Editor de una pregunta de selección múltiple: enunciado, opciones y cuál es la correcta. */
function EditorPregunta({ n, pregunta, onCambio, onQuitar }: {
  n: number; pregunta: PreguntaPrueba; onCambio(p: PreguntaPrueba): void; onQuitar?: () => void
}) {
  const { opciones, correcta } = pregunta
  function quitarOpcion(i: number) {
    // La marca de correcta sigue a su opción; si se quita la correcta, hay que volver a marcarla.
    const nueva = correcta === undefined || correcta === i ? undefined : correcta > i ? correcta - 1 : correcta
    onCambio({ ...pregunta, opciones: opciones.filter((_, j) => j !== i), correcta: nueva })
  }
  return (
    <div className="columna" role="group" aria-label={`Pregunta ${n} de la prueba`}>
      <div className="editor-campo-cuerpo">
        <div className="campo">
          <label htmlFor={`preg-${n}`}>Pregunta {n}</label>
          <input id={`preg-${n}`} value={pregunta.enunciado} maxLength={500} onChange={(e) => onCambio({ ...pregunta, enunciado: e.target.value })} />
        </div>
        <span className="etq-campo">Opciones (marca la correcta)</span>
        {opciones.map((o, i) => (
          <div key={i} className="acciones">
            <input type="radio" name={`correcta-${n}`} checked={correcta === i} aria-label={`Pregunta ${n}: la opción ${i + 1} es la correcta`}
              onChange={() => onCambio({ ...pregunta, correcta: i })} />
            <input value={o} maxLength={300} placeholder={`Opción ${i + 1}`} aria-label={`Pregunta ${n}, opción ${i + 1}`} style={{ flex: 1, minWidth: 0 }}
              onChange={(e) => onCambio({ ...pregunta, opciones: opciones.map((x, j) => (j === i ? e.target.value : x)) })} />
            {opciones.length > 2 && (
              <button type="button" className="btn btn-sec btn-chico" aria-label={`Quitar la opción ${i + 1} de la pregunta ${n}`} onClick={() => quitarOpcion(i)}>Quitar</button>
            )}
          </div>
        ))}
        <div className="acciones">
          {opciones.length < MAX_OPCIONES && (
            <button type="button" className="btn btn-sec btn-chico" onClick={() => onCambio({ ...pregunta, opciones: [...opciones, ''] })}>+ Opción</button>
          )}
          {onQuitar && <button type="button" className="btn btn-sec btn-chico" onClick={onQuitar}>Quitar pregunta</button>}
        </div>
      </div>
    </div>
  )
}

/** Contenido y prueba de una capacitación. La respuesta correcta solo llega a quien puede editarla. */
function Detalle({ c, cerrar }: { c: Capacitacion; cerrar(): void }) {
  return (
    <article className="tarjeta" style={{ marginBottom: '1.25rem' }} aria-label={`Detalle de ${c.titulo}`}>
      <div className="cabecera chica">
        <h2>{c.titulo}</h2>
        <button className="btn btn-sec btn-chico" onClick={cerrar}>Cerrar</button>
      </div>
      <p className="sub-claro">{TEXTO_TIPO_CAPACITACION[c.tipo]} · Aprueba con {c.puntaje_minimo} % · Creada por {c.creada_por}{c.material ? ` · Material: ${c.material}` : ''}</p>
      <p style={{ whiteSpace: 'pre-line' }}>{c.contenido}</p>
      <h3>Prueba ({c.preguntas.length})</h3>
      <ol>
        {c.preguntas.map((p, i) => (
          <li key={i}>
            {p.enunciado}
            <ul>{p.opciones.map((o, j) => <li key={j}>{p.correcta === j ? <b>{o} (correcta)</b> : o}</li>)}</ul>
          </li>
        ))}
      </ol>
    </article>
  )
}

type Edicion = { id: number | null; datos: Omit<CapacitacionInput, 'puntaje_minimo'> & { puntaje_minimo: number | null } }

/**
 * RF_09 CA1 (HR-37): capacitaciones y reinducciones con su contenido, prueba de selección múltiple y puntaje mínimo.
 * Las define el prevencionista (y Santi Consultores); el supervisor y el administrador del cliente las consultan.
 */
function Capacitaciones() {
  const api = useApi()
  const usuario = useUsuario()
  const edita = puedeEditarCapacitaciones(usuario.rol)
  const esSanti = usuario.rol === 'SUPER_ADMIN'
  const cargar = useCallback(
    () => Promise.all([
      api.listarCapacitaciones(), edita ? api.listarDocumentos(usuario) : Promise.resolve<Documento[]>([]),
      esSanti ? api.listarEmpresas(usuario) : Promise.resolve([]),
    ]),
    [api, usuario, edita, esSanti],
  )
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const [detalleId, setDetalleId] = useState<number | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null)

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [capacitaciones, documentos, empresas] = datos!
  const nombreEmpresa = (id: number) => empresas.find((e) => e.id === id)?.nombre ?? '—'
  const detalle = capacitaciones.find((c) => c.id === detalleId)
  const cambiar = (cambios: Partial<Edicion['datos']>) => setEdicion((e) => (e ? { ...e, datos: { ...e.datos, ...cambios } } : e))

  function abrir(c?: Capacitacion) {
    setErrorForm(null)
    setAviso(null)
    setDetalleId(null)
    setEdicion(c
      ? { id: c.id, datos: { empresa_id: c.empresa_id, titulo: c.titulo, tipo: c.tipo, contenido: c.contenido, material_id: c.material_id, puntaje_minimo: c.puntaje_minimo, preguntas: c.preguntas } }
      : { id: null, datos: { empresa_id: usuario.empresa_id ?? empresas[0]?.id ?? 0, titulo: '', tipo: 'CAPACITACION', contenido: '', material_id: null, puntaje_minimo: 70, preguntas: [preguntaVacia()] } })
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!edicion) return
    setErrorForm(null)
    // Un puntaje vacío se envía como 0 para que el servidor responda con el rango permitido.
    const { empresa_id, ...cambios } = { ...edicion.datos, puntaje_minimo: edicion.datos.puntaje_minimo ?? 0 }
    try {
      if (edicion.id === null) await api.crearCapacitacion({ ...cambios, empresa_id })
      else await api.editarCapacitacion(edicion.id, cambios)
      setAviso({ texto: edicion.id === null ? 'Capacitación creada.' : 'Cambios guardados.', ok: true })
      setEdicion(null)
      recargar()
    } catch (err) {
      setErrorForm((err as Error).message)
    }
  }

  async function cambiarEstado(c: Capacitacion) {
    setAviso(null)
    try {
      await api.editarCapacitacion(c.id, { activa: !c.activa })
      setAviso({ texto: c.activa ? `${c.titulo} desactivada: el supervisor ya no la ve.` : `${c.titulo} activada.`, ok: true })
      recargar()
    } catch (err) {
      setAviso({ texto: (err as Error).message, ok: false })
    }
  }

  const d = edicion?.datos
  return (
    <section>
      <div className="cabecera">
        <h1>Capacitaciones</h1>
        {edita && !edicion && <button className="btn" onClick={() => abrir()}>Nueva capacitación</button>}
      </div>
      {aviso && <p className={`aviso ${aviso.ok ? 'aviso-ok' : 'aviso-error'}`} role="status">{aviso.texto}</p>}

      {edicion && d && (
        <form className="tarjeta formulario" onSubmit={guardar} aria-label={edicion.id === null ? 'Nueva capacitación' : 'Editar capacitación'} noValidate>
          <h2>{edicion.id === null ? 'Nueva capacitación' : 'Editar capacitación'}</h2>
          {esSanti && edicion.id === null && (
            <label>Empresa
              <select value={d.empresa_id} onChange={(e) => cambiar({ empresa_id: Number(e.target.value), material_id: null })}>
                {empresas.map((em) => <option key={em.id} value={em.id}>{em.nombre}</option>)}
              </select>
            </label>
          )}
          <label>Título<input value={d.titulo} maxLength={180} placeholder="Trabajo seguro en altura" onChange={(e) => cambiar({ titulo: e.target.value })} /></label>
          <label>Tipo
            <select value={d.tipo} onChange={(e) => cambiar({ tipo: e.target.value as TipoCapacitacion })}>
              {(Object.keys(TEXTO_TIPO_CAPACITACION) as TipoCapacitacion[]).map((t) => <option key={t} value={t}>{TEXTO_TIPO_CAPACITACION[t]}</option>)}
            </select>
          </label>
          <label>Puntaje mínimo de aprobación (%)
            <input type="number" min={1} max={100} value={d.puntaje_minimo ?? ''} onChange={(e) => cambiar({ puntaje_minimo: e.target.value ? Number(e.target.value) : null })} />
          </label>
          <label>Material de apoyo (opcional)
            <select value={d.material_id ?? ''} onChange={(e) => cambiar({ material_id: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Sin material</option>
              {documentos.filter((x) => x.empresa_id === d.empresa_id).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select>
          </label>
          <div className="campo ancho">
            <label htmlFor="cap-contenido">Contenido</label>
            <textarea id="cap-contenido" rows={6} value={d.contenido} onChange={(e) => cambiar({ contenido: e.target.value })} />
          </div>
          <div className="campo ancho">
            <span className="etq-campo">Prueba de selección múltiple ({d.preguntas.length})</span>
            {d.preguntas.map((p, i) => (
              <EditorPregunta key={i} n={i + 1} pregunta={p}
                onCambio={(nueva) => cambiar({ preguntas: d.preguntas.map((x, j) => (j === i ? nueva : x)) })}
                onQuitar={d.preguntas.length > 1 ? () => cambiar({ preguntas: d.preguntas.filter((_, j) => j !== i) }) : undefined} />
            ))}
            {d.preguntas.length < MAX_PREGUNTAS && (
              <div className="acciones"><button type="button" className="btn btn-sec btn-chico" onClick={() => cambiar({ preguntas: [...d.preguntas, preguntaVacia()] })}>+ Pregunta</button></div>
            )}
          </div>
          {errorForm && <p className="error" role="alert">{errorForm}</p>}
          <div className="acciones">
            <button className="btn" type="submit">{edicion.id === null ? 'Crear capacitación' : 'Guardar cambios'}</button>
            <button className="btn btn-sec" type="button" onClick={() => setEdicion(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {detalle && <Detalle c={detalle} cerrar={() => setDetalleId(null)} />}

      {capacitaciones.length === 0 ? <p className="sub-claro">No hay capacitaciones.</p> : (
        <div className="tabla-scroll">
          <table aria-label="Capacitaciones">
            <thead><tr><th>Título</th>{esSanti && <th>Empresa</th>}<th>Tipo</th><th>Preguntas</th><th>Mínimo</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              {capacitaciones.map((c) => (
                <tr key={c.id}>
                  <td>{c.titulo}</td>
                  {esSanti && <td>{nombreEmpresa(c.empresa_id)}</td>}
                  <td>{TEXTO_TIPO_CAPACITACION[c.tipo]}</td>
                  <td>{c.preguntas.length}</td>
                  <td>{c.puntaje_minimo} %</td>
                  <td><span className={`badge badge-${c.activa ? 'vigente' : 'faltante'}`}>{c.activa ? 'Activa' : 'Inactiva'}</span></td>
                  <td>
                    <div className="acciones-fila">
                      <button className="btn btn-sec btn-chico" aria-label={`Ver ${c.titulo}`} onClick={() => { setEdicion(null); setDetalleId(c.id) }}>Ver</button>
                      {c.puede_editar && (
                        <>
                          <button className="btn btn-sec btn-chico" aria-label={`Editar ${c.titulo}`} onClick={() => abrir(c)}>Editar</button>
                          <button className="btn btn-sec btn-chico" aria-label={`${c.activa ? 'Desactivar' : 'Activar'} ${c.titulo}`} onClick={() => cambiarEstado(c)}>
                            {c.activa ? 'Desactivar' : 'Activar'}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <CapacitacionesTerreno capacitaciones={capacitaciones} />
      <MisCapacitaciones soloSiHay />
    </section>
  )
}

/** El trabajador solo ve las suyas; los demás roles, las de la empresa y también las propias si asistieron a alguna. */
export function SeccionCapacitaciones() {
  return useUsuario().rol === 'TRABAJADOR' ? <MisCapacitaciones /> : <Capacitaciones />
}
