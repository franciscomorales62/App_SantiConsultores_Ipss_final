from django.db import transaction
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Empresa
from .permisos_empresa import (
    empresa_gerente, es_administrador_santi, roles_asignables, usuarios_visibles,
)
from django.contrib.auth import get_user_model
from rest_framework.generics import ListCreateAPIView
from rest_framework.permissions import (
    IsAuthenticated,
    BasePermission,
)

from .serializers import (
    UsuarioSerializer,
    CrearUsuarioSerializer,
)

User = get_user_model()


class EsAdministradorSantiApp(BasePermission):
    def has_permission(self, request, view):
        return es_administrador_santi(request.user)


class PuedeGestionarUsuarios(BasePermission):
    def has_permission(self, request, view):
        return es_administrador_santi(request.user) or empresa_gerente(request.user) is not None


class ContextoUsuariosView(APIView):
    permission_classes = (IsAuthenticated, PuedeGestionarUsuarios)

    def get(self, request):
        admin = es_administrador_santi(request.user)
        empresa = None if admin else empresa_gerente(request.user)
        if not admin and empresa is None:
            raise PermissionDenied('Tu empresa no está disponible.')
        empresas = Empresa.objects.values('id', 'razon_social', 'activa')
        return Response({
            'roles_creacion': roles_asignables(request.user),
            'empresa_fija': empresa.pk if empresa else None,
            'empresas': list(empresas if admin else empresas.filter(pk=empresa.pk)),
            'admin_santi': admin,
        })


class ListaUsuariosView(ListCreateAPIView):
    permission_classes = [
        IsAuthenticated,
        PuedeGestionarUsuarios,
    ]

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return CrearUsuarioSerializer
        return UsuarioSerializer

    def get_queryset(self):
        usuarios = (
            User.objects
            .prefetch_related('groups')
            .select_related('vinculo_empresa__empresa')
            .order_by('id')
        )
        return usuarios_visibles(usuarios, self.request.user)


from rest_framework.generics import RetrieveUpdateAPIView
from .serializers import EditarUsuarioSerializer


class DetalleUsuarioView(RetrieveUpdateAPIView):
    @transaction.atomic
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)
    serializer_class = EditarUsuarioSerializer

    permission_classes = [
        IsAuthenticated,
        PuedeGestionarUsuarios,
    ]

    http_method_names = [
        'get',
        'patch',
        'head',
        'options',
    ]

    def get_queryset(self):
        usuarios = (
            User.objects
            .prefetch_related('groups')
            .select_related('vinculo_empresa__empresa')
            .order_by('id')
        )

        usuarios = usuarios_visibles(usuarios, self.request.user)
        if self.request.method == 'PATCH':
            return usuarios.select_for_update(of=('self',))
        return usuarios
