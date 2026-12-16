"""RNF_03: huella SHA-256 del registro guardada al enviar.

Los registros existentes reciben la huella de su contenido actual (la mejor referencia disponible desde ahora).
"""
import hashlib
import json

from django.db import migrations, models


def huella(r):
    # Misma definición que operacion.pdf_registro.huella (copiada: una migración no debe depender del código vivo).
    contenido = json.dumps({
        'formato': r.formato.codigo, 'version': r.version, 'empresa': r.empresa_id, 'servicio': r.servicio_id,
        'usuario': r.usuario_id, 'valores': r.valores, 'automaticos': r.automaticos,
    }, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(contenido.encode()).hexdigest()


def registrar_huellas(apps, schema_editor):
    Registro = apps.get_model('operacion', 'Registro')
    for r in Registro.objects.select_related('formato').iterator():
        Registro.objects.filter(pk=r.pk).update(hash_sha256=huella(r))


class Migration(migrations.Migration):

    dependencies = [
        ('operacion', '0003_requisitos_calendario_bitacora'),
    ]

    operations = [
        migrations.AddField(
            model_name='registro',
            name='hash_sha256',
            field=models.CharField(blank=True, default='', max_length=64),
        ),
        migrations.RunPython(registrar_huellas, migrations.RunPython.noop),
    ]
