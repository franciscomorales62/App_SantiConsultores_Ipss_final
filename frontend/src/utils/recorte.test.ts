import {
  aplicarHomografia, areaCuadrilatero, detectarHoja, enderezar, homografia, luminancia, tamanoEnderezado, umbralOtsu,
  type Punto,
} from './recorte'

/** Foto sintética: fondo oscuro (40) y una hoja clara (230) con las esquinas dadas (en píxeles). */
function foto(ancho: number, alto: number, hoja: Punto[]) {
  const lum = new Uint8Array(ancho * alto).fill(40)
  const dentro = (x: number, y: number) => {
    // punto dentro de un cuadrilátero convexo (mismo signo en los 4 lados)
    let signo = 0
    for (let i = 0; i < 4; i++) {
      const a = hoja[i]
      const b = hoja[(i + 1) % 4]
      const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)
      if (c !== 0) {
        if (signo && Math.sign(c) !== signo) return false
        signo = Math.sign(c)
      }
    }
    return true
  }
  for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) if (dentro(x + 0.5, y + 0.5)) lum[y * ancho + x] = 230
  return lum
}

const cerca = (a: Punto, b: Punto, tol: number) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol

describe('utils/recorte · recorte automático de la hoja', () => {
  it('el umbral de Otsu separa el papel del fondo', () => {
    const t = umbralOtsu([...Array(50).fill(40), ...Array(50).fill(230)])
    expect(t).toBeGreaterThanOrEqual(40)
    expect(t).toBeLessThan(230)
  })

  it('detecta las 4 esquinas de una hoja derecha', () => {
    const q = detectarHoja(foto(200, 160, [{ x: 40, y: 30 }, { x: 160, y: 30 }, { x: 160, y: 130 }, { x: 40, y: 130 }]), 200, 160)!
    expect(q).not.toBeNull()
    const esperado = [{ x: 0.2, y: 0.19 }, { x: 0.8, y: 0.19 }, { x: 0.8, y: 0.81 }, { x: 0.2, y: 0.81 }]
    q.forEach((p, i) => expect(cerca(p, esperado[i], 0.02)).toBe(true))
  })

  it('detecta una hoja fotografiada en diagonal (inclinada y en perspectiva)', () => {
    const hoja = [{ x: 60, y: 20 }, { x: 180, y: 50 }, { x: 150, y: 150 }, { x: 30, y: 120 }]
    const q = detectarHoja(foto(200, 170, hoja), 200, 170)!
    q.forEach((p, i) => expect(cerca({ x: p.x * 200, y: p.y * 170 }, hoja[i], 3)).toBe(true))
  })

  it('no recorta si no hay hoja clara o si la hoja ya llena la foto', () => {
    expect(detectarHoja(new Uint8Array(100 * 100).fill(120), 100, 100)).toBeNull()
    expect(detectarHoja(foto(100, 100, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]), 100, 100)).toBeNull()
    expect(detectarHoja(foto(100, 100, [{ x: 45, y: 45 }, { x: 55, y: 45 }, { x: 55, y: 55 }, { x: 45, y: 55 }]), 100, 100)).toBeNull()
    expect(detectarHoja([1, 2, 3], 3, 1)).toBeNull()
  })

  it('la homografía lleva cada esquina a su destino', () => {
    const de = [{ x: 10, y: 20 }, { x: 90, y: 5 }, { x: 100, y: 80 }, { x: 0, y: 70 }]
    const a = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 70 }, { x: 0, y: 70 }]
    const h = homografia(de, a)
    de.forEach((p, i) => expect(cerca(aplicarHomografia(h, p), a[i], 1e-6)).toBe(true))
    expect(() => homografia([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }], a)).toThrow('cuadrilátero')
  })

  it('endereza la hoja: el resultado queda completamente blanco (sin fondo)', () => {
    const ancho = 200, alto = 170
    const hoja = [{ x: 60, y: 20 }, { x: 180, y: 50 }, { x: 150, y: 150 }, { x: 30, y: 120 }]
    const lum = foto(ancho, alto, hoja)
    const rgba = new Uint8ClampedArray(ancho * alto * 4)
    lum.forEach((v, i) => { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v; rgba[i * 4 + 3] = 255 })
    const q = detectarHoja(lum, ancho, alto)!.map((p) => ({ x: p.x * ancho, y: p.y * alto }))
    const t = tamanoEnderezado(q)
    expect(t.ancho).toBeGreaterThan(110)
    const salida = enderezar({ data: rgba, width: ancho, height: alto }, q, t.ancho, t.alto)
    expect(salida.length).toBe(t.ancho * t.alto * 4)
    const blancos = luminancia(salida).filter((v) => v > 200).length
    expect(blancos / (t.ancho * t.alto)).toBeGreaterThan(0.97)
  })

  it('área de un cuadrilátero', () => {
    expect(areaCuadrilatero([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }])).toBe(1)
  })
})
