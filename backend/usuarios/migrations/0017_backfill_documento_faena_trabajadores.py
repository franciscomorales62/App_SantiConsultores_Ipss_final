"""RF_05 CA4 (HR-08): enlaza los documentos existentes con su faena y sus trabajadores.

- Documentos de un registro de formato: la faena y los trabajadores del registro.
- Documentos cargados o escaneados: el texto `trabajador` se enlaza con la nómina de la empresa del documento cuando
  el nombre coincide (sin distinguir mayúsculas ni espacios) con **un solo** trabajador. Con homónimos no se enlaza:
  así nadie ve documentos ajenos. El texto se conserva.
"""
from django.db import migrations


def clave(texto):
    return ' '.join(str(texto or '').split()).lower()


def enlazar(apps, schema_editor):
    Documento = apps.get_model('usuarios', 'Documento')
    Registro = apps.get_model('operacion', 'Registro')
    TrabajadorNomina = apps.get_model('operacion', 'TrabajadorNomina')

    for registro in Registro.objects.filter(documento__isnull=False).prefetch_related('trabajadores'):
        Documento.objects.filter(pk=registro.documento_id, servicio__isnull=True).update(servicio_id=registro.servicio_id)
        documento = Documento.objects.get(pk=registro.documento_id)
        documento.trabajadores.add(*registro.trabajadores.all())

    por_empresa = {}
    for t in TrabajadorNomina.objects.all():
        por_empresa.setdefault(t.empresa_id, {}).setdefault(clave(t.nombre), []).append(t.pk)
    for documento in Documento.objects.exclude(origen='FORMATO').exclude(trabajador='').select_related(
            'carpeta__departamento'):
        candidatos = por_empresa.get(documento.carpeta.departamento.empresa_id, {}).get(clave(documento.trabajador), [])
        if len(candidatos) == 1:
            documento.trabajadores.add(candidatos[0])


class Migration(migrations.Migration):

    dependencies = [
        ('usuarios', '0016_documento_faena_trabajadores'),
        ('operacion', '0009_backfill_tipos_documento'),
    ]

    operations = [migrations.RunPython(enlazar, migrations.RunPython.noop)]
