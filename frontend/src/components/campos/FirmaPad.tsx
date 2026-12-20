import { useEffect, useRef, useState, type PointerEvent } from 'react'

/**
 * Firma manuscrita en pantalla (captura Fi): la persona dibuja con el dedo o el mouse sobre un canvas
 * y la firma se guarda como imagen PNG en base64. No se acepta un lienzo sin trazo.
 */
export function FirmaPad({ valor, onCambio, etiqueta, firmante }: {
  valor: string | null; onCambio(v: string | null): void; etiqueta: string
  /**
   * RF_10 CA3 (HR-17): firma presencial de un trabajador elegido de la nómina (filas de asistentes, cuadrilla…).
   * `undefined`: el campo no es de un trabajador de la nómina; `null`: aún no se elige al trabajador de la fila.
   */
  firmante?: string | null
}) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const dibujando = useRef(false)
  const movio = useRef(false)
  const [abierta, setAbierta] = useState(false)
  const [conTrazo, setConTrazo] = useState(false)

  useEffect(() => {
    const c = lienzo.current
    const ctx = c?.getContext?.('2d')
    if (!c || !ctx) return
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#04324a'
    ctx.fillStyle = '#04324a'
  }, [abierta])

  /** Coordenadas del puntero en el sistema del canvas: cada eje con su propia escala (el CSS puede deformarlo). */
  function punto(e: PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget
    const r = c.getBoundingClientRect()
    const sx = c.width / (r.width || c.width)
    const sy = c.height / (r.height || c.height)
    return [(e.clientX - r.left) * sx, (e.clientY - r.top) * sy] as const
  }
  function inicio(e: PointerEvent<HTMLCanvasElement>) {
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    dibujando.current = true
    movio.current = false
    e.currentTarget.setPointerCapture?.(e.pointerId)
    ctx.beginPath()
    ctx.moveTo(...punto(e))
  }
  function mover(e: PointerEvent<HTMLCanvasElement>) {
    if (!dibujando.current) return
    const ctx = e.currentTarget.getContext('2d')
    ctx?.lineTo(...punto(e))
    ctx?.stroke()
    movio.current = true
    setConTrazo(true)
  }
  function fin(e: PointerEvent<HTMLCanvasElement>) {
    if (!dibujando.current) return
    dibujando.current = false
    // Un toque sin arrastre deja un punto visible (las iniciales con punto, por ejemplo).
    if (!movio.current) {
      const ctx = e.currentTarget.getContext('2d')
      const [x, y] = punto(e)
      ctx?.beginPath()
      ctx?.arc?.(x, y, 1.6, 0, Math.PI * 2)
      ctx?.fill?.()
    }
  }
  function limpiar() {
    const c = lienzo.current
    c?.getContext?.('2d')?.clearRect(0, 0, c.width, c.height)
    setConTrazo(false)
  }
  function cerrar() {
    setConTrazo(false)
    setAbierta(false)
  }
  function aceptar() {
    // Sin trazo no hay firma: un lienzo en blanco no se guarda.
    if (!conTrazo || !lienzo.current) return
    onCambio(lienzo.current.toDataURL('image/png'))
    cerrar()
  }

  if (valor) {
    return (
      <div className="firma-hecha">
        <img src={valor} alt={`Firma: ${etiqueta}`} />
        <button type="button" className="btn btn-sec btn-chico" onClick={() => onCambio(null)}>Borrar firma</button>
      </div>
    )
  }
  if (!abierta) {
    if (firmante === null) {
      return (
        <>
          <button type="button" className="btn btn-sec btn-chico firma-boton" disabled>✍ Firmar</button>
          <p className="ayuda">Elige primero al trabajador que firma en esta fila.</p>
        </>
      )
    }
    return <button type="button" className="btn btn-sec btn-chico firma-boton" onClick={() => setAbierta(true)}>✍ Firmar</button>
  }
  return (
    <div className="firma-pad">
      <canvas
        ref={lienzo} width={520} height={160} aria-label={`Área de firma: ${etiqueta}`}
        onPointerDown={inicio} onPointerMove={mover} onPointerUp={fin} onPointerLeave={fin} onPointerCancel={fin}
      />
      {firmante && <p className="ayuda">Firma: <strong>{firmante}</strong>. Verifica su cédula de identidad antes de que firme.</p>}
      {!conTrazo && <p className="ayuda">Dibuja la firma con el dedo o el mouse dentro del recuadro.</p>}
      <div className="acciones">
        <button type="button" className="btn btn-chico" onClick={aceptar} disabled={!conTrazo}>Aceptar firma</button>
        <button type="button" className="btn btn-sec btn-chico" onClick={limpiar} disabled={!conTrazo}>Limpiar</button>
        <button type="button" className="btn btn-sec btn-chico" onClick={cerrar}>Cancelar</button>
      </div>
    </div>
  )
}
