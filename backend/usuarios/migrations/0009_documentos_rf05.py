from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('usuarios', '0008_estructura_documental_rf05')]
    operations = [
        migrations.CreateModel(
            name='Documento',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('nombre', models.CharField(max_length=180)),
                ('tipo', models.CharField(max_length=100)),
                ('fecha_documento', models.DateField()),
                ('carpeta', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                               related_name='documentos', to='usuarios.carpeta')),
            ],
            options={'ordering': ('-fecha_documento', 'id')},
        ),
    ]
