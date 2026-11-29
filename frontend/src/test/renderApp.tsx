import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApiProvider } from '../api/ApiContext'
import { crearMockApi } from '../api/mock/mockApi'
import type { ApiService } from '../api/types'
import { AppRoutes } from '../App'
import { AuthProvider } from '../auth/AuthContext'

/** Monta la app completa en una ruta, con la API en memoria y sin retardo. */
export function renderApp(ruta = '/login', api: ApiService = crearMockApi(0)) {
  return {
    api,
    ...render(
      <ApiProvider api={api}>
        <AuthProvider api={api}>
          <MemoryRouter initialEntries={[ruta]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ApiProvider>,
    ),
  }
}
