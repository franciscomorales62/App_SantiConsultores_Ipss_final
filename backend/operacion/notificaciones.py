"""Avisos dentro de la app (`Notificacion`) y por correo. HR-14: AST NO APTO al prevencionista (RF_08 CA5).

Decisión de la clienta (17-12-2026): si cualquier ítem crítico de la verificación del AST se responde No, todo el
AST queda NO APTO y la tarea no se inicia hasta corregirlo. Se avisa a cada prevencionista activo de la empresa,
dentro de la app y, si hay SMTP, por correo. El aviso destaca si el ítem en No fue la pregunta de aptitud.
"""
import logging
import os

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import EmailMessage
from django.db import transaction
from django.utils import timezone

from usuarios.permisos_empresa import PREVENCIONISTA
from usuarios.recuperacion_clave import cuenta_habilitada

from .models import Bitacora, Notificacion
from .reglas import es_pregunta_aptitud

logger = logging.getLogger(__name__)


def notificacion_json(n):
    return {'id': n.id, 'tipo': n.tipo, 'mensaje': n.mensaje, 'registro_id': n.registro_id,
            'documento_id': n.documento_id, 'leida': n.leida, 'creada': timezone.localtime(n.creada).isoformat()}


def prevencionistas_de(empresa):
    cuentas = (get_user_model().objects
               .filter(groups__name=PREVENCIONISTA, vinculo_empresa__empresa=empresa, is_active=True)
               .select_related('vinculo_empresa__empresa').distinct())
    return [c for c in cuentas if cuenta_habilitada(c)]


def mensaje_no_apto(registro, criticos):
    faena = registro.servicio.nombre if registro.servicio_id else 'sin faena'
    quien = registro.usuario.get_full_name().strip() or registro.usuario.username
    cuando = timezone.localtime(registro.creado).strftime('%d-%m-%Y %H:%M')
    aptitud = ('Un trabajador declaró NO estar en condiciones para trabajar (fatiga, alcohol o drogas). '
               if any(es_pregunta_aptitud(i) for i in criticos) else '')
    return (f'AST NO APTO en {faena} el {cuando}, registrado por {quien}. {aptitud}'
            f'Ítems en No: {"; ".join(criticos)}. La tarea no se inicia hasta corregirlo.')


def enviar_correos(destinos, asunto, texto, empresa):
    """Envía un correo a cada cuenta con dirección. Sin SMTP o si falla: log y bitácora, sin interrumpir."""
    from .avisos import anotar, smtp_disponible  # mismo SMTP que los avisos de vencimiento (HR-12)

    destinos = [c for c in destinos if c.email]
    if not destinos:
        return 0
    try:
        conexion = smtp_disponible()
    except ValueError as e:
        conexion, motivo = None, str(e)
    else:
        motivo = 'el correo SMTP no está configurado'
    if conexion is None:
        logger.warning('Aviso por correo sin enviar (%s): %s', asunto, motivo)
        anotar(f'Aviso "{asunto}" sin enviar por correo: {motivo}. Queda en los avisos de la app.', empresa,
               objeto='correo')
        return 0
    enviados = 0
    remitente = os.environ.get('SANTIAPP_SMTP_REMITENTE') or settings.DEFAULT_FROM_EMAIL
    for cuenta in destinos:
        try:
            if EmailMessage(asunto, texto, remitente, [cuenta.email], connection=conexion).send() == 1:
                enviados += 1
        except Exception as e:  # un fallo no detiene los demás correos
            logger.exception('No se pudo enviar el aviso a la cuenta %s', cuenta.pk)
            anotar(f'No se pudo enviar "{asunto}" a {cuenta.email}: {e}.', empresa, objeto='correo')
    return enviados


def avisar_no_apto(registro, criticos):
    """Crea un aviso NO_APTO para cada prevencionista activo de la empresa del registro y programa el correo para
    cuando se confirme la transacción. Devuelve las cuentas avisadas."""
    destinos = prevencionistas_de(registro.empresa)
    mensaje = mensaje_no_apto(registro, criticos)
    Notificacion.objects.bulk_create([
        Notificacion(usuario=c, empresa=registro.empresa, tipo=Notificacion.Tipo.NO_APTO, mensaje=mensaje,
                     registro=registro, documento=registro.documento) for c in destinos])
    if not destinos:
        Bitacora.objects.create(empresa=registro.empresa, usuario_nombre='Sistema', accion='NO_APTO', objeto='registro',
                                objeto_id=str(registro.pk), detalle='Sin prevencionista activo en la empresa: '
                                                                    'el aviso NO APTO no tiene destinatario.')
    faena = registro.servicio.nombre if registro.servicio_id else 'sin faena'
    asunto = f'SantiApp · AST NO APTO · {faena}'
    texto = mensaje + '\n\nRevisa el registro en SantiApp (Registros).'
    transaction.on_commit(lambda: enviar_correos(destinos, asunto, texto, registro.empresa))
    return destinos
