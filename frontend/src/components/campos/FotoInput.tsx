import { useId, useState, type ChangeEvent } from 'react'
import { Escaner } from './Escaner'

export type ModoArchivo = 'foto' | 'adjunto' | 'escaneo'

function leerArchivo(archivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader()
    lector.onload = () => resolve(String(lector.result))
    lector.onerror = () => reject(lector.error)
    lector.readAsDataURL(archivo)
  })
}

const TEXTO: Record<ModoArchivo, { boton: string; icono: string; aria: string; item: string }> = {
  foto: { boton: 'Agregar foto', icono: '📷', aria: 'Subir foto', item: 'foto' },
  adjunto: { boton: 'Adjuntar archivo', icono: '📎', aria: 'Adjuntar', item: 'adjunto' },
  escaneo: { boton: 'Escanear documento', icono: '📄', aria: 'Escanear', item: 'documento' },
}

/**
 * Captura de archivos.
 * - foto (Fo): en el celular abre la cámara trasera.
 * - escaneo (E): foto de un documento en papel o un PDF ya escaneado.
 * - adjunto: cualquier archivo (se guarda el nombre).
 */
export function FotoInput({ valor, onCambio, etiqueta, modo = 'foto', adjunto = false }: {
  valor: string[]; onCambio(v: string[]): void; etiqueta: string; modo?: ModoArchivo; adjunto?: boolean
}) {
  const id = useId()
  const m: ModoArchivo = adjunto ? 'adjunto' : modo
  const t = TEXTO[m]
  const [escaneando, setEscaneando] = useState(false)

  async function agregar(e: ChangeEvent<HTMLInputElement>) {
    const archivos = Array.from(e.target.files ?? [])
    const nuevos = await Promise.all(
      archivos.map((a) => (m !== 'adjunto' && a.type.startsWith('image/') ? leerArchivo(a) : Promise.resolve(a.name))),
    )
    onCambio([...valor, ...nuevos])
    e.target.value = ''
  }

  if (escaneando) {
    return <Escaner onCancelar={() => setEscaneando(false)} onListo={(a) => { onCambio([...valor, ...a]); setEscaneando(false) }} />
  }

  return (
    <div className="fotos">
      {valor.map((src, i) => (
        <figure key={i} className="foto-mini">
          {src.startsWith('data:image') ? <img src={src} alt={`${etiqueta} ${i + 1}`} />
            : src.startsWith('data:application/pdf') ? <a className="adjunto-nombre" href={src} target="_blank" rel="noreferrer">📄 Escaneo {i + 1}.pdf</a>
            : <span className="adjunto-nombre">{t.icono} {src}</span>}
          <button type="button" aria-label={`Quitar ${t.item} ${i + 1}`} onClick={() => onCambio(valor.filter((_, j) => j !== i))}>×</button>
        </figure>
      ))}
      {m === 'escaneo' ? (
        <button type="button" className="foto-agregar" onClick={() => setEscaneando(true)}>
          <span aria-hidden>{t.icono}</span> {t.boton}
        </button>
      ) : (
        <label htmlFor={id} className="foto-agregar">
          <span aria-hidden>{t.icono}</span> {t.boton}
        </label>
      )}
      {m !== 'escaneo' && <input
        id={id} type="file" className="oculto" multiple aria-label={`${t.aria}: ${etiqueta}`}
        accept={m === 'foto' ? 'image/*' : undefined}
        capture={m === 'foto' ? 'environment' : undefined}
        onChange={agregar}
      />}
    </div>
  )
}
