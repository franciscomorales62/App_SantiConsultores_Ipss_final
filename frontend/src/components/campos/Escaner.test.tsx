import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { Escaner } from './Escaner'

vi.mock('../../utils/escaneo', async (original) => ({
  ...(await original<typeof import('../../utils/escaneo')>()),
  procesarPagina: vi.fn(async (p: { rotacion: number; filtro: string }) => `data:image/jpeg;${p.rotacion};${p.filtro}`),
  // Bordes detectados en las fotos (en el navegador real se calculan con utils/recorte).
  detectarBordes: vi.fn(async () => [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.12 }, { x: 0.88, y: 0.9 }, { x: 0.12, y: 0.88 }]),
  generarPdf: vi.fn(async (paginas: string[]) => `data:application/pdf;base64,${paginas.length}`),
}))

const foto = (n: string) => new File(['x'], n, { type: 'image/jpeg' })

describe('Escáner de documentos (captura E)', () => {
  it('fotografía páginas, las gira, filtra, ordena y genera un PDF', async () => {
    const onListo = vi.fn()
    const user = userEvent.setup()
    render(<Escaner onListo={onListo} onCancelar={() => {}} />)

    await user.click(screen.getByRole('button', { name: 'Listo: guardar escaneo' }))
    expect(screen.getByRole('alert')).toHaveTextContent('al menos una página')

    await user.upload(screen.getByLabelText('Fotografiar página'), [foto('a.jpg'), foto('b.jpg'), foto('c.jpg')])
    expect(await screen.findByAltText('Página 3')).toBeInTheDocument()
    expect(screen.getByText('3 página(s)')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Girar página 1' }))
    expect(screen.getByAltText('Página 1').closest('.pagina-vista')).toHaveStyle({ rotate: '90deg' })
    // Recorte automático: activo cuando se detectan los bordes; se puede desactivar por página.
    const recorte = await screen.findByRole('button', { name: 'Recorte automático de la página 1' })
    await vi.waitFor(() => expect(recorte).toHaveAttribute('aria-pressed', 'true'))
    await user.click(recorte)
    expect(recorte).toHaveAttribute('aria-pressed', 'false')
    expect(recorte).toHaveTextContent('Foto completa')
    const filtros = within(screen.getByRole('group', { name: 'Filtro de la página 1' }))
    expect(filtros.getByRole('button', { name: 'Documento' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(filtros.getByRole('button', { name: 'Grises' }))
    expect(filtros.getByRole('button', { name: 'Grises' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Mover página 1 después' }))
    await user.click(screen.getByRole('button', { name: 'Quitar página 3' }))
    expect(screen.getByText('2 página(s)')).toBeInTheDocument()

    await user.upload(screen.getByLabelText('Subir PDF escaneado'), new File(['%PDF'], 'previo.pdf', { type: 'application/pdf' }))
    expect(screen.getByText(/previo\.pdf/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Listo: guardar escaneo' }))
    await vi.waitFor(() => expect(onListo).toHaveBeenCalled())
    expect(onListo).toHaveBeenCalledWith(['data:application/pdf;base64,2', 'previo.pdf'])
    // La página girada y en grises quedó segunda tras moverla
    const { procesarPagina } = await import('../../utils/escaneo')
    const procesadas = vi.mocked(procesarPagina).mock.calls.map(([p]) => [p.rotacion, p.filtro, p.recortar])
    expect(procesadas).toEqual([[0, 'DOCUMENTO', true], [90, 'GRISES', false]])
  })

  it('cancelar no guarda nada', async () => {
    const onCancelar = vi.fn()
    render(<Escaner onListo={vi.fn()} onCancelar={onCancelar} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onCancelar).toHaveBeenCalled()
  })
})
