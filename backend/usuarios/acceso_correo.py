from datetime import timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import APIException, AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import IntentosAcceso
from .vinculos_empresa import correo_normalizado, normalizar_rut


MENSAJE = 'Credenciales no válidas.'
SANTI = 'SANTI'  # selección de la cuenta interna de Santi Consultores (sin empresa cliente)


class ElegirEmpresa(APIException):
    """La persona tiene cuenta en varias empresas con esta contraseña: debe elegir una."""
    status_code = 409
    default_code = 'elegir_empresa'


def seleccion_de(usuario):
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    return vinculo.empresa.rut if vinculo else SANTI


def opcion_de(usuario):
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    return {'seleccion': seleccion_de(usuario),
            'empresa': vinculo.empresa.razon_social if vinculo else 'Santi Consultores',
            'rut': vinculo.empresa.rut if vinculo else ''}


def cuentas_de_correo(correo):
    """Todas las cuentas activas de una persona: la interna de Santi y las de cada empresa cliente."""
    from django.db.models import Q
    usuarios = get_user_model().objects.select_related('vinculo_empresa__empresa')
    return list(usuarios.filter(
        Q(email__iexact=correo, vinculo_empresa__isnull=True)
        | Q(vinculo_empresa__correo=correo, vinculo_empresa__empresa__activa=True)
    ).filter(is_active=True).order_by('pk'))


def agregar_cuentas(token, ids):
    """Las cuentas verificadas con la contraseña viajan en el token: permiten cambiar de empresa sin reingresarla."""
    token['cuentas'] = sorted(set(ids))
    return token
LIMITE_INTENTOS = 5
DURACION_BLOQUEO = timedelta(minutes=15)


class AccesoCorreoSerializer(TokenObtainPairSerializer):
    email = serializers.EmailField(required=False, write_only=True)
    rut_empresa = serializers.CharField(required=False, allow_blank=True, max_length=20, write_only=True)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields[self.username_field].required = False

    def elegir_por_clave(self, correo, clave):
        """Sin RUT: entra directo si la contraseña calza con una sola cuenta; si calza con varias, pide elegir."""
        candidatas = cuentas_de_correo(correo)
        if len(candidatas) <= 1:
            return candidatas[0] if candidatas else None
        ahora = timezone.now()
        validas = [u for u in candidatas if check_password(clave, u.password)
                   and not IntentosAcceso.objects.filter(usuario=u, bloqueado_hasta__gt=ahora).exists()]
        if len(validas) > 1:
            raise ElegirEmpresa({'detail': 'Elige la empresa a la que quieres ingresar.', 'codigo': 'elegir_empresa',
                                 'empresas': [opcion_de(u) for u in validas]})
        # Una sola (o ninguna) coincide: sigue el flujo normal, que cuenta intentos y bloquea.
        return validas[0] if validas else candidatas[0]

    def buscar_usuario(self, attrs):
        usuarios = get_user_model().objects.select_related('vinculo_empresa__empresa')
        correo = correo_normalizado(attrs.get('email'))
        rut = attrs.get('rut_empresa')
        if correo:
            if rut:
                if rut.strip().upper() == SANTI:
                    return usuarios.filter(email__iexact=correo, vinculo_empresa__isnull=True).first()
                rut = normalizar_rut(rut)
                return usuarios.filter(
                    vinculo_empresa__correo=correo,
                    vinculo_empresa__empresa__rut=rut,
                    vinculo_empresa__empresa__activa=True,
                ).first()
            if 'password' not in attrs:
                # Sin contraseña (recuperación de clave): solo una cuenta interna inequívoca.
                internos = list(usuarios.filter(email__iexact=correo, vinculo_empresa__isnull=True).order_by('pk')[:2])
                return internos[0] if len(internos) == 1 else None
            return self.elegir_por_clave(correo, attrs['password'])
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
            _bitacora_acceso(usuario, 'BLOQUEO', self.context.get('request'))
            raise AuthenticationFailed({
                'detail': 'Cuenta bloqueada temporalmente.',
                'codigo': 'cuenta_bloqueada',
            })

        if tokens is None:
            _bitacora_acceso(usuario, 'BLOQUEO' if bloqueo_confirmado else 'INGRESO_FALLIDO', self.context.get('request'))
            raise AuthenticationFailed(MENSAJE)
        _bitacora_acceso(usuario, 'INGRESO', self.context.get('request'))
        # Cuentas de la misma persona (mismo correo y misma contraseña): podrá cambiar de empresa sin reingresar.
        correo = correo_normalizado(attrs.get('email'))
        ids = [usuario.pk]
        if correo:
            ids += [u.pk for u in cuentas_de_correo(correo) if check_password(attrs['password'], u.password)]
        refresh = agregar_cuentas(RefreshToken.for_user(usuario), ids)
        return {'refresh': str(refresh), 'access': str(refresh.access_token)}


class CambiarEmpresaView(APIView):
    """Cambia la sesión a otra empresa de la misma persona, sin volver a pedir la contraseña."""
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        permitidas = set((request.auth or {}).get('cuentas', [request.user.pk]))
        seleccion = str(request.data.get('seleccion', '')).strip()
        destino = next((u for u in get_user_model().objects.filter(pk__in=permitidas, is_active=True)
                        .select_related('vinculo_empresa__empresa') if seleccion_de(u) == seleccion
                        and (not hasattr(u, 'vinculo_empresa') or u.vinculo_empresa.empresa.activa)), None)
        if destino is None:
            raise AuthenticationFailed('No tienes acceso a esa empresa.')
        refresh = agregar_cuentas(RefreshToken.for_user(destino), permitidas)
        return Response({'access': str(refresh.access_token), 'refresh': str(refresh)})


class AccesoCorreoView(TokenObtainPairView):
    serializer_class = AccesoCorreoSerializer


def _bitacora_acceso(usuario, accion, request=None):
    """RF_12: registra ingresos, fallos y bloqueos en la bitácora inmodificable."""
    from operacion.models import Bitacora
    from operacion.api import CODIGO_ROL
    from usuarios.permisos_empresa import empresa_usuario, rol_de
    try:
        Bitacora.objects.create(
            empresa=empresa_usuario(usuario), usuario=usuario,
            usuario_nombre=usuario.get_full_name().strip() or usuario.username, rol=CODIGO_ROL.get(rol_de(usuario), ''), accion=accion, objeto='sesion',
            objeto_id=str(usuario.pk), ip=request.META.get('REMOTE_ADDR') if request else None)
    except Exception:  # pragma: no cover
        pass
