import { HashRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { ApiProvider } from './api/ApiContext'
import type { ApiService } from './api/types'
import { AuthProvider } from './auth/AuthContext'
import { Layout } from './components/Layout'
import { RutaProtegida } from './components/RutaProtegida'
import { ConstructorFormato } from './pages/ConstructorFormato'
import { Dashboard } from './pages/Dashboard'
import { Documentos } from './pages/Documentos'
import { Empresas } from './pages/Empresas'
import { Formatos } from './pages/Formatos'
import { LlenarFormato } from './pages/LlenarFormato'
import { Login } from './pages/Login'
import { RecuperarClave } from './pages/RecuperarClave'
import { RestablecerClave } from './pages/RestablecerClave'
import { CambiarClave } from './pages/CambiarClave'
import { ElegirEmpresa } from './pages/ElegirEmpresa'
import { Registros } from './pages/Registros'
import { RegistroDetalle } from './pages/RegistroDetalle'
import { Tareas } from './pages/Tareas'
import { Usuarios } from './pages/Usuarios'

import { Requisitos } from './pages/Requisitos'
import { Calendario } from './pages/Calendario'
import { Bitacora } from './pages/Bitacora'
import { PorFirmar } from './pages/PorFirmar'
import { Faenas } from './pages/Faenas'
import { Negativas } from './pages/Negativas'
import { SeccionCapacitaciones } from './pages/Capacitaciones'

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/recuperar" element={<RecuperarClave />} />
      <Route path="/restablecer" element={<RestablecerClave />} />
      <Route path="/cambiar-clave" element={<CambiarClave />} />
      <Route path="/elegir-empresa" element={<ElegirEmpresa />} />
      <Route element={<RutaProtegida><Layout /></RutaProtegida>}>
        <Route path="/tareas" element={<RutaProtegida seccion="tareas"><Tareas /></RutaProtegida>} />
        <Route path="/tareas/:id" element={<RutaProtegida seccion="tareas"><LlenarFormato /></RutaProtegida>} />
        <Route path="/formatos" element={<RutaProtegida seccion="formatos"><Formatos /></RutaProtegida>} />
        <Route path="/formatos/:id" element={<RutaProtegida seccion="formatos"><ConstructorFormato /></RutaProtegida>} />
        <Route path="/registros" element={<RutaProtegida seccion="registros"><Registros /></RutaProtegida>} />
        <Route path="/registros/:id" element={<RutaProtegida seccion="registros"><RegistroDetalle /></RutaProtegida>} />
        <Route path="/dashboard" element={<RutaProtegida seccion="dashboard"><Dashboard /></RutaProtegida>} />
        <Route path="/empresas" element={<RutaProtegida seccion="empresas"><Empresas /></RutaProtegida>} />
        <Route path="/usuarios" element={<RutaProtegida seccion="usuarios"><Usuarios /></RutaProtegida>} />
        <Route path="/documentos" element={<RutaProtegida seccion="documentos"><Documentos /></RutaProtegida>} />
        <Route path="/requisitos" element={<RutaProtegida seccion="requisitos"><Requisitos /></RutaProtegida>} />
        <Route path="/calendario" element={<RutaProtegida seccion="calendario"><Calendario /></RutaProtegida>} />
        <Route path="/faenas" element={<RutaProtegida seccion="faenas"><Faenas /></RutaProtegida>} />
        <Route path="/capacitaciones" element={<RutaProtegida seccion="capacitaciones"><SeccionCapacitaciones /></RutaProtegida>} />
        <Route path="/negativas" element={<RutaProtegida seccion="negativas"><Negativas /></RutaProtegida>} />
        <Route path="/bitacora" element={<RutaProtegida seccion="bitacora"><Bitacora /></RutaProtegida>} />
        <Route path="/por-firmar" element={<RutaProtegida seccion="por-firmar"><PorFirmar /></RutaProtegida>} />
        <Route path="/sin-permiso" element={<section><h1>Sin permiso</h1><p>Tu rol no tiene acceso a esta sección.</p><Link to="/login">Volver</Link></section>} />
      </Route>
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}

// HashRouter: funciona en cualquier hosting estático sin configurar el servidor.
export default function App({ api }: { api: ApiService }) {
  return (
    <ApiProvider api={api}>
      <AuthProvider api={api}>
        <HashRouter>
          <AppRoutes />
        </HashRouter>
      </AuthProvider>
    </ApiProvider>
  )
}
