import { useEffect, useRef, useState, type PointerEvent } from 'react'

/** Firma en pantalla (captura Fi). Guarda la firma como imagen PNG en base64. */
export function FirmaPad({ valor, onCambio, etiqueta }: { valor: string | null; onCambio(v: string | null): void; etiqueta: string }) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const dibujando = useRef(false)
  const [abierta, setAbierta] = useState(false)

  useEffect(() => {
    const c = lienzo.current
    const ctx = c?.getContext?.('2d')
    if (!c || !ctx) return
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#04324a'
  }, [abierta])

  function punto(e: PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const escala = e.currentTarget.width / (r.width || e.currentTarget.width)
    return [(e.clientX - r.left) * escala, (e.clientY - r.top) * escala] as const
  }
  function inicio(e: PointerEvent<HTMLCanvasElement>) {
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    dibujando.current = true
    e.currentTarget.setPointerCapture?.(e.pointerId)
    ctx.beginPath()
    ctx.moveTo(...punto(e))
  }
  function mover(e: PointerEvent<HTMLCanvasElement>) {
    if (!dibujando.current) return
    const ctx = e.currentTarget.getContext('2d')
    ctx?.lineTo(...punto(e))
    ctx?.stroke()
  }
  function fin() {
    dibujando.current = false
  }
  function aceptar() {
    onCambio(lienzo.current?.toDataURL('image/png') ?? null)
    setAbierta(false)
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
    return <button type="button" className="btn btn-sec btn-chico firma-boton" onClick={() => setAbierta(true)}>✍ Firmar</button>
  }
  return (
    <div className="firma-pad">
      <canvas
        ref={lienzo} width={520} height={160} aria-label={`Área de firma: ${etiqueta}`}
        onPointerDown={inicio} onPointerMove={mover} onPointerUp={fin} onPointerLeave={fin}
      />
      <div className="acciones">
        <button type="button" className="btn btn-chico" onClick={aceptar}>Aceptar firma</button>
        <button type="button" className="btn btn-sec btn-chico" onClick={() => setAbierta(false)}>Cancelar</button>
      </div>
    </div>
  )
}
