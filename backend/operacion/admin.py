"""Administración de Django para la app operacion (respaldo técnico; la operación diaria se hace desde la app).

Los registros y la bitácora son de solo lectura: editarlos rompería la huella SHA-256 (RNF_03) o la
trazabilidad (RF_12).
"""
from django.contrib import admin

from .models import (
    AsignacionServicio, Bitacora, CarpetaBase, Formato, Observacion, Registro, Requisito, Servicio, TareaProgramada,
    TrabajadorNomina, VersionFormato,
)


class SoloLectura(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Servicio)
class ServicioAdmin(admin.ModelAdmin):
    list_display = ('nombre', 'empresa', 'mandante', 'lugar', 'fecha_inicio', 'fecha_termino', 'activa')
    list_filter = ('activa', 'empresa')
    search_fields = ('nombre', 'mandante', 'lugar')


@admin.register(AsignacionServicio)
class AsignacionServicioAdmin(admin.ModelAdmin):
    list_display = ('usuario', 'servicio', 'creada')
    list_filter = ('servicio__empresa',)


@admin.register(TrabajadorNomina)
class TrabajadorNominaAdmin(admin.ModelAdmin):
    list_display = ('nombre', 'rut', 'cargo', 'empresa', 'servicio', 'activo')
    list_filter = ('empresa',)
    search_fields = ('nombre', 'rut')


@admin.register(Formato)
class FormatoAdmin(admin.ModelAdmin):
    list_display = ('codigo', 'nombre', 'departamento', 'estado')
    list_filter = ('estado', 'departamento')
    search_fields = ('codigo', 'nombre')


admin.site.register((CarpetaBase, VersionFormato, Requisito, TareaProgramada, Observacion))


@admin.register(Registro)
class RegistroAdmin(SoloLectura):
    list_display = ('id', 'formato', 'empresa', 'servicio', 'usuario', 'estado', 'creado')
    list_filter = ('estado', 'empresa')


@admin.register(Bitacora)
class BitacoraAdmin(SoloLectura):
    list_display = ('fecha', 'empresa', 'usuario_nombre', 'rol', 'accion', 'objeto', 'objeto_id')
    list_filter = ('accion', 'empresa')
    search_fields = ('usuario_nombre', 'detalle')
