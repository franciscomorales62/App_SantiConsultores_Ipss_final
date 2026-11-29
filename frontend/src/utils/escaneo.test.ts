import { aplicarFiltro, dimensiones, girar } from './escaneo'

describe('escáner de documentos', () => {
  it('gira en pasos de 90° en ambos sentidos', () => {
    expect(girar(0)).toBe(90)
    expect(girar(270)).toBe(0)
    expect(girar(0, -1)).toBe(270)
  })

  it('reduce al lado máximo y cruza las medidas al girar 90°', () => {
    expect(dimensiones(4000, 3000, 0)).toMatchObject({ ancho: 1600, alto: 1200 })
    expect(dimensiones(4000, 3000, 90)).toMatchObject({ ancho: 1200, alto: 1600 })
    expect(dimensiones(800, 600, 180)).toMatchObject({ escala: 1, ancho: 800, alto: 600 })
  })

  it('el filtro "documento" deja el papel blanco y el texto negro', () => {
    // 10 píxeles de papel gris claro (200) y 10 de tinta gris oscuro (70)
    const px = new Uint8ClampedArray(20 * 4)
    for (let i = 0; i < 20; i++) px.set(i < 10 ? [200, 200, 200, 255] : [70, 70, 70, 255], i * 4)
    aplicarFiltro(px, 'DOCUMENTO')
    expect(px[0]).toBe(255)
    expect(px[10 * 4]).toBe(0)
    expect(px[3]).toBe(255) // la transparencia no se toca
  })

  it('grises conserva la luminosidad y original no cambia nada', () => {
    const rojo = new Uint8ClampedArray([255, 0, 0, 255])
    expect([...aplicarFiltro(rojo.slice(), 'ORIGINAL')]).toEqual([255, 0, 0, 255])
    expect([...aplicarFiltro(rojo.slice(), 'GRISES')].slice(0, 3)).toEqual([76, 76, 76])
  })

  it('una imagen de un solo tono no rompe el filtro', () => {
    const plano = new Uint8ClampedArray([128, 128, 128, 255, 128, 128, 128, 255])
    expect(() => aplicarFiltro(plano, 'DOCUMENTO')).not.toThrow()
  })
})
