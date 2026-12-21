import { useCallback, useState, type FormEvent, type ReactNode } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { useCarga } from '../hooks/useCarga'
import type { Empresa, EmpresaInput, GrupoCumplimiento, Semaforo } from '../types'
import { validarFormularioEmpresa } from '../utils/empresa'

/** Campo con etiqueta y mensaje de error asociado por aria-describedby. */
function Campo({ id, etiqueta, error, children }: { id: string; etiqueta: string; error?: string; children: ReactNode }) {
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      {children}
      {error && <span id={`${id}-error`} className="error">{error}</span>}
    </div>
  )
}

const VACIA: EmpresaInput = { nombre: '', rut: '', correo: '', telefono: '', activo: true }

function FormEmpresa({ inicial, onGuardar, onCancelar }: {
  inicial: EmpresaInput
  onGuardar(d: EmpresaInput): Promise<void>
  onCancelar(): void
}) {
  const [datos, setDatos] = useState(inicial)
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [errorApi, setErrorApi] = useState<string | null>(null)
  const set = (campo: keyof EmpresaInput, valor: string | boolean) => setDatos({ ...datos, [campo]: valor })

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const v = validarFormularioEmpresa(datos)
    setErrores(v)
    if (Object.keys(v).length) return
    try {
      await onGuardar(datos)
    } catch (err) {
      setErrorApi((err as Error).message)
    }
  }

  return (
    <form className="tarjeta formulario" onSubmit={enviar} noValidate aria-label="Formulario de empresa">
      <Campo id="emp-nombre" etiqueta="Nombre o razón social" error={errores.nombre}>
        <input id="emp-nombre" value={datos.nombre} onChange={(e) => set('nombre', e.target.value)} aria-invalid={!!errores.nombre} aria-describedby="emp-nombre-error" />
      </Campo>
      <Campo id="emp-rut" etiqueta="RUT" error={errores.rut}>
        <input id="emp-rut" value={datos.rut} placeholder="76.543.210-3" onChange={(e) => set('rut', e.target.value)} aria-invalid={!!errores.rut} aria-describedby="emp-rut-error" />
      </Campo>
      <Campo id="emp-correo" etiqueta="Correo" error={errores.correo}>
        <input id="emp-correo" type="email" value={datos.correo} onChange={(e) => set('correo', e.target.value)} aria-invalid={!!errores.correo} aria-describedby="emp-correo-error" />
      </Campo>
      <Campo id="emp-telefono" etiqueta="Teléfono">
        <input id="emp-telefono" value={datos.telefono} onChange={(e) => set('telefono', e.target.value)} />
      </Campo>
      <label className="check">
        <input type="checkbox" checked={datos.activo} onChange={(e) => set('activo', e.target.checked)} /> Activa
      </label>
      {errorApi && <p className="error" role="alert">{errorApi}</p>}
      <div className="acciones">
        <button className="btn" type="submit">Guardar</button>
        <button className="btn btn-sec" type="button" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}

const CLASE_SEMAFORO: Record<Semaforo, string> = { VERDE: 'badge-vigente', AMARILLO: 'badge-por_vencer', ROJO: 'badge-vencido' }

/** RF_03 CA3 (HR-23): porcentaje que calcula el servidor; sin requisitos no hay porcentaje. */
function CeldaCumplimiento({ g }: { g: GrupoCumplimiento | undefined }) {
  if (!g) return <td>—</td>
  if (g.porcentaje === null || !g.semaforo) return <td><span className="badge badge-faltante">Sin requisitos</span></td>
  return <td><span className={`badge ${CLASE_SEMAFORO[g.semaforo]}`}>{g.porcentaje}%</span></td>
}

/** RF_03 (registro de empresas) y RF_04 (vista maestra del administrador). */
export function Empresas() {
  const api = useApi()
  const usuario = useUsuario()
  // Si el cumplimiento no se puede calcular, la lista de empresas se muestra igual.
  const cargar = useCallback(
    () => Promise.all([api.listarEmpresas(usuario), api.obtenerCumplimiento('empresa').catch(() => null)]),
    [api, usuario],
  )
  const { datos: cargados, error, cargando, recargar } = useCarga(cargar)
  const [datos, cumplimiento] = cargados ?? [null, null]
  const grupoDe = (id: number) => cumplimiento?.grupos.find((g) => g.empresa_id === id)
  const [editando, setEditando] = useState<Empresa | 'nueva' | null>(null)
  const [filtro, setFiltro] = useState('')

  async function guardar(d: EmpresaInput) {
    if (editando === 'nueva') await api.crearEmpresa(d)
    else if (editando) await api.actualizarEmpresa(editando.id, d)
    setEditando(null)
    recargar()
  }

  const lista = (datos ?? []).filter((e) =>
    `${e.nombre} ${e.rut}`.toLowerCase().includes(filtro.toLowerCase()),
  )

  return (
    <section>
      <div className="cabecera">
        <h1>Empresas clientes</h1>
        {!editando && <button className="btn" onClick={() => setEditando('nueva')}>Nueva empresa</button>}
      </div>

      {editando && (
        <FormEmpresa
          inicial={editando === 'nueva' ? VACIA : editando}
          onGuardar={guardar}
          onCancelar={() => setEditando(null)}
        />
      )}

      <input className="buscador" placeholder="Buscar por nombre o RUT" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Buscar empresa" />

      {cargando && <p>Cargando…</p>}
      {error && <p className="error">{error}</p>}
      {datos && (
        <div className="tabla-scroll">
          <table>
            <thead><tr><th>Nombre</th><th>RUT</th><th>Correo</th><th>Teléfono</th><th>Estado</th><th>Cumplimiento</th><th /></tr></thead>
            <tbody>
              {lista.map((e) => (
                <tr key={e.id}>
                  <td>{e.nombre}</td>
                  <td>{e.rut}</td>
                  <td>{e.correo}</td>
                  <td>{e.telefono}</td>
                  <td><span className={`badge ${e.activo ? 'badge-vigente' : 'badge-faltante'}`}>{e.activo ? 'Activa' : 'Inactiva'}</span></td>
                  <CeldaCumplimiento g={grupoDe(e.id)} />
                  <td><button className="btn btn-sec btn-chico" onClick={() => setEditando(e)}>Editar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
