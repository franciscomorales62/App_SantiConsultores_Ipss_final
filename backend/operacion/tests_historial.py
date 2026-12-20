"""RF_07 CA9 (HR-10): historial inmodificable de cambios de estado y tareas diarias."""
from datetime import datetime, timedelta
from importlib import import_module
from io import StringIO
from unittest import mock

from django.apps import apps
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.db import transaction
from django.utils import timezone

from usuarios.models import Carpeta, Documento, VinculoEmpresa

from .management.commands.programador import siguiente_ejecucion
from .models import AsignacionServicio, Formato, HistorialEstadoDocumento, Registro, Servicio, TrabajadorNomina
from .tests import FIRMA, PNG
from . import tests_estados
from .tests_estados import HOY, dias
from .tests_ea3 import Base


def filas(documento_id):
    """Historial en orden cronológico: (anterior, nuevo, usuario, proceso)."""
    return [(h.estado_anterior, h.estado_nuevo, h.usuario.username if h.usuario else None, h.proceso)
            for h in HistorialEstadoDocumento.objects.filter(documento_id=documento_id).order_by('id')]


# Carga, validación y búsqueda de las pruebas de HR-09 (sin importar la clase, para no correr sus pruebas dos veces).
_hr09 = tests_estados.EstadosDocumentoTests


class HistorialEstadoTests(Base):
    cargar, validar, buscar = _hr09.cargar, _hr09.validar, _hr09.buscar

    def setUp(self):
        super().setUp()
        self.examen = tests_estados.tipo_cat('Examen preocupacional')
        self.licencia = tests_estados.tipo_cat('Licencia de conducir', requiere_aprobacion=True)
        self.carpeta_id = self.carpeta()['id']

    def historial(self, documento_id, rol='Administrador del cliente'):
        self.como(rol)
        return self.client.get(f'/api/documentos/{documento_id}/historial/')

    def test_la_carga_y_la_aprobacion_dejan_filas_con_el_usuario(self):
        doc = self.cargar(self.licencia, dias(60))['id']
        prevencionista = self.cuentas['Prevencionista'].username
        self.assertEqual(filas(doc), [('', 'PENDIENTE', prevencionista, 'carga')])
        self.validar(doc, 'APROBADO', rol='Administrador del cliente')
        admin_cliente = self.cuentas['Administrador del cliente']
        self.assertEqual(filas(doc)[1], ('PENDIENTE', 'VIGENTE', admin_cliente.username, 'aprobación'))
        r = self.historial(doc)
        self.assertEqual(r.status_code, 200)
        reciente = r.data[0]  # del más reciente al más antiguo
        self.assertEqual({k: reciente[k] for k in ('estado_anterior', 'estado_nuevo', 'usuario', 'proceso')},
                         {'estado_anterior': 'PENDIENTE', 'estado_nuevo': 'VIGENTE',
                          'usuario': admin_cliente.get_full_name().strip() or admin_cliente.username,
                          'proceso': 'aprobación'})
        self.assertEqual((r.data[1]['estado_anterior'], r.data[1]['estado_nuevo']), (None, 'PENDIENTE'))
        self.assertTrue(datetime.fromisoformat(reciente['fecha']))

        rechazado = self.cargar(self.licencia)['id']
        self.validar(rechazado, 'RECHAZADO', 'Ilegible')
        self.assertEqual(filas(rechazado)[-1], ('PENDIENTE', 'RECHAZADO', prevencionista, 'rechazo'))

    def test_una_validacion_repetida_no_duplica_filas(self):
        doc = self.cargar(self.licencia)['id']
        self.validar(doc, 'APROBADO')
        self.validar(doc, 'APROBADO')  # 409
        self.buscar()  # la lectura aplica el paso del tiempo, sin cambios
        self.assertEqual(len(filas(doc)), 2)

    def test_el_vencimiento_automatico_deja_una_fila_con_el_proceso(self):
        doc = self.cargar(self.examen, dias(20))['id']
        pendiente = self.cargar(self.licencia, dias(1))['id']
        salida = StringIO()
        call_command('tareas_diarias', fecha=dias(6).isoformat(), stdout=salida)
        self.assertIn('1 documento(s) cambiaron de estado', salida.getvalue())
        call_command('tareas_diarias', fecha=dias(21).isoformat(), stdout=StringIO())
        call_command('tareas_diarias', fecha=dias(21).isoformat(), stdout=StringIO())  # repetir no duplica
        self.assertEqual(filas(doc)[1:], [('VIGENTE', 'POR_VENCER', None, 'vencimiento automático'),
                                          ('POR_VENCER', 'VENCIDO', None, 'vencimiento automático')])
        self.assertEqual(len(filas(pendiente)), 1)  # lo que espera validación no vence
        self.assertEqual(self.historial(doc).data[0]['usuario'], None)

    def test_el_historial_es_inmodificable(self):
        doc = self.cargar(self.examen)['id']
        fila = HistorialEstadoDocumento.objects.get(documento_id=doc)
        with self.assertRaises(ValueError):
            fila.proceso = 'otro'
            fila.save()
        with self.assertRaises(ValueError):
            fila.delete()
        # Aunque se salte el ORM, PostgreSQL rechaza la modificación.
        with self.assertRaises(Exception), transaction.atomic():
            HistorialEstadoDocumento.objects.filter(pk=fila.pk).update(proceso='otro')
        with self.assertRaises(Exception), transaction.atomic():
            HistorialEstadoDocumento.objects.filter(pk=fila.pk).delete()
        self.assertEqual(filas(doc), [('', 'VIGENTE', self.cuentas['Prevencionista'].username, 'carga')])

    def test_aislamiento_del_historial(self):
        doc = self.cargar(self.examen)['id']
        ajeno = get_user_model().objects.create_user('ajeno', email='ajeno@op.test')
        ajeno.groups.add(Group.objects.get(name='Administrador del cliente'))
        VinculoEmpresa.objects.create(usuario=ajeno, empresa=self.otra, rut='19999999-9', correo=ajeno.email)
        self.client.force_authenticate(ajeno)
        self.assertEqual(self.client.get(f'/api/documentos/{doc}/historial/').status_code, 404)
        # El trabajador ve solo sus propios documentos; este no lo es.
        self.assertEqual(self.historial(doc, rol='Trabajador').status_code, 404)
        self.assertEqual(self.historial(999999).status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'/api/documentos/{doc}/historial/').status_code, 401)

    def test_el_registro_deja_el_envio_y_su_validacion(self):
        faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=faena)
        ana = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=faena, nombre='Ana Díaz',
                                              rut='11111111-1', cargo='Rigger')
        self.como('Supervisor')
        r = self.client.post('/api/registros/', {
            'formato_id': Formato.objects.get(codigo='SC-PRP-CHA-01').pk, 'version': 1, 'empresa_id': self.empresa.pk,
            'servicio_id': faena.pk, 'automaticos': {},
            'valores': {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': str(ana.pk), 'firma': FIRMA}],
                        'foto': [PNG], 'firma_supervisor': FIRMA}}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        registro = Registro.objects.get(pk=r.data['id'])
        self.como('Prevencionista')
        self.client.post(f'/api/registros/{registro.pk}/validacion/', {'estado': 'RECHAZADO', 'motivo': 'Sin fotos'})
        supervisor, prevencionista = self.cuentas['Supervisor'].username, self.cuentas['Prevencionista'].username
        self.assertEqual(filas(registro.documento_id), [('', 'PENDIENTE', supervisor, 'envío de registro'),
                                                        ('PENDIENTE', 'RECHAZADO', prevencionista,
                                                         'rechazo del registro'),
                                                        # HR-13: el PDF guardado se regenera con la validación.
                                                        ('RECHAZADO', 'RECHAZADO', prevencionista,
                                                         'PDF regenerado con la validación')])


class EstadoInicialTests(Base):
    def test_la_migracion_parte_el_historial_de_los_documentos_existentes(self):
        carpeta = Carpeta.objects.get(pk=self.carpeta()['id'])
        vigente = Documento.objects.create(carpeta=carpeta, nombre='A', tipo='T', fecha_documento=HOY)
        vencido = Documento.objects.create(carpeta=carpeta, nombre='B', tipo='T', fecha_documento=HOY,
                                           fecha_vencimiento=dias(-1), estado='VENCIDO')
        import_module('operacion.migrations.0011_historial_estado_documento').estado_inicial(apps, None)
        self.assertEqual(filas(vigente.pk), [('', 'VIGENTE', None, 'estado al activar el historial')])
        self.assertEqual(filas(vencido.pk), [('', 'VENCIDO', None, 'estado al activar el historial')])


class ProgramadorTests(Base):
    def test_calcula_las_proximas_seis_de_la_manana_en_chile(self):
        zona = timezone.get_current_timezone()

        def local(*partes):
            return timezone.make_aware(datetime(*partes), zona)

        self.assertEqual(siguiente_ejecucion(local(2026, 12, 20, 5, 59)), local(2026, 12, 20, 6, 0))
        self.assertEqual(siguiente_ejecucion(local(2026, 12, 20, 6, 0)), local(2026, 12, 21, 6, 0))
        self.assertEqual(siguiente_ejecucion(local(2026, 12, 20, 23, 30)), local(2026, 12, 21, 6, 0))
        # A las 06:00 locales aunque cambie el horario (Chile vuelve al horario de invierno en abril).
        for fecha in ((2026, 4, 3, 12, 0), (2026, 9, 5, 12, 0)):
            proxima = siguiente_ejecucion(local(*fecha))
            self.assertEqual((timezone.localtime(proxima, zona).hour, timezone.localtime(proxima, zona).minute), (6, 0))

    def test_ejecuta_las_tareas_al_iniciar_y_espera_la_proxima(self):
        carpeta = Carpeta.objects.get(pk=self.carpeta()['id'])
        atrasado = Documento.objects.create(carpeta=carpeta, nombre='A', tipo='T', fecha_documento=HOY,
                                            fecha_vencimiento=dias(-1))  # quedó VIGENTE: nadie recalculó

        class Fin(Exception):
            pass

        esperas = []

        def dormir(segundos):
            esperas.append(segundos)
            raise Fin

        salida = StringIO()
        with mock.patch('operacion.management.commands.programador.base_lista', return_value=True), \
                mock.patch('operacion.management.commands.programador.time.sleep', side_effect=dormir), \
                mock.patch('operacion.management.commands.programador.connections.close_all'), \
                mock.patch('operacion.management.commands.programador.signal.signal'), \
                self.assertRaises(Fin):
            call_command('programador', stdout=salida)
        self.assertEqual(filas(atrasado.pk), [('VIGENTE', 'VENCIDO', None, 'vencimiento automático')])
        self.assertIn('próxima ejecución', salida.getvalue())
        self.assertTrue(0 < esperas[0] <= timedelta(days=1).total_seconds())
