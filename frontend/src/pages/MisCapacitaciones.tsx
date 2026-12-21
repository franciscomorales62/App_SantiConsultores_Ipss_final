import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { FirmaPad } from '../components/campos/FirmaPad'
import { useCarga } from '../hooks/useCarga'
import type { MiCapacitacion } from '../types'
import { TEXTO_TIPO_CAPACITACION, fechaCorta } from '../utils/capacitaciones'
import { InsigniaResultado } from '../components/InsigniaResultado'

/** Contenido y prueba de una capacitación propia. Se responde una sola vez y el puntaje lo calcula el servidor. */
function Prueba({ c, onLista }: { c: MiCapacitacion; onLista(r: MiCapacitacion): void }) {
  const api = useApi()
  const [respuestas, setRespuestas] = useState<(number | null)[]>(c.preguntas.map(() => null))
  const [firma, setFirma] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const faltan = respuestas.filter((r) => r === null).length

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (faltan) {
      setError(faltan === 1 ? 'Falta 1 pregunta por responder.' : `Faltan ${faltan} preguntas por responder.`)
      return
    }
    if (!firma) {
      setError('Falta tu firma.')
      return
    }
    setEnviando(true)
    setError(null)
    try {
      onLista(await api.responderPrueba(c.id, respuestas as number[], firma))
    } catch (err) {
      setError((err as Error).message)
      setEnviando(false)
    }
  }

  return (
    <form onSubmit={enviar} aria-label={`Prueba de ${c.titulo}`}>
      <p style={{ whiteSpace: 'pre-line' }}>{c.contenido}</p>
      {c.material_archivo && (
        <button type="button" className="btn-texto"
          onClick={() => api.descargarArchivo(c.material_archivo!, c.material!).catch((e) => setError((e as Error).message))}>
          ⇩ Material de apoyo: {c.material}
        </button>
      )}
      <p className="sub-claro">Marca una opción en cada pregunta. Apruebas con {c.puntaje_minimo} % y se responde una sola vez.</p>
      {c.preguntas.map((p, i) => (
        <fieldset key={i} className="campo-formato">
          <legend className="etiqueta">{i + 1}. {p.enunciado}</legend>
          <div className="checklist">
            {p.opciones.map((o, j) => (
              <label key={j} className={`check-op${respuestas[i] === j ? ' activo' : ''}`}>
                <input type="radio" name={`prueba-${c.id}-${i}`} checked={respuestas[i] === j}
                  onChange={() => setRespuestas((r) => r.map((x, k) => (k === i ? j : x)))} />
                {o}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="campo ancho" role="group" aria-label="Tu firma" style={{ marginTop: '1rem' }}>
        <span className="etq-campo">Tu firma: confirma tu asistencia y tus respuestas</span>
        <FirmaPad valor={firma} onCambio={setFirma} etiqueta={c.titulo} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones"><button className="btn" type="submit" disabled={enviando}>Firmar y enviar</button></div>
    </form>
  )
}

/**
 * RF_09 CA3 (HR-38): capacitaciones a las que asistió la propia cuenta, con su prueba y su resultado.
 * `soloSiHay`: para los demás roles, que solo la ven si también están en la nómina y asistieron a alguna.
 */
export function MisCapacitaciones({ soloSiHay = false }: { soloSiHay?: boolean }) {
  const api = useApi()
  const cargar = useCallback(() => api.misCapacitaciones(), [api])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const [abierta, setAbierta] = useState<number | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null)

  if (soloSiHay && !datos?.length) return null
  const Titulo = soloSiHay ? 'h2' : 'h1'
  return (
    <section aria-label="Mis capacitaciones">
      <div className="cabecera"><Titulo>Mis capacitaciones</Titulo></div>
      {aviso && <p className={`aviso ${aviso.ok ? 'aviso-ok' : 'aviso-error'}`} role="status">{aviso.texto}</p>}
      {cargando && <p className="cargando">Cargando…</p>}
      {error && <p className="error">{error}</p>}
      {datos?.length === 0 && <p className="sub-claro">No tienes capacitaciones registradas. Aparecen aquí cuando el supervisor te agrega como asistente.</p>}
      {!!datos?.length && (
        <ul className="lista-alertas">
          {datos.map((c) => (
            <li key={c.id} className="tarjeta" aria-label={c.titulo}>
              <div className="doc-fila">
                <span>
                  <strong>{c.titulo}</strong>
                  <small>{TEXTO_TIPO_CAPACITACION[c.tipo]} · {c.servicio} · {fechaCorta(c.fecha)} {c.hora} · {c.lugar}</small>
                </span>
                <InsigniaResultado resultado={c.resultado} puntaje={c.puntaje} />
              </div>
              {c.reinduccion_pendiente && <p className="sub-claro">No alcanzaste el mínimo de {c.puntaje_minimo} %: tienes pendiente una nueva reinducción.</p>}
              {c.documento_archivo && (
                <button type="button" className="btn-texto" aria-label={`Descargar el PDF de ${c.titulo}`}
                  onClick={() => api.descargarArchivo(c.documento_archivo!, `${c.titulo}.pdf`).catch((e) => setAviso({ texto: (e as Error).message, ok: false }))}>
                  ⇩ Descargar mi PDF firmado
                </button>
              )}
              {c.resultado === 'PENDIENTE' && (abierta === c.id ? (
                <Prueba c={c} onLista={(r) => {
                  setAbierta(null)
                  setAviso(r.resultado === 'APROBADO'
                    ? { texto: `Aprobaste "${r.titulo}" con ${r.puntaje} %.`, ok: true }
                    : { texto: `Obtuviste ${r.puntaje} % en "${r.titulo}" y el mínimo es ${r.puntaje_minimo} %. Queda pendiente una nueva reinducción.`, ok: false })
                  recargar()
                }} />
              ) : (
                <div className="acciones">
                  <button type="button" className="btn btn-chico" aria-label={`Responder la prueba de ${c.titulo}`} onClick={() => { setAviso(null); setAbierta(c.id) }}>Responder la prueba</button>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
