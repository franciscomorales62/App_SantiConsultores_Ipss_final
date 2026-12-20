"""RF_07 CA5 (HR-12): aviso por correo de los documentos por vencer (15 días antes).

Decisión de la clienta (17-12-2026): el aviso lo recibe quien creó la tarea de la faena que exige el documento
(normalmente el supervisor, HR-27). Lo ejecuta `tareas_diarias` cada mañana, después del vencimiento automático.

Reglas:
- Se avisa de los documentos `POR_VENCER` (vencen entre hoy y hoy + 15) de empresas activas.
- Destinatarios: el `creada_por` de cada tarea vigente de la faena del documento que exige su tipo, si su cuenta
  está activa, tiene correo y ve el documento.
- Sin tarea que lo exija (o sin faena): no hay correo. Queda una sola vez en la bitácora y el "por vencer" se ve en
  las alertas de la app. Regla por defecto, a confirmar con la clienta (D-03).
- Un correo por destinatario y ejecución, con la lista de sus documentos. Cada documento se avisa una sola vez a
  cada destinatario (`AvisoVencimiento`); si cambia la fecha de vencimiento, se avisa de nuevo.
- Sin SMTP configurado o si el envío falla: no se marca nada como avisado (se reintenta al día siguiente), y queda
  en el log y en la bitácora sin romper el comando.
"""
import logging
import os
from collections import defaultdict
from datetime import timedelta

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.db.models import Q
from django.utils.html import format_html, format_html_join

from usuarios.acceso_correo import opcion_de
from usuarios.models import Documento
from usuarios.recuperacion_clave import correo_saliente, cuenta_habilitada, url_publica

from .estados import DIAS_AVISO
from .models import AvisoVencimiento, Bitacora, TareaProgramada

logger = logging.getLogger(__name__)
SISTEMA = 'Sistema (tareas diarias)'
ACCION = 'AVISO_VENCIMIENTO'


def anotar(detalle, empresa=None, objeto='documento', objeto_id=''):
    Bitacora.objects.create(empresa=empresa, usuario=None, usuario_nombre=SISTEMA, accion=ACCION, objeto=objeto,
                            objeto_id=str(objeto_id), detalle=detalle)


def empresa_de(doc):
    return doc.carpeta.departamento.empresa


def destinatarios_de(doc, hoy):
    """Creadores de las tareas vigentes de la faena del documento que exigen su tipo y pueden verlo."""
    from .api import documentos_visibles  # evita una importación circular

    if not doc.servicio_id or not doc.tipo_documento_id:
        return []
    tareas = (TareaProgramada.objects
              .filter(servicio_id=doc.servicio_id, documentos_requeridos=doc.tipo_documento_id,
                      creada_por__isnull=False, creada_por__is_active=True)
              .filter(Q(fecha_fin__isnull=True) | Q(fecha_fin__gte=hoy))
              .select_related('creada_por'))
    cuentas = {t.creada_por_id: t.creada_por for t in tareas}
    return [c for c in cuentas.values()
            if c.email and cuenta_habilitada(c) and documentos_visibles(c).filter(pk=doc.pk).exists()]


def smtp_disponible():
    """Conexión de correo lista para enviar, o None si no hay SMTP configurado."""
    if not os.environ.get('SANTIAPP_SMTP_HOST') and settings.EMAIL_BACKEND == 'django.core.mail.backends.smtp.EmailBackend':
        return None
    conexion = correo_saliente()
    if getattr(conexion, 'stream', None) is not None:  # el backend de consola no es un buzón
        return None
    return conexion


def linea(doc, hoy):
    dias = (doc.fecha_vencimiento - hoy).days
    cuando = 'vence hoy' if dias == 0 else 'vence mañana' if dias == 1 else f'vence en {dias} días'
    tipo = doc.tipo_documento.nombre if doc.tipo_documento_id else doc.tipo
    return (doc.nombre, tipo, doc.servicio.nombre, doc.fecha_vencimiento.strftime('%d-%m-%Y'), cuando)


def enviar_correo(cuenta, docs, hoy, conexion):
    empresa = opcion_de(cuenta)['empresa']
    filas = [linea(d, hoy) for d in sorted(docs, key=lambda d: (d.fecha_vencimiento, d.nombre))]
    try:
        enlace = url_publica().rstrip('/') + '/#/documentos'
    except ValueError:
        enlace = ''
    texto = (f'Cuenta: {empresa}\n\nEstos documentos vencen en los próximos {DIAS_AVISO} días. '
             'Los exige una tarea que programaste:\n\n'
             + '\n'.join(f'- {n} ({t}) · faena {s} · {c} ({f})' for n, t, s, f, c in filas)
             + (f'\n\nRevísalos en SantiApp: {enlace}' if enlace else ''))
    mensaje = EmailMultiAlternatives(
        f'SantiApp · {len(filas)} documento(s) por vencer · {empresa}', texto,
        os.environ.get('SANTIAPP_SMTP_REMITENTE') or settings.DEFAULT_FROM_EMAIL, [cuenta.email], connection=conexion)
    mensaje.attach_alternative(format_html(
        '<div lang="es" style="font-family:Arial,sans-serif;color:#172338;line-height:1.5">'
        '<h1 style="font-size:20px">Documentos por vencer</h1><p>Cuenta: <strong>{}</strong></p>'
        '<p>Estos documentos vencen en los próximos {} días. Los exige una tarea que programaste:</p><ul>{}</ul>{}</div>',
        empresa, DIAS_AVISO,
        format_html_join('', '<li><strong>{}</strong> ({}) · faena {} · {} ({})</li>', filas),
        format_html('<p><a href="{}">Revisarlos en SantiApp</a></p>', enlace) if enlace else ''), 'text/html')
    if mensaje.send() != 1:
        raise RuntimeError('El servicio de correo no aceptó el mensaje.')


def enviar_avisos(hoy):
    """Envía los avisos pendientes del día. Devuelve cuántos correos se enviaron."""
    limite = hoy + timedelta(days=DIAS_AVISO)
    docs = (Documento.objects
            .filter(estado=Documento.Estado.POR_VENCER, fecha_vencimiento__gte=hoy, fecha_vencimiento__lte=limite,
                    carpeta__departamento__empresa__activa=True)
            .select_related('servicio', 'tipo_documento', 'carpeta__departamento__empresa'))
    pendientes = defaultdict(list)
    for doc in docs:
        avisados = set(AvisoVencimiento.objects.filter(documento=doc, fecha_vencimiento=doc.fecha_vencimiento)
                       .values_list('destinatario_id', flat=True))
        destinatarios = destinatarios_de(doc, hoy)
        if not destinatarios:
            if None not in avisados:
                with transaction.atomic():
                    AvisoVencimiento.objects.create(documento=doc, fecha_vencimiento=doc.fecha_vencimiento)
                    motivo = 'no tiene faena' if not doc.servicio_id else 'ninguna tarea de su faena exige este tipo'
                    anotar(f'"{doc.nombre}" vence el {doc.fecha_vencimiento.isoformat()}: sin aviso por correo '
                           f'({motivo}). Se ve en las alertas de la app.', empresa_de(doc), objeto_id=doc.pk)
            continue
        for cuenta in destinatarios:
            if cuenta.pk not in avisados:
                pendientes[cuenta].append(doc)
    if not pendientes:
        return 0

    try:
        conexion = smtp_disponible()
    except ValueError as e:
        conexion, motivo = None, str(e)
    else:
        motivo = 'el correo SMTP no está configurado'
    if conexion is None:
        total = sum(len(d) for d in pendientes.values())
        logger.warning('Avisos de vencimiento sin enviar (%s): %s', total, motivo)
        anotar(f'{total} aviso(s) de vencimiento sin enviar: {motivo}. Se reintenta mañana.', objeto='correo')
        return 0

    enviados = 0
    for cuenta, lista in pendientes.items():
        try:
            enviar_correo(cuenta, lista, hoy, conexion)
        except Exception as e:  # un fallo no detiene los demás avisos ni el comando
            logger.exception('No se pudo enviar el aviso de vencimiento a la cuenta %s', cuenta.pk)
            anotar(f'No se pudo enviar el aviso de {len(lista)} documento(s) a {cuenta.email}: {e}. Se reintenta mañana.',
                   empresa_de(lista[0]), objeto='correo')
            continue
        enviados += 1
        with transaction.atomic():
            for doc in lista:
                AvisoVencimiento.objects.create(documento=doc, fecha_vencimiento=doc.fecha_vencimiento,
                                                destinatario=cuenta, correo=cuenta.email)
                anotar(f'Aviso de vencimiento de "{doc.nombre}" ({doc.fecha_vencimiento.isoformat()}) enviado a '
                       f'{cuenta.get_full_name().strip() or cuenta.username} <{cuenta.email}>.',
                       empresa_de(doc), objeto_id=doc.pk)
    return enviados
