import logging
import os
from urllib.parse import urlencode, urlsplit

from django.conf import settings
from django.contrib.auth import get_user_model, password_validation
from django.contrib.auth.tokens import default_token_generator
from django.core import signing
from django.core.exceptions import ValidationError as ValidacionDjango
from django.core.mail import EmailMultiAlternatives, get_connection
from django.db import transaction
from django.utils.html import format_html
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from .acceso_correo import AccesoCorreoSerializer, _bitacora_acceso, cuentas_de_correo, opcion_de
from .models import ClaveInicial, IntentosAcceso
from .vinculos_empresa import correo_normalizado

AVISO = 'Si los datos coinciden con una cuenta habilitada, recibirás un enlace por correo.'
ENLACE_INVALIDO = 'El enlace es inválido o venció. Solicita uno nuevo.'
SELLO = 'santiapp.recuperacion.v1'
VIGENCIA_SEGUNDOS = 3600
logger = logging.getLogger(__name__)


class SolicitudSerializer(serializers.Serializer):
    email = serializers.EmailField()
    rut_empresa = serializers.CharField(required=False, allow_blank=True, max_length=20)


class EnlaceSerializer(serializers.Serializer):
    solicitud = serializers.CharField(max_length=1024)


class CambioSerializer(EnlaceSerializer):
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)


class LimiteSolicitudes(SimpleRateThrottle):
    scope = 'recuperacion_solicitud'
    rate = '5/hour'

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': self.get_ident(request)}


class LimiteCambios(LimiteSolicitudes):
    scope = 'recuperacion_confirmacion'
    rate = '20/hour'


def url_publica():
    base = os.environ.get('SANTIAPP_PUBLIC_URL') or getattr(settings, 'SANTIAPP_PUBLIC_URL', '')
    partes = urlsplit(base)
    local = partes.hostname in ('localhost', '127.0.0.1', '::1')
    valida = partes.scheme == 'https' or (local and partes.scheme == 'http')
    if not valida or not partes.hostname or partes.username or partes.password or partes.query or partes.fragment:
        raise ValueError('La URL pública de SantiApp no está configurada.')
    return base


def correo_saliente():
    host = os.environ.get('SANTIAPP_SMTP_HOST')
    if not host:
        return get_connection()
    transporte = os.environ.get('SANTIAPP_SMTP_TRANSPORTE', 'tls')
    remitente_local = urlsplit(url_publica()).hostname in ('localhost', '127.0.0.1', '::1')
    mailpit_local = (
        transporte == 'mailpit' and host == 'santiapp-mailpit' and remitente_local
        and not os.environ.get('SANTIAPP_SMTP_USUARIO')
        and not os.environ.get('SANTIAPP_SMTP_CLAVE')
    )
    if transporte not in ('tls', 'ssl') and not mailpit_local:
        raise ValueError('Transporte SMTP inválido.')
    return get_connection(
        backend='django.core.mail.backends.smtp.EmailBackend',
        host=host,
        port=int(os.environ.get('SANTIAPP_SMTP_PUERTO', '587' if transporte == 'tls' else '465')),
        username=os.environ.get('SANTIAPP_SMTP_USUARIO', ''),
        password=os.environ.get('SANTIAPP_SMTP_CLAVE', ''),
        use_tls=transporte == 'tls',
        use_ssl=transporte == 'ssl',
        timeout=8,
    )


def cuenta_habilitada(cuenta):
    vinculo = getattr(cuenta, 'vinculo_empresa', None)
    return cuenta.is_active and (vinculo is None or vinculo.empresa.activa)


def enlace_de(solicitud):
    """La app usa HashRouter: la ruta va después de '#/'."""
    return url_publica().rstrip('/') + '/#/restablecer?' + urlencode({'solicitud': solicitud})


def enviar_enlace(cuenta):
    solicitud = signing.dumps({
        'uid': str(cuenta.pk),
        'token': default_token_generator.make_token(cuenta),
    }, salt=SELLO)
    enlace = enlace_de(solicitud)
    # Una persona puede tener cuenta en varias empresas: cada correo indica de cuál es el enlace.
    empresa = opcion_de(cuenta)['empresa']
    conexion = correo_saliente()
    if getattr(conexion, 'stream', None) is not None:
        raise ValueError('La recuperación necesita un buzón de correo.')
    mensaje = EmailMultiAlternatives(
        f'Restablece tu contraseña de SantiApp · {empresa}',
        f'Cuenta: {empresa}\n\n'
        'Abre este enlace para elegir una contraseña nueva. Vence en una hora.\n\n'
        + enlace + '\n\nSi no pediste este cambio, puedes ignorar el correo.',
        os.environ.get('SANTIAPP_SMTP_REMITENTE') or settings.DEFAULT_FROM_EMAIL,
        [cuenta.email],
        connection=conexion,
    )
    mensaje.attach_alternative(
        format_html(
            '<div lang="es" style="font-family:Arial,sans-serif;color:#172338;line-height:1.5">'
            '<h1 style="font-size:22px">Restablece tu contraseña de SantiApp</h1>'
            '<p>Cuenta: <strong>{}</strong></p>'
            '<p>Usa el botón para elegir una contraseña nueva. El enlace vence en una hora.</p>'
            '<p><a href="{}" style="display:inline-block;padding:12px 20px;'
            'border-radius:6px;background-color:#1746b5;color:#ffffff;text-decoration:none;'
            'font-weight:bold">Restablecer contraseña</a></p>'
            '<p>Si no pediste este cambio, puedes ignorar el correo.</p>'
            '</div>',
            empresa,
            enlace,
        ),
        'text/html',
    )
    if mensaje.send() != 1:
        raise RuntimeError('El servicio de correo no aceptó el mensaje.')


class SolicitarRecuperacionView(APIView):
    permission_classes = (AllowAny,)
    authentication_classes = ()
    throttle_classes = (LimiteSolicitudes,)

    def post(self, request):
        serializer = SolicitudSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        datos = serializer.validated_data
        if datos.get('rut_empresa'):
            try:
                cuentas = [AccesoCorreoSerializer().buscar_usuario(datos)]
            except serializers.ValidationError:
                cuentas = []
        else:
            # RF_01 CA4: sin RUT, todas las cuentas de la persona (la interna de Santi y las de cada empresa
            # cliente). Cada una recibe su propio correo con su enlace.
            cuentas = cuentas_de_correo(correo_normalizado(datos['email']))
        for cuenta in cuentas:
            if cuenta is None or not cuenta_habilitada(cuenta):
                continue
            _bitacora_acceso(cuenta, 'SOLICITAR_RESTABLECER', request)
            try:
                enviar_enlace(cuenta)
            except Exception as error:
                # Sin URL pública o sin SMTP la respuesta no cambia (no revela si el correo existe): queda en el log.
                logger.error('No se pudo enviar el correo de recuperación de la cuenta %s: %s: %s',
                             cuenta.pk, type(error).__name__, error)
        # La respuesta es siempre la misma: no revela si el correo existe.
        return Response({'detail': AVISO}, status=202)


def cuenta_de_enlace(solicitud, bloquear=False):
    try:
        datos = signing.loads(solicitud, salt=SELLO, max_age=VIGENCIA_SEGUNDOS)
    except signing.BadSignature:
        return None
    usuarios = get_user_model().objects
    if bloquear:
        usuarios = usuarios.select_for_update()
    cuenta = usuarios.filter(pk=datos['uid']).first()
    if cuenta is None or not cuenta_habilitada(cuenta):
        return None
    if not default_token_generator.check_token(cuenta, datos['token']):
        return None
    return cuenta


class VerificarRecuperacionView(APIView):
    permission_classes = (AllowAny,)
    authentication_classes = ()
    throttle_classes = (LimiteCambios,)

    def post(self, request):
        serializer = EnlaceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if cuenta_de_enlace(serializer.validated_data['solicitud']) is None:
            return Response({'detail': ENLACE_INVALIDO}, status=400)
        return Response(status=204)


class CambiarClaveView(APIView):
    permission_classes = (AllowAny,)
    authentication_classes = ()
    throttle_classes = (LimiteCambios,)

    def post(self, request):
        serializer = CambioSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            cuenta = cuenta_de_enlace(serializer.validated_data['solicitud'], bloquear=True)
            if cuenta is None:
                return Response({'detail': ENLACE_INVALIDO}, status=400)
            clave = serializer.validated_data['password']
            try:
                password_validation.validate_password(clave, cuenta)
            except ValidacionDjango as error:
                raise serializers.ValidationError({'password': error.messages}) from error
            # Cambiar la clave invalida el enlace (el token depende de ella): es de un solo uso.
            cuenta.set_password(clave)
            cuenta.save(update_fields=['password'])
            # Quien recupera su clave queda desbloqueado y ya no usa la clave inicial.
            IntentosAcceso.objects.filter(usuario=cuenta).update(fallidos=0, bloqueado_hasta=None)
            ClaveInicial.objects.filter(usuario=cuenta).delete()
        _bitacora_acceso(cuenta, 'RESTABLECER_CLAVE', request)
        return Response({'detail': 'Contraseña actualizada.'})
