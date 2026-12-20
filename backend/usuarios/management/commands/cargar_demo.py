"""Carga datos ficticios de demostracion para revisar el prototipo.

Uso: python manage.py cargar_demo

Es idempotente: si los datos ya existen, los actualiza y restablece la
contrasena de demostracion. Todos los datos son ficticios.
"""
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management.base import BaseCommand
from django.db import transaction

from usuarios.models import Carpeta, Departamento, Empresa
from usuarios.vinculos_empresa import guardar_vinculo

CLAVE_DEMO = 'SantiDemo2026!'

EMPRESAS = (
    {'razon_social': 'Montajes Atacama Demo SpA', 'rut': '76111222-8',
     'contacto': 'contacto@montajes-demo.test'},
    {'razon_social': 'Servicios Industriales Norte Demo Ltda.', 'rut': '77333444-7',
     'contacto': 'contacto@norte-demo.test'},
)

# (usuario, nombre, apellido, correo, rol, indice_empresa, rut_persona)
CUENTAS = (
    ('admin_santi', 'Administración', 'Santi', 'admin@santi-demo.test', 'Super administrador', None, None),
    ('gerente_a', 'Gabriela', 'Gerente', 'gerente@montajes-demo.test', 'Administrador del cliente', 0, '15111222-6'),
    ('revisor_a', 'Rocío', 'Revisora', 'revisor@montajes-demo.test', 'Revisor', 0, '16222333-K'),
    ('prevencion_a', 'Paula', 'Prevención', 'prevencion@montajes-demo.test', 'Prevencionista', 0, '17333444-3'),
    ('supervisor_a', 'Sergio', 'Supervisor', 'supervisor@montajes-demo.test', 'Supervisor', 0,
     '18444555-7'),
    ('trabajador_a', 'Tomás', 'Trabajador', 'trabajador@montajes-demo.test', 'Trabajador', 0, '19555666-0'),
    ('gerente_b', 'Bárbara', 'Gerente', 'gerente@norte-demo.test', 'Administrador del cliente', 1, '14666777-5'),
    # Misma persona en las dos empresas (mismo correo y clave): al ingresar elige la empresa.
    ('prevencion_b', 'Paula', 'Prevención', 'prevencion@montajes-demo.test', 'Prevencionista', 1, '17333444-3'),
)

CARPETAS = {
    Departamento.Codigo.RRHH: ('Contratos', 'Anexos'),
    Departamento.Codigo.PREVENCION: ('Charlas diarias', 'Entregas de EPP'),
    Departamento.Codigo.OPERACIONES: ('Procedimientos',),
    Departamento.Codigo.ADMINISTRACION: ('Facturas',),
}


class Command(BaseCommand):
    help = 'Carga empresas, usuarios y carpetas ficticias para la demostracion.'

    @transaction.atomic
    def handle(self, *args, **options):
        empresas = []
        for datos in EMPRESAS:
            empresa, _ = Empresa.objects.update_or_create(
                rut=datos['rut'], defaults={**datos, 'activa': True},
            )
            empresas.append(empresa)
            for codigo, nombres in CARPETAS.items():
                departamento = Departamento.objects.get(empresa=empresa, codigo=codigo)
                for nombre in nombres:
                    Carpeta.objects.get_or_create(departamento=departamento, nombre=nombre)

        usuarios = get_user_model().objects
        for usuario, nombre, apellido, correo, rol, indice, rut in CUENTAS:
            cuenta, _ = usuarios.get_or_create(username=usuario)
            cuenta.first_name, cuenta.last_name, cuenta.email = nombre, apellido, correo
            cuenta.is_active = True
            cuenta.set_password(CLAVE_DEMO)
            cuenta.save()
            cuenta.groups.set([Group.objects.get_or_create(name=rol)[0]])
            if indice is not None:
                guardar_vinculo(cuenta, empresas[indice], rut)

        self.stdout.write(self.style.SUCCESS(
            f'Datos de demostracion listos: {len(empresas)} empresas y {len(CUENTAS)} cuentas.'
        ))
        from django.core.management import call_command
        call_command('cargar_operacion_demo', stdout=self.stdout)
        # RF_02 CA4: el supervisor de demostración trabaja en la primera faena de su empresa.
        from operacion.models import AsignacionServicio, Servicio
        for usuario, *_resto, rol, indice, _rut in CUENTAS:
            faena = Servicio.objects.filter(empresa=empresas[indice]).order_by('id').first() if indice is not None else None
            if rol == 'Supervisor' and faena is not None:
                AsignacionServicio.objects.get_or_create(usuario=usuarios.get(username=usuario), servicio=faena)
