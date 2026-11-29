import { createContext, useContext, type ReactNode } from 'react'
import type { ApiService } from './types'

const ApiContext = createContext<ApiService | null>(null)

/** Inyecta la implementación de la API; en las pruebas se pasa un mock. */
export function ApiProvider({ api, children }: { api: ApiService; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>
}

export function useApi(): ApiService {
  const api = useContext(ApiContext)
  if (!api) throw new Error('useApi debe usarse dentro de ApiProvider')
  return api
}
