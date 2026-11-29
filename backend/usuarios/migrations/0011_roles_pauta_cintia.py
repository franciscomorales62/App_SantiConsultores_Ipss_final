"""Roles de la pauta de Santi Consultores (SC-PAU-APP-01).

- Administrador -> Super administrador
- Gerente PYME -> Administrador del cliente
- Encargado RRHH -> Administrador del cliente (en la pauta, la documentación de la empresa la gestiona el administrador del cliente)
- Supervisor de faena -> Supervisor
- Profesional (equipo Santi) -> Super administrador
- Usuario -> se elimina (rol genérico sin permisos)
- Se crea Revisor (mandante: solo lectura y observaciones)
"""
from django.db import migrations

CAMBIOS = (
    ('Administrador', 'Super administrador'),
    ('Gerente PYME', 'Administrador del cliente'),
    ('Encargado RRHH', 'Administrador del cliente'),
    ('Supervisor de faena', 'Supervisor'),
    ('Profesional', 'Super administrador'),
)


def aplicar(apps, schema_editor):
    Group = apps.get_model('auth', 'Group')
    for anterior, nuevo in CAMBIOS:
        destino, _ = Group.objects.get_or_create(name=nuevo)
        origen = Group.objects.filter(name=anterior).first()
        if origen is None:
            continue
        for usuario in origen.user_set.all():
            usuario.groups.add(destino)
        origen.delete()
    Group.objects.filter(name='Usuario').delete()
    for nombre in ('Super administrador', 'Administrador del cliente', 'Supervisor', 'Prevencionista', 'Trabajador', 'Revisor'):
        Group.objects.get_or_create(name=nombre)


class Migration(migrations.Migration):
    dependencies = [('usuarios', '0010_almacenamiento_documental_rf06'), ('auth', '0012_alter_user_first_name_max_length')]
    operations = [migrations.RunPython(aplicar, migrations.RunPython.noop)]
