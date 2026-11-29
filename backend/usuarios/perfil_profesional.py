from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import PerfilProfesional
from .permisos_empresa import SUPER_ADMIN
from .serializers import capacidades_usuario
from .views import EsAdministradorSantiApp


class PerfilProfesionalSerializer(serializers.ModelSerializer):
    class Meta:
        model = PerfilProfesional
        fields = ('especialidad', 'telefono_laboral')


class PerfilProfesionalView(APIView):
    permission_classes = (IsAuthenticated, EsAdministradorSantiApp)

    def buscar_profesional(self, pk, bloquear=False):
        usuarios = get_user_model().objects.filter(groups__name=SUPER_ADMIN)
        if bloquear:
            usuarios = usuarios.select_for_update()
        return get_object_or_404(usuarios, pk=pk)

    def get(self, request, pk):
        usuario = self.buscar_profesional(pk)
        perfil = PerfilProfesional.objects.filter(usuario=usuario).first()
        datos = PerfilProfesionalSerializer(perfil or PerfilProfesional()).data
        return Response({
            **datos,
            'puede_editar': capacidades_usuario(request.user, usuario)['editar'],
        })

    @transaction.atomic
    def patch(self, request, pk):
        usuario = self.buscar_profesional(pk, bloquear=True)
        if not capacidades_usuario(request.user, usuario)['editar']:
            raise PermissionDenied('Tu cuenta no tiene permiso para editar esta ficha.')

        perfil = PerfilProfesional.objects.filter(usuario=usuario).first()
        serializer = PerfilProfesionalSerializer(perfil, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data:
            perfil = serializer.save(usuario=usuario)
        datos = PerfilProfesionalSerializer(perfil or PerfilProfesional()).data
        return Response({**datos, 'puede_editar': True})
