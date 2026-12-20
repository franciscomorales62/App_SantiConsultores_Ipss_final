import { useCallback, type CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { useCarga } from '../hooks/useCarga'
import { NOMBRE_DEPTO } from '../utils/documentos'
import { astNoAptoHoy, avanceDiario, faenasParaRegistrar, NOMBRE_FRECUENCIA, tareasDelDia, type EstadoTarea } from '../utils/formatos'
import { evaluaAptitud } from '../utils/validacion'

const TEXTO_ESTADO: Record<EstadoTarea, string> = {
  PENDIENTE: 'Pendiente', ATRASADA: 'Atrasada', HECHA: 'Realizada', A_DEMANDA: 'Cuando corresponda',
}

/**
 * App del supervisor: tareas del día (pauta, etapa 3). Solo muestra lo que el administrador publicó.
 * RF_02 CA4 (HR-03): el avance es de la faena elegida; con varias faenas se elige arriba.
 */
export function Tareas() {
  const api = useApi()
  const usuario = useUsuario()
  const [params, setParams] = useSearchParams()
  const cargar = useCallback(
    () => Promise.all([api.listarFormatos(), api.listarRegistros(usuario), api.listarServicios(usuario)]),
    [api, usuario],
  )
  const { datos, error, cargando } = useCarga(cargar)
  if (cargando) return <p className="cargando">Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [formatos, registros, servicios] = datos!
  const faenas = faenasParaRegistrar(servicios, usuario.empresa_id)
  if (faenas.length === 0 && usuario.rol === 'SUPERVISOR') {
    return (
      <section>
        <h1>Hola, {usuario.nombre.split(' ')[0]}</h1>
        <p className="aviso aviso-error" role="alert">No tienes faenas asignadas. Pide al administrador o al prevencionista que te asigne una.</p>
      </section>
    )
  }
  const servicio = faenas.find((s) => s.id === Number(params.get('faena'))) ?? faenas[0]
  // El prevencionista ve los formatos de Prevención; el supervisor, todos los publicados.
  const visibles = usuario.rol === 'PREVENCIONISTA' ? formatos.filter((f) => f.departamento === 'PRP') : formatos
  const deLaFaena = servicio ? registros.filter((r) => r.servicio_id === servicio.id) : registros
  const tareas = tareasDelDia(visibles, deLaFaena, usuario.id)
  // RF_08 CA5 (HR-14): un AST NO APTO de hoy en esta faena detiene la tarea (lo calcula el servidor).
  const detenida = (formatoId: number) => astNoAptoHoy(deLaFaena, formatoId)
  const avance = avanceDiario(tareas)
  const fecha = new Date().toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <section>
      <div className="hoy">
        <div>
          <span className="eyebrow">Tareas del día · {fecha}</span>
          <h1>Hola, {usuario.nombre.split(' ')[0]}</h1>
          {servicio && faenas.length === 1 && <p className="sub-claro">{servicio.nombre} · Mandante {servicio.mandante}</p>}
        </div>
        <div className="anillo" style={{ '--p': avance } as CSSProperties} aria-label={`Avance diario ${avance} por ciento`}>
          <span>{avance}%</span>
          <small>formatos diarios</small>
        </div>
      </div>

      {faenas.length > 1 && servicio && (
        <div className="filtros">
          <select value={servicio.id} onChange={(e) => setParams({ faena: e.target.value }, { replace: true })} aria-label="Faena">
            {faenas.map((s) => <option key={s.id} value={s.id}>{s.nombre} · Mandante {s.mandante}</option>)}
          </select>
        </div>
      )}

      <ul className="tareas">
        {tareas.map((t, i) => (
          <li key={t.formato.id} className={`tarea tarea-${t.estado.toLowerCase()}`} style={{ '--i': i } as CSSProperties}>
            <Link to={servicio ? `/tareas/${t.formato.id}?faena=${servicio.id}` : `/tareas/${t.formato.id}`}>
              <span className="tarea-codigo">{t.formato.codigo}</span>
              <strong>{t.formato.nombre}</strong>
              <small>
                {NOMBRE_DEPTO[t.formato.departamento]} · {NOMBRE_FRECUENCIA[t.formato.frecuencia]}
                {t.formato.hora_limite && ` · antes de las ${t.formato.hora_limite}`}
                {t.registrosHoy > 1 && ` · ${t.registrosHoy} registros hoy`}
              </small>
              <span className={`estado-tarea et-${t.estado.toLowerCase()}`}>{TEXTO_ESTADO[t.estado]}</span>
              {evaluaAptitud(t.formato.versiones.at(-1)?.campos ?? []) && detenida(t.formato.id) && (
                <p className="resultado resultado-no_apto">AST NO APTO: tarea detenida</p>
              )}
            </Link>
          </li>
        ))}
      </ul>
      {tareas.length === 0 && <p>No hay formatos publicados para tu servicio.</p>}
    </section>
  )
}
