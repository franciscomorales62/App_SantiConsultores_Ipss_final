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

from .acceso_correo import AccesoCorreoSerializer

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


def enviar_enlace(cuenta):
    solicitud = signing.dumps({
        'uid': str(cuenta.pk),
        'token': default_token_generator.make_token(cuenta),
    }, salt=SELLO)
    enlace = url_publica() + '#restablecer?' + urlencode({'solicitud': solicitud})
    conexion = correo_saliente()
    if getattr(conexion, 'stream', None) is not None:
        raise ValueError('La recuperación necesita un buzón de correo.')
    mensaje = EmailMultiAlternatives(
        'Restablece tu contraseña de SantiApp',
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
            '<p>Usa el botón para elegir una contraseña nueva. El enlace vence en una hora.</p>'
            '<p><a href="{}" style="display:inline-block;padding:12px 20px;'
            'border-radius:6px;background-color:#1746b5;color:#ffffff;text-decoration:none;'
            'font-weight:bold">Restablecer contraseña</a></p>'
            '<p>Si no pediste este cambio, puedes ignorar el correo.</p>'
            '</div>',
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
        try:
            cuenta = AccesoCorreoSerializer().buscar_usuario(serializer.validated_data)
        except serializers.ValidationError:
            cuenta = None
        if cuenta is not None and cuenta_habilitada(cuenta):
            try:
                enviar_enlace(cuenta)
            except Exception as error:
                logger.error('Falló el envío de recuperación (%s).', type(error).__name__)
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
            cuenta.set_password(clave)
            cuenta.save(update_fields=['password'])
        return Response({'detail': 'Contraseña actualizada.'})
