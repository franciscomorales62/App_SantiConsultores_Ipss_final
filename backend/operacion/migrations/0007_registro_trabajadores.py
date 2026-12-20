"""RF_02 CA3 y RF_08 CA4 (HR-04): cada registro queda asociado a los trabajadores de la nómina que participan.

Incluye el backfill de los registros existentes: se leen los campos tipo trabajador (también dentro de tablas)
de la versión del formato con que se llenó y se enlazan los IDs que son de la nómina de la misma empresa.
"""
from django.db import migrations, models


def valores_trabajador(campos, valores):
    """Copia estable de reglas.trabajadores_del_registro (las migraciones no dependen del código vivo)."""
    valores = valores if isinstance(valores, dict) else {}
    encontrados = []
    for campo in campos or []:
        cid = campo.get('id')
        if campo.get('tipo') == 'tabla':
            filas = valores.get(cid) if isinstance(valores.get(cid), list) else []
            for fila in filas:
                for col in campo.get('columnas') or []:
                    v = fila.get(col.get('id')) if isinstance(fila, dict) else None
                    if col.get('tipo') == 'trabajador' and v not in (None, ''):
                        encontrados.append(v)
        elif campo.get('tipo') == 'trabajador' and valores.get(cid) not in (None, ''):
            encontrados.append(valores[cid])
    return encontrados


def enlazar_trabajadores(apps, schema_editor):
    Registro = apps.get_model('operacion', 'Registro')
    VersionFormato = apps.get_model('operacion', 'VersionFormato')
    TrabajadorNomina = apps.get_model('operacion', 'TrabajadorNomina')
    campos_de = {}
    for registro in Registro.objects.all().iterator():
        clave = (registro.formato_id, registro.version)
        if clave not in campos_de:
            version = VersionFormato.objects.filter(formato_id=registro.formato_id, version=registro.version).first()
            campos_de[clave] = version.campos if version else []
        ids = {int(v) for v in valores_trabajador(campos_de[clave], registro.valores)
               if str(v).isascii() and str(v).isdigit()}
        if ids:
            registro.trabajadores.set(TrabajadorNomina.objects.filter(empresa_id=registro.empresa_id, pk__in=ids))


class Migration(migrations.Migration):

    dependencies = [
        ('operacion', '0006_nomina'),
    ]

    operations = [
        migrations.AddField(
            model_name='registro',
            name='trabajadores',
            field=models.ManyToManyField(blank=True, related_name='registros', to='operacion.trabajadornomina'),
        ),
        migrations.RunPython(enlazar_trabajadores, migrations.RunPython.noop),
    ]
