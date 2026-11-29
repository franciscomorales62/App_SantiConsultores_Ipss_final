import { useCallback, useEffect, useState } from 'react'

/**
 * Carga datos asíncronos y expone estado de carga, error y recarga.
 * Solo se informa "cargando" en la primera carga: al recargar se siguen mostrando los datos.
 * Si cambia `clave` (por ejemplo, el id de la URL), se descartan los datos anteriores.
 */
export function useCarga<T>(cargar: () => Promise<T>, clave?: unknown) {
  const [estado, setEstado] = useState<{ clave: unknown; datos: T | null }>({ clave, datos: null })
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)

  const recargar = useCallback(() => {
    setCargando(true)
    setError(null)
    cargar()
      .then((datos) => setEstado({ clave, datos }))
      .catch((e: Error) => setError(e.message))
      .finally(() => setCargando(false))
  }, [cargar, clave])

  useEffect(recargar, [recargar])
  const datos = estado.clave === clave ? estado.datos : null
  return { datos, error, cargando: cargando && datos === null, recargar }
}
