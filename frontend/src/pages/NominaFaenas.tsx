import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeCrearFaenas } from '../auth/permissions'
import { EstadoBadge } from '../components/EstadoBadge'
import { useCarga } from '../hooks/useCarga'
import type { Empresa, EstadoDocumento, Servicio, Trabajador, TrabajadorInput } from '../types'
import { ESTADOS_DOCUMENTO } from '../utils/cumplimiento'
import { formatearRut, validarRut } from '../utils/rut'

type Edicion = { id: number | null; datos: TrabajadorInput }
const SIN_FAENA = 'sin'

/** RF_07 CA2, CA3 y CA6 (HR-11): documentos que su faena le exige al trabajador, con su estado y filtro por estado. */
function RequeridosTrabajador({ trabajador, onCerrar }: { trabajador: Trabajador; onCerrar(): void }) {
  const api = useApi()
  const cargar = useCallback(() => api.listarRequeridosTrabajador(trabajador.id), [api, trabajador.id])
  const { datos, error, cargando } = useCarga(cargar)
  const [estados, setEstados] = useState<EstadoDocumento[]>([])
  const lista = (datos ?? []).filter((r) => estados.length === 0 || estados.includes(r.estado))

  return (
    <div className="tarjeta" role="region" aria-label={`Documentos requeridos de ${trabajador.nombre}`}>
      <div className="cabecera">
        <h2>Documentos requeridos · {trabajador.nombre}</h2>
        <button className="btn btn-sec btn-chico" type="button" onClick={onCerrar}>Cerrar</button>
      </div>
      {cargando && <p className="cargando">Cargando documentos requeridos…</p>}
      {error && <p className="error">{error}</p>}
      {datos && datos.length === 0 && (
        <p className="sub-claro">{trabajador.servicio_id === null ? 'Sin faena: no tiene documentos requeridos.' : 'Su faena no le exige documentos personales.'}</p>
      )}
      {datos && datos.length > 0 && (
        <>
          <div className="checklist" role="group" aria-label="Estado">
            {ESTADOS_DOCUMENTO.map((e) => {
              const activo = estados.includes(e)
              return (
                <label key={e} className={`check-op${activo ? ' activo' : ''}`}>
                  <input type="checkbox" checked={activo} onChange={() => setEstados(activo ? estados.filter((x) => x !== e) : [...estados, e])} />
                  <EstadoBadge estado={e} />
                </label>
              )
            })}
          </div>
          {lista.length === 0 ? <p className="sub-claro">Ningún documento requerido con ese estado.</p> : (
            <ul className="lista-docs" aria-label="Documentos requeridos">
              {lista.map((r) => (
                <li key={r.id}>
                  <div className="doc-fila">
                    <span>
                      <strong>{r.tipo}</strong>
                      <small>
                        {r.documento ? `${r.documento}${r.fecha_vencimiento ? ` · vence ${r.fecha_vencimiento}` : ''}` : 'Sin documento cargado'}
                        {` · faena ${r.servicio}`}
                      </small>
                    </span>
                    <EstadoBadge estado={r.estado} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

/**
 * RF_13 CA1 (HR-02): nómina de trabajadores de cada faena, administrada desde la app.
 * El supervisor solo administra a los trabajadores de sus faenas (y a los que aún no tienen faena).
 */
export function NominaFaenas({ faenas, empresas }: { faenas: Servicio[]; empresas: Empresa[] }) {
  const api = useApi()
  const usuario = useUsuario()
  const esSupervisor = usuario.rol === 'SUPERVISOR'
  const administra = puedeCrearFaenas(usuario.rol)
  const cargar = useCallback(() => api.listarTrabajadores(usuario, undefined, { todos: true }), [api, usuario])
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const [filtro, setFiltro] = useState('')
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null)
  const [ficha, setFicha] = useState<Trabajador | null>(null)

  if (cargando) return <p className="cargando">Cargando nómina…</p>
  if (error) return <p className="error">{error}</p>
  const todos = esSupervisor ? datos!.filter((t) => t.puede_editar) : datos!
  const nombreFaena = (id: number | null) => faenas.find((s) => s.id === id)?.nombre ?? 'Sin faena'
  const visibles = todos
    .filter((t) => filtro === '' || (filtro === SIN_FAENA ? t.servicio_id === null : t.servicio_id === Number(filtro)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  const conFaenaSinAsignar = todos.some((t) => t.servicio_id === null)

  const empresaInicial = usuario.empresa_id ?? empresas[0]?.id ?? 0
  const abrir = (t?: Trabajador) => {
    setErrorForm(null)
    setAviso(null)
    setEdicion(t
      ? { id: t.id, datos: { empresa_id: t.empresa_id, nombre: t.nombre, rut: t.rut, cargo: t.cargo, servicio_id: t.servicio_id } }
      : { id: null, datos: { empresa_id: empresaInicial, nombre: '', rut: '', cargo: '', servicio_id: filtro && filtro !== SIN_FAENA ? Number(filtro) : null } })
  }
  const cambiar = <K extends keyof TrabajadorInput>(k: K, v: TrabajadorInput[K]) =>
    setEdicion((e) => (e ? { ...e, datos: { ...e.datos, [k]: v } } : e))

  // Faenas a las que se puede asignar: las editables y activas de la empresa (más la actual, aunque esté inactiva).
  const opcionesFaena = edicion
    ? faenas.filter((s) => s.empresa_id === edicion.datos.empresa_id && s.puede_editar && (s.activa || s.id === edicion.datos.servicio_id))
    : []

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!edicion) return
    setErrorForm(null)
    if (!edicion.datos.nombre.trim()) return setErrorForm('Indica el nombre del trabajador')
    if (!validarRut(edicion.datos.rut)) return setErrorForm('Ingresa un RUT válido.')
    const { empresa_id, ...cambios } = { ...edicion.datos, rut: formatearRut(edicion.datos.rut) }
    try {
      if (edicion.id === null) {
        const nuevo = await api.crearTrabajador({ ...cambios, empresa_id })
        setAviso({ texto: `${nuevo.nombre} agregado a la nómina.`, ok: true })
      } else {
        await api.actualizarTrabajador(edicion.id, cambios)
        setAviso({ texto: 'Cambios guardados.', ok: true })
      }
      setEdicion(null)
      setFicha(null)  // sus documentos requeridos pueden cambiar con la faena
      recargar()
    } catch (err) {
      setErrorForm((err as Error).message)
    }
  }

  async function cambiarEstado(t: Trabajador) {
    setAviso(null)
    try {
      await api.actualizarTrabajador(t.id, { activo: !t.activo })
      setAviso({ texto: t.activo ? `${t.nombre} desactivado: ya no aparece al llenar formatos.` : `${t.nombre} activado.`, ok: true })
      recargar()
    } catch (err) {
      setAviso({ texto: (err as Error).message, ok: false })
    }
  }

  return (
    <section aria-label="Nómina de trabajadores">
      <div className="cabecera">
        <h2>Nómina de trabajadores ({visibles.length})</h2>
        {administra && !edicion && <button className="btn" onClick={() => abrir()}>Agregar trabajador</button>}
      </div>
      {aviso && <p className={`aviso ${aviso.ok ? 'aviso-ok' : 'aviso-error'}`} role="status">{aviso.texto}</p>}

      {edicion && (
        <form className="tarjeta formulario" onSubmit={guardar} aria-label={edicion.id === null ? 'Nuevo trabajador' : 'Editar trabajador'} noValidate>
          <h2>{edicion.id === null ? 'Nuevo trabajador' : 'Editar trabajador'}</h2>
          {usuario.rol === 'SUPER_ADMIN' && edicion.id === null && (
            <label>Empresa
              <select value={edicion.datos.empresa_id} onChange={(e) => setEdicion({ ...edicion, datos: { ...edicion.datos, empresa_id: Number(e.target.value), servicio_id: null } })}>
                {empresas.map((em) => <option key={em.id} value={em.id}>{em.nombre}</option>)}
              </select>
            </label>
          )}
          <label>Nombre completo<input value={edicion.datos.nombre} onChange={(e) => cambiar('nombre', e.target.value)} /></label>
          <label>RUT
            <input value={edicion.datos.rut} placeholder="12.345.678-5" onChange={(e) => cambiar('rut', e.target.value)}
              onBlur={() => validarRut(edicion.datos.rut) && cambiar('rut', formatearRut(edicion.datos.rut))} />
          </label>
          <label>Cargo<input value={edicion.datos.cargo} placeholder="Rigger, soldador, capataz…" onChange={(e) => cambiar('cargo', e.target.value)} /></label>
          <label>Faena
            <select value={edicion.datos.servicio_id ?? ''} onChange={(e) => cambiar('servicio_id', e.target.value ? Number(e.target.value) : null)}>
              {(!esSupervisor || edicion.datos.servicio_id === null) && <option value="">{esSupervisor ? 'Elige una de tus faenas' : 'Sin faena'}</option>}
              {opcionesFaena.map((s) => <option key={s.id} value={s.id}>{s.nombre}{s.activa ? '' : ' (inactiva)'}</option>)}
            </select>
          </label>
          {errorForm && <p className="error" role="alert">{errorForm}</p>}
          <div className="acciones">
            <button className="btn" type="submit">{edicion.id === null ? 'Agregar' : 'Guardar cambios'}</button>
            <button className="btn btn-sec" type="button" onClick={() => setEdicion(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {ficha && <RequeridosTrabajador key={ficha.id} trabajador={ficha} onCerrar={() => setFicha(null)} />}

      <div className="filtros">
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar por faena">
          <option value="">Todas las faenas</option>
          {faenas.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          {conFaenaSinAsignar && <option value={SIN_FAENA}>Sin faena</option>}
        </select>
      </div>

      {visibles.length === 0 ? (
        <p className="sub-claro">No hay trabajadores en la nómina{filtro ? ' de esta faena' : ''}.</p>
      ) : (
        <div className="tabla-scroll">
          <table aria-label="Nómina">
            <thead>
              <tr><th>Nombre</th><th>RUT</th><th>Cargo</th><th>Faena</th><th>Estado</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              {visibles.map((t) => (
                <tr key={t.id}>
                  <td>{t.nombre}</td>
                  <td>{formatearRut(t.rut)}</td>
                  <td>{t.cargo || '—'}</td>
                  <td>{nombreFaena(t.servicio_id)}</td>
                  <td><span className={`badge badge-${t.activo ? 'vigente' : 'vencido'}`}>{t.activo ? 'Activo' : 'Inactivo'}</span></td>
                  <td>
                    <div className="acciones-fila">
                      <button className="btn btn-sec btn-chico" aria-label={`Documentos requeridos de ${t.nombre}`} onClick={() => setFicha(t)}>Documentos</button>
                      {t.puede_editar && (
                        <>
                          <button className="btn btn-sec btn-chico" aria-label={`Editar ${t.nombre}`} onClick={() => abrir(t)}>Editar</button>
                          <button className="btn btn-sec btn-chico" aria-label={`${t.activo ? 'Desactivar' : 'Activar'} ${t.nombre}`} onClick={() => cambiarEstado(t)}>
                            {t.activo ? 'Desactivar' : 'Activar'}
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
    </section>
  )
}
