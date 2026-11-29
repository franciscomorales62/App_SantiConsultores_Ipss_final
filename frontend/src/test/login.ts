import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CLAVE_DEMO } from '../api/mock/data'

/** Cuentas de la demo que existen en más de una empresa: al ingresar se elige esta. */
const EMPRESA_POR_DEFECTO: Record<string, string> = { 'prevencion@andinos.cl': 'Montajes Andinos SpA' }

/**
 * Inicia sesión desde el formulario con correo y contraseña. Si aparece la pantalla
 * "¿A qué empresa quieres ingresar?", elige `empresa` (o la primera de la lista).
 */
export async function ingresar(correo: string, clave = CLAVE_DEMO, empresa = EMPRESA_POR_DEFECTO[correo]) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Correo'), correo)
  await user.type(screen.getByLabelText('Contraseña'), clave)
  await user.click(screen.getByRole('button', { name: 'Ingresar' }))
  const destino = await waitFor(() => {
    if (screen.queryByRole('heading', { name: '¿A qué empresa quieres ingresar?' })) return 'elegir'
    if (screen.queryByRole('alert') || screen.queryByRole('button', { name: 'Cerrar sesión' })
      || screen.queryByRole('form', { name: 'Cambiar contraseña' })) return 'otro'
    throw new Error('esperando el resultado del ingreso')
  })
  if (destino === 'elegir') {
    const opciones = screen.getByRole('group', { name: 'Empresas disponibles' })
    const boton = empresa
      ? await screen.findByRole('button', { name: new RegExp(empresa) })
      : opciones.querySelector('button')!
    await user.click(boton)
  }
  return user
}
