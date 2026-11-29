import { extension, firmaDe, formatearTamano, primerosBytes, validarArchivo } from './archivos'

const PDF = 'data:application/pdf;base64,JVBERi0xLjQK'
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
const ZIP = 'data:application/zip;base64,UEsDBBQAAAAI'

describe('utils/archivos (RF_06)', () => {
  it('reconoce la firma real del archivo', () => {
    expect(firmaDe(primerosBytes(PDF))).toBe('PDF')
    expect(firmaDe(primerosBytes(PNG))).toBe('PNG')
    expect(firmaDe(primerosBytes(JPG))).toBe('JPG')
    expect(firmaDe(primerosBytes(ZIP))).toBe('ZIP')
    expect(extension('Informe.Final.PDF')).toBe('pdf')
  })

  it('acepta tipos permitidos y rechaza tipo, tamaño, vacío y contenido falso', () => {
    expect(validarArchivo({ nombre: 'a.pdf', tamano: 10, contenido: PDF })).toBeNull()
    expect(validarArchivo({ nombre: 'b.docx', tamano: 10, contenido: ZIP })).toBeNull()
    expect(validarArchivo({ nombre: 'c.exe', tamano: 10, contenido: PDF })).toContain('Tipo no permitido')
    expect(validarArchivo({ nombre: 'd.pdf', tamano: 0, contenido: PDF })).toContain('vacío')
    expect(validarArchivo({ nombre: 'e.pdf', tamano: 10 * 1024 * 1024 + 1, contenido: PDF })).toContain('10 MB')
    expect(validarArchivo({ nombre: 'f.pdf', tamano: 10, contenido: PNG })).toContain('no corresponde')
  })

  it('formatea tamaños legibles', () => {
    expect(formatearTamano(500)).toMatch(/500 B/)
    expect(formatearTamano(2048)).toMatch(/KB/)
    expect(formatearTamano(3 * 1024 * 1024)).toMatch(/MB/)
  })
})
