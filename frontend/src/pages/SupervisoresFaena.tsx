import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeAsignarSupervisores } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Servicio } from '../types'

/**
 * RF_02 CA4 (HR-03): supervisores asignados a cada faena. Solo ellos la ven, registran en ella y administran su nómina.
 * Asignan Santi, el administrador del cliente y el prevencionista; el supervisor lo ve en solo lectura.
 */
export function SupervisoresFaena({ faenas, nombreEmpresa }: { faenas: Servicio[]; nombreEmpresa?: (id: number) => string }) {
  const api = useApi()
  const usuario = useUsuario()
  const asigna = puedeAsignarSupervisores(usuario.rol)
  const [faenaId, setFaenaId] = useState(faenas[0].id)
  const elegida = faenas.find((s) => s.id === faenaId) ?? faenas[0]
  const cargar = useCallback(() => api.listarSupervisoresFaena(elegida.id), [api, elegida.id])
  const { datos, error, cargando, recargar } = useCarga(cargar, elegida.id)
  // Selección en edición: null mientras no se toque (se muestra lo guardado).
  const [marcados, setMarcados] = useState<number[] | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null)
  const [guardando, setGuardando] = useState(false)

  const guardados = (datos ?? []).filter((s) => s.asignado).map((s) => s.id)
  const actuales = marcados ?? guardados
  const hayCambios = marcados !== null && (marcados.length !== guardados.length || marcados.some((id) => !guardados.includes(id)))

  function elegir(id: number) {
    setFaenaId(id)
    setMarcados(null)
    setAviso(null)
  }

  function marcar(id: number, si: boolean) {
    setAviso(null)
    setMarcados(si ? [...actuales, id] : actuales.filter((x) => x !== id))
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setGuardando(true)
    try {
      await api.asignarSupervisores(elegida.id, actuales)
      setAviso({ texto: `Asignación de "${elegida.nombre}" guardada.`, ok: true })
      setMarcados(null)
      recargar()
    } catch (err) {
      setAviso({ texto: (err as Error).message, ok: false })
    } finally {
      setGuardando(false)
    }
  }

  const asignados = (datos ?? []).filter((s) => s.asignado)
  return (
    <section aria-label="Supervisores asignados">
      <div className="cabecera">
        <h2>Supervisores asignados</h2>
      </div>
      <p className="sub-claro">
        {asigna
          ? 'Solo los supervisores asignados ven la faena, registran en ella y administran su nómina.'
          : 'Supervisores que trabajan en tus faenas. Las asignaciones las cambia el administrador o el prevencionista.'}
      </p>
      {aviso && <p className={`aviso ${aviso.ok ? 'aviso-ok' : 'aviso-error'}`} role="status">{aviso.texto}</p>}
      {faenas.length > 1 && (
        <div className="filtros">
          <select value={elegida.id} onChange={(e) => elegir(Number(e.target.value))} aria-label="Faena de la asignación">
            {faenas.map((s) => <option key={s.id} value={s.id}>{s.nombre}{nombreEmpresa ? ` · ${nombreEmpresa(s.empresa_id)}` : ''}</option>)}
          </select>
        </div>
      )}

      {cargando ? <p className="cargando">Cargando supervisores…</p>
        : error ? <p className="error">{error}</p>
        : asigna ? (
          (datos ?? []).length === 0 ? <p className="sub-claro">La empresa no tiene usuarios con rol Supervisor.</p> : (
            <form className="tarjeta formulario" onSubmit={guardar} aria-label="Asignar supervisores" noValidate>
              <h2>{elegida.nombre}</h2>
              {(datos ?? []).map((s) => (
                <label key={s.id} className="check">
                  <input type="checkbox" checked={actuales.includes(s.id)} onChange={(e) => marcar(s.id, e.target.checked)} />
                  {s.nombre} · {s.correo}
                </label>
              ))}
              <div className="acciones">
                <button className="btn" type="submit" disabled={!hayCambios || guardando}>Guardar asignación</button>
                {hayCambios && <button className="btn btn-sec" type="button" onClick={() => setMarcados(null)}>Descartar</button>}
              </div>
            </form>
          )
        ) : asignados.length === 0 ? <p className="sub-claro">Esta faena no tiene supervisores asignados.</p> : (
          <div className="tabla-scroll">
            <table aria-label="Supervisores de la faena">
              <thead><tr><th>Supervisor</th><th>Correo</th></tr></thead>
              <tbody>{asignados.map((s) => <tr key={s.id}><td>{s.nombre}</td><td>{s.correo}</td></tr>)}</tbody>
            </table>
          </div>
        )}
    </section>
  )
}
