import { useCallback, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { datosDeFormato, type FormatoDatos } from '../api/types'
import { useUsuario } from '../auth/AuthContext'
import { puedeEditarFormatos } from '../auth/permissions'
import { FormularioFormato } from '../components/FormularioFormato'
import { useCarga } from '../hooks/useCarga'
import type { Campo, Captura, Carpeta, EstadoFormato, Formato, Frecuencia, TipoCampo, TipoDocumento, Trabajador } from '../types'
import {
  crearCampo, lineas, moverCampo, NOMBRE_TIPO, TIPOS_COLUMNA, validarConfiguracion, versionActual,
} from '../utils/constructor'
import { NOMBRE_DEPTO } from '../utils/documentos'
import { NOMBRE_CAPTURA, NOMBRE_ESTADO_FORMATO, NOMBRE_FRECUENCIA } from '../utils/formatos'
import { valoresIniciales, type Valores } from '../utils/validacion'

const NUEVO: FormatoDatos = {
  codigo: 'SC-PRP-', nombre: '', departamento: 'PRP', carpeta_id: 1, ola: 2, captura: ['F'],
  frecuencia: 'DIARIA', hora_limite: null, llena: '', firma: '', valida: '', evidencia: '',
}

/** Editor de un campo: etiqueta, tipo, obligatorio y las opciones que correspondan al tipo. */
function EditorCampo({ campo, onCambio, esColumna = false }: { campo: Campo; onCambio(c: Campo): void; esColumna?: boolean }) {
  const set = (cambios: Partial<Campo>) => onCambio({ ...campo, ...cambios })
  const tipos = (esColumna ? TIPOS_COLUMNA : (Object.keys(NOMBRE_TIPO) as TipoCampo[]))
  const pre = `ed-${campo.id}`
  return (
    <div className="editor-campo-cuerpo">
      <div className="fila-2">
        <div className="campo">
          <label htmlFor={`${pre}-etq`}>Etiqueta</label>
          <input id={`${pre}-etq`} value={campo.etiqueta} onChange={(e) => set({ etiqueta: e.target.value })} />
        </div>
        <div className="campo">
          <label htmlFor={`${pre}-tipo`}>Tipo de campo</label>
          <select id={`${pre}-tipo`} value={campo.tipo} onChange={(e) => onCambio({ ...crearCampo(e.target.value as TipoCampo, []), id: campo.id, etiqueta: campo.etiqueta, obligatorio: campo.obligatorio })}>
            {tipos.map((t) => <option key={t} value={t}>{NOMBRE_TIPO[t]}</option>)}
          </select>
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={campo.obligatorio} onChange={(e) => set({ obligatorio: e.target.checked })} /> Obligatorio
      </label>

      {(campo.tipo === 'lista' || campo.tipo === 'checklist') && (
        <div className="campo">
          <label htmlFor={`${pre}-op`}>Opciones (una por línea)</label>
          <textarea id={`${pre}-op`} rows={3} value={lineas.aTexto(campo.opciones)} onChange={(e) => set({ opciones: e.target.value.split('\n') })} onBlur={(e) => set({ opciones: lineas.aLista(e.target.value) })} />
        </div>
      )}
      {campo.tipo === 'sna' && (
        <>
          <div className="campo">
            <label htmlFor={`${pre}-items`}>Ítems a verificar (uno por línea)</label>
            <textarea id={`${pre}-items`} rows={4} value={lineas.aTexto(campo.items)} onChange={(e) => set({ items: e.target.value.split('\n') })} onBlur={(e) => set({ items: lineas.aLista(e.target.value), criticos: (campo.criticos ?? []).filter((c) => lineas.aLista(e.target.value).includes(c)) })} />
          </div>
          <label className="check">
            <input type="checkbox" checked={!!campo.no_exige_evidencia} onChange={(e) => set({ no_exige_evidencia: e.target.checked })} />
            Si una respuesta es No, exigir foto y observación
          </label>
          {(campo.items ?? []).filter((i) => i.trim()).length > 0 && (
            <details className="criticos">
              <summary>Ítems críticos ★ ({campo.criticos?.length ?? 0})</summary>
              {(campo.items ?? []).filter((i) => i.trim()).map((item) => (
                <label key={item} className="check">
                  <input type="checkbox" checked={campo.criticos?.includes(item) ?? false}
                    onChange={(e) => set({ criticos: e.target.checked ? [...(campo.criticos ?? []), item] : (campo.criticos ?? []).filter((c) => c !== item) })} />
                  {item}
                </label>
              ))}
            </details>
          )}
        </>
      )}
      {campo.tipo === 'numero' && (
        <div className="fila-2">
          <div className="campo"><label htmlFor={`${pre}-min`}>Mínimo</label><input id={`${pre}-min`} type="number" value={campo.min ?? ''} onChange={(e) => set({ min: e.target.value === '' ? undefined : Number(e.target.value) })} /></div>
          <div className="campo"><label htmlFor={`${pre}-max`}>Máximo</label><input id={`${pre}-max`} type="number" value={campo.max ?? ''} onChange={(e) => set({ max: e.target.value === '' ? undefined : Number(e.target.value) })} /></div>
        </div>
      )}
      {(campo.tipo === 'foto' || campo.tipo === 'escaneo') && (
        <div className="campo">
          <label htmlFor={`${pre}-fotos`}>{campo.tipo === 'escaneo' ? 'Mínimo de documentos' : 'Evidencia mínima (n.° de fotos)'}</label>
          <input id={`${pre}-fotos`} type="number" min={1} max={10} value={campo.min_fotos ?? 1} onChange={(e) => set({ min_fotos: Number(e.target.value) })} />
        </div>
      )}
      {campo.tipo === 'tabla' && (
        <div className="columnas">
          <div className="fila-2">
            <div className="campo"><label htmlFor={`${pre}-minf`}>Mínimo de filas</label><input id={`${pre}-minf`} type="number" min={0} value={campo.min_filas ?? 0} onChange={(e) => set({ min_filas: Number(e.target.value) })} /></div>
            <label className="check"><input type="checkbox" checked={!!campo.precargar_nomina} onChange={(e) => set({ precargar_nomina: e.target.checked })} /> Precargar nómina del servicio</label>
          </div>
          <strong className="sub-titulo">Columnas</strong>
          {(campo.columnas ?? []).map((col, i) => (
            <div key={col.id} className="columna">
              <EditorCampo campo={col} esColumna onCambio={(c) => set({ columnas: campo.columnas!.map((x, j) => (j === i ? c : x)) })} />
              <button type="button" className="btn btn-sec btn-chico" onClick={() => set({ columnas: campo.columnas!.filter((_, j) => j !== i) })}>Quitar columna</button>
            </div>
          ))}
          <button type="button" className="btn btn-sec btn-chico" onClick={() => set({ columnas: [...(campo.columnas ?? []), crearCampo('texto', (campo.columnas ?? []).map((c) => c.id))] })}>+ Columna</button>
        </div>
      )}
    </div>
  )
}

function Constructor({ formato, carpetas, nomina, tipos }: { formato: Formato | null; carpetas: Carpeta[]; nomina: Trabajador[]; tipos: TipoDocumento[] }) {
  const api = useApi()
  const usuario = useUsuario()
  const navigate = useNavigate()
  const { state } = useLocation() as { state: { mensaje?: string } | null }
  const editable = puedeEditarFormatos(usuario.rol)
  const [actual, setActual] = useState<Formato | null>(formato)
  const [datos, setDatos] = useState<FormatoDatos>(datosDeFormato(formato ?? NUEVO))
  const [campos, setCampos] = useState<Campo[]>(() => structuredClone(versionActual(formato ?? ({ versiones: [] } as unknown as Formato))?.campos ?? []))
  const [abierto, setAbierto] = useState<string | null>(null)
  const [nuevoTipo, setNuevoTipo] = useState<TipoCampo>('texto')
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(state?.mensaje ? { tipo: 'ok', texto: state.mensaje } : null)
  const [vista, setVista] = useState<Valores>({})
  const errores = validarConfiguracion(datos, campos)
  const setD = <K extends keyof FormatoDatos>(k: K, v: FormatoDatos[K]) => setDatos({ ...datos, [k]: v })

  async function accion(fn: () => Promise<Formato>, ok: string) {
    setMensaje(null)
    try {
      const f = await fn()
      setActual(f)
      setMensaje({ tipo: 'ok', texto: ok })
      return f
    } catch (e) {
      setMensaje({ tipo: 'error', texto: (e as Error).message })
      return null
    }
  }

  async function guardar() {
    if (!actual) {
      // Formato nuevo: se crea con su versión 1 y se abre su página.
      setMensaje(null)
      try {
        const creado = await api.crearFormato(datos)
        await api.guardarVersion(creado.id, campos, usuario.nombre)
        navigate(`/formatos/${creado.id}`, { replace: true, state: { mensaje: 'Formato creado con versión 1' } })
      } catch (e) {
        setMensaje({ tipo: 'error', texto: (e as Error).message })
      }
      return
    }
    const conDatos = await accion(() => api.actualizarDatosFormato(actual.id, datos), 'Datos guardados')
    if (!conDatos) return
    await accion(() => api.guardarVersion(actual.id, campos, usuario.nombre), `Versión ${(versionActual(actual)?.version ?? 0) + 1} guardada. Los registros anteriores conservan su versión.`)
  }

  const cambiarEstado = (estado: EstadoFormato) =>
    actual && accion(() => api.cambiarEstadoFormato(actual.id, estado), `Formato ${NOMBRE_ESTADO_FORMATO[estado].toLowerCase()}`)

  function agregarCampo() {
    const c = crearCampo(nuevoTipo, campos.map((x) => x.id))
    setCampos([...campos, c])
    setAbierto(c.id)
  }

  const carpetasDepto = carpetas.filter((c) => c.departamento === datos.departamento)

  return (
    <section className="constructor">
      <div className="cabecera">
        <div>
          <Link to="/formatos" className="enlace">← Formatos</Link>
          <h1>{actual ? actual.nombre || actual.codigo : 'Nuevo formato'}</h1>
          {actual && (
            <p className="sub-claro">
              <span className={`badge est-${actual.estado.toLowerCase()}`}>{NOMBRE_ESTADO_FORMATO[actual.estado]}</span>
              {' '}{versionActual(actual) ? `Versión vigente v${versionActual(actual)!.version}` : 'Sin versiones'}
            </p>
          )}
        </div>
        {editable && actual && versionActual(actual) && (
          <div className="acciones">
            {actual.estado !== 'PUBLICADO' && <button className="btn" onClick={() => cambiarEstado('PUBLICADO')}>Publicar</button>}
            {actual.estado === 'PUBLICADO' && <button className="btn btn-sec" onClick={() => cambiarEstado('PAUSADO')}>Pausar</button>}
            {actual.estado !== 'RETIRADO' && <button className="btn btn-sec" onClick={() => cambiarEstado('RETIRADO')}>Retirar</button>}
          </div>
        )}
      </div>
      {mensaje && <p className={`aviso aviso-${mensaje.tipo}`} role={mensaje.tipo === 'error' ? 'alert' : 'status'}>{mensaje.texto}</p>}

      <div className="constructor-grid">
        <div className="constructor-edicion">
          <fieldset className="tarjeta ficha" disabled={!editable}>
            <legend>Ficha técnica</legend>
            <div className="fila-2">
              <div className="campo"><label htmlFor="ft-codigo">Código</label><input id="ft-codigo" value={datos.codigo} onChange={(e) => setD('codigo', e.target.value.toUpperCase())} /></div>
              <div className="campo"><label htmlFor="ft-ref">Código interno (formato original)</label><input id="ft-ref" placeholder="CL-HER-05" value={datos.codigo_ref ?? ''} onChange={(e) => setD('codigo_ref', e.target.value.toUpperCase())} /></div>
            </div>
            <div className="fila-2">
              <div className="campo"><label htmlFor="ft-nombre">Nombre del formato</label><input id="ft-nombre" value={datos.nombre} onChange={(e) => setD('nombre', e.target.value)} /></div>
            </div>
            <div className="fila-2">
              <div className="campo">
                <label htmlFor="ft-depto">Departamento</label>
                <select id="ft-depto" value={datos.departamento} onChange={(e) => {
                  const d = e.target.value as FormatoDatos['departamento']
                  setDatos({ ...datos, departamento: d, carpeta_id: carpetas.find((c) => c.departamento === d)?.id ?? datos.carpeta_id })
                }}>
                  {Object.entries(NOMBRE_DEPTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="campo">
                <label htmlFor="ft-carpeta">Carpeta destino</label>
                <select id="ft-carpeta" value={datos.carpeta_id} onChange={(e) => setD('carpeta_id', Number(e.target.value))}>
                  {carpetasDepto.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>
            </div>
            <div className="fila-3">
              <div className="campo">
                <label htmlFor="ft-frec">Frecuencia</label>
                <select id="ft-frec" value={datos.frecuencia} onChange={(e) => setD('frecuencia', e.target.value as Frecuencia)}>
                  {Object.entries(NOMBRE_FRECUENCIA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="campo"><label htmlFor="ft-hora">Hora límite</label><input id="ft-hora" type="time" value={datos.hora_limite ?? ''} onChange={(e) => setD('hora_limite', e.target.value || null)} /></div>
              <div className="campo">
                <label htmlFor="ft-ola">Ola</label>
                <select id="ft-ola" value={datos.ola} onChange={(e) => setD('ola', Number(e.target.value) as 1 | 2 | 3)}>
                  <option value={1}>Ola 1</option><option value={2}>Ola 2</option><option value={3}>Ola 3</option>
                </select>
              </div>
            </div>
            <div className="capturas" role="group" aria-label="Tipos de captura">
              {(Object.keys(NOMBRE_CAPTURA) as Captura[]).map((c) => (
                <label key={c} className={`check-op ${datos.captura.includes(c) ? 'activo' : ''}`}>
                  <input type="checkbox" checked={datos.captura.includes(c)} onChange={(e) => setD('captura', e.target.checked ? [...datos.captura, c] : datos.captura.filter((x) => x !== c))} />
                  {c} · {NOMBRE_CAPTURA[c]}
                </label>
              ))}
            </div>
            <div className="fila-3">
              <div className="campo"><label htmlFor="ft-llena">Quién lo llena</label><input id="ft-llena" value={datos.llena} onChange={(e) => setD('llena', e.target.value)} /></div>
              <div className="campo"><label htmlFor="ft-firma">Quién firma y en qué orden</label><input id="ft-firma" value={datos.firma} onChange={(e) => setD('firma', e.target.value)} /></div>
              <div className="campo"><label htmlFor="ft-valida">Quién valida</label><input id="ft-valida" value={datos.valida} onChange={(e) => setD('valida', e.target.value)} /></div>
            </div>
            <div className="fila-2">
              {/* RF_07 (HR-07): el registro aprobado de este formato cumple los requisitos de ese tipo. */}
              <div className="campo">
                <label htmlFor="ft-tipo">Tipo de documento que cumple</label>
                <select id="ft-tipo" value={datos.tipo_documento_id ?? ''} onChange={(e) => setD('tipo_documento_id', e.target.value ? Number(e.target.value) : null)}>
                  <option value="">— Ninguno —</option>
                  {tipos.filter((t) => t.activo || t.id === datos.tipo_documento_id).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                </select>
              </div>
            </div>
          </fieldset>

          <div className="tarjeta">
            <div className="cabecera chica">
              <h2>Campos ({campos.length})</h2>
              {editable && (
                <div className="agregar-campo">
                  <select aria-label="Tipo de campo nuevo" value={nuevoTipo} onChange={(e) => setNuevoTipo(e.target.value as TipoCampo)}>
                    {(Object.keys(NOMBRE_TIPO) as TipoCampo[]).map((t) => <option key={t} value={t}>{NOMBRE_TIPO[t]}</option>)}
                  </select>
                  <button type="button" className="btn btn-chico" onClick={agregarCampo}>+ Agregar campo</button>
                </div>
              )}
            </div>
            <ol className="lista-campos">
              {campos.map((c, i) => (
                <li key={c.id} className={`item-campo ${abierto === c.id ? 'abierto' : ''}`}>
                  <div className="item-cab">
                    <button type="button" className="item-titulo" aria-expanded={abierto === c.id} onClick={() => setAbierto(abierto === c.id ? null : c.id)}>
                      <span className="tipo-chip">{NOMBRE_TIPO[c.tipo]}</span>
                      <span>{c.etiqueta || '(sin etiqueta)'}{c.obligatorio && ' *'}</span>
                    </button>
                    {editable && (
                      <span className="item-acciones">
                        <button type="button" aria-label={`Subir ${c.etiqueta}`} disabled={i === 0} onClick={() => setCampos(moverCampo(campos, i, -1))}>↑</button>
                        <button type="button" aria-label={`Bajar ${c.etiqueta}`} disabled={i === campos.length - 1} onClick={() => setCampos(moverCampo(campos, i, 1))}>↓</button>
                        <button type="button" aria-label={`Eliminar ${c.etiqueta}`} onClick={() => setCampos(campos.filter((x) => x.id !== c.id))}>🗑</button>
                      </span>
                    )}
                  </div>
                  {abierto === c.id && editable && (
                    <EditorCampo campo={c} onCambio={(nuevo) => setCampos(campos.map((x) => (x.id === c.id ? nuevo : x)))} />
                  )}
                </li>
              ))}
            </ol>
            {campos.length === 0 && <p className="sub-claro">Aún no hay campos. Elige un tipo y agrégalo.</p>}
          </div>

          {editable && (
            <div className="barra-envio">
              {errores.length > 0 && <ul className="errores-config">{errores.map((e) => <li key={e}>{e}</li>)}</ul>}
              <button className="btn" type="button" disabled={errores.length > 0} onClick={guardar}>
                {actual ? 'Guardar nueva versión' : 'Crear formato'}
              </button>
            </div>
          )}

          {actual && actual.versiones.length > 0 && (
            <div className="tarjeta">
              <h2>Historial de versiones</h2>
              <ul className="historial">
                {[...actual.versiones].reverse().map((v) => (
                  <li key={v.version}><b>v{v.version}</b> · {new Date(v.fecha).toLocaleString('es-CL')} · {v.autor} · {v.campos.length} campos</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <aside className="vista-previa" aria-label="Vista previa">
          <div className="telefono">
            <div className="telefono-barra"><span>{datos.codigo}</span><span>Vista previa</span></div>
            <div className="telefono-cuerpo">
              <h3>{datos.nombre || 'Formato sin nombre'}</h3>
              <FormularioFormato campos={campos} valores={{ ...valoresIniciales(campos, nomina.slice(0, 3)), ...vista }} errores={{}} nomina={nomina}
                onCambio={(id, v) => setVista((x) => ({ ...x, [id]: v }))} />
            </div>
          </div>
        </aside>
      </div>
    </section>
  )
}

/** Constructor de formatos (pauta, sección 4): el administrador arma formatos sin programar. */
export function ConstructorFormato() {
  const { id } = useParams()
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(
    // id en las dependencias: al crear un formato se navega a su página y se recarga la lista.
    () => Promise.all([api.listarFormatos(), api.listarCarpetas(), api.listarTrabajadores(usuario), api.listarTiposDocumento()]),
    [api, usuario],
  )
  // La clave id hace que, al abrir otro formato (o el recién creado), se vuelva a cargar la lista.
  const { datos, error, cargando } = useCarga(cargar, id)
  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [formatos, carpetas, nomina, tipos] = datos!
  const formato = id === 'nuevo' ? null : formatos.find((f) => f.id === Number(id))
  if (formato === undefined) return <section><h1>Formato no encontrado</h1><Link to="/formatos">Volver</Link></section>
  return <Constructor key={id} formato={formato} carpetas={carpetas} nomina={nomina} tipos={tipos} />
}
