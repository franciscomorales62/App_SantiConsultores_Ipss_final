from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permisos_empresa import ROLES_CLIENTE, SUPER_ADMIN, empresa_gerente, es_administrador_santi


class SesionView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        cuenta = request.user
        vinculo = getattr(cuenta, 'vinculo_empresa', None)
        if not cuenta.is_active or (vinculo is not None and not vinculo.empresa.activa):
            raise PermissionDenied('La cuenta no está habilitada.')

        admin = es_administrador_santi(cuenta)
        es_gerente = not admin and empresa_gerente(cuenta) is not None
        grupos = set(cuenta.groups.values_list('name', flat=True))
        if admin:
            rol = SUPER_ADMIN
        else:
            rol = next((nombre for nombre in ROLES_CLIENTE if nombre in grupos), None)
        secciones = ['Inicio']
        if admin or es_gerente:
            secciones.append('Usuarios')
        if admin:
            secciones.extend(('Profesionales', 'Empresas'))
        if admin or es_gerente:
            secciones.append('Documentos')
        return Response({
            'secciones': secciones,
            'rol': rol,
            'inicio': 'Usuarios' if es_gerente else 'Inicio',
            'admin_santi': admin,
            'puede_gestionar_usuarios': admin or es_gerente,
            'debe_cambiar_clave': hasattr(cuenta, 'clave_inicial'),
        })


# Código de rol que usa el frontend (pauta SC-PAU-APP-01).
CODIGO_ROL = {
    'Super administrador': 'SUPER_ADMIN', 'Administrador del cliente': 'ADMIN_CLIENTE', 'Supervisor': 'SUPERVISOR',
    'Prevencionista': 'PREVENCIONISTA', 'Trabajador': 'TRABAJADOR', 'Revisor': 'REVISOR',
}


from .empresas import EmpresaSerializer  # noqa: E402


def empresas_disponibles(request):
    from django.contrib.auth import get_user_model

    from .acceso_correo import opcion_de, seleccion_de
    ids = (request.auth or {}).get('cuentas', [request.user.pk]) if hasattr(request.auth, 'get') else [request.user.pk]
    cuentas = get_user_model().objects.filter(pk__in=ids, is_active=True).select_related('vinculo_empresa__empresa')
    actual = seleccion_de(request.user)
    return [{**opcion_de(u), 'actual': seleccion_de(u) == actual} for u in cuentas
            if not hasattr(u, 'vinculo_empresa') or u.vinculo_empresa.empresa.activa]


def faenas_de(cuenta, rol, vinculo):
    """IDs de las faenas activas donde la cuenta registra: las asignadas al supervisor; todas las de la empresa
    para el administrador del cliente y el prevencionista; ninguna para los demás roles."""
    from operacion.models import Servicio

    from .permisos_empresa import GERENTE, PREVENCIONISTA, SUPERVISOR
    activas = Servicio.objects.filter(activa=True).order_by('id')
    if rol == SUPERVISOR:
        return list(activas.filter(asignaciones__usuario=cuenta).values_list('id', flat=True))
    if rol in (GERENTE, PREVENCIONISTA) and vinculo is not None:
        return list(activas.filter(empresa=vinculo.empresa).values_list('id', flat=True))
    return []


class YoView(APIView):
    """Datos de la cuenta que inició sesión, con la forma `Usuario` del contrato frontend–backend."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        from .permisos_empresa import rol_de
        cuenta = request.user
        vinculo = getattr(cuenta, 'vinculo_empresa', None)
        if not cuenta.is_active or (vinculo is not None and not vinculo.empresa.activa):
            raise PermissionDenied('La cuenta no está habilitada.')
        rol = rol_de(cuenta)
        if rol is None:
            raise PermissionDenied('La cuenta no tiene un rol asignado.')
        servicios = faenas_de(cuenta, rol, vinculo)
        return Response({
            'id': cuenta.pk, 'nombre': cuenta.get_full_name().strip() or cuenta.username, 'correo': cuenta.email,
            'rol': CODIGO_ROL[rol], 'empresa_id': vinculo.empresa_id if vinculo else None,
            'rut': vinculo.rut if vinculo else None, 'activo': cuenta.is_active,
            'debe_cambiar_clave': hasattr(cuenta, 'clave_inicial'),
            # La empresa propia: /api/empresas/ queda solo para el super administrador (matriz RF_02).
            'empresa': EmpresaSerializer(vinculo.empresa).data if vinculo else None,
            # Empresas a las que puede cambiar sin reingresar la contraseña (menú "Cambiar empresa").
            'empresas_disponibles': empresas_disponibles(request),
            # RF_02 CA4: faenas activas donde registra. El supervisor, solo las asignadas.
            'servicios': servicios,
            'servicio_id': servicios[0] if len(servicios) == 1 else None,
        })
