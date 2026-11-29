"""Carga los formatos de la pauta (Ola 1 configurada) y, para las empresas de demostración,
servicios y una nómina ficticia. Datos ficticios, iguales a los del frontend."""
import json
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import transaction

from operacion.models import CarpetaBase, Formato, Servicio, TrabajadorNomina, VersionFormato
from usuarios.models import Empresa

SEMILLA = Path(__file__).resolve().parents[2] / 'semilla_pauta.json'


def calcular_dv(cuerpo):
    suma, m = 0, 2
    for c in reversed(cuerpo):
        suma += int(c) * m
        m = 2 if m == 7 else m + 1
    r = 11 - suma % 11
    return '0' if r == 11 else 'K' if r == 10 else str(r)


class Command(BaseCommand):
    help = 'Carga formatos de la pauta, servicios y nómina ficticia'

    @transaction.atomic
    def handle(self, *args, **opciones):
        semilla = json.loads(SEMILLA.read_text(encoding='utf-8'))
        for f in semilla['formatos']:
            formato, creado = Formato.objects.update_or_create(codigo=f['codigo'], defaults={
                'codigo_ref': f.get('codigo_ref') or '', 'nombre': f['nombre'], 'departamento': f['departamento'],
                'carpeta': CarpetaBase.objects.get(pk=f['carpeta_id']), 'ola': f['ola'], 'captura': f['captura'],
                'frecuencia': f['frecuencia'], 'hora_limite': f.get('hora_limite'), 'llena': f['llena'],
                'firma': f['firma'], 'valida': f['valida'], 'evidencia': f['evidencia'], 'estado': f['estado'],
            })
            for v in f['versiones']:
                VersionFormato.objects.get_or_create(formato=formato, version=v['version'],
                                                     defaults={'autor': v['autor'], 'campos': v['campos']})
        empresas = list(Empresa.objects.order_by('id')[:2])
        servicios = {}
        for s in semilla['servicios']:
            if s['empresa_id'] > len(empresas):
                continue
            servicios[s['id']], _ = Servicio.objects.get_or_create(
                empresa=empresas[s['empresa_id'] - 1], nombre=s['nombre'],
                defaults={'mandante': s['mandante'], 'fecha_inicio': s['fecha_inicio'], 'fecha_termino': s['fecha_termino']})
        for i, t in enumerate(semilla['trabajadores']):
            servicio = servicios.get(t['servicio_id'])
            if servicio is None:
                continue
            cuerpo = str(20000000 + i)
            TrabajadorNomina.objects.get_or_create(empresa=servicio.empresa, rut=f'{cuerpo}-{calcular_dv(cuerpo)}',
                                                   defaults={'servicio': servicio, 'nombre': t['nombre'], 'cargo': t['cargo']})
        self.stdout.write(f'Formatos: {Formato.objects.count()} · servicios: {Servicio.objects.count()} · '
                          f'nómina: {TrabajadorNomina.objects.count()}')
