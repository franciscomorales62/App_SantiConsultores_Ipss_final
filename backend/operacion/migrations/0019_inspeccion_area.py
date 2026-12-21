"""HR-15: publica la inspección de área (SC-PRP-INS-01) con las preguntas de `semilla_pauta.json`.

Las preguntas son **provisorias, de prueba**, mientras la clienta entrega las definitivas. Solo actúa si el formato
existe, sigue `SIN_CONFIGURAR` y no tiene versiones: no pisa lo que alguien haya configurado con el constructor. En una
base nueva el formato aún no existe (lo crea `cargar_demo` desde la misma semilla) y la migración no hace nada.
"""
import json
from pathlib import Path

from django.db import migrations

CODIGO = 'SC-PRP-INS-01'


def semilla():
    datos = json.loads((Path(__file__).resolve().parent.parent / 'semilla_pauta.json').read_text(encoding='utf-8'))
    return next(f for f in datos['formatos'] if f['codigo'] == CODIGO)


def publicar(apps, schema_editor):
    Formato = apps.get_model('operacion', 'Formato')
    VersionFormato = apps.get_model('operacion', 'VersionFormato')
    formato = Formato.objects.filter(codigo=CODIGO, estado='SIN_CONFIGURAR').first()
    if formato is None or VersionFormato.objects.filter(formato=formato).exists():
        return
    f = semilla()
    for v in f['versiones']:
        VersionFormato.objects.create(formato=formato, version=v['version'], autor=v['autor'], campos=v['campos'])
    Formato.objects.filter(pk=formato.pk).update(estado=f['estado'], firma=f['firma'], valida=f['valida'],
                                                 evidencia=f['evidencia'])


def retirar(apps, schema_editor):
    """Vuelve atrás solo si el formato no tiene registros ni otras versiones que las de la semilla."""
    Formato = apps.get_model('operacion', 'Formato')
    VersionFormato = apps.get_model('operacion', 'VersionFormato')
    formato = Formato.objects.filter(codigo=CODIGO).first()
    if formato is None or formato.registros.exists():
        return
    autores = {v['autor'] for v in semilla()['versiones']}
    versiones = VersionFormato.objects.filter(formato=formato)
    if versiones.exists() and not versiones.exclude(autor__in=autores).exists():
        versiones.delete()
        Formato.objects.filter(pk=formato.pk).update(estado='SIN_CONFIGURAR', firma='', valida='', evidencia='')


class Migration(migrations.Migration):
    dependencies = [('operacion', '0018_firmas_posteriores')]
    operations = [migrations.RunPython(publicar, retirar)]
