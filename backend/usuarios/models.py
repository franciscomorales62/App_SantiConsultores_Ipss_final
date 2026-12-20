from pathlib import Path
from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models.functions import Lower
from django.db.models.signals import post_save
from django.dispatch import receiver


class Perfil(models.Model):
    usuario = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="perfil"
    )

    telefono = models.CharField(
        max_length=20,
        blank=True
    )

    fecha_creacion = models.DateTimeField(
        auto_now_add=True
    )

    fecha_actualizacion = models.DateTimeField(
        auto_now=True
    )

    def __str__(self):
        return f"Perfil de {self.usuario.username}"


from django.conf import settings


class PerfilProfesional(models.Model):
    usuario = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='perfil_profesional',
    )
    especialidad = models.CharField(max_length=120, blank=True, default='')
    telefono_laboral = models.CharField(max_length=30, blank=True, default='')


class Empresa(models.Model):
    razon_social = models.CharField(max_length=180)
    rut = models.CharField(max_length=10, unique=True)
    contacto = models.CharField(max_length=180)
    activa = models.BooleanField(default=True)
    telefono = models.CharField(max_length=30, blank=True, default='')
    fecha_creacion = models.DateTimeField(auto_now_add=True, null=True)

    class Meta:
        ordering = ('razon_social', 'id')


class VinculoEmpresa(models.Model):
    usuario = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='vinculo_empresa',
    )
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='vinculos_usuario')
    rut = models.CharField(max_length=10)
    correo = models.EmailField(max_length=254, null=True, editable=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=('empresa', 'rut'), name='usuarios_rut_unico_por_empresa'),
            models.UniqueConstraint(fields=('empresa', 'correo'), name='usuarios_correo_unico_por_empresa'),
        ]


class IntentosAcceso(models.Model):
    usuario = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    fallidos = models.PositiveSmallIntegerField(default=0)
    bloqueado_hasta = models.DateTimeField(null=True, blank=True)


class Departamento(models.Model):
    class Codigo(models.TextChoices):
        RRHH = 'RRHH', 'Recursos Humanos'
        PREVENCION = 'PREVENCION', 'Prevención de Riesgos'
        OPERACIONES = 'OPERACIONES', 'Operaciones'
        ADMINISTRACION = 'ADMINISTRACION', 'Administración General'

    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='departamentos')
    codigo = models.CharField(max_length=14, choices=Codigo.choices)

    class Meta:
        ordering = ('id',)
        constraints = [
            models.UniqueConstraint(fields=('empresa', 'codigo'), name='rf05_departamento_unico'),
        ]


class Carpeta(models.Model):
    departamento = models.ForeignKey(Departamento, on_delete=models.PROTECT, related_name='carpetas')
    nombre = models.CharField(max_length=120)

    class Meta:
        ordering = ('nombre', 'id')
        constraints = [
            models.UniqueConstraint(
                Lower('nombre'), 'departamento', name='rf05_carpeta_unica',
            ),
        ]


@receiver(post_save, sender=Empresa)
def crear_departamentos_empresa(sender, instance, created, raw, using, **kwargs):
    if created and not raw:
        Departamento.objects.using(using).bulk_create([
            Departamento(empresa=instance, codigo=codigo) for codigo in Departamento.Codigo.values
        ])


class TipoDocumento(models.Model):
    """RF_07 CA1 (HR-07): catálogo global de tipos de documento, lo administra Santi Consultores.

    Reúne la base legal común (base_legal) y los tipos adicionales. Los requisitos de cada mandante, los documentos
    cargados y los formatos se ligan a un tipo del catálogo: así el cruce requisito ↔ documento no depende del texto.
    """
    nombre = models.CharField(max_length=100)
    # Departamento al que pertenece (código de Departamento.Codigo); vacío si aún no se define.
    departamento = models.CharField(max_length=14, choices=Departamento.Codigo.choices, blank=True, default='')
    obligatorio = models.BooleanField(default=True)
    # Si un documento no trae fecha de vencimiento, vence fecha_documento + vigencia_dias.
    vigencia_dias = models.PositiveIntegerField(null=True, blank=True)
    base_legal = models.BooleanField(default=False)
    # RF_07 CA2 (HR-11): se exige a cada trabajador asignado a una faena (examen, licencia…), no a la empresa (F30…).
    por_trabajador = models.BooleanField(default=False)
    requiere_aprobacion = models.BooleanField(default=False)
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ('nombre', 'id')
        constraints = [models.UniqueConstraint(Lower('nombre'), name='tipo_documento_nombre_unico')]

    def __str__(self):
        return self.nombre


def ruta_documento(instance, filename):
    extension = Path(filename).suffix.lower()

    extensiones = {
        '.pdf', '.docx', '.xlsx',
        '.jpg', '.jpeg', '.png',
    }

    if extension not in extensiones:
        extension = ''

    carpeta = instance.carpeta
    departamento = carpeta.departamento

    return (
        f"empresa_{departamento.empresa_id}/"
        f"departamento_{departamento.id}/"
        f"carpeta_{carpeta.id}/"
        f"{uuid4()}{extension}"
    )


class Documento(models.Model):
    carpeta = models.ForeignKey(Carpeta, on_delete=models.PROTECT, related_name='documentos')
    nombre = models.CharField(max_length=180)
    tipo = models.CharField(max_length=100)
    fecha_documento = models.DateField()

    # RF06 - Almacenamiento documental
    archivo = models.FileField(
        upload_to=ruta_documento,
        max_length=500,
        blank=True,
        default='',
    )

    nombre_original = models.CharField(
        max_length=255,
        blank=True,
        default='',
    )

    tamano_bytes = models.PositiveBigIntegerField(
        null=True,
        blank=True,
    )

    tipo_mime = models.CharField(
        max_length=127,
        blank=True,
        default='',
    )

    fecha_carga = models.DateTimeField(
        null=True,
        blank=True,
    )

    cargado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name='documentos_cargados',
        null=True,
        blank=True,
    )

    hash_sha256 = models.CharField(
        max_length=64,
        blank=True,
        default='',
    )

    # RF_07 (requisitos y vencimientos) y origen del documento (pauta SC-PAU-APP-01).
    class Origen(models.TextChoices):
        CARGA = 'CARGA'
        ESCANEO = 'ESCANEO'
        FORMATO = 'FORMATO'

    trabajador = models.CharField(max_length=180, blank=True, default='')
    fecha_vencimiento = models.DateField(null=True, blank=True)
    obligatorio = models.BooleanField(default=True)
    origen = models.CharField(max_length=10, choices=Origen.choices, default=Origen.CARGA)
    # RF_07 CA1 (HR-07): tipo del catálogo. `tipo` (texto) queda como etiqueta visible.
    tipo_documento = models.ForeignKey(TipoDocumento, on_delete=models.PROTECT, null=True, blank=True,
                                       related_name='documentos')
    # RF_05 CA4 (HR-08): faena y trabajadores de la nómina a los que se refiere el documento.
    # `trabajador` (texto) queda como respaldo y etiqueta visible.
    servicio = models.ForeignKey('operacion.Servicio', on_delete=models.PROTECT, null=True, blank=True,
                                 related_name='documentos')
    trabajadores = models.ManyToManyField('operacion.TrabajadorNomina', blank=True, related_name='documentos')

    # RF_07 CA3, CA4, CA6-CA8 y CA10 (HR-09): estado guardado, calculado solo en `operacion/estados.py`.
    class Estado(models.TextChoices):
        PENDIENTE = 'PENDIENTE'
        VIGENTE = 'VIGENTE'
        POR_VENCER = 'POR_VENCER'
        VENCIDO = 'VENCIDO'
        RECHAZADO = 'RECHAZADO'

    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.VIGENTE, db_index=True)

    # HR-09: si el tipo `requiere_aprobacion` al cargar, el documento espera validación (queda fijado al cargarlo).
    class Validacion(models.TextChoices):
        NO_REQUIERE = '', 'No requiere'
        POR_VALIDAR = 'POR_VALIDAR'
        APROBADO = 'APROBADO'
        RECHAZADO = 'RECHAZADO'

    validacion = models.CharField(max_length=11, choices=Validacion.choices, blank=True, default='')
    validado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                     related_name='documentos_validados')
    fecha_validacion = models.DateTimeField(null=True, blank=True)
    # Motivo del rechazo del documento o de su registro de formato.
    motivo_rechazo = models.TextField(blank=True, default='')

    class Meta:
        ordering = ('-fecha_documento', 'id')


class ClaveInicial(models.Model):
    """Marca una cuenta que aún usa la clave inicial y debe cambiarla al ingresar."""
    usuario = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='clave_inicial')
    creada = models.DateTimeField(auto_now_add=True)
