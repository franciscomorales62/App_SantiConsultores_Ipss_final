from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import transaction
from rest_framework import serializers

from .models import Empresa
from .permisos_empresa import (
    ROLES, ROLES_CLIENTE, SUPER_ADMIN, empresa_gerente, es_administrador_santi,
    gerente_puede_editar, roles_asignables,
)
from .clave_inicial import CLAVE_INICIAL
from .models import ClaveInicial
from .vinculos_empresa import (
    datos_vinculo, guardar_vinculo, normalizar_rut, validar_identidad_empresa, validar_vinculo,
)

User = get_user_model()


class DatosEmpresaSerializer(serializers.ModelSerializer):
    empresa_id = serializers.PrimaryKeyRelatedField(
        queryset=Empresa.objects.all(), write_only=True, required=False,
    )
    rut = serializers.CharField(max_length=20, write_only=True, required=False)
    vinculo_empresa = serializers.SerializerMethodField()

    def get_fields(self):
        campos = super().get_fields()
        solicitante = self.context['request'].user
        if not es_administrador_santi(solicitante):
            empresa = empresa_gerente(solicitante)
            campos['empresa_id'].queryset = Empresa.objects.filter(pk=empresa.pk) if empresa else Empresa.objects.none()
        return campos

    def validate_rut(self, value):
        return normalizar_rut(value)

    def get_vinculo_empresa(self, usuario):
        return datos_vinculo(usuario)


# SantiApp paso 2.23.4
def capacidades_usuario(solicitante, objetivo):
    empresa = None if es_administrador_santi(solicitante) else empresa_gerente(solicitante)
    if empresa is not None:
        editar = gerente_puede_editar(solicitante, objetivo, empresa)
        return {
            'editar': editar,
            'cambiar_estado': editar,
            'roles_edicion': roles_asignables(solicitante) if editar else (),
            'roles_creacion': roles_asignables(solicitante),
        }

    grupos = {grupo.name for grupo in objetivo.groups.all()}
    editar = solicitante.is_superuser or (
        not objetivo.is_superuser and SUPER_ADMIN not in grupos
    )
    cuenta_protegida = objetivo.pk == solicitante.pk or objetivo.is_superuser
    return {
        'editar': editar,
        'cambiar_estado': editar and (not cuenta_protegida or not objetivo.is_active),
        'roles_edicion': roles_asignables(solicitante) if editar and not cuenta_protegida else (),
        'roles_creacion': roles_asignables(solicitante),
    }


def validar_asignacion_rol(solicitante, rol):
    if rol not in roles_asignables(solicitante):
        raise serializers.ValidationError('Tu cuenta no puede asignar este rol.')
    return rol


class UsuarioSerializer(serializers.ModelSerializer):
    capacidades = serializers.SerializerMethodField()
    vinculo_empresa = serializers.SerializerMethodField()

    def get_vinculo_empresa(self, obj):
        return datos_vinculo(obj)

    def get_capacidades(self, obj):
        return capacidades_usuario(self.context['request'].user, obj)
    roles = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'first_name',
            'last_name',
            'email',
            'is_active',
            'roles',
            'capacidades',
            'vinculo_empresa',
        ]
        read_only_fields = fields

    def get_roles(self, obj):
        return list(
            obj.groups.values_list('name', flat=True)
        )


class CrearUsuarioSerializer(DatosEmpresaSerializer):
    # Opcional: si el administrador no la indica, la cuenta parte con la clave inicial
    # CLAVE_INICIAL y el usuario debe cambiarla en su primer ingreso.
    password = serializers.CharField(
        write_only=True,
        required=False,
        min_length=8,
        style={'input_type': 'password'}
    )

    rol = serializers.ChoiceField(
        choices=[
            *ROLES,
        ],
        write_only=True
    )

    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'first_name',
            'last_name',
            'email',
            'password',
            'rol',
            'empresa_id',
            'rut',
            'vinculo_empresa',
        ]
        read_only_fields = ['id']

    def validate_rol(self, value):
        return validar_asignacion_rol(self.context['request'].user, value)

    def validate_username(self, value):
        if User.objects.filter(
            username__iexact=value
        ).exists():
            raise serializers.ValidationError(
                'Este nombre de usuario ya existe.'
            )
        return value

    def validate_password(self, value):
        from django.contrib.auth.password_validation import (
            validate_password
        )
        validate_password(value)
        return value

    def validate(self, attrs):
        solicitante = self.context['request'].user
        if not es_administrador_santi(solicitante):
            empresa = empresa_gerente(solicitante)
            if empresa is None:
                raise serializers.ValidationError('Tu cuenta no puede crear usuarios.')
            if 'empresa_id' in attrs and attrs['empresa_id'].pk != empresa.pk:
                raise serializers.ValidationError({'empresa_id': 'Solo puedes crear usuarios en tu empresa.'})
            attrs['empresa_id'] = empresa
        if attrs['rol'] in ROLES_CLIENTE and 'empresa_id' not in attrs:
            raise serializers.ValidationError({'empresa_id': 'Este rol requiere una empresa.'})
        validar_vinculo(attrs)
        validar_identidad_empresa(attrs)
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        empresa = validated_data.pop('empresa_id', None)
        rut = validated_data.pop('rut', None)
        rol = validated_data.pop('rol')
        password = validated_data.pop('password', None)

        grupo, _ = Group.objects.get_or_create(name=rol)

        usuario = User.objects.create_user(
            password=password or CLAVE_INICIAL,
            **validated_data
        )
        if not password:
            ClaveInicial.objects.create(usuario=usuario)

        usuario.groups.add(grupo)
        guardar_vinculo(usuario, empresa, rut)

        return usuario


class EditarUsuarioSerializer(DatosEmpresaSerializer):
    rol = serializers.ChoiceField(
        choices=[
            *ROLES,
        ],
        write_only=True,
        required=False
    )

    roles = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'first_name',
            'last_name',
            'email',
            'is_active',
            'rol',
            'roles',
            'empresa_id',
            'rut',
            'vinculo_empresa',
        ]

        read_only_fields = [
            'id',
            'username',
            'roles',
        ]

    def get_roles(self, obj):
        return list(
            obj.groups.values_list('name', flat=True)
        )

    def validate_rol(self, value):
        return validar_asignacion_rol(self.context['request'].user, value)

    def validate(self, attrs):
        solicitante = self.context['request'].user
        permisos = capacidades_usuario(solicitante, self.instance)
        if not permisos['editar']:
            raise serializers.ValidationError('No tienes permiso para editar esta cuenta.')
        if attrs.get('is_active') is False and (
            self.instance.is_superuser or self.instance.pk == self.context['request'].user.pk
        ):
            raise serializers.ValidationError({'is_active': 'No puedes desactivar esta cuenta protegida.'})
        if 'rol' in attrs and attrs['rol'] not in permisos['roles_edicion']:
            raise serializers.ValidationError({'rol': 'No puedes cambiar el rol de esta cuenta.'})
        vinculo = getattr(self.instance, 'vinculo_empresa', None)
        if attrs.get('rol') in ROLES_CLIENTE and 'empresa_id' not in attrs and vinculo is None:
            raise serializers.ValidationError({'empresa_id': 'Este rol requiere una empresa.'})
        if 'empresa_id' in attrs and not es_administrador_santi(solicitante):
            empresa = empresa_gerente(solicitante)
            if empresa is None or attrs['empresa_id'].pk != empresa.pk:
                raise serializers.ValidationError({'empresa_id': 'No puedes mover usuarios a otra empresa.'})
        if 'empresa_id' in attrs or 'rut' in attrs:
            if self.instance.is_superuser or self.instance.pk == solicitante.pk:
                raise serializers.ValidationError({'empresa_id': 'Esta cuenta protegida no se vincula desde este formulario.'})
            validar_vinculo(attrs, self.instance)
        if {'email', 'first_name', 'empresa_id', 'rut'} & attrs.keys():
            validar_identidad_empresa(attrs, self.instance)
        return attrs

    @transaction.atomic
    def update(self, instance, validated_data):
        rol = validated_data.pop('rol', None)
        empresa = validated_data.pop('empresa_id', None)
        rut = validated_data.pop('rut', None)

        instance = super().update(
            instance,
            validated_data
        )

        if rol is not None:
            grupo, _ = Group.objects.get_or_create(name=rol)

            grupos_anteriores = instance.groups.filter(
                name__in=[
                    *ROLES,
                ]
            )

            instance.groups.remove(*grupos_anteriores)
            instance.groups.add(grupo)

        guardar_vinculo(instance, empresa, rut)
        return instance
