"""Clave inicial de las cuentas nuevas y cambio obligatorio (pedido del equipo, 29-11-2026).

El administrador crea la cuenta sin contraseña: queda con CLAVE_INICIAL y una marca
ClaveInicial. Mientras exista la marca, /auth/sesion/ responde debe_cambiar_clave=true y el
frontend obliga a elegir una nueva, que sí debe cumplir la política de claves (RNF_04).
"""
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as ErrorDjango
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

CLAVE_INICIAL = '1234'


class CambiarClaveSerializer(serializers.Serializer):
    clave_actual = serializers.CharField(write_only=True)
    clave_nueva = serializers.CharField(write_only=True)

    def validate(self, attrs):
        usuario = self.context['request'].user
        if not usuario.check_password(attrs['clave_actual']):
            raise serializers.ValidationError({'clave_actual': 'La contraseña actual no es correcta.'})
        if attrs['clave_nueva'] == CLAVE_INICIAL or attrs['clave_nueva'] == attrs['clave_actual']:
            raise serializers.ValidationError({'clave_nueva': 'Elige una contraseña distinta de la actual.'})
        try:
            validate_password(attrs['clave_nueva'], usuario)
        except ErrorDjango as error:
            raise serializers.ValidationError({'clave_nueva': list(error.messages)})
        return attrs


class CambiarClaveView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        datos = CambiarClaveSerializer(data=request.data, context={'request': request})
        datos.is_valid(raise_exception=True)
        from .acceso_correo import cuentas_de_correo
        from .models import ClaveInicial
        # Una persona = una contraseña: se actualizan también sus cuentas en otras empresas con la misma clave.
        vinculo = getattr(request.user, 'vinculo_empresa', None)
        correo = (vinculo.correo if vinculo else request.user.email) or ''
        cuentas = {request.user.pk: request.user}
        for u in cuentas_de_correo(correo.lower()) if correo else []:
            if u.check_password(datos.validated_data['clave_actual']):
                cuentas[u.pk] = u
        for u in cuentas.values():
            u.set_password(datos.validated_data['clave_nueva'])
            u.save(update_fields=['password'])
        ClaveInicial.objects.filter(usuario__in=cuentas.values()).delete()
        return Response(status=204)
