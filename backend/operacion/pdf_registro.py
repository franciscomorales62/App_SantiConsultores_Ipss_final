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

from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .models import Firma, TrabajadorNomina, VersionFormato
from .reglas import FIRMA_PENDIENTE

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


def _trabajador(valor, nomina):
    """Nombre, RUT y cargo desde la nómina de la empresa del registro (nunca de otra empresa: RNF_02)."""
    if not valor:
        return '—'
    t = nomina.get(str(valor))
    return f'{t.nombre} · {t.rut} · {t.cargo}' if t else str(valor)


def _celda(campo, valor, nomina):
    tipo = campo.get('tipo')
    if tipo == 'firma':
        return _imagen(valor, 5 * cm, 1.8 * cm) or Paragraph('Sin firma', CHICO)
    if tipo == 'trabajador':
        return Paragraph(_txt(_trabajador(valor, nomina)), N)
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


def _texto_firma(f):
    """HR-16 (RF_10 CA4): quién firmó, cuándo (hora del servidor) y la modalidad, bajo cada firma."""
    from .firmas import nombre_firmante
    cuando = timezone.localtime(f.capturada_en).strftime('%d-%m-%Y %H:%M:%S')
    extra = ' · registro anterior a la constancia de firma' if f.identificacion == Firma.Identificacion.SIN_DATO else ''
    texto = f'Firmó: {nombre_firmante(f)} · {cuando} · {f.get_modalidad_display().lower()}{extra}'
    # RF_10 CA3 (HR-17): quien eligió al trabajador de la nómina declara haber verificado su cédula en persona.
    if f.identificacion == Firma.Identificacion.SELECCION_NOMINA and f.firmante_nomina_id and f.capturada_por_id:
        u = f.capturada_por
        texto += f'. Identidad verificada presencialmente por: {u.get_full_name().strip() or u.username}'
    elif f.identificacion == Firma.Identificacion.SESION:
        texto += ' · identificado por su sesión en SantiApp'
    return Paragraph(_txt(texto), CHICO)


def _con_firma(flowable, firma):
    return [flowable, _texto_firma(firma)] if firma is not None else flowable


def _celda_firma_pendiente(firma):
    """HR-19: la fila que se firma después muestra la firma posterior con su fecha, o que aún está pendiente."""
    if firma is None:
        return Paragraph('Firma pendiente: el trabajador firmará desde su sesión', CHICO)
    return [_imagen(firma.imagen, 5 * cm, 1.8 * cm) or Paragraph('Sin imagen', CHICO), _texto_firma(firma)]


def huella(registro):
    """SHA-256 del contenido del registro: qué formato, de quién, de qué empresa y faena, y todos los valores
    (firmas dibujadas y fotos incluidas). Se guarda al enviar y se recalcula para verificar (RNF_03).

    HR-19: si hay firmas posteriores (filas firmadas después desde la sesión del trabajador), la huella cubre también
    el hash de cada una. Sin firmas posteriores el contenido es el de siempre: la huella de los registros anteriores
    no cambia.
    """
    datos = {
        'formato': registro.formato.codigo, 'version': registro.version, 'empresa': registro.empresa_id,
        'servicio': registro.servicio_id, 'usuario': registro.usuario_id,
        'valores': registro.valores, 'automaticos': registro.automaticos,
    }
    posteriores = sorted(
        [f.campo_id, f.fila, f.imagen_sha256, f.firmante_usuario_id, f.capturada_en.isoformat()]
        for f in Firma.objects.filter(registro_id=registro.pk, solicitud__isnull=False)) if registro.pk else []
    if posteriores:
        datos['firmas_posteriores'] = posteriores
    contenido = json.dumps(datos, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(contenido.encode()).hexdigest()


def verificar(registro):
    """(íntegro, huella registrada, huella actual). Sin huella registrada no se puede afirmar que esté íntegro."""
    actual = huella(registro)
    return bool(registro.hash_sha256) and registro.hash_sha256 == actual, registro.hash_sha256, actual


def generar_pdf(registro):
    """Devuelve los bytes del PDF de respaldo del registro."""
    version = VersionFormato.objects.filter(formato=registro.formato, version=registro.version).first()
    campos = version.campos if version else []
    formato, empresa, servicio = registro.formato, registro.empresa, registro.servicio
    nomina = {str(t.pk): t for t in TrabajadorNomina.objects.filter(empresa=registro.empresa_id)}
    firmas = {(f.campo_id, f.fila): f for f in Firma.objects.filter(registro=registro).select_related(
        'firmante_nomina', 'firmante_usuario__vinculo_empresa', 'capturada_por')} if registro.pk else {}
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
            for i, fila in enumerate(valor or []):
                filas.append([_celda_firma_pendiente(firmas.get((cid, i)))
                              if c.get('tipo') == 'firma' and (fila or {}).get(c.get('id')) == FIRMA_PENDIENTE
                              else _con_firma(_celda(c, (fila or {}).get(c.get('id')), nomina),
                                              firmas.get((cid, i)) if c.get('tipo') == 'firma' else None)
                              for c in cols])
            if len(filas) == 1:
                filas.append([Paragraph('—', N)] * len(cols))
            tt = Table(filas, colWidths=[16.5 * cm / max(len(cols), 1)] * len(cols), repeatRows=1)
            tt.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), GRIS), ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9d3da')),
                                    ('VALIGN', (0, 0), (-1, -1), 'MIDDLE')]))
            bloque.append(tt)
        else:
            bloque.append(_celda(campo, valor, nomina))
            if tipo == 'firma' and (cid, None) in firmas:
                bloque.append(_texto_firma(firmas[(cid, None)]))
        obs, fotos = valores.get(f'{cid}__obs'), valores.get(f'{cid}__fotos')
        if obs:
            bloque.append(Paragraph(f'<i>Observación:</i> {_txt(obs)}', N))
        if fotos:
            bloque.append(_celda({'tipo': 'foto'}, fotos, nomina))
        h.append(KeepTogether(bloque))

    h.append(Spacer(1, 14))
    integro, registrada, actual = verificar(registro)
    if integro:
        resultado = 'Verificación: el contenido coincide con la huella registrada al enviar (no fue modificado).'
    elif not registrada:
        resultado = f'Verificación: el registro no tiene huella registrada. Huella del contenido actual: {actual}'
    else:
        resultado = (f'<b>ATENCIÓN: el contenido actual NO coincide con la huella registrada</b> (huella actual: {actual}). '
                     'Los datos pudieron ser modificados después del envío.')
    h.append(Paragraph(
        f'Huella SHA-256 registrada al enviar: {registrada or "—"}<br/>{resultado}<br/>Documento generado por SantiApp el '
        f'{timezone.localtime().strftime("%d-%m-%Y %H:%M")}. Las acciones sobre este registro constan en la bitácora '
        'de auditoría.', CHICO))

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


def guardar_pdf(registro):
    """RF_08 CA4 (HR-13): guarda el PDF del registro como archivo de su documento, con su SHA-256.

    Se llama al enviar y al validar (el PDF muestra la validación). Devuelve (huella anterior, huella nueva) del
    archivo; la huella del registro (`Registro.hash_sha256`) no cambia porque cubre los datos, no el PDF.
    El archivo anterior se borra solo si la transacción se confirma; si falla al guardar, se borra el nuevo.
    """
    documento = registro.documento
    if documento is None:
        return None, None
    contenido = generar_pdf(registro)
    anterior_hash, anterior_archivo = documento.hash_sha256, documento.archivo.name if documento.archivo else ''
    nombre = nombre_archivo(registro)
    documento.archivo.save(nombre, ContentFile(contenido), save=False)
    nuevo_archivo = documento.archivo.name
    try:
        documento.nombre_original, documento.tipo_mime = nombre, 'application/pdf'
        documento.tamano_bytes = len(contenido)
        documento.hash_sha256 = hashlib.sha256(contenido).hexdigest()
        documento.save(update_fields=['archivo', 'nombre_original', 'tipo_mime', 'tamano_bytes', 'hash_sha256'])
    except Exception:
        documento.archivo.storage.delete(nuevo_archivo)
        raise
    if anterior_archivo and anterior_archivo != nuevo_archivo:
        almacen = documento.archivo.storage
        transaction.on_commit(lambda: almacen.delete(anterior_archivo))
    return anterior_hash, documento.hash_sha256


__all__ = ['generar_pdf', 'guardar_pdf', 'nombre_archivo', 'huella', 'verificar', 'datetime']
