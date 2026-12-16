import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { FirmaPad } from './FirmaPad'

describe('FirmaPad · firma dibujada en canvas (RF_10)', () => {
  it('no guarda una firma si no hubo trazo', async () => {
    const onCambio = vi.fn()
    const user = userEvent.setup()
    render(<FirmaPad valor={null} onCambio={onCambio} etiqueta="Supervisor" />)
    await user.click(screen.getByRole('button', { name: /Firmar/ }))
    await user.click(screen.getByRole('button', { name: 'Aceptar firma' }))
    expect(onCambio).not.toHaveBeenCalled()
  })

  it('cada eje usa su propia escala: el trazo cae bajo el dedo aunque el canvas se vea angosto', async () => {
    const user = userEvent.setup()
    const lineTo = vi.fn()
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = (() => ({
      beginPath() {}, moveTo() {}, lineTo, stroke() {}, arc() {}, fill() {}, clearRect() {},
    })) as unknown as HTMLCanvasElement['getContext']
    try {
      render(<FirmaPad valor={null} onCambio={() => {}} etiqueta="Supervisor" />)
      await user.click(screen.getByRole('button', { name: /Firmar/ }))
      const canvas = screen.getByLabelText(/Área de firma/)
      // Ancho reducido a la mitad y alto intacto (lo que ocurría en celulares con el CSS anterior).
      canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 260, height: 160, right: 260, bottom: 160, x: 0, y: 0, toJSON() {} })
      fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, pointerId: 1 })
      fireEvent.pointerMove(canvas, { clientX: 130, clientY: 40, pointerId: 1 })
      expect(lineTo).toHaveBeenCalledWith(260, 40)
    } finally {
      HTMLCanvasElement.prototype.getContext = original
    }
  })
})
