import json
from pathlib import Path

from django.db import migrations


def cargar(apps, schema_editor):
    """Carpetas base de la pauta (las mismas del frontend)."""
    CarpetaBase = apps.get_model('operacion', 'CarpetaBase')
    semilla = json.loads((Path(__file__).resolve().parent.parent / 'semilla_pauta.json').read_text(encoding='utf-8'))
    for c in semilla['carpetas']:
        CarpetaBase.objects.update_or_create(id=c['id'], defaults={
            'departamento': c['departamento'], 'nombre': c['nombre'], 'orden': c['orden']})


class Migration(migrations.Migration):
    dependencies = [('operacion', '0001_initial')]
    operations = [migrations.RunPython(cargar, migrations.RunPython.noop)]
