from django.contrib.auth import get_user_model
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken

from .acceso_correo import _bitacora_acceso


class CierreSerializer(serializers.Serializer):
    refresh = serializers.CharField(max_length=2048)


class CerrarSesionView(APIView):
    """RF_01 (HR-06): cerrar sesión revoca el refresh token en el servidor (lista negra de simplejwt).

    No exige el token de acceso: la sesión se puede cerrar aunque ya haya vencido. Quien tiene el refresh
    token puede revocarlo; no sirve para nada más."""
    permission_classes = (AllowAny,)
    authentication_classes = ()

    def post(self, request):
        serializer = CierreSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            token = RefreshToken(serializer.validated_data['refresh'])
            token.blacklist()
        except TokenError:
            return Response({'detail': 'La sesión ya estaba cerrada o venció.'}, status=400)
        usuario = get_user_model().objects.filter(pk=token.get(api_settings.USER_ID_CLAIM)).first()
        if usuario is not None:
            _bitacora_acceso(usuario, 'LOGOUT', request)
        return Response(status=204)
