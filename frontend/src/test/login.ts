import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CLAVE_DEMO } from '../api/mock/data'

/** Cuentas de la demo que existen en más de una empresa: al ingresar se elige esta. */
const EMPRESA_POR_DEFECTO: Record<string, string> = { 'prevencion@andinos.cl': 'Montajes Andinos SpA' }

/** Inicia sesión desde el formulario con correo y contraseña; si hay que elegir empresa, elige `empresa`. */
export async function ingresar(correo: string, clave = CLAVE_DEMO, empresa = EMPRESA_POR_DEFECTO[correo]) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Correo'), correo)
  await user.type(screen.getByLabelText('Contraseña'), clave)
  await user.click(screen.getByRole('button', { name: 'Ingresar' }))
  if (empresa) await user.click(await screen.findByRole('button', { name: new RegExp(empresa) }))
  return user
}
