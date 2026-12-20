"""RF_07 CA1 (HR-07): crea el catálogo de tipos a partir de los textos existentes y enlaza los registros.

- Un TipoDocumento por cada texto distinto (sin distinguir mayúsculas ni espacios) de Requisito.tipo_documento y
  Documento.tipo. 'Escaneo' y 'Registro' no son tipos: son etiquetas de origen que el sistema puso por defecto.
- Si un mandante exigía el mismo tipo dos veces (distinto solo en mayúsculas), queda activo el requisito más antiguo.
"""
from django.db import migrations

ETIQUETAS_DE_ORIGEN = {'escaneo', 'registro'}


def clave(texto):
    return ' '.join(str(texto or '').split()).lower()


def crear_catalogo(apps, schema_editor):
    TipoDocumento = apps.get_model('usuarios', 'TipoDocumento')
    Documento = apps.get_model('usuarios', 'Documento')
    Requisito = apps.get_model('operacion', 'Requisito')

    tipos = {clave(t.nombre): t for t in TipoDocumento.objects.all()}
    textos = list(Requisito.objects.order_by('id').values_list('tipo_documento', flat=True))
    textos += list(Documento.objects.order_by('id').values_list('tipo', flat=True))
    for texto in textos:
        k = clave(texto)
        if k and k not in ETIQUETAS_DE_ORIGEN and k not in tipos:
            tipos[k] = TipoDocumento.objects.create(nombre=' '.join(str(texto).split())[:100])

    vistos = set()
    for r in Requisito.objects.order_by('id'):
        tipo = tipos.get(clave(r.tipo_documento))
        if tipo is None:
            continue
        unico = (r.empresa_id, r.mandante, tipo.pk)
        campos = ['tipo']
        if r.activo and unico in vistos:
            r.activo = False
            campos.append('activo')
        elif r.activo:
            vistos.add(unico)
        r.tipo = tipo
        r.save(update_fields=campos)

    por_tipo = {}
    for pk, texto in Documento.objects.filter(tipo_documento__isnull=True).values_list('id', 'tipo'):
        tipo = tipos.get(clave(texto))
        if tipo is not None:
            por_tipo.setdefault(tipo.pk, []).append(pk)
    for tipo_id, ids in por_tipo.items():
        Documento.objects.filter(pk__in=ids).update(tipo_documento_id=tipo_id)


class Migration(migrations.Migration):

    dependencies = [
        ('operacion', '0008_tipos_documento'),
        ('usuarios', '0015_tipos_documento'),
    ]

    operations = [migrations.RunPython(crear_catalogo, migrations.RunPython.noop)]
