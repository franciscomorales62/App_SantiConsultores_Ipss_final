"""RF_15 CA3 (HR-41): PDF del registro completo de una negativa a realizar una tarea.

Se genera una sola vez, cuando están las dos firmas (prevencionista y trabajador). Queda en la carpeta "Incidentes y
hallazgos" de Prevención, asociado al trabajador y a la faena, con el SHA-256 del archivo.
"""
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, Spacer, Table, TableStyle

from usuarios.models import Documento

from .models import Firma
from .pdf_capacitacion import bloque_firma, construir
from .pdf_registro import CHICO, GRIS, H, N, SUB, TITULO, _txt, guardar_contenido

CARPETA = ('PRP', 'Incidentes y hallazgos')


def _nombre(usuario):
    return usuario.get_full_name().strip() or usuario.username


def _momento(fecha):
    return f'{timezone.localtime(fecha):%d-%m-%Y %H:%M}'


def _parrafos(texto):
    # Un párrafo por línea: un texto largo se reparte entre páginas.
    return [Paragraph(_txt(linea), N) for linea in texto.splitlines() if linea.strip()] or [Paragraph('—', N)]


def generar_pdf(n):
    t, faena = n.trabajador, n.servicio
    firmas = {f.campo_id: f for f in Firma.objects.filter(negativa=n).select_related(
        'firmante_nomina', 'firmante_usuario__vinculo_empresa', 'capturada_por')}
    ficha = [
        ('Empresa', f'{n.empresa.razon_social} (RUT {n.empresa.rut})'),
        ('Faena', f'{faena.nombre} · mandante {faena.mandante or "—"}'),
        ('Trabajador', f'{t.nombre} · RUT {t.rut} · {t.cargo or "sin cargo"}'),
        ('Tarea', n.tarea),
        ('Fecha y hora', f'{n.fecha:%d-%m-%Y} a las {n.hora}'),
        ('Registrada por', f'{_nombre(n.registrada_por)} el {_momento(n.creada)}'),
        ('Resolución', n.get_resolucion_display().upper()),
        ('Resuelta por', f'{_nombre(n.resuelta_por)} el {_momento(n.resuelta_en)}'),
    ]
    tabla = Table([[Paragraph(f'<b>{a}</b>', N), Paragraph(_txt(b), N)] for a, b in ficha], colWidths=[4.2 * cm, 12.3 * cm])
    tabla.setStyle(TableStyle([('BACKGROUND', (0, 0), (0, -1), GRIS), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                               ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9d3da'))]))
    partes = [Paragraph('Negativa a realizar una tarea', TITULO), Paragraph(f'Registro N.º {n.id:06d}', SUB), Spacer(1, 8), tabla,
              Paragraph('Riesgo identificado por el trabajador', H), *_parrafos(n.riesgo),
              Paragraph('Evaluación del prevencionista', H), *_parrafos(n.evaluacion),
              Paragraph('Medidas', H), *_parrafos(n.medidas), Paragraph('Respaldos', H)]
    evidencias = list(n.evidencias.order_by('id'))
    for d in evidencias:
        partes += [Paragraph(_txt(d.nombre_original or d.nombre), N), Paragraph(f'SHA-256: {d.hash_sha256}', CHICO)]
    if not evidencias:
        partes.append(Paragraph('Sin fotos ni archivos.', N))
    partes += [bloque_firma('Firma del trabajador', firmas.get(Firma.TRABAJADOR)),
               bloque_firma('Firma del prevencionista', firmas.get(Firma.PREVENCIONISTA)), Spacer(1, 12),
               Paragraph('Firmas dibujadas en pantalla. El SHA-256 de este archivo y el de cada firma quedan registrados en '
                         f'SantiApp. Documento generado el {_momento(timezone.now())}.', CHICO)]
    return construir(partes, f'Negativa {n.id:06d}', f'negativa a realizar una tarea N.º {n.id:06d}')


def crear_documento(n, usuario):
    """Documento con el PDF. Sin tipo del catálogo ni obligatoriedad: no cuenta en el cumplimiento."""
    from .api import carpeta_de_empresa
    from .estados import recalcular
    documento = Documento.objects.create(
        carpeta=carpeta_de_empresa(n.empresa, *CARPETA), nombre=f'Negativa a realizar una tarea · {n.tarea}'[:180],
        tipo='Negativa', fecha_documento=n.fecha, fecha_carga=timezone.now(), cargado_por=usuario,
        trabajador=n.trabajador.nombre[:180], origen=Documento.Origen.FORMATO, obligatorio=False, servicio=n.servicio)
    documento.trabajadores.set([n.trabajador])
    recalcular(documento, usuario, 'negativa firmada', inicial=True)
    guardar_contenido(documento, f'negativa_{n.fecha:%Y%m%d}_{n.id:06d}.pdf', generar_pdf(n))
    return documento
