"""RF_07 (HR-09): calcula el estado guardado de los documentos existentes.

Copia de las reglas de `operacion/estados.py` (una migración no debe importar código que puede cambiar):

- documento de un registro RECHAZADO: RECHAZADO, con el motivo del registro;
- documento de un registro ENVIADO: PENDIENTE;
- el resto, por fecha: VENCIDO, POR_VENCER (15 días) o VIGENTE; sin vencimiento nunca vence (CA10).

Los documentos ya cargados no quedan esperando aprobación: la regla `requiere_aprobacion` se aplica desde ahora,
al cargar. Al revertir no hace nada (las columnas se eliminan en 0018).
"""
from datetime import date, timedelta

from django.db import migrations

DIAS_AVISO = 15


def por_fecha(vence, hoy):
    if vence is None:
        return 'VIGENTE'
    if vence < hoy:
        return 'VENCIDO'
    if vence <= hoy + timedelta(days=DIAS_AVISO):
        return 'POR_VENCER'
    return 'VIGENTE'


def calcular(apps, schema_editor):
    Documento = apps.get_model('usuarios', 'Documento')
    Registro = apps.get_model('operacion', 'Registro')
    hoy = date.today()
    registros = {r.documento_id: r for r in Registro.objects.filter(documento__isnull=False)}
    cambiados = []
    for documento in Documento.objects.all():
        registro = registros.get(documento.pk)
        if registro is not None and registro.estado == 'RECHAZADO':
            documento.estado, documento.motivo_rechazo = 'RECHAZADO', registro.motivo
        elif registro is not None and registro.estado == 'ENVIADO':
            documento.estado = 'PENDIENTE'
        else:
            documento.estado = por_fecha(documento.fecha_vencimiento, hoy)
        cambiados.append(documento)
    Documento.objects.bulk_update(cambiados, ['estado', 'motivo_rechazo'], batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ('operacion', '0010_requisito_dias_aviso_15'),
        ('usuarios', '0018_documento_estado'),
    ]

    operations = [
        migrations.RunPython(calcular, migrations.RunPython.noop),
    ]
