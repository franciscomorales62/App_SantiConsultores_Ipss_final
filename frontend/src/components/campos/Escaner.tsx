import { useId, useState, type ChangeEvent } from 'react'
import { detectarBordes, generarPdf, girar, procesarPagina, type Filtro, type Pagina } from '../../utils/escaneo'

const FILTROS: [Filtro, string][] = [['DOCUMENTO', 'Documento'], ['GRISES', 'Grises'], ['ORIGINAL', 'Color']]

function leer(archivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(archivo)
  })
}

let contador = 0

/**
 * Escáner de documentos en papel (captura E de la pauta, pendiente de la reunión del 23-11):
 * se fotografían una o varias páginas, se giran, se aplica el filtro "documento"
 * (fondo blanco y texto negro), se ordenan y se guardan como un solo PDF.
 * Un PDF que ya venga escaneado se agrega tal cual.
 */
export function Escaner({ onListo, onCancelar }: { onListo(archivos: string[]): void; onCancelar(): void }) {
  const idCamara = useId()
  const idPdf = useId()
  const [paginas, setPaginas] = useState<Pagina[]>([])
  const [pdfs, setPdfs] = useState<string[]>([])
  const [procesando, setProcesando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function agregar(e: ChangeEvent<HTMLInputElement>) {
    const archivos = Array.from(e.target.files ?? [])
    e.target.value = ''
    const imagenes = archivos.filter((a) => a.type.startsWith('image/'))
    setPdfs((p) => [...p, ...archivos.filter((a) => !a.type.startsWith('image/')).map((a) => a.name)])
    const nuevas: Pagina[] = await Promise.all(imagenes.map(async (a) => ({
      id: `p${++contador}`, original: await leer(a), rotacion: 0 as const, filtro: 'DOCUMENTO' as Filtro,
    })))
    setPaginas((p) => [...p, ...nuevas])
    // Recorte automático: los bordes de la hoja se detectan en segundo plano y se endereza al guardar.
    for (const n of nuevas) {
      detectarBordes(n.original).then((recorte) => cambiar(n.id, { recorte, recortar: !!recorte }))
    }
    setError(null)
  }

  const cambiar = (id: string, cambios: Partial<Pagina>) => setPaginas((ps) => ps.map((p) => (p.id === id ? { ...p, ...cambios } : p)))
  const mover = (i: number, d: -1 | 1) => setPaginas((ps) => {
    const j = i + d
    if (j < 0 || j >= ps.length) return ps
    const c = [...ps];
    [c[i], c[j]] = [c[j], c[i]]
    return c
  })

  async function terminar() {
    if (!paginas.length && !pdfs.length) return setError('Agrega al menos una página')
    setProcesando(true)
    try {
      const procesadas = await Promise.all(paginas.map(procesarPagina))
      const pdf = procesadas.length ? [await generarPdf(procesadas)] : []
      onListo([...pdf, ...pdfs])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setProcesando(false)
    }
  }

  return (
    <div className="escaner" role="dialog" aria-label="Escáner de documentos">
      <div className="escaner-cab">
        <strong>Escanear documento</strong>
        <small>{paginas.length} página(s){pdfs.length ? ` · ${pdfs.length} PDF` : ''}</small>
      </div>
      <p className="ayuda">Apoya el papel sobre una superficie oscura, con buena luz, y encuadra la hoja completa. Los bordes se detectan solos y la hoja se endereza aunque la foto salga en diagonal.</p>

      <div className="escaner-paginas">
        {paginas.map((p, i) => (
          <figure key={p.id} className="pagina">
            <div className="pagina-vista" style={{ rotate: `${p.rotacion}deg` }}>
              <span className="hoja-marco">
                <img src={p.original} alt={`Página ${i + 1}`} className={`f-${p.filtro.toLowerCase()}`} />
                {p.recorte && p.recortar && (
                  // Contorno de la hoja detectada: lo que quedará en el PDF.
                  <svg className="contorno-hoja" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
                    <polygon points={p.recorte.map((q) => `${q.x},${q.y}`).join(' ')} />
                  </svg>
                )}
              </span>
            </div>
            <figcaption>
              <span className="pagina-num">{i + 1}</span>
              <span className="pagina-acciones">
                <button type="button" aria-label={`Mover página ${i + 1} antes`} disabled={i === 0} onClick={() => mover(i, -1)}>←</button>
                <button type="button" aria-label={`Girar página ${i + 1}`} onClick={() => cambiar(p.id, { rotacion: girar(p.rotacion) })}>⟳</button>
                <button type="button" aria-label={`Mover página ${i + 1} después`} disabled={i === paginas.length - 1} onClick={() => mover(i, 1)}>→</button>
                <button type="button" aria-label={`Quitar página ${i + 1}`} onClick={() => setPaginas((ps) => ps.filter((x) => x.id !== p.id))}>×</button>
              </span>
              <button type="button" className={`recorte-auto ${p.recortar ? 'activo' : ''}`} disabled={!p.recorte}
                aria-pressed={!!p.recortar} aria-label={`Recorte automático de la página ${i + 1}`}
                title={p.recorte ? 'Recortar y enderezar la hoja' : 'No se detectaron los bordes: se guarda la foto completa'}
                onClick={() => cambiar(p.id, { recortar: !p.recortar })}>
                ✂ {p.recorte === undefined ? 'Detectando bordes…' : p.recorte ? (p.recortar ? 'Recorte automático' : 'Foto completa') : 'Sin bordes detectados'}
              </button>
              <span className="filtros-pagina" role="group" aria-label={`Filtro de la página ${i + 1}`}>
                {FILTROS.map(([f, t]) => (
                  <button key={f} type="button" aria-pressed={p.filtro === f} className={p.filtro === f ? 'activo' : ''} onClick={() => cambiar(p.id, { filtro: f })}>{t}</button>
                ))}
              </span>
            </figcaption>
          </figure>
        ))}
        {pdfs.map((n, i) => (
          <figure key={n + i} className="pagina pdf">
            <span className="adjunto-nombre">📄 {n}</span>
            <button type="button" className="quitar" aria-label={`Quitar ${n}`} onClick={() => setPdfs((p) => p.filter((_, j) => j !== i))}>×</button>
          </figure>
        ))}
        <label htmlFor={idCamara} className="foto-agregar pagina-nueva"><span aria-hidden>📷</span> {paginas.length ? 'Agregar página' : 'Fotografiar página'}</label>
        <input id={idCamara} type="file" className="oculto" accept="image/*" capture="environment" multiple aria-label="Fotografiar página" onChange={agregar} />
      </div>

      <label htmlFor={idPdf} className="btn-texto">o subir un PDF ya escaneado</label>
      <input id={idPdf} type="file" className="oculto" accept="application/pdf" multiple aria-label="Subir PDF escaneado" onChange={agregar} />

      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button type="button" className="btn" disabled={procesando} onClick={terminar}>
          {procesando ? <><span className="spinner" aria-hidden /> Generando PDF…</> : 'Listo: guardar escaneo'}
        </button>
        <button type="button" className="btn btn-sec" onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  )
}
