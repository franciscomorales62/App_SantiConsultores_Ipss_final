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
