from datetime import timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import IntentosAcceso
from .vinculos_empresa import correo_normalizado, normalizar_rut


MENSAJE = 'Credenciales no válidas.'
LIMITE_INTENTOS = 5
DURACION_BLOQUEO = timedelta(minutes=15)


class AccesoCorreoSerializer(TokenObtainPairSerializer):
    email = serializers.EmailField(required=False, write_only=True)
    rut_empresa = serializers.CharField(required=False, allow_blank=True, max_length=20, write_only=True)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields[self.username_field].required = False

    def buscar_usuario(self, attrs):
        usuarios = get_user_model().objects.select_related('vinculo_empresa__empresa')
        correo = correo_normalizado(attrs.get('email'))
        rut = attrs.get('rut_empresa')
        if correo:
            if rut:
                rut = normalizar_rut(rut)
                return usuarios.filter(
                    vinculo_empresa__correo=correo,
                    vinculo_empresa__empresa__rut=rut,
                    vinculo_empresa__empresa__activa=True,
                ).first()
            internos = list(usuarios.filter(
                email__iexact=correo, vinculo_empresa__isnull=True,
            ).order_by('pk')[:2])
            return internos[0] if len(internos) == 1 else None
        if rut or not attrs.get(self.username_field):
            return None
        usuario = usuarios.filter(**{self.username_field: attrs[self.username_field]}).first()
        vinculo = getattr(usuario, 'vinculo_empresa', None)
        if vinculo and not vinculo.empresa.activa:
            return None
        return usuario

    def validate(self, attrs):
        try:
            usuario = self.buscar_usuario(attrs)
        except serializers.ValidationError:
            usuario = None
        if usuario is None:
            # Ejecutar el hasher también cuando no hay una cuenta coincidente.
            get_user_model()().set_password(attrs['password'])
            raise AuthenticationFailed(MENSAJE)
        tokens = None
        bloqueo_confirmado = False
        with transaction.atomic():
            intentos, _ = IntentosAcceso.objects.select_for_update().get_or_create(usuario=usuario)
            ahora = timezone.now()
            if intentos.bloqueado_hasta and intentos.bloqueado_hasta > ahora:
                clave_correcta = check_password(
                    attrs['password'], usuario.password
                )
                bloqueo_confirmado = (
                    usuario.is_active and clave_correcta
                )
            else:
                if intentos.bloqueado_hasta:
                    intentos.fallidos = 0
                    intentos.bloqueado_hasta = None
                try:
                    tokens = super().validate({
                        self.username_field: getattr(usuario, self.username_field),
                        'password': attrs['password'],
                    })
                except AuthenticationFailed:
                    intentos.fallidos += 1
                    if intentos.fallidos >= LIMITE_INTENTOS:
                        intentos.bloqueado_hasta = timezone.now() + DURACION_BLOQUEO
                else:
                    intentos.fallidos = 0
                intentos.save(update_fields=['fallidos', 'bloqueado_hasta'])

        if bloqueo_confirmado:
            raise AuthenticationFailed({
                'detail': 'Cuenta bloqueada temporalmente.',
                'codigo': 'cuenta_bloqueada',
            })

        if tokens is None:
            raise AuthenticationFailed(MENSAJE)
        return tokens


class AccesoCorreoView(TokenObtainPairView):
    serializer_class = AccesoCorreoSerializer
