import { useState, type ReactNode } from 'react'
import { useApi } from '../api/ApiContext'
import type { Documento, EstadoIntegridad, Registro, VerificacionDocumento } from '../types'

/**
 * RF_10 CA5 y CA6, RNF_03 (HR-20): el servidor recalcula el SHA-256 de lo guardado y lo compara con la huella
 * registrada. Cualquier cambio en el archivo, en los datos del registro o en una constancia de firma se detecta.
 */
type Resultado = { estado: EstadoIntegridad; hash: string | null; detalles: string[] }

const corto = (h: string | null) => (h ? `${h.slice(0, 16)}…${h.slice(-8)}` : '—')

function deDocumento(v: VerificacionDocumento): Resultado {
  const detalles: string[] = []
  if (v.estado === 'ALTERADO') {
    if (v.hash_registrado && v.hash_actual !== v.hash_registrado) {
      detalles.push(v.hash_actual ? 'El archivo cambió después de cargarlo.' : 'El archivo ya no está en el almacenamiento.')
    }
    if (v.registro?.estado === 'ALTERADO') detalles.push('Los datos del registro cambiaron después de enviarlo.')
    for (const c of v.constancias.filter((x) => x.estado === 'ALTERADO')) detalles.push(`La constancia de firma ${c.solicitud_id} cambió.`)
    if (v.firmas?.alteradas.length) detalles.push('La imagen de una firma no coincide con la registrada al firmar.')
  } else if (v.estado === 'INTEGRO') {
    if (v.registro) detalles.push('Los datos del registro coinciden con su huella.')
    if (v.constancias.length) detalles.push(`${v.constancias.length === 1 ? 'La constancia de firma coincide' : `Las ${v.constancias.length} constancias de firma coinciden`} con su huella.`)
    if (v.firmas?.revisadas) detalles.push(`${v.firmas.revisadas === 1 ? 'La firma a distancia coincide' : `Las ${v.firmas.revisadas} firmas a distancia coinciden`} con la registrada al firmar.`)
  }
  return { estado: v.estado, hash: v.hash_registrado ?? v.registro?.hash_registrado ?? null, detalles }
}

/**
 * Con `doc`, enlace "Verificar integridad" junto a Historial y Firmas. Con `registro`, botón en su propia fila de
 * acciones (junto a `children`, las demás acciones del registro) y el resultado debajo de esa fila.
 */
export function VerificarIntegridad({ doc, registro, children }: { doc?: Documento; registro?: Registro; children?: ReactNode }) {
  const boton = !!registro
  const api = useApi()
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [verificando, setVerificando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nombre = doc ? doc.nombre : `registro ${registro?.id}`

  async function verificar() {
    setVerificando(true)
    setError(null)
    try {
      if (doc) {
        setResultado(deDocumento(await api.verificarDocumento(doc.id)))
      } else if (registro) {
        const v = await api.verificarRegistro(registro.id)
        setResultado({ estado: v.integro ? 'INTEGRO' : v.hash_registrado ? 'ALTERADO' : 'SIN_HUELLA', hash: v.hash_registrado,
          detalles: v.integro ? [] : v.hash_registrado ? ['Los datos del registro cambiaron después de enviarlo.'] : [] })
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setVerificando(false)
    }
  }

  const accion = (
    <button type="button" className={boton ? 'btn btn-sec btn-chico' : 'btn-texto'} onClick={verificar} disabled={verificando}
      aria-label={`Verificar integridad de ${nombre}`}>
      {verificando ? 'Verificando…' : 'Verificar integridad'}
    </button>
  )
  return (
    <>
      {boton ? <div className="acciones">{children}{accion}</div> : <>{' · '}{accion}</>}
      {error && <p className="error" role="alert">{error}</p>}
      {resultado && (
        <div role="status" aria-label={`Integridad de ${nombre}`}>
          {resultado.estado === 'INTEGRO' && (
            <p className="aviso aviso-ok">Íntegro: el contenido coincide con la huella SHA-256 registrada.</p>
          )}
          {resultado.estado === 'ALTERADO' && (
            <p className="aviso aviso-error">Alterado: el contenido no coincide con la huella registrada.</p>
          )}
          {resultado.estado === 'SIN_HUELLA' && (
            <p className="ayuda">Sin huella registrada: se cargó antes de que SantiApp guardara huellas, por eso no se puede afirmar que esté íntegro.</p>
          )}
          {resultado.estado === 'SIN_ARCHIVO' && <p className="ayuda">Este documento aún no tiene archivo cargado.</p>}
          {resultado.detalles.map((d) => <p key={d} className="sub-claro">{d}</p>)}
          {resultado.hash && <p className="sub-claro">SHA-256 registrado: <span title={resultado.hash}>{corto(resultado.hash)}</span></p>}
        </div>
      )}
    </>
  )
}
