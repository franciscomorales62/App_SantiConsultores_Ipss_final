import { useCallback, useState, type FormEvent } from 'react'
import { useApi } from '../api/ApiContext'
import { useUsuario } from '../auth/AuthContext'
import { NOMBRE_ROL, rolesAsignables } from '../auth/permissions'
import { useCarga } from '../hooks/useCarga'
import type { Rol, Usuario, UsuarioInput } from '../types'
import { formatearRut, validarRut } from '../utils/rut'

type Edicion = { id: number | null; datos: UsuarioInput }

/** RF_02 y RF_04: usuarios, roles y su gestión (crear, editar, desactivar). */
export function Usuarios() {
  const api = useApi()
  const usuario = useUsuario()
  const cargar = useCallback(
    () => Promise.all([api.listarUsuarios(usuario), api.listarEmpresas(usuario)]),
    [api, usuario],
  )
  const { datos, error, cargando, recargar } = useCarga(cargar)
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  if (cargando || !datos) return <p>Cargando…</p>
  if (error) return <p className="error">{error}</p>
  const [usuarios, empresas] = datos!
  const roles = rolesAsignables(usuario.rol)
  const gestiona = roles.length > 0
  const nombreEmpresa = (id: number | null | undefined) => (id ? empresas.find((e) => e.id === id)?.nombre : 'Santi Consultores')

  function nuevo() {
    setErrorForm(null)
    setMensaje(null)
    setEdicion({ id: null, datos: { nombre: '', correo: '', rut: '', rol: roles[roles.length - 1], empresa_id: usuario.empresa_id ?? empresas[0]?.id ?? null, activo: true } })
  }

  function editar(u: Usuario) {
    setErrorForm(null)
    setMensaje(null)
    setEdicion({ id: u.id, datos: { nombre: u.nombre, correo: u.correo, rut: u.rut ?? '', rol: u.rol, empresa_id: u.empresa_id, activo: u.activo !== false } })
  }

  function cambiar<K extends keyof UsuarioInput>(k: K, v: UsuarioInput[K]) {
    setEdicion((e) => {
      if (!e) return e
      const d = { ...e.datos, [k]: v }
      // El super administrador no pertenece a una empresa; los demás roles sí.
      if (k === 'rol') d.empresa_id = v === 'SUPER_ADMIN' ? null : (d.empresa_id ?? usuario.empresa_id ?? empresas[0]?.id ?? null)
      return { ...e, datos: d }
    })
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!edicion) return
    const d = edicion.datos
    if (!d.nombre.trim() || !d.correo.trim()) return setErrorForm('Completa nombre y correo')
    if (!validarRut(d.rut)) return setErrorForm('El RUT de la persona no es válido')
    try {
      if (edicion.id === null) await api.crearUsuario(usuario, d)
      else await api.actualizarUsuario(usuario, edicion.id, d)
      setMensaje(edicion.id === null ? `Usuario ${d.nombre} creado. Clave inicial: 1234 (deberá cambiarla al ingresar)` : `Usuario ${d.nombre} actualizado`)
      setEdicion(null)
      recargar()
    } catch (err) {
      setErrorForm((err as Error).message)
    }
  }

  async function alternarActivo(u: Usuario) {
    setMensaje(null)
    try {
      const activo = u.activo === false
      await api.actualizarUsuario(usuario, u.id, { nombre: u.nombre, correo: u.correo, rut: u.rut ?? '', rol: u.rol, empresa_id: u.empresa_id, activo })
      setMensaje(`${u.nombre} ${activo ? 'reactivado' : 'desactivado'}`)
      recargar()
    } catch (err) {
      setMensaje((err as Error).message)
    }
  }

  const editable = (u: Usuario) => gestiona && roles.includes(u.rol)

  return (
    <section>
      <div className="cabecera">
        <h1>Usuarios y roles</h1>
        {gestiona && !edicion && <button className="btn" onClick={nuevo}>Nuevo usuario</button>}
      </div>
      {mensaje && <p className="aviso aviso-ok" role="status">{mensaje}</p>}

      {edicion && (
        <form className="tarjeta formulario" onSubmit={guardar} aria-label={edicion.id === null ? 'Nuevo usuario' : 'Editar usuario'} noValidate>
          <h2>{edicion.id === null ? 'Nuevo usuario' : 'Editar usuario'}</h2>
          <label>Nombre<input value={edicion.datos.nombre} onChange={(e) => cambiar('nombre', e.target.value)} /></label>
          <label>Correo del usuario<input type="email" value={edicion.datos.correo} onChange={(e) => cambiar('correo', e.target.value)} /></label>
          <label>RUT persona
            <input value={edicion.datos.rut} placeholder="12.345.678-5" onChange={(e) => cambiar('rut', e.target.value)}
              onBlur={() => edicion.datos.rut && cambiar('rut', formatearRut(edicion.datos.rut))} />
          </label>
          <label>Rol
            <select value={edicion.datos.rol} onChange={(e) => cambiar('rol', e.target.value as Rol)}>
              {roles.map((r) => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}
            </select>
          </label>
          {usuario.rol === 'SUPER_ADMIN' && edicion.datos.rol !== 'SUPER_ADMIN' && (
            <label>Empresa
              <select value={edicion.datos.empresa_id ?? ''} onChange={(e) => cambiar('empresa_id', Number(e.target.value))}>
                {empresas.map((em) => <option key={em.id} value={em.id}>{em.nombre}</option>)}
              </select>
            </label>
          )}
          {errorForm && <p className="error" role="alert">{errorForm}</p>}
          <div className="acciones">
            <button className="btn" type="submit">Guardar usuario</button>
            <button className="btn btn-sec" type="button" onClick={() => setEdicion(null)}>Cancelar</button>
          </div>
        </form>
      )}

      <div className="tabla-scroll">
        <table>
          <thead><tr><th>Nombre</th><th>RUT</th><th>Correo</th><th>Rol</th><th>Empresa</th><th>Estado</th>{gestiona && <th>Acciones</th>}</tr></thead>
          <tbody>
            {usuarios.map((u) => (
              <tr key={u.id} className={u.activo === false ? 'inactivo' : undefined}>
                <td>{u.nombre}</td>
                <td>{u.rut ?? '—'}</td>
                <td>{u.correo}</td>
                <td>{NOMBRE_ROL[u.rol]}</td>
                <td>{nombreEmpresa(u.empresa_id)}</td>
                <td>{u.activo === false ? 'Inactivo' : 'Activo'}</td>
                {gestiona && (
                  <td className="acciones-fila">
                    {editable(u) && <button className="btn btn-chico" onClick={() => editar(u)} aria-label={`Editar ${u.nombre}`}>Editar</button>}
                    {editable(u) && u.id !== usuario.id && (
                      <button className="btn btn-sec btn-chico" onClick={() => alternarActivo(u)} aria-label={`${u.activo === false ? 'Reactivar' : 'Desactivar'} ${u.nombre}`}>
                        {u.activo === false ? 'Reactivar' : 'Desactivar'}
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
