from django.db import IntegrityError, transaction
from rest_framework import generics, serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.validators import UniqueValidator

from .models import Empresa
from .views import EsAdministradorSantiApp
from .vinculos_empresa import normalizar_rut


class EmpresaSerializer(serializers.ModelSerializer):
    rut = serializers.CharField(max_length=20, validators=[
        UniqueValidator(queryset=Empresa.objects.all(), message='El RUT ya está registrado.'),
    ])

    class Meta:
        model = Empresa
        fields = ('id', 'razon_social', 'rut', 'contacto', 'telefono', 'activa', 'fecha_creacion')
        read_only_fields = ('id', 'fecha_creacion')

    def to_internal_value(self, datos):
        rut = datos.get('rut')
        if isinstance(rut, str):
            try:
                datos = {**datos, 'rut': normalizar_rut(rut)}
            except serializers.ValidationError as error:
                raise serializers.ValidationError({'rut': error.detail})
        return super().to_internal_value(datos)

    def save(self, **kwargs):
        try:
            with transaction.atomic():
                return super().save(**kwargs)
        except IntegrityError:
            rut = self.validated_data.get('rut')
            existe = Empresa.objects.filter(rut=rut)
            if self.instance is not None:
                existe = existe.exclude(pk=self.instance.pk)
            if rut and existe.exists():
                raise serializers.ValidationError({'rut': 'El RUT ya está registrado.'})
            raise


class EmpresasView(generics.ListCreateAPIView):
    queryset = Empresa.objects.all()
    serializer_class = EmpresaSerializer
    permission_classes = (IsAuthenticated, EsAdministradorSantiApp)
    pagination_class = None
    http_method_names = ('get', 'post', 'head', 'options')


class EmpresaDetalleView(generics.RetrieveUpdateAPIView):
    queryset = Empresa.objects.all()
    serializer_class = EmpresaSerializer
    permission_classes = (IsAuthenticated, EsAdministradorSantiApp)
    http_method_names = ('get', 'patch', 'head', 'options')

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    def get_queryset(self):
        queryset = super().get_queryset()
        return queryset.select_for_update() if self.request.method == 'PATCH' else queryset
