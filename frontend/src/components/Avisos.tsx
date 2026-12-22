import type { Notificacion } from '../types'

const TEXTO_TIPO: Record<Notificacion['tipo'], string> = { NO_APTO: 'AST NO APTO', FIRMA: 'Firma', CAPACITACION: 'Capacitación', NEGATIVA: 'Negativa' }

/** Botón de la cabecera con el contador de avisos sin leer. */
export function BotonAvisos({ sinLeer, abierto, alternar }: { sinLeer: number; abierto: boolean; alternar: () => void }) {
  return (
    <button type="button" className="btn btn-sec btn-chico" aria-expanded={abierto} onClick={alternar}
      aria-label={sinLeer ? `Avisos, ${sinLeer} sin leer` : 'Avisos'}>
      Avisos{sinLeer > 0 && <> <span className="badge badge-vencido">{sinLeer}</span></>}
    </button>
  )
}

export function PanelAvisos({ avisos, cerrar, marcarLeido }: { avisos: Notificacion[]; cerrar: () => void; marcarLeido: (id: number) => Promise<void> }) {
  return (
    <section className="tarjeta" aria-label="Avisos">
      <div className="cabecera">
        <h2>Avisos</h2>
        <button type="button" className="btn-texto" onClick={cerrar}>Cerrar</button>
      </div>
      {avisos.length === 0 ? <p className="sub-claro">No tienes avisos.</p> : (
        <ul className="lista-alertas">
          {avisos.map((a) => (
            <li key={a.id} className={`tarjeta alerta${a.leida ? '' : ' alerta-falta'}`}>
              <span className="badge badge-vencido">{TEXTO_TIPO[a.tipo] ?? a.tipo}</span>
              <span>{a.mensaje}</span>
              <small>{new Date(a.creada).toLocaleString('es-CL')}{a.leida ? ' · leído' : ''}</small>
              {!a.leida && (
                <button type="button" className="btn-texto" onClick={() => marcarLeido(a.id)}>Marcar como leído</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
