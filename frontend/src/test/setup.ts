import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
  sessionStorage.clear()
})

// jsdom no implementa canvas: se simula lo mínimo para la firma en pantalla.
HTMLCanvasElement.prototype.getContext = (() => ({
  beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}, clearRect() {},
  lineWidth: 1, lineCap: 'round', lineJoin: 'round', strokeStyle: '#000', fillStyle: '#000',
})) as unknown as HTMLCanvasElement['getContext']
HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,FIRMA'
