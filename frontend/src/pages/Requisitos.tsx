import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { puedeDefinirRequisitos } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Alerta, EstadoRequisito, RequisitoInput } from '../types'
import { CatalogoTipos } from './CatalogoTipos'

const TEXTO_ESTADO: Record<EstadoRequisito, string> = { FALTA: 'Falta', PENDIENTE: 'Pendiente', VENCIDO: 'Vencido', POR_VENCER: 'Por vencer', VIGENTE: 'Vigente' }
// HR-09: PENDIENTE usa la clase existente de los registros enviados, igual que el estado de los documentos.
const CLASE_ESTADO: Record<EstadoRequisito, string> = {
  FALTA: 'badge-vencido', PENDIENTE: 'reg-enviado', VENCIDO: 'badge-vencido', POR_VENCER: 'badge-por_vencer', VIGENTE: 'badge-vigente',
}
const TEXTO_ALERTA: Record<Alerta['tipo'], string> = { VENCIDO: 'Vencido', FALTA: 'Falta documento', OBSERVACION: 'Observación vencida', POR_VENCER: 'Por vencer' }

/** RF_07: catálogo de requisitos por mandante, su estado y las alertas de vencimiento. */
export function Requisitos() {
  const api = useApi()
  const usuario = useUsuario()
  const define = puedeDefinirRequisitos(usuario.rol)
  const esSanti = usuario.rol === 'SUPER_ADMIN'
  const cargar = useCallback(
    () => Promise.all([
      api.listarRequisitos(), api.listarAlertas(), esSanti ? api.listarEmpresas(usuario) : Promise.resolve([]),
      // RF_07 CA1 (HR-07): el super administrador ve también los tipos desactivados para reactivarlos.
      api.listarTiposDocumento(esSanti),
    ]),
    [api, usuario, esSanti],
  )
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const vacio: RequisitoInput = { empresa_id: usuario.empresa_id ?? 0, mandante: '', nombre: '', tipo_id: 0, dias_aviso: 15 }
  const [form, setForm] = useState<RequisitoInput | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)

  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [requisitos, alertas, empresas, tipos] = datos!
  const tiposActivos = tipos.filter((t) => t.activo)
  const cambiar = <K extends keyof RequisitoInput>(k: K, v: RequisitoInput[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    setErrorForm(null)
    try {
      await api.crearRequisito({ ...form, empresa_id: form.empresa_id || empresas[0]?.id || 0 })
      setForm(null)
      recargar()
    } catch (err) {
      setErrorForm((err as Error).message)
    }
  }

  async function quitar(id: number) {
    await api.desactivarRequisito(id)
    recargar()
  }

  const cumplidos = requisitos.filter((r) => r.estado === 'VIGENTE').length

  return (
    <section>
      <div className="cabecera">
        <h1>Requisitos y alertas</h1>
        {define && !form && <button className="btn" onClick={() => setForm(vacio)}>Nuevo requisito</button>}
      </div>

      <h2>Alertas ({alertas.length})</h2>
      {alertas.length === 0 ? <p className="sub-claro">Sin alertas: todo al día.</p> : (
        <ul className="lista-alertas">
          {alertas.map((a, i) => (
            <li key={i} className={`tarjeta alerta alerta-${a.tipo.toLowerCase()}`}>
              <span className={`badge badge-${a.tipo === 'POR_VENCER' ? 'por_vencer' : 'vencido'}`}>{TEXTO_ALERTA[a.tipo]}</span>
              <strong>{a.titulo}</strong>
              <small>{a.detalle}{a.fecha ? ` · ${a.fecha}` : ''}</small>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <form className="tarjeta formulario" onSubmit={guardar} aria-label="Nuevo requisito" noValidate>
          <h2>Nuevo requisito</h2>
          {usuario.rol === 'SUPER_ADMIN' && (
            <label>Empresa
              <select value={form.empresa_id || empresas[0]?.id || ''} onChange={(e) => cambiar('empresa_id', Number(e.target.value))}>
                {empresas.map((em) => <option key={em.id} value={em.id}>{em.nombre}</option>)}
              </select>
            </label>
          )}
          <label>Mandante<input value={form.mandante} onChange={(e) => cambiar('mandante', e.target.value)} /></label>
          <label>Requisito<input value={form.nombre} placeholder="Certificado F30" onChange={(e) => cambiar('nombre', e.target.value)} /></label>
          <label>Tipo de documento
            <select value={form.tipo_id || ''} onChange={(e) => cambiar('tipo_id', Number(e.target.value))}>
              <option value="">Elige del catálogo…</option>
              {tiposActivos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </label>
          <label>Días de aviso<input type="number" min={1} max={365} value={form.dias_aviso} onChange={(e) => cambiar('dias_aviso', Number(e.target.value))} /></label>
          {errorForm && <p className="error" role="alert">{errorForm}</p>}
          <div className="acciones">
            <button className="btn" type="submit">Guardar requisito</button>
            <button className="btn btn-sec" type="button" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </form>
      )}

      <h2>Requisitos por mandante ({cumplidos}/{requisitos.length} al día)</h2>
      <div className="tabla-scroll">
        <table>
          <thead><tr><th>Mandante</th><th>Requisito</th><th>Tipo</th><th>Vence</th><th>Estado</th>{define && <th>Acciones</th>}</tr></thead>
          <tbody>
            {requisitos.map((r) => (
              <tr key={r.id}>
                <td>{r.mandante}</td>
                <td>{r.nombre}</td>
                <td>{r.tipo_documento}</td>
                <td>{r.fecha_vencimiento ?? '—'}</td>
                <td><span className={`badge ${CLASE_ESTADO[r.estado]}`}>{TEXTO_ESTADO[r.estado]}</span></td>
                {define && <td><button className="btn btn-sec btn-chico" onClick={() => quitar(r.id)}>Quitar</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sub-claro">El estado se calcula con el documento más reciente del mismo tipo cargado en la empresa. Un registro de formato cuenta cuando está aprobado.</p>

      {esSanti && <CatalogoTipos tipos={tipos} onCambio={recargar} />}
    </section>
  )
}
