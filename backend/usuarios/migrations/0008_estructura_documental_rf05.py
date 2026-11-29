from django.db import migrations, models
import django.db.models.deletion
import django.db.models.functions.text


def completar_departamentos(apps, schema_editor):
    Empresa = apps.get_model('usuarios', 'Empresa')
    Departamento = apps.get_model('usuarios', 'Departamento')
    alias = schema_editor.connection.alias
    codigos = ('RRHH', 'PREVENCION', 'OPERACIONES', 'ADMINISTRACION')
    for empresa_id in Empresa.objects.using(alias).values_list('id', flat=True).iterator():
        Departamento.objects.using(alias).bulk_create([
            Departamento(empresa_id=empresa_id, codigo=codigo) for codigo in codigos
        ])


class Migration(migrations.Migration):
    dependencies = [('usuarios', '0007_bloqueo_acceso_rf01')]
    operations = [
        migrations.CreateModel(
            name='Departamento',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('codigo', models.CharField(choices=[
                    ('RRHH', 'Recursos Humanos'), ('PREVENCION', 'Prevención de Riesgos'),
                    ('OPERACIONES', 'Operaciones'), ('ADMINISTRACION', 'Administración General'),
                ], max_length=14)),
                ('empresa', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                              related_name='departamentos', to='usuarios.empresa')),
            ],
            options={'ordering': ('id',), 'constraints': [
                models.UniqueConstraint(fields=('empresa', 'codigo'), name='rf05_departamento_unico'),
            ]},
        ),
        migrations.CreateModel(
            name='Carpeta',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('nombre', models.CharField(max_length=120)),
                ('departamento', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                                   related_name='carpetas', to='usuarios.departamento')),
            ],
            options={'ordering': ('nombre', 'id'), 'constraints': [
                models.UniqueConstraint(
                    django.db.models.functions.text.Lower('nombre'), 'departamento', name='rf05_carpeta_unica',
                ),
            ]},
        ),
        migrations.RunPython(completar_departamentos, migrations.RunPython.noop),
    ]
