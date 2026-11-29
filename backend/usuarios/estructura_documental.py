import logging

from django.db import IntegrityError, transaction
from django.http import FileResponse
from django.utils import timezone
from django.db.models.deletion import ProtectedError
from django.shortcuts import get_object_or_404
from django.utils.functional import cached_property
from rest_framework import generics, serializers, status
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.response import Response
from rest_framework.exceptions import NotFound, APIException
from rest_framework.permissions import IsAuthenticated

from .almacenamiento_documental import procesar_archivo
from .models import Carpeta, Departamento, Documento, Empresa
from .permisos_empresa import empresa_consulta, empresa_gerente, es_administrador_santi, PuedeConsultarDocumentos
from .views import PuedeGestionarUsuarios


class CarpetaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Carpeta
        fields = ('id', 'nombre')
        read_only_fields = ('id',)

    def save(self, **kwargs):
        departamento = kwargs['departamento'] if self.instance is None else self.instance.departamento
        try:
            with transaction.atomic():
                return super().save(**kwargs)
        except IntegrityError:
            nombre = self.validated_data.get('nombre')
            if nombre is None:
                raise
            carpetas = departamento.carpetas.filter(nombre__iexact=nombre)
            if self.instance is not None:
                carpetas = carpetas.exclude(pk=self.instance.pk)
            if carpetas.exists():
                raise serializers.ValidationError({'nombre': 'Ya existe una carpeta con ese nombre.'})
            raise


class DepartamentoSerializer(serializers.ModelSerializer):
    nombre = serializers.CharField(source='get_codigo_display', read_only=True)
    carpetas = CarpetaSerializer(many=True, read_only=True)

    class Meta:
        model = Departamento
        fields = ('id', 'codigo', 'nombre', 'carpetas')


class AlcanceEmpresa:
    permission_classes = (IsAuthenticated, PuedeGestionarUsuarios)
    pagination_class = None

    @cached_property
    def empresa(self):
        solicitante = self.request.user
        empresas = Empresa.objects.all()
        if not es_administrador_santi(solicitante):
            empresa = empresa_gerente(solicitante) or empresa_consulta(solicitante)
            empresas = empresas.filter(pk=empresa.pk) if empresa else empresas.none()
        return get_object_or_404(empresas, pk=self.kwargs['empresa_id'])

    @cached_property
    def departamento(self):
        return get_object_or_404(self.empresa.departamentos.all(), pk=self.kwargs['departamento_id'])


class DepartamentosView(AlcanceEmpresa, generics.ListAPIView):
    serializer_class = DepartamentoSerializer

    def get_queryset(self):
        return self.empresa.departamentos.prefetch_related('carpetas')


class CarpetasView(AlcanceEmpresa, generics.ListCreateAPIView):
    serializer_class = CarpetaSerializer

    def get_queryset(self):
        return self.departamento.carpetas.all()

    def perform_create(self, serializer):
        serializer.save(departamento=self.departamento)


class CarpetaDetalleView(AlcanceEmpresa, generics.RetrieveUpdateDestroyAPIView):
    serializer_class = CarpetaSerializer
    http_method_names = ('get', 'patch', 'delete', 'head', 'options')

    def get_queryset(self):
        carpetas = self.departamento.carpetas.all()
        return carpetas.select_for_update() if self.request.method in ('PATCH', 'DELETE') else carpetas

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        try:
            with transaction.atomic():
                return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response({'detail': 'Solo se pueden eliminar carpetas vacías.'}, status=409)


class DocumentoSerializer(serializers.ModelSerializer):
    class Meta:
        model = Documento
        fields = ('id', 'nombre', 'tipo', 'fecha_documento')


class DocumentoCargaSerializer(serializers.ModelSerializer):
    archivo = serializers.FileField(
        write_only=True,
        allow_empty_file=False,
        max_length=255,
    )

    class Meta:
        model = Documento
        fields = (
            'nombre',
            'tipo',
            'fecha_documento',
            'archivo',
        )

    def validate(self, attrs):
        self.metadatos_archivo = procesar_archivo(
            attrs['archivo']
        )
        return attrs


class DocumentoRespuestaCargaSerializer(
    serializers.ModelSerializer
):
    class Meta:
        model = Documento
        fields = (
            'id',
            'nombre',
            'tipo',
            'fecha_documento',
            'nombre_original',
            'tamano_bytes',
            'tipo_mime',
            'fecha_carga',
            'cargado_por',
            'hash_sha256',
        )
        read_only_fields = fields


logger = logging.getLogger(__name__)



# EA1 (RF_06): hasta 50 archivos por carga.
MAX_ARCHIVOS_LOTE = 50
MAX_BYTES_LOTE = 200 * 1024 * 1024


class DocumentoCargaMasivaSerializer(serializers.Serializer):
    archivos = serializers.ListField(
        child=serializers.FileField(
            allow_empty_file=True,
        ),
        allow_empty=False,
        max_length=MAX_ARCHIVOS_LOTE,
        write_only=True,
    )

    tipo = serializers.CharField(
        max_length=100,
        allow_blank=False,
    )

    fecha_documento = serializers.DateField()

    def validate_archivos(self, archivos):
        total_bytes = sum(
            archivo.size for archivo in archivos
        )

        if total_bytes > MAX_BYTES_LOTE:
            raise serializers.ValidationError(
                'El lote supera el limite de 200 MiB.'
            )

        return archivos


def guardar_documento(
    *,
    datos_validados,
    metadatos_archivo,
    carpeta_autorizada,
    carpetas_autorizadas,
    usuario,
):
    """Persiste un documento y limpia el archivo ante fallos."""
    datos = dict(datos_validados)
    archivo = datos.pop('archivo')

    documento = Documento(
        **datos,
        **metadatos_archivo,
        carpeta=carpeta_autorizada,
        cargado_por=usuario,
        fecha_carga=timezone.now(),
    )

    nombre_guardado = None

    try:
        with transaction.atomic():
            documento.carpeta = get_object_or_404(
                carpetas_autorizadas.select_for_update(),
                pk=carpeta_autorizada.pk,
            )

            documento.archivo.save(
                documento.nombre_original,
                archivo,
                save=False,
            )

            nombre_guardado = documento.archivo.name

            documento.save(force_insert=True)

    except Exception:
        if nombre_guardado:
            try:
                documento.archivo.storage.delete(
                    nombre_guardado
                )
            except Exception:
                logger.exception(
                    'RF06: fallo de limpieza documental'
                )
        raise

    return documento


class FiltrosDocumentosSerializer(serializers.Serializer):
    nombre = serializers.CharField(max_length=180, required=False, allow_blank=True)
    tipo = serializers.CharField(max_length=100, required=False, allow_blank=True)
    desde = serializers.DateField(required=False)
    hasta = serializers.DateField(required=False)

    def validate(self, datos):
        desde, hasta = datos.get('desde'), datos.get('hasta')
        if desde and hasta and desde > hasta:
            raise serializers.ValidationError({'hasta': 'La fecha final debe ser igual o posterior a la inicial.'})
        return datos


class DocumentosCarpetaView(
    AlcanceEmpresa, generics.ListCreateAPIView
):
    serializer_class = DocumentoSerializer
    parser_classes = (MultiPartParser, FormParser)

    def get_permissions(self):
        # Consultar: también prevencionista y revisor de la empresa (matriz RF_02 y pauta, sección 4).
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [IsAuthenticated(), PuedeConsultarDocumentos()]
        return super().get_permissions()

    @cached_property
    def carpeta(self):
        return get_object_or_404(
            self.departamento.carpetas.all(),
            pk=self.kwargs['carpeta_id'],
        )

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return DocumentoCargaSerializer
        return DocumentoSerializer

    def create(self, request, *args, **kwargs):
        carpeta_autorizada = self.carpeta

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        documento = guardar_documento(
            datos_validados=serializer.validated_data,
            metadatos_archivo=serializer.metadatos_archivo,
            carpeta_autorizada=carpeta_autorizada,
            carpetas_autorizadas=self.departamento.carpetas.all(),
            usuario=request.user,
        )

        respuesta = DocumentoRespuestaCargaSerializer(
            documento,
            context=self.get_serializer_context(),
        )

        return Response(
            respuesta.data,
            status=status.HTTP_201_CREATED,
        )

    def get_queryset(self):
        carpeta = self.carpeta
        filtros = FiltrosDocumentosSerializer(data=self.request.query_params)
        filtros.is_valid(raise_exception=True)
        campos = {
            'nombre': 'nombre__icontains', 'tipo': 'tipo__icontains',
            'desde': 'fecha_documento__gte', 'hasta': 'fecha_documento__lte',
        }
        return carpeta.documentos.filter(**{
            campos[campo]: valor for campo, valor in filtros.validated_data.items() if valor
        })


class DocumentosCargaMasivaView(
    AlcanceEmpresa, generics.GenericAPIView
):
    serializer_class = DocumentoCargaMasivaSerializer
    parser_classes = (MultiPartParser, FormParser)

    @cached_property
    def carpeta(self):
        return get_object_or_404(
            self.departamento.carpetas.all(),
            pk=self.kwargs['carpeta_id'],
        )

    def post(self, request, *args, **kwargs):
        carpeta_autorizada = self.carpeta

        lote = self.get_serializer(data=request.data)
        lote.is_valid(raise_exception=True)

        datos = lote.validated_data
        archivos = datos['archivos']

        resultados = []
        guardados = 0
        rechazados = 0

        for indice, archivo in enumerate(archivos, start=1):
            nombre_archivo = archivo.name

            nombre_documento = (
                nombre_archivo.rsplit('.', 1)[0]
                if '.' in nombre_archivo
                else nombre_archivo
            )

            individual = DocumentoCargaSerializer(
                data={
                    'nombre': nombre_documento,
                    'tipo': datos['tipo'],
                    'fecha_documento': datos['fecha_documento'],
                    'archivo': archivo,
                },
                context=self.get_serializer_context(),
            )

            if not individual.is_valid():
                rechazados += 1

                resultados.append({
                    'indice': indice,
                    'archivo': nombre_archivo,
                    'estado': 'rechazado',
                    'errores': individual.errors,
                })

                continue

            documento = guardar_documento(
                datos_validados=individual.validated_data,
                metadatos_archivo=individual.metadatos_archivo,
                carpeta_autorizada=carpeta_autorizada,
                carpetas_autorizadas=(
                    self.departamento.carpetas.all()
                ),
                usuario=request.user,
            )

            guardados += 1

            resultados.append({
                'indice': indice,
                'archivo': nombre_archivo,
                'estado': 'guardado',
                'documento_id': documento.pk,
                'documento': DocumentoRespuestaCargaSerializer(
                    documento,
                    context=self.get_serializer_context(),
                ).data,
            })

        if guardados == len(archivos):
            codigo = status.HTTP_201_CREATED
        elif guardados == 0:
            codigo = status.HTTP_400_BAD_REQUEST
        else:
            codigo = status.HTTP_200_OK

        return Response(
            {
                'total_recibidos': len(archivos),
                'total_guardados': guardados,
                'total_rechazados': rechazados,
                'resultados': resultados,
            },
            status=codigo,
        )
def descargar_documento(documento):
    """Entrega un documento privado previamente autorizado."""

    if not documento.archivo:
        raise NotFound('Documento no disponible.')

    try:
        archivo = documento.archivo.storage.open(
            documento.archivo.name,
            mode='rb',
        )

    except FileNotFoundError:
        raise NotFound(
            'Documento no disponible.'
        ) from None

    except OSError:
        logger.exception(
            'RF06: fallo de acceso al documento %s',
            documento.pk,
        )

        raise APIException(
            'No fue posible recuperar el documento.'
        ) from None

    nombre = (
        documento.nombre_original
        or 'documento'
    )

    try:
        respuesta = FileResponse(
            archivo,
            as_attachment=True,
            filename=nombre,
            content_type=(
                documento.tipo_mime
                or 'application/octet-stream'
            ),
        )

        respuesta['Cache-Control'] = (
            'private, no-store, max-age=0'
        )

        respuesta['Pragma'] = 'no-cache'

        respuesta['X-Content-Type-Options'] = 'nosniff'

    except Exception:
        archivo.close()
        raise

    return respuesta


class DocumentoDescargaView(
    AlcanceEmpresa, generics.GenericAPIView
):
    serializer_class = DocumentoSerializer

    @cached_property
    def carpeta(self):
        return get_object_or_404(
            self.departamento.carpetas.all(),
            pk=self.kwargs['carpeta_id'],
        )

    def get(self, request, *args, **kwargs):
        documento = get_object_or_404(
            self.carpeta.documentos.all(),
            pk=self.kwargs['documento_id'],
        )

        return descargar_documento(documento)
