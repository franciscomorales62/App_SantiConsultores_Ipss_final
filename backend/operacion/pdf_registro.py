"""Respaldo en PDF de un registro de terreno (charla, inspección, etc.).

Pedido por la clienta en la reunión del 10-12-2026: ante un accidente, los respaldos se entregan a la
PDI, Sernageomin u otras autoridades, por lo que cada registro debe poder descargarse como documento
con sus datos, fotos, firmas, trazabilidad y una huella que permita comprobar que no fue alterado.
"""
import base64
import binascii
import hashlib
import io
import json
from datetime import datetime

from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .models import TrabajadorNomina, VersionFormato

AZUL = colors.HexColor('#0b76a8')
GRIS = colors.HexColor('#f1f4f6')
NOMBRE_ESTADO = {'ENVIADO': 'Enviado (pendiente de validación)', 'APROBADO': 'Aprobado', 'RECHAZADO': 'Rechazado'}

_base = getSampleStyleSheet()
TITULO = ParagraphStyle('titulo', parent=_base['Title'], fontSize=15, textColor=AZUL, spaceAfter=4)
SUB = ParagraphStyle('sub', parent=_base['Normal'], fontSize=9, textColor=colors.HexColor('#555555'))
H = ParagraphStyle('h', parent=_base['Heading3'], fontSize=11, textColor=AZUL, spaceBefore=10, spaceAfter=4)
N = ParagraphStyle('n', parent=_base['Normal'], fontSize=9.5, leading=12)
CHICO = ParagraphStyle('c', parent=N, fontSize=7.5, leading=9, textColor=colors.HexColor('#555555'))


def _txt(valor):
    from xml.sax.saxutils import escape
    if valor in (None, '', []):
        return '—'
    if isinstance(valor, list):
        valor = ', '.join(str(v) for v in valor)
    return escape(str(valor)).replace('\n', '<br/>')


def _imagen(data_url, ancho_max, alto_max):
    """Convierte una imagen en data URL a un flowable de ReportLab (o None si no es imagen)."""
    if not isinstance(data_url, str) or not data_url.startswith('data:image/'):
        return None
    try:
        from PIL import Image as PILImage
        crudo = base64.b64decode(data_url.split(',', 1)[1], validate=False)
        pil = PILImage.open(io.BytesIO(crudo))
        pil.load()
        if pil.mode not in ('RGB', 'L'):
            fondo = PILImage.new('RGB', pil.size, 'white')
            fondo.paste(pil, mask=pil.convert('RGBA').split()[3])
            pil = fondo
        salida = io.BytesIO()
        pil.save(salida, 'JPEG', quality=85)
        salida.seek(0)
        img = Image(salida)
    except Exception:  # imagen dañada o formato no soportado: se omite en el PDF
        return None
    escala = min(ancho_max / img.imageWidth, alto_max / img.imageHeight, 1)
    img.drawWidth, img.drawHeight = img.imageWidth * escala, img.imageHeight * escala
    return img


def _trabajador(valor, cache):
    if not valor:
        return '—'
    if valor not in cache:
        t = TrabajadorNomina.objects.filter(pk=valor).first() if str(valor).isdigit() else None
        cache[valor] = f'{t.nombre} · {t.rut} · {t.cargo}' if t else str(valor)
    return cache[valor]


def _celda(campo, valor, cache):
    tipo = campo.get('tipo')
    if tipo == 'firma':
        return _imagen(valor, 5 * cm, 1.8 * cm) or Paragraph('Sin firma', CHICO)
    if tipo == 'trabajador':
        return Paragraph(_txt(_trabajador(valor, cache)), N)
    if tipo in ('foto', 'escaneo'):
        imagenes = [i for i in (_imagen(v, 7.5 * cm, 6 * cm) for v in (valor or [])) if i]
        otros = [v for v in (valor or []) if not (isinstance(v, str) and v.startswith('data:image/'))]
        partes = [[i] for i in imagenes] + [[Paragraph(f'Adjunto: {_txt(o if len(str(o)) < 80 else "archivo PDF")}', CHICO)] for o in otros]
        return Table(partes or [[Paragraph('—', N)]], hAlign='LEFT')
    if tipo == 'si_no' or tipo == 'sna':
        return Paragraph({'SI': 'Sí', 'NO': 'No', 'NA': 'No aplica'}.get(str(valor).upper(), _txt(valor)), N)
    if isinstance(valor, bool):
        return Paragraph('Sí' if valor else 'No', N)
    return Paragraph(_txt(valor), N)


def huella(registro):
    contenido = json.dumps({'valores': registro.valores, 'automaticos': registro.automaticos}, sort_keys=True,
                           ensure_ascii=False, default=str)
    return hashlib.sha256(contenido.encode()).hexdigest()


def generar_pdf(registro):
    """Devuelve los bytes del PDF de respaldo del registro."""
    version = VersionFormato.objects.filter(formato=registro.formato, version=registro.version).first()
    campos = version.campos if version else []
    formato, empresa, servicio = registro.formato, registro.empresa, registro.servicio
    cache = {}
    local = timezone.localtime(registro.creado)

    h = []
    h.append(Paragraph(f'{_txt(formato.nombre)}', TITULO))
    h.append(Paragraph(f'Código {_txt(formato.codigo)} · versión {registro.version} · folio N.º {registro.id:06d}', SUB))
    h.append(Spacer(1, 8))

    def nombre(u):
        return (u.get_full_name().strip() or u.username) if u else '—'

    ficha = [
        ['Empresa', f'{empresa.razon_social} (RUT {empresa.rut})'],
        ['Servicio / faena', f'{servicio.nombre} · mandante {servicio.mandante or "—"}' if servicio else '—'],
        ['Fecha y hora (servidor)', local.strftime('%d-%m-%Y %H:%M:%S')],
        ['Registrado por', nombre(registro.usuario)],
        ['Estado', NOMBRE_ESTADO.get(registro.estado, registro.estado)],
    ]
    if registro.validado_por_id:
        fv = timezone.localtime(registro.fecha_validacion).strftime('%d-%m-%Y %H:%M') if registro.fecha_validacion else '—'
        ficha.append(['Validado por', f'{nombre(registro.validado_por)} el {fv}'])
    if registro.motivo:
        ficha.append(['Motivo del rechazo', registro.motivo])
    t = Table([[Paragraph(f'<b>{a}</b>', N), Paragraph(_txt(b), N)] for a, b in ficha], colWidths=[4.2 * cm, 12.3 * cm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (0, -1), GRIS), ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9d3da')),
                           ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
    h.append(t)

    valores = registro.valores or {}
    for campo in campos:
        cid, tipo, etiqueta = campo.get('id'), campo.get('tipo'), campo.get('etiqueta', campo.get('id'))
        if tipo in ('titulo', 'seccion'):
            h.append(Paragraph(_txt(etiqueta), H))
            continue
        valor = valores.get(cid)
        bloque = [Paragraph(_txt(etiqueta), H)]
        if tipo == 'tabla':
            cols = campo.get('columnas') or []
            filas = [[Paragraph(f'<b>{_txt(c.get("etiqueta"))}</b>', N) for c in cols]]
            for fila in (valor or []):
                filas.append([_celda(c, (fila or {}).get(c.get('id')), cache) for c in cols])
            if len(filas) == 1:
                filas.append([Paragraph('—', N)] * len(cols))
            tt = Table(filas, colWidths=[16.5 * cm / max(len(cols), 1)] * len(cols), repeatRows=1)
            tt.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), GRIS), ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9d3da')),
                                    ('VALIGN', (0, 0), (-1, -1), 'MIDDLE')]))
            bloque.append(tt)
        else:
            bloque.append(_celda(campo, valor, cache))
        obs, fotos = valores.get(f'{cid}__obs'), valores.get(f'{cid}__fotos')
        if obs:
            bloque.append(Paragraph(f'<i>Observación:</i> {_txt(obs)}', N))
        if fotos:
            bloque.append(_celda({'tipo': 'foto'}, fotos, cache))
        h.append(KeepTogether(bloque))

    h.append(Spacer(1, 14))
    h.append(Paragraph(
        f'Huella SHA-256 del contenido: {huella(registro)}<br/>Documento generado por SantiApp el '
        f'{timezone.localtime().strftime("%d-%m-%Y %H:%M")}. La huella permite verificar que los datos no fueron '
        'modificados después del registro; las acciones sobre este registro constan en la bitácora de auditoría.', CHICO))

    buf = io.BytesIO()

    def pie(canvas, doc):
        canvas.saveState()
        canvas.setFont('Helvetica', 7.5)
        canvas.setFillColor(colors.HexColor('#777777'))
        canvas.drawString(2 * cm, 1.2 * cm, f'SantiApp · Santi Consultores · {formato.codigo} · folio {registro.id:06d}')
        canvas.drawRightString(LETTER[0] - 2 * cm, 1.2 * cm, f'Página {doc.page}')
        canvas.restoreState()

    doc = SimpleDocTemplate(buf, pagesize=LETTER, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=1.8 * cm,
                            bottomMargin=2 * cm, title=f'{formato.codigo} folio {registro.id}', author='SantiApp')
    doc.build(h, onFirstPage=pie, onLaterPages=pie)
    return buf.getvalue()


def nombre_archivo(registro):
    fecha = timezone.localtime(registro.creado).strftime('%Y%m%d')
    return f'{registro.formato.codigo}_{fecha}_folio{registro.id:06d}.pdf'


__all__ = ['generar_pdf', 'nombre_archivo', 'huella', 'datetime']
