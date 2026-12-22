"""RF_15 CA1 y CA2 (HR-40): registro de la negativa a realizar una tarea y aviso inmediato al prevencionista."""
import os
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core import mail
from django.utils import timezone

from usuarios.models import Documento, VinculoEmpresa

from .models import (
    AsignacionServicio, Bitacora, Formato, NegativaTarea, Notificacion, Servicio, TareaProgramada, TrabajadorNomina,
)
from .tests import FIRMA, PDF
from .tests_ea3 import Base

FOTO = FIRMA  # un PNG válido


class Preparacion(Base):
    url = '/api/negativas/'

    def setUp(self):
        super().setUp()
        hoy = timezone.localdate()
        self.supervisor, self.prev = self.cuentas['Supervisor'], self.cuentas['Prevencionista']
        AsignacionServicio.objects.filter(usuario=self.supervisor).delete()
        self.suya = Servicio.objects.create(empresa=self.empresa, nombre='Faena propia', mandante='M', fecha_inicio=hoy)
        self.ajena = Servicio.objects.create(empresa=self.empresa, nombre='Faena de otro', mandante='M', fecha_inicio=hoy)
        AsignacionServicio.objects.create(usuario=self.supervisor, servicio=self.suya)
        VinculoEmpresa.objects.filter(usuario=self.cuentas['Trabajador']).update(rut='16666666-K')
        self.trabajador = get_user_model().objects.get(pk=self.cuentas['Trabajador'].pk)
        self.ana = self.nomina('Ana Díaz', '16666666-K', self.suya)
        self.beto = self.nomina('Beto Soto', '17777777-7', self.suya)
        self.carla = self.nomina('Carla Paz', '18888888-8', self.ajena)
        formato = Formato.objects.first()
        self.tarea = TareaProgramada.objects.create(servicio=self.suya, formato=formato, frecuencia='DIARIA',
                                                    fecha_inicio=hoy, nombre='Montaje de vigas')
        self.tarea_ajena = TareaProgramada.objects.create(servicio=self.ajena, formato=formato, frecuencia='DIARIA',
                                                          fecha_inicio=hoy, nombre='Izaje')
        self.terminada = TareaProgramada.objects.create(
            servicio=self.suya, formato=formato, frecuencia='DIARIA', fecha_inicio=hoy - timedelta(days=9),
            fecha_fin=hoy - timedelta(days=1), nombre='Terminada')
        mail.outbox = []

    def nomina(self, nombre, rut, servicio):
        return TrabajadorNomina.objects.create(empresa=servicio.empresa, nombre=nombre, rut=rut, servicio=servicio)

    def registrar(self, usuario=None, **extra):
        self.client.force_authenticate(usuario or self.supervisor)
        datos = {'servicio_id': self.suya.pk, 'trabajador_id': self.beto.pk, 'tarea': 'Soldar en altura',
                 'riesgo': 'Andamio sin barandas\nni línea de vida', 'fecha': timezone.localdate().isoformat(),
                 'hora': '10:15', **extra}
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(self.url, datos, format='json')

    def cuenta_en(self, empresa, rol, rut):
        u = get_user_model().objects.create_user(f'c{rut}', email=f'c{rut}@op.test', first_name='Cuenta')
        u.groups.add(Group.objects.get(name=rol))
        VinculoEmpresa.objects.create(usuario=u, empresa=empresa, rut=rut, correo=u.email)
        return u

    def ids(self, usuario):
        self.client.force_authenticate(usuario)
        r = self.client.get(self.url)
        self.assertEqual(r.status_code, 200, r.data)
        return [n['id'] for n in r.data]


class NegativasTests(Preparacion):
    def test_el_supervisor_registra_y_se_avisa_al_prevencionista(self):
        r = self.registrar()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['trabajador'], r.data['tarea'], r.data['servicio'], r.data['estado'], r.data['hora'], r.data['evidencias']),
                         ('Beto Soto', 'Soldar en altura', 'Faena propia', 'ABIERTA', '10:15', []))
        self.assertIn('\n', r.data['riesgo'])
        self.assertEqual(r.data['avisados'], 1)
        avisos = Notificacion.objects.filter(tipo='NEGATIVA')
        self.assertEqual([a.usuario for a in avisos], [self.prev])
        for texto in ('Beto Soto', 'Soldar en altura', 'Faena propia', 'Andamio sin barandas'):
            self.assertIn(texto, avisos[0].mensaje)
        self.assertEqual([m.to for m in mail.outbox], [[self.prev.email]])
        self.assertTrue(Bitacora.objects.filter(accion='REGISTRAR', objeto='negativa_tarea', usuario=self.supervisor).exists())

    def test_el_trabajador_registra_solo_la_propia(self):
        # Aunque envíe otro trabajador y otra faena, queda a su nombre y en su faena.
        r = self.registrar(self.trabajador, trabajador_id=self.carla.pk, servicio_id=self.ajena.pk)
        self.assertEqual((r.status_code, r.data['trabajador'], r.data['servicio']), (201, 'Ana Díaz', 'Faena propia'))
        self.registrar()  # la de Beto
        self.assertEqual(self.ids(self.trabajador), [r.data['id']])
        self.assertEqual(Notificacion.objects.filter(tipo='NEGATIVA', usuario=self.prev).count(), 2)

    def test_trabajador_sin_ficha_o_sin_faena(self):
        TrabajadorNomina.objects.filter(pk=self.ana.pk).update(servicio=None)
        self.assertIn('faena', str(self.registrar(self.trabajador).data['detail']))
        TrabajadorNomina.objects.filter(pk=self.ana.pk).update(servicio=self.suya, activo=False)
        r = self.registrar(self.trabajador)
        self.assertEqual(r.status_code, 400)
        self.assertIn('nómina', str(r.data['detail']))
        self.assertFalse(NegativaTarea.objects.exists())

    def test_tarea_del_calendario_o_texto_libre(self):
        r = self.registrar(tarea_id=self.tarea.pk, tarea='')
        self.assertEqual((r.data['tarea'], r.data['tarea_id']), ('Montaje de vigas', self.tarea.pk))
        for otra in (self.tarea_ajena.pk, self.terminada.pk, 0, 'x'):
            self.assertEqual(self.registrar(tarea_id=otra).status_code, 400)
        self.tarea.delete()  # la negativa conserva el nombre
        n = NegativaTarea.objects.get()
        self.assertEqual((n.tarea, n.tarea_programada), ('Montaje de vigas', None))

    def test_opciones_para_cada_rol(self):
        self.client.force_authenticate(self.supervisor)
        d = self.client.get(f'{self.url}opciones/').data
        self.assertEqual(([x['nombre'] for x in d['faenas']], {x['nombre'] for x in d['trabajadores']}, [x['nombre'] for x in d['tareas']]),
                         (['Faena propia'], {'Ana Díaz', 'Beto Soto'}, ['Montaje de vigas']))
        self.client.force_authenticate(self.trabajador)
        d = self.client.get(f'{self.url}opciones/').data
        self.assertEqual([x['nombre'] for x in d['trabajadores']], ['Ana Díaz'])
        for rol in ('Prevencionista', 'Administrador del cliente', 'Revisor', 'admin'):
            self.como(rol)
            self.assertEqual(self.client.get(f'{self.url}opciones/').status_code, 403, rol)

    def test_permisos_faenas_y_aislamiento(self):
        propia = self.registrar().data['id']
        for rol in ('Prevencionista', 'Administrador del cliente', 'Revisor'):
            self.assertEqual(self.registrar(self.cuentas[rol]).status_code, 403, rol)
        self.assertEqual(self.registrar(self.admin).status_code, 403)
        self.assertEqual(self.registrar(servicio_id=self.ajena.pk, trabajador_id=self.carla.pk).status_code, 403)
        self.assertEqual(self.registrar(trabajador_id=self.carla.pk).status_code, 400)  # de otra faena
        AsignacionServicio.objects.create(usuario=self.supervisor, servicio=self.ajena)
        en_ajena = self.registrar(servicio_id=self.ajena.pk, trabajador_id=self.carla.pk).data['id']
        AsignacionServicio.objects.filter(servicio=self.ajena).delete()
        self.assertEqual(self.ids(self.supervisor), [propia])
        for usuario in (self.prev, self.cuentas['Administrador del cliente'], self.admin):
            self.assertEqual(set(self.ids(usuario)), {propia, en_ajena})
        self.como('Revisor')
        self.assertEqual(self.client.get(self.url).status_code, 403)
        # Otra empresa: ni ve ni registra en esta, y un trabajador con el mismo RUT tampoco.
        for rol, rut in (('Prevencionista', '12222222-2'), ('Supervisor', '18888888-8'), ('Trabajador', '16666666-K')):
            ajeno = self.cuenta_en(self.otra, rol, rut)
            self.assertEqual(self.ids(ajeno), [])
            if rol == 'Supervisor':
                self.assertEqual(self.registrar(ajeno).status_code, 400)
        self.assertFalse(Notificacion.objects.filter(usuario__vinculo_empresa__empresa=self.otra).exists())

    def test_respaldos_opcionales(self):
        r = self.registrar(self.trabajador, evidencias=[{'nombre': 'andamio.png', 'contenido': FOTO}, {'nombre': 'informe.pdf', 'contenido': PDF}])
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual([e['nombre'] for e in sorted(r.data['evidencias'], key=lambda e: e['id'])], ['andamio.png', 'informe.pdf'])
        d = Documento.objects.get(pk=min(e['id'] for e in r.data['evidencias']))
        self.assertEqual((d.carpeta.nombre, d.servicio, list(d.trabajadores.all()), d.tipo_documento, d.obligatorio),
                         ('Incidentes y hallazgos', self.suya, [self.ana], None, False))
        ruta = r.data['evidencias'][0]['archivo']
        for usuario, codigo in ((self.trabajador, 200), (self.supervisor, 200), (self.prev, 200),
                                (self.cuenta_en(self.empresa, 'Trabajador', '17777777-7'), 404),
                                (self.cuenta_en(self.otra, 'Prevencionista', '12222222-2'), 404)):
            self.client.force_authenticate(usuario)
            self.assertEqual(self.client.get(ruta).status_code, codigo)

    def test_un_respaldo_no_valido_no_deja_nada(self):
        bueno = {'nombre': 'a.png', 'contenido': FOTO}
        for malos in ([bueno, {'nombre': 'virus.exe', 'contenido': FOTO}], [bueno, {'nombre': 'x.pdf', 'contenido': FOTO}],
                      [bueno, 'x'], [{'nombre': 'a.png'}], 'x', [bueno] * 11):
            with self.subTest(malos=str(malos)[-60:]):
                self.assertEqual(self.registrar(evidencias=malos).status_code, 400)
        self.assertFalse(NegativaTarea.objects.exists() or Notificacion.objects.filter(tipo='NEGATIVA').exists())
        self.assertFalse(Documento.objects.filter(tipo='Respaldo de negativa').exists())
        self.assertEqual([f for _, _, fs in os.walk(settings.MEDIA_ROOT) for f in fs], [])
        self.assertEqual(mail.outbox, [])

    def test_datos_no_validos(self):
        manana = (timezone.localdate() + timedelta(days=1)).isoformat()
        for extra, texto in (({'tarea': ' '}, 'tarea'), ({'tarea': 'x' * 181}, '180'), ({'riesgo': ' '}, 'riesgo'),
                             ({'riesgo': 'x' * 5001}, '5000'), ({'fecha': ''}, 'fecha'), ({'fecha': manana}, 'futura'),
                             ({'hora': '24:00'}, 'Hora'), ({'servicio_id': None}, 'faena'), ({'trabajador_id': None}, 'trabajador')):
            with self.subTest(extra=str(extra)[:40]):
                r = self.registrar(**extra)
                self.assertEqual(r.status_code, 400, r.data)
                self.assertIn(texto, str(r.data['detail']))

    def test_sin_prevencionista_queda_en_la_bitacora(self):
        get_user_model().objects.filter(pk=self.prev.pk).update(is_active=False)
        r = self.registrar()
        self.assertEqual((r.status_code, r.data['avisados']), (201, 0))
        self.assertTrue(Bitacora.objects.filter(accion='AVISAR', objeto='negativa_tarea', detalle__contains='Sin prevencionista').exists())
