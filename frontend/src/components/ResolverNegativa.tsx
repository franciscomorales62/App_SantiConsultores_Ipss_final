import { useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import type { NegativaTarea, ResolucionNegativa } from '../types'
import { TEXTO_RESOLUCION } from '../utils/negativas'
import { FirmaPad } from './campos/FirmaPad'

interface Props { n: NegativaTarea; onListo(n: NegativaTarea): void; cerrar(): void }

/** RF_15 CA3 (HR-41): evaluación y resolución del prevencionista, con su firma y la del trabajador si está presente. */
export function ResolverNegativa({ n, onListo, cerrar }: Props) {
  const api = useApi()
  const [evaluacion, setEvaluacion] = useState('')
  const [resolucion, setResolucion] = useState<ResolucionNegativa | null>(null)
  const [medidas, setMedidas] = useState('')
  const [firma, setFirma] = useState<string | null>(null)
  const [firmaTrabajador, setFirmaTrabajador] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    const falta = !evaluacion.trim() ? 'Escribe la evaluación.' : !resolucion ? 'Elige la resolución.'
      : resolucion === 'REANUDADA' && !medidas.trim() ? 'Indica las medidas adicionales para reanudar la tarea.' : !firma ? 'Falta tu firma.' : null
    setError(falta)
    if (falta) return
    setEnviando(true)
    try {
      onListo(await api.resolverNegativa(n.id, { evaluacion, resolucion: resolucion!, medidas, firma: firma!, firma_trabajador: firmaTrabajador }))
    } catch (err) {
      setError((err as Error).message)
      setEnviando(false)
    }
  }

  return (
    <form onSubmit={guardar} aria-label={`Resolver la negativa de ${n.trabajador}`} noValidate>
      <div className="campo ancho">
        <label htmlFor={`evaluacion-${n.id}`}>Evaluación</label>
        <textarea id={`evaluacion-${n.id}`} rows={3} maxLength={5000} value={evaluacion} placeholder="Qué revisaste y qué encontraste" onChange={(e) => setEvaluacion(e.target.value)} />
      </div>
      <fieldset className="campo-formato">
        <legend className="etiqueta">Resolución</legend>
        <div className="checklist">
          {(Object.keys(TEXTO_RESOLUCION) as ResolucionNegativa[]).map((r) => (
            <label key={r} className={`check-op${resolucion === r ? ' activo' : ''}`}>
              <input type="radio" name={`resolucion-${n.id}`} checked={resolucion === r} onChange={() => setResolucion(r)} /> {TEXTO_RESOLUCION[r]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="campo ancho" style={{ marginTop: '1rem' }}>
        <label htmlFor={`medidas-${n.id}`}>{resolucion === 'REANUDADA' ? 'Medidas adicionales' : 'Medidas (opcional)'}</label>
        <textarea id={`medidas-${n.id}`} rows={3} maxLength={5000} value={medidas} onChange={(e) => setMedidas(e.target.value)} />
      </div>
      <div className="campo ancho" role="group" aria-label="Tu firma" style={{ marginTop: '1rem' }}>
        <span className="etq-campo">Tu firma</span>
        <FirmaPad valor={firma} onCambio={setFirma} etiqueta="Prevencionista" />
      </div>
      <div className="campo ancho" role="group" aria-label="Firma del trabajador" style={{ marginTop: '1rem' }}>
        <span className="etq-campo">Firma del trabajador, si está presente</span>
        <FirmaPad valor={firmaTrabajador} onCambio={setFirmaTrabajador} etiqueta={n.trabajador} firmante={n.trabajador} />
        <p className="ayuda">Si no está, puede firmar después desde su cuenta o contigo en persona. Al resolver, la evaluación y la resolución ya no se pueden cambiar.</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones" style={{ marginTop: '1rem' }}>
        <button className="btn" type="submit" disabled={enviando}>Firmar y resolver</button>
        <button className="btn btn-sec" type="button" onClick={cerrar}>Cancelar</button>
      </div>
    </form>
  )
}

/** Firma del trabajador después de la resolución: desde su cuenta, o en persona ante el prevencionista. */
export function FirmarNegativa({ n, onListo, cerrar }: Props) {
  const api = useApi()
  const [firma, setFirma] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!firma) {
      setError('Falta la firma.')
      return
    }
    setError(null)
    setEnviando(true)
    try {
      onListo(await api.firmarNegativa(n.id, firma))
    } catch (err) {
      setError((err as Error).message)
      setEnviando(false)
    }
  }

  return (
    <form onSubmit={guardar} aria-label={`Firma de ${n.trabajador}`} noValidate>
      <div className="campo ancho" role="group" aria-label="Firma del trabajador" style={{ marginTop: '1rem' }}>
        <span className="etq-campo">{n.es_propia ? 'Tu firma: confirma que conoces la resolución' : 'Firma del trabajador, en persona'}</span>
        <FirmaPad valor={firma} onCambio={setFirma} etiqueta={n.trabajador} firmante={n.es_propia ? undefined : n.trabajador} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones" style={{ marginTop: '1rem' }}>
        <button className="btn" type="submit" disabled={enviando}>Guardar firma</button>
        <button className="btn btn-sec" type="button" onClick={cerrar}>Cancelar</button>
      </div>
    </form>
  )
}
