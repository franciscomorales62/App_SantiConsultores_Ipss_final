import { useCallback, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { FormularioFormato } from '../components/FormularioFormato'
import { useCarga } from '../hooks/useCarga'
import type { DatosAutomaticos, Formato, Registro, Servicio, Trabajador, ValorCampo } from '../types'
import { versionActual } from '../utils/constructor'
import { faenasParaRegistrar, horaActual, hoyIso } from '../utils/formatos'
import { resultadoChecklist, validarRegistro, valoresIniciales, type Errores, type Valores } from '../utils/validacion'

function dispositivo(): string {
  const ua = navigator.userAgent
  const movil = /Android|iPhone|iPad/i.test(ua)
  return `${movil ? 'Móvil' : 'Computador'} · ${navigator.language}`
}

/** GPS opcional: si el navegador no lo permite, el registro se guarda igual sin coordenadas. */
function obtenerGps(): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      if (!navigator.geolocation) return resolve(null)
      const t = setTimeout(() => resolve(null), 4000)
      navigator.geolocation.getCurrentPosition(
        (p) => { clearTimeout(t); resolve(`${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`) },
        () => { clearTimeout(t); resolve(null) },
        { timeout: 3500 },
      )
    } catch {
      resolve(null)
    }
  })
}

function Llenado({ formato, nomina, servicio }: { formato: Formato; nomina: Trabajador[]; servicio?: Servicio }) {
  const api = useApi()
  const usuario = useUsuario()
  const version = versionActual(formato)!
  const [valores, setValores] = useState<Valores>(() => valoresIniciales(version.campos, nomina))
  const [errores, setErrores] = useState<Errores>({})
  const [enviando, setEnviando] = useState(false)
  const [errorApi, setErrorApi] = useState<string | null>(null)
  const [guardado, setGuardado] = useState<Registro | null>(null)

  function cambiar(id: string, valor: ValorCampo) {
    setValores((v) => ({ ...v, [id]: valor }))
    if (errores[id]) setErrores(({ [id]: _quitado, ...resto }) => resto)
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const encontrados = validarRegistro(version.campos, valores)
    setErrores(encontrados)
    if (Object.keys(encontrados).length) {
      setErrorApi(`Revisa ${Object.keys(encontrados).length} campo(s) marcados en rojo.`)
      return
    }
    setErrorApi(null)
    setEnviando(true)
    try {
      const ahora = new Date()
      const automaticos: DatosAutomaticos = {
        fecha: hoyIso(ahora), hora: horaActual(ahora), usuario: usuario.nombre,
        dispositivo: dispositivo(), version_formato: version.version, gps: await obtenerGps(),
      }
      const r = await api.crearRegistro({
        formato_id: formato.id, codigo: formato.codigo, version: version.version, empresa_id: usuario.empresa_id ?? 0,
        servicio_id: servicio?.id ?? null, usuario_id: usuario.id, valores, automaticos,
      })
      setGuardado(r)
    } catch (err) {
      setErrorApi((err as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  if (guardado) {
    const sna = version.campos.find((c) => c.tipo === 'sna' && c.criticos?.length)
    const resultado = sna ? resultadoChecklist(sna, guardado.valores[sna.id]) : null
    return (
      <div className="tarjeta exito" role="status">
        <div className="check-animado" aria-hidden><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="m15 27 7 7 15-15" /></svg></div>
        <h2>Registro enviado</h2>
        <p>{formato.codigo} v{guardado.version} quedó guardado en la carpeta y pasa a revisión de: {formato.valida || 'el validador'}.</p>
        {resultado && <p className={`resultado resultado-${resultado.toLowerCase()}`}>Resultado del check-list: {resultado.replace('_', ' ')}</p>}
        <dl className="automaticos">
          <dt>Fecha</dt><dd>{guardado.automaticos.fecha} {guardado.automaticos.hora}</dd>
          <dt>Registrado por</dt><dd>{guardado.automaticos.usuario}</dd>
          <dt>Dispositivo</dt><dd>{guardado.automaticos.dispositivo}</dd>
          <dt>GPS</dt><dd>{guardado.automaticos.gps ?? 'No disponible'}</dd>
        </dl>
        <Link to={servicio ? `/tareas?faena=${servicio.id}` : '/tareas'} className="btn">Volver a mis tareas</Link>
      </div>
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="llenado">
      <header className="encabezado-formato">
        <div>
          <span className="eyebrow">{formato.codigo} · Versión {version.version}</span>
          <h1>{formato.nombre}</h1>
        </div>
        <dl>
          <dt>Servicio</dt><dd>{servicio?.nombre ?? '—'}</dd>
          <dt>Mandante</dt><dd>{servicio?.mandante ?? '—'}</dd>
          <dt>Registra</dt><dd>{usuario.nombre}</dd>
          <dt>Fecha</dt><dd>{hoyIso()} · automática</dd>
        </dl>
      </header>
      <FormularioFormato campos={version.campos} valores={valores} errores={errores} nomina={nomina} onCambio={cambiar} />
      {errorApi && <p className="error sacudir" role="alert" key={errorApi}>{errorApi}</p>}
      <div className="barra-envio">
        <Link to="/tareas" className="btn btn-sec">Cancelar</Link>
        <button className="btn" type="submit" disabled={enviando}>
          {enviando ? <><span className="spinner" aria-hidden /> Enviando…</> : 'Enviar registro'}
        </button>
      </div>
    </form>
  )
}

/** Carga la nómina activa de la faena elegida (o de la empresa, si el registro no es de una faena). */
function ConNomina({ formato, servicio }: { formato: Formato; servicio?: Servicio }) {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(() => api.listarTrabajadores(usuario, servicio?.id), [api, usuario, servicio?.id])
  const { datos, error, cargando } = useCarga(cargar, servicio?.id)
  if (cargando) return <p className="cargando">Cargando nómina…</p>
  if (error) return <p className="error">{error}</p>
  return <Llenado key={servicio?.id ?? 0} formato={formato} nomina={datos!} servicio={servicio} />
}

/**
 * Pantalla de llenado de cualquier formato publicado (pauta, etapa 3).
 * RF_02 CA4 (HR-03): el registro queda en una faena. Con una sola, se usa directamente; con varias, se elige antes
 * del formulario. El supervisor sin faenas asignadas no puede registrar.
 */
export function LlenarFormato() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(() => Promise.all([api.listarFormatos(), api.listarServicios(usuario)]), [api, usuario])
  const { datos, error, cargando } = useCarga(cargar)
  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [formatos, servicios] = datos!
  const formato = formatos.find((f) => f.id === Number(id))
  if (!formato || formato.estado !== 'PUBLICADO' || !versionActual(formato)) {
    return <section><h1>Formato no disponible</h1><p>Este formato no está publicado.</p><Link to="/tareas">Volver</Link></section>
  }
  const faenas = faenasParaRegistrar(servicios, usuario.empresa_id)
  if (faenas.length === 0 && usuario.rol === 'SUPERVISOR') {
    return (
      <section>
        <h1>{formato.nombre}</h1>
        <p className="aviso aviso-error" role="alert">No tienes faenas asignadas. Pide al administrador o al prevencionista que te asigne una.</p>
        <Link to="/tareas" className="btn btn-sec">Volver</Link>
      </section>
    )
  }
  const servicio = faenas.length === 1 ? faenas[0] : faenas.find((s) => s.id === Number(params.get('faena')))
  return (
    <>
      {faenas.length > 1 && (
        <div className="llenado">
          <div className="filtros">
            <div className="campo">
              <label htmlFor="faena-registro">Faena del registro</label>
              <select id="faena-registro" value={servicio?.id ?? ''} onChange={(e) => setParams(e.target.value ? { faena: e.target.value } : {}, { replace: true })}>
                <option value="">Elige la faena</option>
                {faenas.map((s) => <option key={s.id} value={s.id}>{s.nombre} · {s.mandante}</option>)}
              </select>
            </div>
          </div>
          {!servicio && <p className="sub-claro">Elige la faena antes de llenar el formato: el registro y la nómina son de esa faena.</p>}
        </div>
      )}
      {(faenas.length <= 1 || servicio) && <ConNomina formato={formato} servicio={servicio} />}
    </>
  )
}
