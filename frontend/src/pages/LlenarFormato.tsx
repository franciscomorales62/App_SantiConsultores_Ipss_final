import { useCallback, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { FormularioFormato } from '../components/FormularioFormato'
import { useCarga } from '../hooks/useCarga'
import type { DatosAutomaticos, Formato, Registro, Servicio, Trabajador, ValorCampo } from '../types'
import { versionActual } from '../utils/constructor'
import { horaActual, hoyIso } from '../utils/formatos'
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
        servicio_id: usuario.servicio_id ?? 0, usuario_id: usuario.id, valores, automaticos,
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
        <Link to="/tareas" className="btn">Volver a mis tareas</Link>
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

/** Pantalla de llenado de cualquier formato publicado (pauta, etapa 3). */
export function LlenarFormato() {
  const { id } = useParams()
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(
    () => Promise.all([
      api.listarFormatos(),
      api.listarTrabajadores(usuario, usuario.servicio_id ?? undefined),
      api.listarServicios(usuario),
    ]),
    [api, usuario],
  )
  const { datos, error, cargando } = useCarga(cargar)
  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [formatos, nomina, servicios] = datos!
  const formato = formatos.find((f) => f.id === Number(id))
  if (!formato || formato.estado !== 'PUBLICADO' || !versionActual(formato)) {
    return <section><h1>Formato no disponible</h1><p>Este formato no está publicado.</p><Link to="/tareas">Volver</Link></section>
  }
  return <Llenado formato={formato} nomina={nomina} servicio={servicios.find((s) => s.id === usuario.servicio_id)} />
}
