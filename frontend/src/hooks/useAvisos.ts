import { useCallback, useEffect, useState } from 'react'
import { useApi } from '../api/ApiContext'
import type { Notificacion } from '../types'

/** HR-14: avisos de la cuenta. Se vuelven a pedir en cada cambio de pantalla. */
export function useAvisos(pathname: string) {
  const api = useApi()
  const [avisos, setAvisos] = useState<Notificacion[]>([])
  const [abierto, setAbierto] = useState(false)
  const recargar = useCallback(() => {
    // Un fallo al pedir los avisos no debe romper la pantalla.
    api.listarNotificaciones().then(setAvisos).catch(() => undefined)
  }, [api])
  useEffect(recargar, [recargar, pathname])
  async function marcarLeido(id: number) {
    const n = await api.marcarNotificacionLeida(id)
    setAvisos((lista) => lista.map((x) => (x.id === id ? n : x)))
  }
  return { avisos, sinLeer: avisos.filter((a) => !a.leida).length, abierto, setAbierto, marcarLeido }
}
