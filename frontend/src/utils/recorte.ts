// Recorte automático de la hoja en una foto (escáner de documentos, reunión 23-11-2026).
// 1) Se busca la región clara más grande (el papel) sobre el fondo más oscuro.
// 2) Se toman sus 4 esquinas.
// 3) Se endereza con una transformación de perspectiva (homografía), como un escáner de celular.
// Todo es cálculo puro sobre arreglos de píxeles, sin librerías externas, y se prueba sin navegador.

export interface Punto {
  x: number
  y: number
}

/** Lado mayor de la imagen reducida que se analiza: rápido incluso en celulares modestos. */
export const LADO_ANALISIS = 256

/** Umbral de Otsu: separa automáticamente lo claro (papel) de lo oscuro (fondo). */
export function umbralOtsu(lum: ArrayLike<number>): number {
  const hist = new Array<number>(256).fill(0)
  for (let i = 0; i < lum.length; i++) hist[lum[i]]++
  const total = lum.length
  let suma = 0
  for (let i = 0; i < 256; i++) suma += i * hist[i]
  let sumaFondo = 0
  let pesoFondo = 0
  let mejor = 0
  let umbral = 127
  for (let t = 0; t < 256; t++) {
    pesoFondo += hist[t]
    if (!pesoFondo) continue
    const pesoFrente = total - pesoFondo
    if (!pesoFrente) break
    sumaFondo += t * hist[t]
    const mF = sumaFondo / pesoFondo
    const mP = (suma - sumaFondo) / pesoFrente
    const varianza = pesoFondo * pesoFrente * (mF - mP) ** 2
    if (varianza > mejor) {
      mejor = varianza
      umbral = t
    }
  }
  return umbral
}

/**
 * Busca la hoja en una imagen en grises (un valor 0-255 por píxel) y devuelve sus esquinas
 * en orden: superior izquierda, superior derecha, inferior derecha, inferior izquierda,
 * en coordenadas relativas (0 a 1). Devuelve null si no hay una hoja clara: muy pequeña,
 * o que ya llena toda la foto (no hay nada que recortar).
 */
export function detectarHoja(lum: ArrayLike<number>, ancho: number, alto: number): Punto[] | null {
  const n = ancho * alto
  if (n < 100) return null
  const t = umbralOtsu(lum)
  const claro = new Uint8Array(n)
  for (let i = 0; i < n; i++) claro[i] = lum[i] > t ? 1 : 0

  // Región clara conectada más grande (el papel), recorrida sin recursión.
  const etiqueta = new Int32Array(n)
  const pila = new Int32Array(n)
  let mejorEtiqueta = 0
  let mejorArea = 0
  let actual = 0
  for (let inicio = 0; inicio < n; inicio++) {
    if (!claro[inicio] || etiqueta[inicio]) continue
    actual++
    let tope = 0
    let area = 0
    pila[tope++] = inicio
    etiqueta[inicio] = actual
    while (tope) {
      const p = pila[--tope]
      area++
      const x = p % ancho
      const vecinos = [x > 0 ? p - 1 : -1, x < ancho - 1 ? p + 1 : -1, p - ancho, p + ancho]
      for (const v of vecinos) {
        if (v >= 0 && v < n && claro[v] && !etiqueta[v]) {
          etiqueta[v] = actual
          pila[tope++] = v
        }
      }
    }
    if (area > mejorArea) {
      mejorArea = area
      mejorEtiqueta = actual
    }
  }
  const fraccion = mejorArea / n
  if (fraccion < 0.15 || fraccion > 0.97) return null

  // Esquinas: extremos de x+y y de x−y dentro de la región.
  let tl = Infinity, br = -Infinity, tr = -Infinity, bl = Infinity
  let pTl = 0, pBr = 0, pTr = 0, pBl = 0
  for (let p = 0; p < n; p++) {
    if (etiqueta[p] !== mejorEtiqueta) continue
    const x = p % ancho
    const y = (p - x) / ancho
    if (x + y < tl) { tl = x + y; pTl = p }
    if (x + y > br) { br = x + y; pBr = p }
    if (x - y > tr) { tr = x - y; pTr = p }
    if (x - y < bl) { bl = x - y; pBl = p }
  }
  const punto = (p: number): Punto => ({ x: ((p % ancho) + 0.5) / ancho, y: (Math.floor(p / ancho) + 0.5) / alto })
  // Se encoge un poco hacia el centro para no arrastrar el borde de la mesa.
  const bruto = [punto(pTl), punto(pTr), punto(pBr), punto(pBl)]
  const cx = bruto.reduce((s, p) => s + p.x, 0) / 4
  const cy = bruto.reduce((s, p) => s + p.y, 0) / 4
  const esquinas = bruto.map((p) => ({ x: cx + (p.x - cx) * 0.985, y: cy + (p.y - cy) * 0.985 }))
  // Si el cuadrilátero cubre mucho menos que la región, la forma no es una hoja: no se recorta.
  if (areaCuadrilatero(esquinas) < fraccion * 0.7) return null
  return esquinas
}

/** Área de un cuadrilátero (fórmula del zapato). */
export function areaCuadrilatero(q: Punto[]): number {
  let s = 0
  for (let i = 0; i < q.length; i++) {
    const a = q[i]
    const b = q[(i + 1) % q.length]
    s += a.x * b.y - b.x * a.y
  }
  return Math.abs(s) / 2
}

const distancia = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y)

/** Tamaño de la hoja enderezada (en píxeles), a partir de sus esquinas en píxeles. */
export function tamanoEnderezado(q: Punto[]): { ancho: number; alto: number } {
  return {
    ancho: Math.max(1, Math.round(Math.max(distancia(q[0], q[1]), distancia(q[3], q[2])))),
    alto: Math.max(1, Math.round(Math.max(distancia(q[0], q[3]), distancia(q[1], q[2])))),
  }
}

/**
 * Homografía que lleva los 4 puntos `de` a los 4 puntos `a` (matriz 3×3 en un arreglo de 9,
 * con h[8] = 1). Se resuelve el sistema lineal de 8 ecuaciones por eliminación de Gauss.
 */
export function homografia(de: Punto[], a: Punto[]): number[] {
  const A: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = de[i]
    const { x: u, y: v } = a[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v)
  }
  for (let c = 0; c < 8; c++) {
    let piv = c
    for (let f = c + 1; f < 8; f++) if (Math.abs(A[f][c]) > Math.abs(A[piv][c])) piv = f
    ;[A[c], A[piv]] = [A[piv], A[c]]
    ;[b[c], b[piv]] = [b[piv], b[c]]
    if (Math.abs(A[c][c]) < 1e-12) throw new Error('Las esquinas no forman un cuadrilátero válido')
    for (let f = 0; f < 8; f++) {
      if (f === c) continue
      const k = A[f][c] / A[c][c]
      for (let j = c; j < 8; j++) A[f][j] -= k * A[c][j]
      b[f] -= k * b[c]
    }
  }
  return [...b.map((v, i) => v / A[i][i]), 1]
}

export function aplicarHomografia(h: number[], p: Punto): Punto {
  const w = h[6] * p.x + h[7] * p.y + h[8]
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w }
}

/**
 * Endereza la hoja: genera una imagen RGBA de `ancho`×`alto` tomando, para cada píxel de destino,
 * el píxel correspondiente dentro del cuadrilátero `q` (esquinas en píxeles de la imagen de origen).
 */
export function enderezar(
  origen: { data: ArrayLike<number>; width: number; height: number },
  q: Punto[], ancho: number, alto: number,
): Uint8ClampedArray<ArrayBuffer> {
  const destinoAOrigen = homografia(
    [{ x: 0, y: 0 }, { x: ancho - 1, y: 0 }, { x: ancho - 1, y: alto - 1 }, { x: 0, y: alto - 1 }], q,
  )
  const salida = new Uint8ClampedArray(new ArrayBuffer(ancho * alto * 4))
  const { data, width, height } = origen
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const p = aplicarHomografia(destinoAOrigen, { x, y })
      const sx = Math.min(width - 1, Math.max(0, Math.round(p.x)))
      const sy = Math.min(height - 1, Math.max(0, Math.round(p.y)))
      const o = (sy * width + sx) * 4
      const d = (y * ancho + x) * 4
      salida[d] = data[o]
      salida[d + 1] = data[o + 1]
      salida[d + 2] = data[o + 2]
      salida[d + 3] = 255
    }
  }
  return salida
}

/** Luminancia (grises) de píxeles RGBA. */
export function luminancia(rgba: ArrayLike<number>): Uint8ClampedArray {
  const n = rgba.length / 4
  const lum = new Uint8ClampedArray(n)
  for (let i = 0; i < n; i++) lum[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  return lum
}
