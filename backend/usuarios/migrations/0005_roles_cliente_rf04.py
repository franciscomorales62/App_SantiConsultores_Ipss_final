from django.db import migrations


def crear_roles(apps, schema_editor):
    grupo = apps.get_model('auth', 'Group')
    for rol in ('Gerente PYME', 'Encargado RRHH', 'Prevencionista', 'Supervisor de faena', 'Trabajador'):
        grupo.objects.using(schema_editor.connection.alias).get_or_create(name=rol)


class Migration(migrations.Migration):
    dependencies = [('usuarios', '0004_vinculo_empresa_rf04')]
    operations = [migrations.RunPython(crear_roles, migrations.RunPython.noop)]
