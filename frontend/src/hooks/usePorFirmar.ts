import { useCallback, useEffect, useState } from 'react'
import { useApi } from '../api/ApiContext'

/** Evento que avisa al menú que la bandeja cambió (se firmó o se rechazó un documento). */
export const EVENTO_POR_FIRMAR = 'santiapp:por-firmar'

/** HR-18: cuántos documentos me toca firmar (contador del menú). Se pide en cada cambio de pantalla y de bandeja. */
export function usePorFirmar(pathname: string) {
  const api = useApi()
  const [cantidad, setCantidad] = useState(0)
  const recargar = useCallback(() => {
    // Un fallo al pedir la bandeja no debe romper el menú.
    api.porFirmar().then((l) => setCantidad(l.length)).catch(() => undefined)
  }, [api])
  useEffect(recargar, [recargar, pathname])
  useEffect(() => {
    window.addEventListener(EVENTO_POR_FIRMAR, recargar)
    return () => window.removeEventListener(EVENTO_POR_FIRMAR, recargar)
  }, [recargar])
  return cantidad
}
