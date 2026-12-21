import type { Campo, RegistroDetalle, ValorCampo } from '../types'
import { clave, FIRMA_PENDIENTE, resultadoChecklist, type Respuesta } from '../utils/validacion'

/**
 * HR-21 (H-10): el registro tal como se llenó, en solo lectura y con la misma presentación del formulario
 * (`FormularioFormato`). Cada firma va con su constancia (HR-16) y las filas pendientes dicen quién falta (HR-19).
 */
const RESPUESTA: Record<Respuesta, string> = { SI: 'Sí', NO: 'No', NA: 'N.A.' }
const TEXTO_RESULTADO = { APTO: 'APTO', OBS: 'APTO con observación', NO_APTO: 'NO APTO · fuera de servicio' }
const SIN_VALOR = <span className="sub-claro">Sin respuesta</span>

function Fotos({ valor, etiqueta }: { valor: ValorCampo | undefined; etiqueta: string }) {
  const lista = (Array.isArray(valor) ? valor : []) as string[]
  if (!lista.length) return SIN_VALOR
  return (
    <div className="fotos">
      {lista.map((src, i) => (
        <figure key={i} className="foto-mini">
          {src.startsWith('data:image') ? <img src={src} alt={`${etiqueta} ${i + 1}`} />
            : <span className="adjunto-nombre">📄 {src.startsWith('data:') ? `Archivo ${i + 1}` : src}</span>}
        </figure>
      ))}
    </div>
  )
}

/** Firma con su constancia; si la fila espera la firma del trabajador desde su sesión, quién falta. */
function Firma({ detalle, campo, fila, valor, etiqueta }: {
  detalle: RegistroDetalle; campo: string; fila: number | null; valor: ValorCampo | undefined; etiqueta: string
}) {
  const constancia = detalle.firmas.find((f) => f.campo_id === campo && f.fila === fila)
  if (valor === FIRMA_PENDIENTE && !constancia?.imagen) {
    const quien = detalle.pendientes.find((x) => x.campo_id === campo && x.fila === fila)?.trabajador ?? 'el trabajador'
    // Al rechazar el registro se anula la solicitud: esa firma ya no llegará.
    return detalle.estado === 'RECHAZADO'
      ? <p className="ayuda">Sin firma: el registro se rechazó antes de que {quien} firmara.</p>
      : <p className="ayuda">Firma pendiente: {quien} firmará desde su sesión.</p>
  }
  const imagen = valor === FIRMA_PENDIENTE ? constancia?.imagen : (valor as string | null)
  if (!imagen) return SIN_VALOR
  return (
    <div className="firma-hecha">
      <img src={imagen} alt={`Firma: ${etiqueta}`} />
      {constancia && <small className="sub-claro">{constancia.descripcion}</small>}
    </div>
  )
}

function Valor({ detalle, campo, valor, etiqueta, fila = null, tabla }: {
  detalle: RegistroDetalle; campo: Campo; valor: ValorCampo | undefined; etiqueta: string; fila?: number | null; tabla?: string
}) {
  switch (campo.tipo) {
    case 'foto':
    case 'adjunto':
    case 'escaneo':
      return <Fotos valor={valor} etiqueta={etiqueta} />
    case 'firma':
      return <Firma detalle={detalle} campo={tabla ?? campo.id} fila={fila} valor={valor} etiqueta={etiqueta} />
    case 'checklist': {
      const marcados = (Array.isArray(valor) ? valor : []) as string[]
      return marcados.length ? (
        <div className="checklist">{marcados.map((o) => <span key={o} className="check-op activo">{o}</span>)}</div>
      ) : SIN_VALOR
    }
    case 'trabajador': {
      if (!valor) return SIN_VALOR
      const t = detalle.trabajadores.find((x) => String(x.id) === String(valor))
      return <span>{t ? `${t.nombre} (RUT ${t.rut})` : `Trabajador ${String(valor)}`}</span>
    }
    default:
      return valor === null || valor === undefined || valor === '' ? SIN_VALOR : <span>{String(valor)}</span>
  }
}

function Sna({ detalle, campo }: { detalle: RegistroDetalle; campo: Campo }) {
  const r = (detalle.valores[campo.id] ?? {}) as Record<string, Respuesta>
  const resultado = Object.keys(r).length ? resultadoChecklist(campo, r) : null
  const obs = detalle.valores[clave.obs(campo.id)] as string | undefined
  const fotos = detalle.valores[clave.fotos(campo.id)]
  return (
    <>
      <div className="sna">
        {(campo.items ?? []).map((item, i) => (
          <div key={item} className={`sna-fila ${r[item] === 'NO' ? 'en-no' : ''}`}>
            <span className="sna-item">
              <b>{i + 1}.</b> {item} {campo.criticos?.includes(item) && <span className="critico" title="Ítem crítico">★</span>}
            </span>
            {r[item] ? (
              <span className="sna-botones"><span className={`sna-btn sna-${r[item].toLowerCase()} activo`}>{RESPUESTA[r[item]]}</span></span>
            ) : SIN_VALOR}
          </div>
        ))}
      </div>
      {resultado && campo.criticos?.length ? (
        <p className={`resultado resultado-${resultado.toLowerCase()}`}>Resultado: {TEXTO_RESULTADO[resultado]}</p>
      ) : null}
      {(obs || (Array.isArray(fotos) && fotos.length > 0)) && (
        <div className="evidencia-no">
          <strong>Evidencia de los ítems en NO</strong>
          {obs && <span>{obs}</span>}
          <Fotos valor={fotos} etiqueta="Evidencia" />
        </div>
      )}
    </>
  )
}

function Tabla({ detalle, campo }: { detalle: RegistroDetalle; campo: Campo }) {
  const filas = (Array.isArray(detalle.valores[campo.id]) ? detalle.valores[campo.id] : []) as Record<string, ValorCampo>[]
  if (!filas.length) return SIN_VALOR
  return (
    <div className="tabla-rep">
      {filas.map((fila, i) => (
        <div key={i} className="tabla-fila">
          <span className="tabla-num">{i + 1}</span>
          {(campo.columnas ?? []).map((col) => (
            <div key={col.id} className="tabla-celda">
              <span className="etq">{col.etiqueta} {i + 1}</span>
              <Valor detalle={detalle} campo={col} valor={fila[col.id]} etiqueta={`${col.etiqueta} ${i + 1}`} fila={i} tabla={campo.id} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export function VistaRegistro({ detalle }: { detalle: RegistroDetalle }) {
  return (
    <div className="formato-campos">
      {detalle.campos.map((campo, i) => (
        <fieldset key={campo.id} className={`campo-formato tipo-${campo.tipo}`} style={{ animationDelay: `${i * 40}ms` }}>
          <legend className="etiqueta">{campo.etiqueta}</legend>
          {campo.tipo === 'sna' ? <Sna detalle={detalle} campo={campo} />
            : campo.tipo === 'tabla' ? <Tabla detalle={detalle} campo={campo} />
            : <Valor detalle={detalle} campo={campo} valor={detalle.valores[campo.id]} etiqueta={campo.etiqueta} />}
        </fieldset>
      ))}
    </div>
  )
}
