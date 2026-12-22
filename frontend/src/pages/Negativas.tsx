import { useCallback, useState, type ChangeEvent, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeRegistrarNegativas, puedeResolverNegativas } from '../auth/permissions'
import { FirmarNegativa, ResolverNegativa } from '../components/ResolverNegativa'
import { useCarga } from '../hooks/useCarga'
import type { NegativaInput, NegativaTarea, OpcionesNegativa } from '../types'
import { leerArchivo, validarArchivo } from '../utils/archivos'
import { fechaCorta } from '../utils/capacitaciones'
import { horaActual, hoyIso } from '../utils/formatos'
import { TEXTO_RESOLUCION } from '../utils/negativas'

const MAX_EVIDENCIAS = 10

/** Fotos o archivos de respaldo (opcionales): se validan al elegirlos, igual que en la carga de documentos. */
function Respaldos({ valor, onCambio }: { valor: NegativaInput['evidencias']; onCambio(v: NegativaInput['evidencias']): void }) {
  const [error, setError] = useState<string | null>(null)

  async function agregar(e: ChangeEvent<HTMLInputElement>) {
    const elegidos = Array.from(e.target.files ?? [])
    e.target.value = ''
    const nuevos: NegativaInput['evidencias'] = []
    const rechazados: string[] = []
    for (const a of elegidos) {
      const contenido = await leerArchivo(a)
      const motivo = validarArchivo({ nombre: a.name, tamano: a.size, contenido })
      if (motivo) rechazados.push(`${a.name}: ${motivo}`)
      else nuevos.push({ nombre: a.name, contenido })
    }
    if (valor.length + nuevos.length > MAX_EVIDENCIAS) rechazados.push(`Máximo ${MAX_EVIDENCIAS} archivos de respaldo`)
    setError(rechazados.length ? rechazados.join(' · ') : null)
    onCambio([...valor, ...nuevos].slice(0, MAX_EVIDENCIAS))
  }

  return (
    <div className="campo ancho" role="group" aria-label="Respaldos">
      <span className="etq-campo">Fotos o archivos de respaldo (opcional)</span>
      <div className="fotos">
        {valor.map((a, i) => (
          <figure key={i} className="foto-mini">
            {a.contenido.startsWith('data:image') ? <img src={a.contenido} alt={a.nombre} /> : <span className="adjunto-nombre">📎 {a.nombre}</span>}
            <button type="button" aria-label={`Quitar ${a.nombre}`} onClick={() => onCambio(valor.filter((_, j) => j !== i))}>×</button>
          </figure>
        ))}
        <label htmlFor="negativa-respaldos" className="foto-agregar"><span aria-hidden>📷</span> Agregar foto o archivo</label>
        <input id="negativa-respaldos" type="file" className="oculto" multiple accept="image/jpeg,image/png,application/pdf" onChange={agregar} />
      </div>
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  )
}

function FormularioNegativa({ opciones, esTrabajador, onListo, cerrar }: { opciones: OpcionesNegativa; esTrabajador: boolean; onListo(avisados: number): void; cerrar(): void }) {
  const api = useApi()
  const [d, setD] = useState<NegativaInput>({
    servicio_id: opciones.faenas[0].id, trabajador_id: esTrabajador ? opciones.trabajadores[0].id : null, tarea_id: null, tarea: '', riesgo: '',
    fecha: hoyIso(), hora: horaActual(), evidencias: [],
  })
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const cambiar = (c: Partial<NegativaInput>) => setD((x) => ({ ...x, ...c }))
  const tareas = opciones.tareas.filter((t) => t.servicio_id === d.servicio_id)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setEnviando(true)
    try {
      onListo((await api.registrarNegativa(d)).avisados)
    } catch (err) {
      setError((err as Error).message)
      setEnviando(false)
    }
  }

  return (
    <form className="tarjeta formulario" onSubmit={guardar} aria-label="Registrar negativa" noValidate style={{ marginBottom: '1.25rem' }}>
      <h2>Registrar negativa</h2>
      {esTrabajador ? (
        <p className="sub-claro campo ancho">{opciones.trabajadores[0].nombre} · {opciones.faenas[0].nombre}</p>
      ) : (
        <>
          <label>Faena
            <select value={d.servicio_id} onChange={(e) => cambiar({ servicio_id: Number(e.target.value), trabajador_id: null, tarea_id: null })}>
              {opciones.faenas.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select>
          </label>
          <label>Trabajador que se niega
            <select value={d.trabajador_id ?? ''} onChange={(e) => cambiar({ trabajador_id: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Elige al trabajador</option>
              {opciones.trabajadores.filter((t) => t.servicio_id === d.servicio_id).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </label>
        </>
      )}
      <label>Tarea
        <select value={d.tarea_id ?? ''} onChange={(e) => cambiar({ tarea_id: e.target.value ? Number(e.target.value) : null })}>
          <option value="">Otra tarea (escribirla)</option>
          {tareas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
      </label>
      {d.tarea_id === null && (
        <label>¿Qué tarea es?<input value={d.tarea} maxLength={180} placeholder="Soldar en altura" onChange={(e) => cambiar({ tarea: e.target.value })} /></label>
      )}
      <label>Fecha<input type="date" value={d.fecha} max={hoyIso()} onChange={(e) => cambiar({ fecha: e.target.value })} /></label>
      <label>Hora<input type="time" value={d.hora} onChange={(e) => cambiar({ hora: e.target.value })} /></label>
      <div className="campo ancho">
        <label htmlFor="negativa-riesgo">Riesgo identificado</label>
        <textarea id="negativa-riesgo" rows={4} maxLength={5000} value={d.riesgo} placeholder="Qué puede pasar y por qué" onChange={(e) => cambiar({ riesgo: e.target.value })} />
      </div>
      <Respaldos valor={d.evidencias} onCambio={(evidencias) => cambiar({ evidencias })} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button className="btn" type="submit" disabled={enviando}>Registrar y avisar</button>
        <button className="btn btn-sec" type="button" onClick={cerrar}>Cancelar</button>
      </div>
    </form>
  )
}

/**
 * RF_15 CA1 y CA2 (HR-40): negativas a realizar una tarea por un riesgo para la vida o la salud. Las registran el
 * trabajador (la propia) y el supervisor (en sus faenas); el prevencionista recibe el aviso de inmediato.
 * CA3 (HR-41): el prevencionista evalúa, resuelve y firma; el trabajador firma ahí mismo o después.
 */
export function Negativas() {
  const api = useApi()
  const usuario = useUsuario()
  const registra = puedeRegistrarNegativas(usuario.rol)
  const resuelve = puedeResolverNegativas(usuario.rol)
  const esTrabajador = usuario.rol === 'TRABAJADOR'
  const cargar = useCallback(() => api.listarNegativas(), [api])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const [opciones, setOpciones] = useState<OpcionesNegativa | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null)

  const [abierta, setAbierta] = useState<number | null>(null)
  const descargar = (ruta: string, nombre: string) =>
    api.descargarArchivo(ruta, nombre).catch((e) => setAviso({ texto: (e as Error).message, ok: false }))

  function alFirmar(n: NegativaTarea) {
    setAbierta(null)
    setAviso({
      texto: n.firma_trabajador_pendiente
        ? `Negativa resuelta. Falta la firma de ${n.trabajador}; el PDF se crea cuando firme.`
        : 'Registro completo y firmado. El PDF está en Incidentes y hallazgos.',
      ok: true,
    })
    recargar()
  }

  async function abrir() {
    setAviso(null)
    try {
      const o = await api.opcionesNegativa()
      if (o.faenas.length) setOpciones(o)
      else setAviso({ texto: 'No tienes faenas activas asignadas.', ok: false })
    } catch (e) {
      setAviso({ texto: (e as Error).message, ok: false })
    }
  }

  return (
    <section>
      <div className="cabecera">
        <h1>{esTrabajador ? 'Mis negativas' : 'Negativas'}</h1>
        {registra && !opciones && <button type="button" className="btn" onClick={abrir}>Registrar negativa</button>}
      </div>
      <p className="sub-claro" style={{ marginBottom: '1rem' }}>
        {esTrabajador
          ? 'Puedes negarte a realizar una tarea si ves un riesgo para tu vida o tu salud. Al registrarlo, el prevencionista recibe un aviso de inmediato.'
          : 'Trabajadores que se negaron a realizar una tarea por un riesgo para su vida o su salud.'}
      </p>
      {aviso && <p className={`aviso ${aviso.ok ? 'aviso-ok' : 'aviso-error'}`} role="status">{aviso.texto}</p>}
      {opciones && (
        <FormularioNegativa opciones={opciones} esTrabajador={esTrabajador} cerrar={() => setOpciones(null)} onListo={(avisados) => {
          setOpciones(null)
          setAviso(avisados
            ? { texto: 'Negativa registrada. Se avisó al prevencionista.', ok: true }
            : { texto: 'Negativa registrada, pero tu empresa no tiene un prevencionista activo: avisa directamente a tu supervisor o a la administración.', ok: false })
          recargar()
        }} />
      )}
      {cargando && <p className="cargando">Cargando…</p>}
      {error && <p className="error">{error}</p>}
      {datos?.length === 0 && <p className="sub-claro">No hay negativas registradas.</p>}
      {!!datos?.length && (
        <ul className="lista-alertas" aria-label="Negativas registradas">
          {datos.map((n) => (
            <li key={n.id} className="tarjeta" aria-label={`${n.trabajador}: ${n.tarea}`}>
              <div className="doc-fila">
                <span>
                  <strong>{n.tarea}</strong>
                  <small>{n.trabajador} · {n.servicio} · {fechaCorta(n.fecha)} {n.hora} · Registró {n.registrada_por}</small>
                </span>
                <span className={`badge badge-${n.estado === 'ABIERTA' ? 'vencido' : n.firma_trabajador_pendiente ? 'por_vencer' : 'vigente'}`}>
                  {n.estado === 'ABIERTA' ? 'Abierta' : n.firma_trabajador_pendiente ? 'Falta firma' : 'Resuelta'}
                </span>
              </div>
              <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}><b>Riesgo:</b> {n.riesgo}</p>
              {n.evidencias.map((e) => (
                <button key={e.id} type="button" className="btn-texto" aria-label={`Descargar ${e.nombre}`}
                  onClick={() => descargar(e.archivo, e.nombre)}>
                  ⇩ {e.nombre}
                </button>
              ))}
              {n.resolucion && (
                <>
                  <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}><b>Evaluación:</b> {n.evaluacion}</p>
                  <p><b>Resolución:</b> {TEXTO_RESOLUCION[n.resolucion]} · {n.resuelta_por}</p>
                  {n.medidas && <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}><b>Medidas:</b> {n.medidas}</p>}
                </>
              )}
              {n.documento_archivo && (
                <button type="button" className="btn-texto" aria-label={`Descargar el PDF de ${n.tarea}`} onClick={() => descargar(n.documento_archivo!, `Negativa ${n.tarea}.pdf`)}>
                  ⇩ Descargar el PDF firmado
                </button>
              )}
              {n.estado === 'ABIERTA' && resuelve && !n.es_propia && (abierta === n.id
                ? <ResolverNegativa n={n} onListo={alFirmar} cerrar={() => setAbierta(null)} />
                : <div className="acciones"><button type="button" className="btn btn-chico" onClick={() => { setAviso(null); setAbierta(n.id) }}>Evaluar y resolver</button></div>)}
              {n.firma_trabajador_pendiente && (n.es_propia || resuelve) && (abierta === n.id
                ? <FirmarNegativa n={n} onListo={alFirmar} cerrar={() => setAbierta(null)} />
                : <div className="acciones"><button type="button" className="btn btn-chico" onClick={() => { setAviso(null); setAbierta(n.id) }}>{n.es_propia ? 'Firmar la resolución' : 'Firma del trabajador'}</button></div>)}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
