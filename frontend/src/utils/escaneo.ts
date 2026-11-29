// Procesamiento de páginas escaneadas con la cámara (captura E de la pauta).
// Las funciones de cálculo son puras y se prueban sin navegador; el dibujo usa canvas.
import { detectarHoja, enderezar, LADO_ANALISIS, luminancia, tamanoEnderezado, type Punto } from './recorte'

export type Filtro = 'ORIGINAL' | 'DOCUMENTO' | 'GRISES'
export type Rotacion = 0 | 90 | 180 | 270

export interface Pagina {
  id: string
  /** Imagen original tal como se capturó. */
  original: string
  rotacion: Rotacion
  filtro: Filtro
  /** Esquinas de la hoja detectadas en la foto (0 a 1), o null si no se encontró una hoja clara. */
  recorte?: Punto[] | null
  /** Recortar y enderezar la hoja (activo por defecto cuando se detecta). */
  recortar?: boolean
}

/** Lado mayor de la página procesada: suficiente para leer y liviano para subir. */
export const LADO_MAXIMO = 1600

export function girar(r: Rotacion, sentido: 1 | -1 = 1): Rotacion {
  return (((r + sentido * 90) % 360) + 360) % 360 as Rotacion
}

/** Tamaño final de la página: escala al lado máximo y cruza ancho y alto si se giró 90° o 270°. */
export function dimensiones(ancho: number, alto: number, rotacion: Rotacion, maximo = LADO_MAXIMO) {
  const escala = Math.min(1, maximo / Math.max(ancho, alto))
  const w = Math.round(ancho * escala)
  const h = Math.round(alto * escala)
  return { escala, w, h, ancho: rotacion % 180 === 0 ? w : h, alto: rotacion % 180 === 0 ? h : w }
}

/**
 * Filtro "documento": pasa a grises y estira el contraste para que el papel quede blanco
 * y el texto negro, aunque la foto se haya sacado con mala luz.
 * Modifica los píxeles RGBA en el mismo arreglo.
 */
export function aplicarFiltro(datos: Uint8ClampedArray, filtro: Filtro): Uint8ClampedArray {
  if (filtro === 'ORIGINAL') return datos
  const n = datos.length / 4
  const lum = new Uint8ClampedArray(n)
  const histograma = new Uint32Array(256)
  for (let i = 0; i < n; i++) {
    const l = Math.round(0.299 * datos[i * 4] + 0.587 * datos[i * 4 + 1] + 0.114 * datos[i * 4 + 2])
    lum[i] = l
    histograma[l]++
  }
  let negro = 0
  let blanco = 255
  if (filtro === 'DOCUMENTO') {
    // Recorta el 2 % más oscuro y el 10 % más claro (el papel) para estirar el contraste.
    let acumulado = 0
    while (negro < 255 && (acumulado += histograma[negro]) < n * 0.02) negro++
    acumulado = 0
    while (blanco > 0 && (acumulado += histograma[blanco]) < n * 0.1) blanco--
    if (blanco <= negro) { negro = 0; blanco = 255 }
  }
  const rango = blanco - negro || 1
  for (let i = 0; i < n; i++) {
    let v = ((lum[i] - negro) / rango) * 255
    if (filtro === 'DOCUMENTO') v = v > 200 ? 255 : v < 60 ? 0 : v
    datos[i * 4] = datos[i * 4 + 1] = datos[i * 4 + 2] = v
  }
  return datos
}

function cargarImagen(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('No se pudo leer la imagen'))
    img.src = src
  })
}

/** Detecta automáticamente los bordes de la hoja en una foto. Null si no hay una hoja clara. */
export async function detectarBordes(src: string): Promise<Punto[] | null> {
  try {
    const img = await cargarImagen(src)
    const ancho0 = img.naturalWidth || img.width
    const alto0 = img.naturalHeight || img.height
    const escala = Math.min(1, LADO_ANALISIS / Math.max(ancho0, alto0))
    const w = Math.max(1, Math.round(ancho0 * escala))
    const h = Math.max(1, Math.round(alto0 * escala))
    const lienzo = document.createElement('canvas')
    lienzo.width = w
    lienzo.height = h
    const ctx = lienzo.getContext('2d')
    if (!ctx?.getImageData) return null
    ctx.drawImage(img, 0, 0, w, h)
    return detectarHoja(luminancia(ctx.getImageData(0, 0, w, h).data), w, h)
  } catch {
    return null
  }
}

/** Recorta y endereza la hoja: devuelve un lienzo con solo el documento. */
async function hojaEnderezada(src: string, recorte: Punto[]): Promise<HTMLCanvasElement | null> {
  const img = await cargarImagen(src)
  const ancho0 = img.naturalWidth || img.width
  const alto0 = img.naturalHeight || img.height
  const escala = Math.min(1, (LADO_MAXIMO * 1.25) / Math.max(ancho0, alto0))
  const w = Math.round(ancho0 * escala)
  const h = Math.round(alto0 * escala)
  const fuente = document.createElement('canvas')
  fuente.width = w
  fuente.height = h
  const ctx = fuente.getContext('2d')
  if (!ctx?.getImageData) return null
  ctx.drawImage(img, 0, 0, w, h)
  const esquinas = recorte.map((p) => ({ x: p.x * w, y: p.y * h }))
  const t = tamanoEnderezado(esquinas)
  const k = Math.min(1, LADO_MAXIMO / Math.max(t.ancho, t.alto))
  const ancho = Math.max(1, Math.round(t.ancho * k))
  const alto = Math.max(1, Math.round(t.alto * k))
  const pixeles = enderezar(ctx.getImageData(0, 0, w, h), esquinas, ancho, alto)
  const salida = document.createElement('canvas')
  salida.width = ancho
  salida.height = alto
  const cs = salida.getContext('2d')
  if (!cs) return null
  cs.putImageData(new ImageData(pixeles, ancho, alto), 0, 0)
  return salida
}

/** Dibuja la página (recortada y enderezada si corresponde) con su giro y filtro, y la devuelve como JPEG. */
export async function procesarPagina(p: Pagina): Promise<string> {
  const hoja = p.recortar && p.recorte ? await hojaEnderezada(p.original, p.recorte) : null
  const img: HTMLImageElement | HTMLCanvasElement = hoja ?? await cargarImagen(p.original)
  const anchoImg = img instanceof HTMLCanvasElement ? img.width : img.naturalWidth || img.width
  const altoImg = img instanceof HTMLCanvasElement ? img.height : img.naturalHeight || img.height
  const d = dimensiones(anchoImg, altoImg, p.rotacion)
  const lienzo = document.createElement('canvas')
  lienzo.width = d.ancho
  lienzo.height = d.alto
  const ctx = lienzo.getContext('2d')
  if (!ctx) return p.original
  ctx.translate(d.ancho / 2, d.alto / 2)
  ctx.rotate((p.rotacion * Math.PI) / 180)
  ctx.drawImage(img, -d.w / 2, -d.h / 2, d.w, d.h)
  if (p.filtro !== 'ORIGINAL') {
    const pixeles = ctx.getImageData(0, 0, d.ancho, d.alto)
    aplicarFiltro(pixeles.data, p.filtro)
    ctx.putImageData(pixeles, 0, 0)
  }
  return lienzo.toDataURL('image/jpeg', 0.82)
}

/** Une las páginas en un PDF tamaño carta (jsPDF se carga solo cuando se usa). */
export async function generarPdf(paginas: string[]): Promise<string> {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'pt', format: 'letter' })
  const W = pdf.internal.pageSize.getWidth()
  const H = pdf.internal.pageSize.getHeight()
  for (const [i, src] of paginas.entries()) {
    if (i > 0) pdf.addPage()
    const img = await cargarImagen(src)
    const escala = Math.min((W - 36) / img.width, (H - 36) / img.height)
    const w = img.width * escala
    const h = img.height * escala
    pdf.addImage(src, 'JPEG', (W - w) / 2, (H - h) / 2, w, h)
  }
  return pdf.output('datauristring')
}
