import { fireEvent, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

/** Abre el área de firma dentro de `contenedor`, dibuja un trazo y lo acepta (simula el dedo sobre el canvas). */
export async function firmar(user: UserEvent, contenedor: HTMLElement) {
  await user.click(within(contenedor).getByRole('button', { name: /Firmar/ }))
  dibujar(within(contenedor).getByLabelText(/Área de firma/))
  await user.click(within(contenedor).getByRole('button', { name: 'Aceptar firma' }))
}

export function dibujar(canvas: HTMLElement) {
  fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 1 })
  fireEvent.pointerMove(canvas, { clientX: 60, clientY: 40, pointerId: 1 })
  fireEvent.pointerMove(canvas, { clientX: 120, clientY: 20, pointerId: 1 })
  fireEvent.pointerUp(canvas, { clientX: 120, clientY: 20, pointerId: 1 })
}
