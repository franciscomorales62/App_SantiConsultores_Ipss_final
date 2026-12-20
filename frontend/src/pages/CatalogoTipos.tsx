import { useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import type { Departamento, TipoDocumento, TipoDocumentoInput } from '../types'
import { NOMBRE_DEPTO } from '../utils/documentos'

const VACIO: TipoDocumentoInput = {
  nombre: '', departamento: null, obligatorio: true, vigencia_dias: null, base_legal: false, por_trabajador: false,
  requiere_aprobacion: false, activo: true,
}

/**
 * RF_07 CA1 (HR-07): catálogo global de tipos de documento (base legal común y tipos adicionales).
 * Solo lo administra el super administrador; los requisitos, las cargas y los formatos eligen de esta lista.
 */
export function CatalogoTipos({ tipos, onCambio }: { tipos: TipoDocumento[]; onCambio(): void }) {
  const api = useApi()
  const [edicion, setEdicion] = useState<{ id: number | null; datos: TipoDocumentoInput } | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null)

  const cambiar = <K extends keyof TipoDocumentoInput>(k: K, v: TipoDocumentoInput[K]) =>
    setEdicion((e) => (e ? { ...e, datos: { ...e.datos, [k]: v } } : e))

  function abrir(t?: TipoDocumento) {
    setErrorForm(null)
    setAviso(null)
    setEdicion(t ? { id: t.id, datos: { ...t } } : { id: null, datos: VACIO })
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!edicion) return
    setErrorForm(null)
    try {
      if (edicion.id === null) {
        const nuevo = await api.crearTipoDocumento(edicion.datos)
        setAviso({ texto: `${nuevo.nombre} agregado al catálogo.`, ok: true })
      } else {
        await api.editarTipoDocumento(edicion.id, edicion.datos)
        setAviso({ texto: 'Cambios guardados.', ok: true })
      }
      setEdicion(null)
      onCambio()
    } catch (err) {
      setErrorForm((err as Error).message)
    }
  }

  async function cambiarEstado(t: TipoDocumento) {
    setAviso(null)
    try {
      await api.editarTipoDocumento(t.id, { activo: !t.activo })
      setAviso({ texto: t.activo ? `${t.nombre} desactivado: ya no se ofrece en las cargas ni en los requisitos.` : `${t.nombre} activado.`, ok: true })
      onCambio()
    } catch (err) {
      setAviso({ texto: (err as Error).message, ok: false })
    }
  }

  return (
    <section aria-label="Catálogo de tipos de documento">
      <div className="cabecera">
        <h2>Catálogo de tipos de documento ({tipos.length})</h2>
        {!edicion && <button className="btn" onClick={() => abrir()}>Nuevo tipo</button>}
      </div>
      {aviso && <p className={`aviso ${aviso.ok ? 'aviso-ok' : 'aviso-error'}`} role="status">{aviso.texto}</p>}

      {edicion && (
        <form className="tarjeta formulario" onSubmit={guardar} aria-label={edicion.id === null ? 'Nuevo tipo de documento' : 'Editar tipo de documento'} noValidate>
          <h2>{edicion.id === null ? 'Nuevo tipo de documento' : 'Editar tipo de documento'}</h2>
          <label>Nombre<input value={edicion.datos.nombre} placeholder="Certificado F30" onChange={(e) => cambiar('nombre', e.target.value)} /></label>
          <label>Departamento
            <select value={edicion.datos.departamento ?? ''} onChange={(e) => cambiar('departamento', (e.target.value || null) as Departamento | null)}>
              <option value="">Sin departamento</option>
              {(Object.keys(NOMBRE_DEPTO) as Departamento[]).map((d) => <option key={d} value={d}>{NOMBRE_DEPTO[d]}</option>)}
            </select>
          </label>
          <label>Vigencia en días (opcional)
            <input type="number" min={1} max={3650} value={edicion.datos.vigencia_dias ?? ''} placeholder="365"
              onChange={(e) => cambiar('vigencia_dias', e.target.value ? Number(e.target.value) : null)} />
          </label>
          <small className="ayuda">Si un documento se carga sin fecha de vencimiento, vence en su fecha más estos días.</small>
          <label className="check"><input type="checkbox" checked={edicion.datos.base_legal} onChange={(e) => cambiar('base_legal', e.target.checked)} /> Base legal común</label>
          <label className="check"><input type="checkbox" checked={!!edicion.datos.por_trabajador} onChange={(e) => cambiar('por_trabajador', e.target.checked)} /> Se exige a cada trabajador</label>
          <small className="ayuda">Marcado, se pide a cada trabajador de una faena (examen, licencia…): siempre si es base legal, o si lo exige el mandante de la faena. Sin marcar, es un documento de la empresa (F30, póliza…).</small>
          <label className="check"><input type="checkbox" checked={edicion.datos.obligatorio} onChange={(e) => cambiar('obligatorio', e.target.checked)} /> Obligatorio</label>
          <label className="check"><input type="checkbox" checked={edicion.datos.requiere_aprobacion} onChange={(e) => cambiar('requiere_aprobacion', e.target.checked)} /> Requiere aprobación</label>
          {errorForm && <p className="error" role="alert">{errorForm}</p>}
          <div className="acciones">
            <button className="btn" type="submit">{edicion.id === null ? 'Agregar al catálogo' : 'Guardar cambios'}</button>
            <button className="btn btn-sec" type="button" onClick={() => setEdicion(null)}>Cancelar</button>
          </div>
        </form>
      )}

      <div className="tabla-scroll">
        <table aria-label="Tipos de documento">
          <thead><tr><th>Tipo</th><th>Departamento</th><th>Vigencia</th><th>Base legal</th><th>Por trabajador</th><th>Aprobación</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>
            {tipos.map((t) => (
              <tr key={t.id}>
                <td>{t.nombre}</td>
                <td>{t.departamento ? NOMBRE_DEPTO[t.departamento] : '—'}</td>
                <td>{t.vigencia_dias ? `${t.vigencia_dias} días` : '—'}</td>
                <td>{t.base_legal ? 'Sí' : 'No'}</td>
                <td>{t.por_trabajador ? 'Sí' : 'No'}</td>
                <td>{t.requiere_aprobacion ? 'Requiere' : 'No'}</td>
                <td><span className={`badge badge-${t.activo ? 'vigente' : 'faltante'}`}>{t.activo ? 'Activo' : 'Inactivo'}</span></td>
                <td>
                  <button className="btn btn-sec btn-chico" onClick={() => abrir(t)} aria-label={`Editar ${t.nombre}`}>Editar</button>{' '}
                  <button className="btn btn-sec btn-chico" onClick={() => cambiarEstado(t)} aria-label={`${t.activo ? 'Desactivar' : 'Activar'} ${t.nombre}`}>
                    {t.activo ? 'Desactivar' : 'Activar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
