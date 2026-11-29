"""Modelo de la pauta SC-PAU-APP-01: cliente → servicio → carpeta → formato → versión → campo → registro.

La configuración de campos de cada versión y los valores de cada registro se guardan como JSON
(JSONField de PostgreSQL): agregar un formato nuevo no requiere migraciones ni programar.
"""
from django.conf import settings
from django.db import models

from usuarios.models import Documento, Empresa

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
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='servicios')
    nombre = models.CharField(max_length=180)
    mandante = models.CharField(max_length=180, blank=True, default='')
    fecha_inicio = models.DateField()
    fecha_termino = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ('id',)


class TrabajadorNomina(models.Model):
    empresa = models.ForeignKey(Empresa, on_delete=models.PROTECT, related_name='nomina')
    servicio = models.ForeignKey(Servicio, on_delete=models.PROTECT, related_name='trabajadores')
    nombre = models.CharField(max_length=180)
    rut = models.CharField(max_length=12)
    cargo = models.CharField(max_length=120, blank=True, default='')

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
