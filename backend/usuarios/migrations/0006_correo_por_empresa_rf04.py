from django.db import migrations, models


def copiar_correos(apps, schema_editor):
    Vinculo = apps.get_model('usuarios', 'VinculoEmpresa')
    alias = schema_editor.connection.alias
    vistos = set()
    for vinculo in Vinculo.objects.using(alias).select_related('usuario').iterator():
        correo = (vinculo.usuario.email or '').strip().lower() or None
        clave = (vinculo.empresa_id, correo)
        if correo and clave in vistos:
            raise RuntimeError(
                f'La empresa {vinculo.empresa_id} tiene correos duplicados. '
                'Corrige sus cuentas antes de reintentar la migración.'
            )
        if correo:
            vistos.add(clave)
            Vinculo.objects.using(alias).filter(pk=vinculo.pk).update(correo=correo)


class Migration(migrations.Migration):
    dependencies = [('usuarios', '0005_roles_cliente_rf04')]
    operations = [
        migrations.AddField(
            model_name='vinculoempresa', name='correo',
            field=models.EmailField(max_length=254, null=True, editable=False),
        ),
        migrations.RunPython(copiar_correos, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name='vinculoempresa',
            constraint=models.UniqueConstraint(
                fields=('empresa', 'correo'), name='usuarios_correo_unico_por_empresa',
            ),
        ),
    ]
