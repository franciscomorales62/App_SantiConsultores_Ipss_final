import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CLAVE_DEMO, RUT_EMPRESA_DEMO } from '../api/mock/data'

/** Inicia sesión desde el formulario: correo, RUT de la empresa (si la cuenta es de un cliente) y contraseña. */
export async function ingresar(correo: string, clave = CLAVE_DEMO, rutEmpresa = RUT_EMPRESA_DEMO[correo]) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Correo'), correo)
  if (rutEmpresa) await user.type(screen.getByLabelText('RUT empresa'), rutEmpresa)
  await user.type(screen.getByLabelText('Contraseña'), clave)
  await user.click(screen.getByRole('button', { name: 'Ingresar' }))
  return user
}
