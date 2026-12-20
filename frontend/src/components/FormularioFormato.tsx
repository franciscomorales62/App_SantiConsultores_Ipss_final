import type { Campo, Trabajador, ValorCampo } from '../types'
import { clave, FIRMA_PENDIENTE, itemsEnNo, resultadoChecklist, type Errores, type Respuesta, type Valores } from '../utils/validacion'
import { FirmaPad } from './campos/FirmaPad'
import { FotoInput } from './campos/FotoInput'

interface Props {
  campos: Campo[]
  valores: Valores
  errores: Errores
  nomina: Trabajador[]
  onCambio(id: string, valor: ValorCampo): void
}

const RESPUESTAS: [Respuesta, string][] = [['SI', 'Sí'], ['NO', 'No'], ['NA', 'N.A.']]
const TEXTO_RESULTADO = { APTO: 'APTO', OBS: 'APTO con observación', NO_APTO: 'NO APTO · fuera de servicio' }

function MensajeError({ id, errores }: { id: string; errores: Errores }) {
  return errores[id] ? <span className="error" id={`err-${id}`} role="alert">{errores[id]}</span> : null
}

/** Control para un campo simple (todo excepto tabla y sna). Se usa también dentro de las tablas. */
function Control({ campo, valor, onCambio, nomina, idHtml, etiqueta, firmante }: {
  campo: Campo; valor: ValorCampo | undefined; onCambio(v: ValorCampo): void; nomina: Trabajador[]; idHtml: string; etiqueta: string
  /** HR-17: en una tabla con trabajador, quién firma esa fila (null si aún no se elige). */
  firmante?: string | null
}) {
  const texto = (valor ?? '') as string
  switch (campo.tipo) {
    case 'texto_largo':
      return <textarea id={idHtml} rows={3} value={texto} onChange={(e) => onCambio(e.target.value)} />
    case 'numero':
      return (
        <input id={idHtml} type="number" inputMode="decimal" min={campo.min} max={campo.max}
          value={valor === null || valor === undefined ? '' : String(valor)}
          onChange={(e) => onCambio(e.target.value === '' ? null : Number(e.target.value))} />
      )
    case 'fecha':
      return <input id={idHtml} type="date" value={texto} onChange={(e) => onCambio(e.target.value)} />
    case 'hora':
      return <input id={idHtml} type="time" value={texto} onChange={(e) => onCambio(e.target.value)} />
    case 'lista':
      return (
        <select id={idHtml} value={texto} onChange={(e) => onCambio(e.target.value)}>
          <option value="">Selecciona…</option>
          {(campo.opciones ?? []).map((o) => <option key={o}>{o}</option>)}
        </select>
      )
    case 'trabajador':
      return (
        <select id={idHtml} value={texto} onChange={(e) => onCambio(e.target.value)}>
          <option value="">Selecciona trabajador…</option>
          {nomina.map((t) => <option key={t.id} value={String(t.id)}>{t.nombre} · {t.cargo}</option>)}
        </select>
      )
    case 'checklist': {
      const marcados = (Array.isArray(valor) ? valor : []) as string[]
      return (
        <div className="checklist" id={idHtml}>
          {(campo.opciones ?? []).map((o) => (
            <label key={o} className={`check-op ${marcados.includes(o) ? 'activo' : ''}`}>
              <input type="checkbox" checked={marcados.includes(o)}
                onChange={(e) => onCambio(e.target.checked ? [...marcados, o] : marcados.filter((m) => m !== o))} />
              {o}
            </label>
          ))}
        </div>
      )
    }
    case 'foto':
    case 'adjunto':
    case 'escaneo':
      return <FotoInput valor={(Array.isArray(valor) ? valor : []) as string[]} onCambio={onCambio} etiqueta={etiqueta} modo={campo.tipo} />
    case 'firma':
      return <FirmaPad valor={(valor as string) || null} onCambio={onCambio} etiqueta={etiqueta} firmante={firmante} />
    default:
      return <input id={idHtml} value={texto} onChange={(e) => onCambio(e.target.value)} />
  }
}

function CampoSna({ campo, valores, errores, onCambio }: Pick<Props, 'valores' | 'errores' | 'onCambio'> & { campo: Campo }) {
  const r = (valores[campo.id] ?? {}) as Record<string, Respuesta>
  const enNo = itemsEnNo(r)
  const respondidos = Object.keys(r).length
  const resultado = respondidos ? resultadoChecklist(campo, r) : null
  return (
    <>
      <div className="sna">
        {(campo.items ?? []).map((item, i) => (
          <div key={item} className={`sna-fila ${r[item] === 'NO' ? 'en-no' : ''}`} role="radiogroup" aria-label={item}>
            <span className="sna-item">
              <b>{i + 1}.</b> {item} {campo.criticos?.includes(item) && <span className="critico" title="Ítem crítico">★</span>}
            </span>
            <span className="sna-botones">
              {RESPUESTAS.map(([v, t]) => (
                <button key={v} type="button" role="radio" aria-checked={r[item] === v}
                  className={`sna-btn sna-${v.toLowerCase()} ${r[item] === v ? 'activo' : ''}`}
                  onClick={() => onCambio(campo.id, { ...r, [item]: v })}>{t}</button>
              ))}
            </span>
          </div>
        ))}
      </div>
      {resultado && campo.criticos?.length ? (
        <p className={`resultado resultado-${resultado.toLowerCase()}`}>Resultado: {TEXTO_RESULTADO[resultado]}</p>
      ) : null}
      {campo.no_exige_evidencia && enNo.length > 0 && (
        <div className="evidencia-no">
          <strong>Evidencia obligatoria por {enNo.length} ítem(s) en NO</strong>
          <label htmlFor={`f-${clave.obs(campo.id)}`}>Observación</label>
          <textarea id={`f-${clave.obs(campo.id)}`} rows={2} value={(valores[clave.obs(campo.id)] as string) ?? ''}
            onChange={(e) => onCambio(clave.obs(campo.id), e.target.value)} />
          <MensajeError id={clave.obs(campo.id)} errores={errores} />
          <FotoInput valor={(valores[clave.fotos(campo.id)] as string[]) ?? []} onCambio={(v) => onCambio(clave.fotos(campo.id), v)} etiqueta="Evidencia" />
          <MensajeError id={clave.fotos(campo.id)} errores={errores} />
        </div>
      )}
    </>
  )
}

function CampoTabla({ campo, valores, errores, onCambio, nomina }: Props & { campo: Campo }) {
  const filas = (valores[campo.id] ?? []) as Record<string, ValorCampo>[]
  const columnas = campo.columnas ?? []
  // RF_10 CA3 (HR-17): la firma de cada fila es del trabajador elegido de la nómina en esa misma fila.
  const colTrabajador = columnas.find((c) => c.tipo === 'trabajador')?.id
  const trabajadorDe = (fila: Record<string, ValorCampo>) =>
    colTrabajador ? nomina.find((n) => String(n.id) === String(fila[colTrabajador] ?? '')) : undefined
  const firmanteDe = (fila: Record<string, ValorCampo>) => {
    if (!colTrabajador) return undefined
    const t = trabajadorDe(fila)
    return t ? `${t.nombre} (RUT ${t.rut})` : null
  }
  const cambiarCelda = (i: number, col: string, v: ValorCampo) =>
    onCambio(campo.id, filas.map((f, j) => {
      if (j !== i) return f
      const nueva = { ...f, [col]: v }
      // HR-19: si el nuevo trabajador no tiene cuenta, su firma ya no puede quedar pendiente.
      if (col === colTrabajador && !trabajadorDe(nueva)?.con_cuenta) {
        for (const c of columnas) if (c.tipo === 'firma' && nueva[c.id] === FIRMA_PENDIENTE) nueva[c.id] = null
      }
      return nueva
    }))
  const nuevaFila = () => Object.fromEntries(columnas.map((c) => [c.id, null]))

  return (
    <div className="tabla-rep">
      {filas.map((fila, i) => (
        <div key={i} className="tabla-fila">
          <span className="tabla-num">{i + 1}</span>
          {columnas.map((col) => {
            const idHtml = `f-${campo.id}-${i}-${col.id}`
            const etiqueta = `${col.etiqueta} ${i + 1}`
            return (
              <div key={col.id} className="tabla-celda">
                {col.tipo !== 'firma' ? <label htmlFor={idHtml}>{etiqueta}</label> : <span className="etq">{etiqueta}</span>}
                {col.tipo === 'firma' && fila[col.id] === FIRMA_PENDIENTE ? (
                  // RF_10 CA2 (HR-19): el trabajador firmará su fila después, desde su propia sesión.
                  <>
                    <p className="ayuda">{trabajadorDe(fila)?.nombre} firmará desde su sesión: le llegará el aviso a “Por firmar”.</p>
                    <button type="button" className="btn btn-sec btn-chico" onClick={() => cambiarCelda(i, col.id, null)}>✍ Firmar aquí</button>
                  </>
                ) : (
                  <Control campo={col} valor={fila[col.id]} nomina={nomina} idHtml={idHtml} etiqueta={etiqueta} onCambio={(v) => cambiarCelda(i, col.id, v)}
                    firmante={col.tipo === 'firma' ? firmanteDe(fila) : undefined} />
                )}
                {col.tipo === 'firma' && !fila[col.id] && trabajadorDe(fila)?.con_cuenta && (
                  <button type="button" className="btn-texto" aria-label={`${etiqueta}: firmará desde su sesión`}
                    onClick={() => cambiarCelda(i, col.id, FIRMA_PENDIENTE)}>No está aquí: firmará desde su sesión</button>
                )}
                <MensajeError id={`${campo.id}.${i}.${col.id}`} errores={errores} />
              </div>
            )
          })}
          <button type="button" className="quitar" aria-label={`Quitar fila ${i + 1}`} onClick={() => onCambio(campo.id, filas.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="btn btn-sec btn-chico" onClick={() => onCambio(campo.id, [...filas, nuevaFila()])}>+ Agregar fila</button>
    </div>
  )
}

/** Renderiza cualquier formato a partir de su configuración (no hay código por formato). */
export function FormularioFormato(props: Props) {
  const { campos, valores, errores, onCambio, nomina } = props
  return (
    <div className="formato-campos">
      {campos.map((campo, i) => {
        const idHtml = `f-${campo.id}`
        const conLabel = !['sna', 'tabla', 'checklist', 'firma', 'foto', 'adjunto', 'escaneo'].includes(campo.tipo)
        return (
          <fieldset key={campo.id} className={`campo-formato tipo-${campo.tipo} ${errores[campo.id] ? 'con-error' : ''}`} style={{ animationDelay: `${i * 40}ms` }}>
            {conLabel ? (
              <label htmlFor={idHtml} className="etiqueta">{campo.etiqueta}{campo.obligatorio && <span className="req" aria-label="obligatorio">*</span>}</label>
            ) : (
              <legend className="etiqueta">{campo.etiqueta}{campo.obligatorio && <span className="req" aria-label="obligatorio">*</span>}</legend>
            )}
            {campo.ayuda && <p className="ayuda">{campo.ayuda}</p>}
            {campo.tipo === 'sna' ? (
              <CampoSna campo={campo} valores={valores} errores={errores} onCambio={onCambio} />
            ) : campo.tipo === 'tabla' ? (
              <CampoTabla {...props} campo={campo} />
            ) : (
              <Control campo={campo} valor={valores[campo.id]} nomina={nomina} idHtml={idHtml} etiqueta={campo.etiqueta} onCambio={(v) => onCambio(campo.id, v)} />
            )}
            <MensajeError id={campo.id} errores={errores} />
          </fieldset>
        )
      })}
    </div>
  )
}
