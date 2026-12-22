"""RF_09 CA4 (HR-39): respaldo en PDF de la capacitación de un trabajador.

Un PDF por trabajador, que se genera cuando responde y firma su prueba. Queda en la carpeta "Capacitación" de
Prevención, asociado al trabajador y a la faena, con el SHA-256 del archivo.

Muestra lo que el trabajador respondió, pero no cuál era la respuesta correcta: él mismo descarga este PDF y la misma
prueba se repite en la reinducción. Las respuestas correctas de ese día quedan en la realización.
"""
import io

from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.units import cm
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from usuarios.models import Documento

from .firmas import descripcion_firma
from .models import Firma
from .pdf_registro import CHICO, GRIS, H, N, SUB, TITULO, _imagen, _txt, guardar_contenido

CARPETA = ('PRP', 'Capacitación')


def bloque_firma(titulo, firma):
    if firma is None:
        return KeepTogether([Paragraph(titulo, H), Paragraph('Sin firma', N)])
    return KeepTogether([
        Paragraph(titulo, H), _imagen(firma.imagen, 6 * cm, 2.2 * cm) or Paragraph('Sin imagen', CHICO),
        Paragraph(_txt(descripcion_firma(firma)), CHICO), Paragraph(f'SHA-256 de la firma: {firma.imagen_sha256}', CHICO)])


def generar_pdf(asistente):
    r, t = asistente.realizacion, asistente.trabajador
    empresa, faena = r.capacitacion.empresa, r.servicio
    firmas = Firma.objects.filter(realizacion=r).select_related('firmante_nomina', 'firmante_usuario__vinculo_empresa')
    propia = firmas.filter(campo_id=Firma.ASISTENTE, firmante_nomina=t).first()
    realizador = firmas.filter(campo_id=Firma.REALIZADOR).first()
    ficha = [
        ('Empresa', f'{empresa.razon_social} (RUT {empresa.rut})'),
        ('Faena', f'{faena.nombre} · mandante {faena.mandante or "—"}'),
        ('Trabajador', f'{t.nombre} · RUT {t.rut} · {t.cargo or "sin cargo"}'),
        ('Tipo', r.get_tipo_display()),
        ('Realizada', f'{r.fecha:%d-%m-%Y} a las {r.hora} · {r.lugar}'),
        ('Registrada por', f'{r.registrada_por.get_full_name().strip() or r.registrada_por.username} el '
                           f'{timezone.localtime(r.creada):%d-%m-%Y %H:%M}'),
        ('Material de apoyo', r.material.nombre if r.material_id else '—'),
        ('Prueba respondida', f'{timezone.localtime(asistente.respondida):%d-%m-%Y %H:%M:%S}'),
        ('Resultado', f'{asistente.get_resultado_display().upper()} · {asistente.puntaje} % (mínimo {r.puntaje_minimo} %)'
                      + (' · requiere nueva reinducción' if asistente.resultado == asistente.Resultado.REPROBADO else '')),
    ]
    tabla = Table([[Paragraph(f'<b>{a}</b>', N), Paragraph(_txt(b), N)] for a, b in ficha], colWidths=[4.2 * cm, 12.3 * cm])
    tabla.setStyle(TableStyle([('BACKGROUND', (0, 0), (0, -1), GRIS), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                               ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9d3da'))]))
    partes = [Paragraph(_txt(r.titulo), TITULO), Paragraph(f'Registro de capacitación con evaluación · N.º {asistente.id:06d}', SUB),
              Spacer(1, 8), tabla, Paragraph('Contenido', H)]
    # Un párrafo por línea: un contenido largo se reparte entre páginas.
    partes += [Paragraph(_txt(linea), N) for linea in r.contenido.splitlines() if linea.strip()]
    partes.append(Paragraph('Prueba y respuestas del trabajador', H))
    for i, (p, x) in enumerate(zip(r.preguntas, asistente.respuestas), 1):
        partes.append(KeepTogether([
            Paragraph(f'<b>{i}. {_txt(p["enunciado"])}</b>', N),
            *[Paragraph(f'[{"X" if j == x else "&nbsp;&nbsp;"}] {_txt(o)}', N) for j, o in enumerate(p['opciones'])],
            Spacer(1, 5)]))
    partes += [bloque_firma('Firma del trabajador (asistencia y resultado)', propia),
               bloque_firma('Firma de quien realizó la capacitación', realizador), Spacer(1, 12),
               Paragraph('Firmas dibujadas en pantalla. El SHA-256 de este archivo y el de cada firma quedan registrados en '
                         f'SantiApp. Documento generado el {timezone.localtime():%d-%m-%Y %H:%M}.', CHICO)]
    return construir(partes, f'Capacitación {asistente.id:06d}', f'capacitación N.º {asistente.id:06d}')


def construir(partes, titulo, texto_pie):
    """Arma el PDF carta con el pie común (nombre del registro y número de página)."""
    buf = io.BytesIO()

    def pie(canvas, doc):
        canvas.saveState()
        canvas.setFont('Helvetica', 7.5)
        canvas.setFillColor(colors.HexColor('#777777'))
        canvas.drawString(2 * cm, 1.2 * cm, f'SantiApp · Santi Consultores · {texto_pie}')
        canvas.drawRightString(LETTER[0] - 2 * cm, 1.2 * cm, f'Página {doc.page}')
        canvas.restoreState()

    SimpleDocTemplate(buf, pagesize=LETTER, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=1.8 * cm, bottomMargin=2 * cm,
                      title=titulo, author='SantiApp').build(partes, onFirstPage=pie, onLaterPages=pie)
    return buf.getvalue()


def crear_documento(asistente, usuario):
    """Documento de respaldo, todavía sin archivo: la firma del trabajador se asocia a él y el PDF la muestra.

    Sin tipo del catálogo: una prueba reprobada no debe dar por cumplido un documento requerido.
    """
    from .api import carpeta_de_empresa
    from .estados import recalcular
    r, t = asistente.realizacion, asistente.trabajador
    documento = Documento.objects.create(
        carpeta=carpeta_de_empresa(r.capacitacion.empresa, *CARPETA), nombre=f'{r.get_tipo_display()} · {r.titulo}'[:180],
        tipo='Capacitación', fecha_documento=r.fecha, fecha_carga=asistente.respondida, cargado_por=usuario,
        trabajador=t.nombre[:180], origen=Documento.Origen.FORMATO, obligatorio=False, servicio=r.servicio)
    documento.trabajadores.set([t])
    recalcular(documento, usuario, 'capacitación respondida', inicial=True)
    return documento


def guardar_pdf(asistente):
    nombre = f'capacitacion_{asistente.realizacion.fecha:%Y%m%d}_{asistente.id:06d}.pdf'
    guardar_contenido(asistente.documento, nombre, generar_pdf(asistente))
