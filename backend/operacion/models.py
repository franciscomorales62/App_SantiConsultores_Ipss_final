"""Modelo de la pauta SC-PAU-APP-01: cliente → servicio → carpeta → formato → versión → campo → registro.

La configuración de campos de cada versión y los valores de cada registro se guardan como JSON
(JSONField de PostgreSQL): agregar un formato nuevo no requiere migraciones ni programar.
"""
from django.conf import settings
from django.db import models

from usuarios.models import Documento, Empresa, TipoDocumento

DEPARTAMENTOS = (('PRP', 'Prevención de Riesgos'), ('RRHH', 'RRHH y Relaciones Laborales'),
                 ('OPE', 'Operaciones'), ('ADM', 'Administración General'))
# Códigos del frontend (pauta) ↔ códigos de usuarios.Departamento.
A_CODIGO_BACKEND = {'PRP': 'PREVENCION', 'RRHH': 'RRHH', 'OPE': 'OPERACIONES', 'ADM': 'ADMINISTRACION'}
A_CODIGO_PAUTA = {v: k for k, v in A_CODIGO_BACKEND.items()}


class CarpetaBase(models.Model):
    """Carpeta de la estructura base de la pauta, común a todas las empresas."""
    departamento = models.CharField(max_length=4, choices=DEPARTAMENTOS)
    nombre = models.CharField(max_length=120)
    orden = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ('orden', 'id')
        constraints = [models.UniqueConstraint(fields=('departamento', 'nombre'), name='carpeta_base_unica')]


class Servicio(models.Model):
    """Faena (RF_13): servicio de plazo definido en la planta de una empresa mandante."""
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='servicios')
    nombre = models.CharField(max_length=180)
    mandante = models.CharField(max_length=180, blank=True, default='')
    lugar = models.CharField(max_length=180, blank=True, default='')
    fecha_inicio = models.DateField()
    fecha_termino = models.DateField(null=True, blank=True)
    # Una faena no se borra (registros y nómina la referencian con PROTECT): se desactiva.
    activa = models.BooleanField(default=True)
    creada_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                   related_name='faenas_creadas')

    class Meta:
        ordering = ('id',)


class AsignacionServicio(models.Model):
    """RF_02 CA4: faenas asignadas a un supervisor. Quien crea una faena siendo supervisor queda asignado."""
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='asignaciones_faena')
    servicio = models.ForeignKey(Servicio, on_delete=models.CASCADE, related_name='asignaciones')
    creada = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('id',)
        constraints = [models.UniqueConstraint(fields=('usuario', 'servicio'), name='asignacion_faena_unica')]


class TrabajadorNomina(models.Model):
    """Trabajador de la nómina de una empresa. Puede estar sin faena; un trabajador desactivado no se borra."""
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='nomina')
    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, related_name='trabajadores', null=True, blank=True)
    nombre = models.CharField(max_length=180)
    rut = models.CharField(max_length=12)
    cargo = models.CharField(max_length=120, blank=True, default='')
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ('nombre', 'id')
        constraints = [models.UniqueConstraint(fields=('empresa', 'rut'), name='nomina_rut_unico_por_empresa')]


class Formato(models.Model):
    class Estado(models.TextChoices):
        SIN_CONFIGURAR = 'SIN_CONFIGURAR'
        BORRADOR = 'BORRADOR'
        PUBLICADO = 'PUBLICADO'
        PAUSADO = 'PAUSADO'
        RETIRADO = 'RETIRADO'

    codigo = models.CharField(max_length=20, unique=True)
    codigo_ref = models.CharField(max_length=60, blank=True, default='')
    nombre = models.CharField(max_length=180)
    departamento = models.CharField(max_length=4, choices=DEPARTAMENTOS)
    carpeta = models.ForeignKey(CarpetaBase, on_delete=models.PROTECT, related_name='formatos')
    ola = models.PositiveSmallIntegerField(default=1)
    captura = models.JSONField(default=list)
    frecuencia = models.CharField(max_length=20, default='POR_EVENTO')
    hora_limite = models.CharField(max_length=5, null=True, blank=True)
    llena = models.CharField(max_length=120, blank=True, default='')
    firma = models.CharField(max_length=180, blank=True, default='')
    valida = models.CharField(max_length=120, blank=True, default='')
    evidencia = models.CharField(max_length=180, blank=True, default='')
    estado = models.CharField(max_length=15, choices=Estado.choices, default=Estado.SIN_CONFIGURAR)
    # RF_07 (HR-07, H-21): tipo de documento que cumple un registro aprobado de este formato.
    tipo_documento = models.ForeignKey(TipoDocumento, on_delete=models.PROTECT, null=True, blank=True,
                                       related_name='formatos')

    class Meta:
        ordering = ('id',)


class VersionFormato(models.Model):
    """Versión inmutable: guardar cambios crea la siguiente; los registros conservan la suya."""
    formato = models.ForeignKey(Formato, on_delete=models.CASCADE, related_name='versiones')
    version = models.PositiveIntegerField()
    fecha = models.DateTimeField(auto_now_add=True)
    autor = models.CharField(max_length=180)
    campos = models.JSONField()

    class Meta:
        ordering = ('version',)
        constraints = [models.UniqueConstraint(fields=('formato', 'version'), name='version_formato_unica')]


class Registro(models.Model):
    class Estado(models.TextChoices):
        ENVIADO = 'ENVIADO'
        APROBADO = 'APROBADO'
        RECHAZADO = 'RECHAZADO'

    formato = models.ForeignKey(Formato, on_delete=models.PROTECT, related_name='registros')
    version = models.PositiveIntegerField()
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='registros')
    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, null=True, blank=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='registros')
    valores = models.JSONField()
    automaticos = models.JSONField()
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.ENVIADO)
    motivo = models.TextField(blank=True, default='')
    validado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                     related_name='registros_validados')
    fecha_validacion = models.DateTimeField(null=True, blank=True)
    creado = models.DateTimeField(auto_now_add=True)
    documento = models.OneToOneField(Documento, on_delete=models.SET_NULL, null=True, blank=True, related_name='registro')
    # RF_02 CA3 y RF_08 CA4 (HR-04): trabajadores de la nómina que participan en el registro (asistentes, firmantes…).
    trabajadores = models.ManyToManyField(TrabajadorNomina, blank=True, related_name='registros')
    # RNF_03: huella SHA-256 del contenido calculada al enviar; permite detectar alteraciones posteriores.
    hash_sha256 = models.CharField(max_length=64, blank=True, default='')

    class Meta:
        ordering = ('-creado', '-id')


class Observacion(models.Model):
    """Observación condicionante del revisor sobre un documento (reunión 23-11-2026)."""
    documento = models.ForeignKey(Documento, on_delete=models.CASCADE, related_name='observaciones')
    autor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    rol = models.CharField(max_length=40)
    texto = models.TextField()
    fecha = models.DateTimeField(auto_now_add=True)
    actualizar_hasta = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ('fecha', 'id')


class Requisito(models.Model):
    """RF_07: documento que exige un mandante a la empresa (catálogo de requisitos)."""
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='requisitos')
    mandante = models.CharField(max_length=180)
    nombre = models.CharField(max_length=180)
    # Etiqueta: el nombre del tipo al crearse. El cruce con los documentos usa `tipo` (HR-07).
    tipo_documento = models.CharField(max_length=100)
    tipo = models.ForeignKey(TipoDocumento, on_delete=models.PROTECT, null=True, related_name='requisitos')
    # HR-09: 15 días por defecto, igual que el "por vencer" de los documentos.
    dias_aviso = models.PositiveSmallIntegerField(default=15)
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ('mandante', 'nombre', 'id')
        # Un mandante exige cada tipo una vez; un requisito desactivado no impide volver a crearlo.
        constraints = [models.UniqueConstraint(fields=('empresa', 'mandante', 'tipo'), condition=models.Q(activo=True),
                                               name='requisito_unico_por_tipo')]


class TareaProgramada(models.Model):
    """RF_13: calendarización de un formato en un servicio (faena)."""
    class Frecuencia(models.TextChoices):
        UNICA = 'UNICA'
        DIARIA = 'DIARIA'
        SEMANAL = 'SEMANAL'

    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, related_name='tareas')
    formato = models.ForeignKey(Formato, on_delete=models.PROTECT, related_name='tareas')
    frecuencia = models.CharField(max_length=7, choices=Frecuencia.choices)
    fecha_inicio = models.DateField()
    fecha_fin = models.DateField(null=True, blank=True)
    hora = models.CharField(max_length=5, default='09:00')
    responsable = models.CharField(max_length=20, default='SUPERVISOR')
    # RF_13 CA2 (HR-27): quién la programó (recibe el aviso de vencimiento de HR-12), cargos que la ejecutan,
    # procedimiento de trabajo (p. ej. el PTS cargado en Prevención) y tipos de documento que exige.
    creada_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True,
                                   related_name='tareas_creadas')
    nombre = models.CharField(max_length=180, blank=True, default='')
    cargos = models.JSONField(default=list, blank=True)
    procedimiento = models.ForeignKey(Documento, on_delete=models.SET_NULL, null=True, blank=True,
                                      related_name='tareas_procedimiento')
    documentos_requeridos = models.ManyToManyField(TipoDocumento, blank=True, related_name='tareas')

    class Meta:
        ordering = ('fecha_inicio', 'hora', 'id')


class Bitacora(models.Model):
    """RF_12: registro de auditoría inmodificable (solo inserción; PostgreSQL bloquea UPDATE y DELETE)."""
    fecha = models.DateTimeField(auto_now_add=True)
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, null=True, blank=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True)
    usuario_nombre = models.CharField(max_length=180)
    rol = models.CharField(max_length=20, blank=True, default='')
    accion = models.CharField(max_length=40)
    objeto = models.CharField(max_length=60)
    objeto_id = models.CharField(max_length=40, blank=True, default='')
    detalle = models.TextField(blank=True, default='')
    ip = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ('-fecha', '-id')

    def save(self, *args, **kwargs):
        if self.pk:
            raise ValueError('La bitácora no se modifica')
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError('La bitácora no se elimina')


class HistorialEstadoDocumento(models.Model):
    """RF_07 CA9 (HR-10): cada cambio de estado de un documento, con quién o qué proceso lo provocó.

    Inmodificable, igual que la bitácora: el ORM bloquea `save` sobre filas existentes y `delete`, y un trigger de
    PostgreSQL (migración 0011) rechaza UPDATE y DELETE. `estado_anterior` vacío es el estado inicial al cargar.
    """
    AUTOMATICO = 'vencimiento automático'

    documento = models.ForeignKey(Documento, on_delete=models.PROTECT, related_name='historial_estados')
    estado_anterior = models.CharField(max_length=10, blank=True, default='')
    estado_nuevo = models.CharField(max_length=10, choices=Documento.Estado.choices)
    fecha = models.DateTimeField(auto_now_add=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True,
                                related_name='+')
    proceso = models.CharField(max_length=40)

    class Meta:
        ordering = ('-fecha', '-id')

    def save(self, *args, **kwargs):
        if self.pk:
            raise ValueError('El historial no se modifica')
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError('El historial no se elimina')


class DocumentoRequerido(models.Model):
    """RF_07 CA2 y CA3 (HR-11): documento que se exige a un trabajador por estar asignado a una faena.

    Lo generan `operacion/requeridos.py` (tipos `por_trabajador` de la base legal y de los requisitos del mandante de
    la faena). `documento` es el que lo cumple y `estado` copia su estado; sin documento, el requerido está PENDIENTE.
    """
    trabajador = models.ForeignKey(TrabajadorNomina, on_delete=models.CASCADE, related_name='requeridos')
    servicio = models.ForeignKey(Servicio, on_delete=models.CASCADE, related_name='requeridos')
    tipo = models.ForeignKey(TipoDocumento, on_delete=models.PROTECT, related_name='requeridos')
    documento = models.ForeignKey(Documento, on_delete=models.SET_NULL, null=True, blank=True, related_name='requeridos')
    estado = models.CharField(max_length=10, choices=Documento.Estado.choices, default=Documento.Estado.PENDIENTE,
                              db_index=True)
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('trabajador__nombre', 'tipo__nombre', 'id')
        constraints = [models.UniqueConstraint(fields=('trabajador', 'servicio', 'tipo'), name='requerido_unico')]


class AvisoVencimiento(models.Model):
    """RF_07 CA5 (HR-12): aviso por correo de un documento por vencer, uno por destinatario.

    `destinatario` es quien creó la tarea que exige el documento (decisión de la clienta del 17-12-2026). Una fila
    sin destinatario deja constancia de que ninguna tarea exige el documento, para no repetirlo cada día.
    `fecha_vencimiento` permite un aviso nuevo si la fecha cambia.
    """
    documento = models.ForeignKey(Documento, on_delete=models.CASCADE, related_name='avisos_vencimiento')
    fecha_vencimiento = models.DateField()
    destinatario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True,
                                     related_name='avisos_vencimiento')
    correo = models.EmailField(blank=True, default='')
    enviado_en = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-enviado_en', '-id')
        constraints = [
            models.UniqueConstraint(fields=('documento', 'fecha_vencimiento', 'destinatario'),
                                    condition=models.Q(destinatario__isnull=False), name='aviso_unico_por_destinatario'),
            models.UniqueConstraint(fields=('documento', 'fecha_vencimiento'),
                                    condition=models.Q(destinatario__isnull=True), name='aviso_unico_sin_destinatario'),
        ]


class Notificacion(models.Model):
    """Aviso dentro de la app para una cuenta (HR-14). Lo reutilizan HR-18, HR-26 y HR-28."""
    class Tipo(models.TextChoices):
        NO_APTO = 'NO_APTO', 'AST NO APTO'
        FIRMA = 'FIRMA', 'Solicitud de firma'
        CAPACITACION = 'CAPACITACION', 'Capacitación'
        NEGATIVA = 'NEGATIVA', 'Negativa a realizar una tarea'

    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='notificaciones')
    empresa = models.ForeignKey(Empresa, on_delete=models.CASCADE, null=True, blank=True, related_name='notificaciones')
    tipo = models.CharField(max_length=20, choices=Tipo.choices)
    mensaje = models.TextField()
    registro = models.ForeignKey(Registro, on_delete=models.SET_NULL, null=True, blank=True, related_name='notificaciones')
    documento = models.ForeignKey(Documento, on_delete=models.SET_NULL, null=True, blank=True,
                                  related_name='notificaciones')
    leida = models.BooleanField(default=False)
    creada = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-creada', '-id')
        indexes = [models.Index(fields=('usuario', 'leida'))]


class Firma(models.Model):
    """RF_10 CA4 (HR-16; H-11): constancia de cada firma dibujada en el canvas.

    La imagen sigue en `Registro.valores` (no se rompe la huella ni el PDF); aquí quedan los metadatos y el hash de
    la imagen. Inmodificable como la bitácora, y sin CASCADE: se conserva aunque se desactive al usuario (RF_04 CA3).
    HR-18: las firmas a distancia (`solicitud`) guardan aquí su imagen; las de un registro la dejan en sus valores.
    """
    class Modalidad(models.TextChoices):
        PRESENCIAL = 'PRESENCIAL', 'Presencial'
        DISTANCIA = 'DISTANCIA', 'A distancia'

    class Identificacion(models.TextChoices):
        SELECCION_NOMINA = 'SELECCION_NOMINA', 'Elegido de la nómina'
        SESION = 'SESION', 'Sesión del firmante'
        SIN_DATO = 'SIN_DATO', 'Sin dato (registro anterior)'

    registro = models.ForeignKey(Registro, on_delete=models.PROTECT, null=True, blank=True, related_name='firmas')
    documento = models.ForeignKey(Documento, on_delete=models.PROTECT, null=True, blank=True, related_name='firmas')
    solicitud = models.ForeignKey('SolicitudFirma', on_delete=models.PROTECT, null=True, blank=True,
                                  related_name='firmas')
    # HR-39: firmas de una capacitación realizada. `campo_id` dice cuál: la de quien la realizó o la de un asistente.
    REALIZADOR, ASISTENTE = 'realizador', 'asistente'
    realizacion = models.ForeignKey('RealizacionCapacitacion', on_delete=models.PROTECT, null=True, blank=True,
                                    related_name='firmas')
    # HR-41: firmas de una negativa resuelta (`campo_id` dice cuál).
    PREVENCIONISTA, TRABAJADOR = 'prevencionista', 'trabajador'
    negativa = models.ForeignKey('NegativaTarea', on_delete=models.PROTECT, null=True, blank=True, related_name='firmas')
    imagen = models.TextField(blank=True, default='')
    campo_id = models.CharField(max_length=80)
    fila = models.PositiveIntegerField(null=True, blank=True)
    etiqueta = models.CharField(max_length=180, blank=True, default='')
    firmante_nomina = models.ForeignKey(TrabajadorNomina, on_delete=models.PROTECT, null=True, blank=True,
                                        related_name='firmas')
    firmante_usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True,
                                         related_name='firmas_propias')
    modalidad = models.CharField(max_length=10, choices=Modalidad.choices, default=Modalidad.PRESENCIAL)
    identificacion = models.CharField(max_length=16, choices=Identificacion.choices)
    imagen_sha256 = models.CharField(max_length=64)
    capturada_en = models.DateTimeField()
    capturada_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True,
                                      related_name='firmas_capturadas')
    dispositivo = models.CharField(max_length=255, blank=True, default='')
    ip = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ('registro_id', 'campo_id', 'fila', 'id')

    def save(self, *args, **kwargs):
        if self.pk:
            raise ValueError('Una firma no se modifica')
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError('Una firma no se elimina')


def ruta_constancia(instance, filename):
    return f'empresa_{instance.empresa_id}/constancias_firma/solicitud_{instance.pk or "nueva"}_{filename}'


class SolicitudFirma(models.Model):
    """RF_10 CA1, CA2 y CA5 (HR-18): firma a distancia de un documento, por firmantes en orden.

    Mientras está abierta (PENDIENTE o EN_CURSO) el documento queda PENDIENTE (HR-09). Al completarse se guarda la
    constancia en PDF con el SHA-256 del archivo original (que no se modifica) y las firmas.
    """
    class Estado(models.TextChoices):
        PENDIENTE = 'PENDIENTE', 'Pendiente'
        EN_CURSO = 'EN_CURSO', 'En curso'
        COMPLETADA = 'COMPLETADA', 'Completada'
        RECHAZADA = 'RECHAZADA', 'Rechazada'
        ANULADA = 'ANULADA', 'Anulada'

    ABIERTAS = (Estado.PENDIENTE, Estado.EN_CURSO)

    documento = models.ForeignKey(Documento, on_delete=models.PROTECT, related_name='solicitudes_firma')
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='solicitudes_firma')
    # HR-19: firma posterior de una fila de un registro (un solo firmante, el trabajador de esa fila).
    registro = models.ForeignKey(Registro, on_delete=models.PROTECT, null=True, blank=True,
                                 related_name='solicitudes_firma')
    campo_id = models.CharField(max_length=80, blank=True, default='')
    fila = models.PositiveIntegerField(null=True, blank=True)
    creada_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
                                   related_name='solicitudes_firma_creadas')
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.PENDIENTE, db_index=True)
    mensaje = models.TextField(blank=True, default='')
    documento_sha256 = models.CharField(max_length=64)
    creada = models.DateTimeField(auto_now_add=True)
    cerrada = models.DateTimeField(null=True, blank=True)
    motivo = models.TextField(blank=True, default='')
    constancia = models.FileField(upload_to=ruta_constancia, max_length=500, blank=True, default='')
    constancia_sha256 = models.CharField(max_length=64, blank=True, default='')

    class Meta:
        ordering = ('-creada', '-id')
        constraints = [
            # Una sola solicitud abierta por documento (las de filas de un registro van una por fila).
            models.UniqueConstraint(fields=('documento',),
                                    condition=models.Q(estado__in=('PENDIENTE', 'EN_CURSO'), registro__isnull=True),
                                    name='una_solicitud_abierta_por_documento'),
            models.UniqueConstraint(fields=('registro', 'campo_id', 'fila'),
                                    condition=models.Q(registro__isnull=False),
                                    name='una_solicitud_por_fila_de_registro'),
        ]


class FirmanteSolicitud(models.Model):
    class Estado(models.TextChoices):
        ESPERANDO = 'ESPERANDO', 'Esperando su turno'
        POR_FIRMAR = 'POR_FIRMAR', 'Por firmar'
        FIRMADO = 'FIRMADO', 'Firmado'
        RECHAZADO = 'RECHAZADO', 'Rechazado'

    solicitud = models.ForeignKey(SolicitudFirma, on_delete=models.PROTECT, related_name='firmantes')
    orden = models.PositiveSmallIntegerField()
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='firmas_solicitadas')
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.ESPERANDO, db_index=True)
    firma = models.OneToOneField(Firma, on_delete=models.PROTECT, null=True, blank=True, related_name='firmante')
    motivo = models.TextField(blank=True, default='')
    respondida = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ('solicitud_id', 'orden')
        constraints = [
            models.UniqueConstraint(fields=('solicitud', 'orden'), name='orden_unico_por_solicitud'),
            models.UniqueConstraint(fields=('solicitud', 'usuario'), name='firmante_unico_por_solicitud'),
        ]


class Capacitacion(models.Model):
    """RF_09 CA1 (HR-37): capacitación o reinducción con su prueba de selección múltiple.

    `preguntas`: [{enunciado, opciones: [texto], correcta: índice}]. No se elimina: se desactiva y deja de ofrecerse
    en terreno.
    """
    class Tipo(models.TextChoices):
        CAPACITACION = 'CAPACITACION', 'Capacitación'
        REINDUCCION = 'REINDUCCION', 'Reinducción'

    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='capacitaciones')
    titulo = models.CharField(max_length=180)
    tipo = models.CharField(max_length=12, choices=Tipo.choices, default=Tipo.CAPACITACION)
    contenido = models.TextField()
    material = models.ForeignKey(Documento, on_delete=models.SET_NULL, null=True, blank=True,
                                 related_name='capacitaciones_material')
    preguntas = models.JSONField()
    puntaje_minimo = models.PositiveSmallIntegerField()
    activa = models.BooleanField(default=True)
    creada_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
                                   related_name='capacitaciones_creadas')
    creada = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('-creada', '-id')


class RealizacionCapacitacion(models.Model):
    """RF_09 CA2 (HR-38): capacitación realizada en una faena. Guarda una copia del contenido y de la prueba, porque la
    capacitación se puede editar después y el resultado debe poder explicarse con lo que se preguntó ese día."""
    capacitacion = models.ForeignKey(Capacitacion, on_delete=models.PROTECT, related_name='realizaciones')
    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, related_name='capacitaciones')
    fecha = models.DateField()
    hora = models.CharField(max_length=5)
    lugar = models.CharField(max_length=180)
    registrada_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
                                       related_name='capacitaciones_registradas')
    creada = models.DateTimeField(auto_now_add=True)
    titulo = models.CharField(max_length=180)
    tipo = models.CharField(max_length=12, choices=Capacitacion.Tipo.choices)
    contenido = models.TextField()
    material = models.ForeignKey(Documento, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    preguntas = models.JSONField()
    puntaje_minimo = models.PositiveSmallIntegerField()

    class Meta:
        ordering = ('-fecha', '-hora', '-id')


class AsistenteCapacitacion(models.Model):
    """RF_09 CA3 (HR-38): asistente y resultado de su prueba, que responde una vez desde su propia cuenta (D-15).

    Un asistente sin cuenta queda PENDIENTE hasta que se le cree una (decisión del 21-12-2026).
    """
    class Resultado(models.TextChoices):
        PENDIENTE = 'PENDIENTE', 'Prueba pendiente'
        APROBADO = 'APROBADO', 'Aprobado'
        REPROBADO = 'REPROBADO', 'Reprobado'

    realizacion = models.ForeignKey(RealizacionCapacitacion, on_delete=models.PROTECT, related_name='asistentes')
    trabajador = models.ForeignKey(TrabajadorNomina, on_delete=models.PROTECT, related_name='capacitaciones')
    respuestas = models.JSONField(null=True, blank=True)
    puntaje = models.PositiveSmallIntegerField(null=True, blank=True)
    resultado = models.CharField(max_length=10, choices=Resultado.choices, default=Resultado.PENDIENTE, db_index=True)
    respondida = models.DateTimeField(null=True, blank=True)
    # CA4 (HR-39): PDF de respaldo firmado, en la carpeta Capacitación. Se crea al responder.
    documento = models.OneToOneField(Documento, on_delete=models.PROTECT, null=True, blank=True,
                                     related_name='asistencia_capacitacion')

    class Meta:
        ordering = ('trabajador__nombre', 'id')
        constraints = [models.UniqueConstraint(fields=('realizacion', 'trabajador'), name='asistente_capacitacion_unico')]


class NegativaTarea(models.Model):
    """RF_15 (HR-40): un trabajador se niega a realizar una tarea porque ve un riesgo para su vida o su salud.

    `tarea` guarda el nombre aunque la tarea del calendario cambie o se elimine. Queda ABIERTA hasta que el
    prevencionista registra la resolución (HR-41); desde ahí no cambia. `documento` es su PDF, que se genera al estar las
    dos firmas: mientras falta la del trabajador, es nulo.
    """
    class Estado(models.TextChoices):
        ABIERTA = 'ABIERTA', 'Abierta'
        RESUELTA = 'RESUELTA', 'Resuelta'

    class Resolucion(models.TextChoices):
        DETENIDA = 'DETENIDA', 'Tarea detenida'
        MODIFICADA = 'MODIFICADA', 'Tarea modificada'
        REANUDADA = 'REANUDADA', 'Tarea reanudada con medidas adicionales'

    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='negativas')
    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, related_name='negativas')
    tarea_programada = models.ForeignKey(TareaProgramada, on_delete=models.SET_NULL, null=True, blank=True,
                                         related_name='negativas')
    tarea = models.CharField(max_length=180)
    trabajador = models.ForeignKey(TrabajadorNomina, on_delete=models.PROTECT, related_name='negativas')
    riesgo = models.TextField()
    fecha = models.DateField()
    hora = models.CharField(max_length=5)
    evidencias = models.ManyToManyField(Documento, blank=True, related_name='negativas')
    estado = models.CharField(max_length=8, choices=Estado.choices, default=Estado.ABIERTA, db_index=True)
    registrada_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='negativas_registradas')
    creada = models.DateTimeField(auto_now_add=True)
    evaluacion = models.TextField(blank=True, default='')
    resolucion = models.CharField(max_length=10, choices=Resolucion.choices, blank=True, default='')
    medidas = models.TextField(blank=True, default='')
    resuelta_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True,
                                     related_name='negativas_resueltas')
    resuelta_en = models.DateTimeField(null=True, blank=True)
    documento = models.OneToOneField(Documento, on_delete=models.PROTECT, null=True, blank=True, related_name='negativa_resuelta')

    class Meta:
        ordering = ('-fecha', '-hora', '-id')
