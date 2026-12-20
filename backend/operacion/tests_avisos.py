"""RF_07 CA5 (HR-12): aviso por correo 15 días antes del vencimiento a quien creó la tarea que exige el documento."""
from datetime import date, timedelta
from io import StringIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core import mail
from django.core.management import call_command
from django.test import override_settings

from usuarios.models import Carpeta, Documento, VinculoEmpresa

from .models import AsignacionServicio, AvisoVencimiento, Bitacora, Formato, Servicio
from .tests_ea3 import Base, tipo_cat

HOY = date.today()


class AvisosVencimientoTests(Base):
    def setUp(self):
        super().setUp()
        AsignacionServicio.objects.filter(usuario=self.cuentas['Supervisor']).delete()
        self.faena = Servicio.objects.create(empresa=self.empresa, nombre='Faena A', mandante='M', fecha_inicio=HOY)
        self.otra_faena = Servicio.objects.create(empresa=self.empresa, nombre='Faena B', mandante='M', fecha_inicio=HOY)
        self.sup = self.cuentas['Supervisor']
        AsignacionServicio.objects.create(usuario=self.sup, servicio=self.faena)
        self.sup2 = get_user_model().objects.create_user('sup2', email='sup2@op.test', first_name='Otro')
        self.sup2.groups.add(Group.objects.get(name='Supervisor'))
        VinculoEmpresa.objects.create(usuario=self.sup2, empresa=self.empresa, rut='19111111-1', correo=self.sup2.email)
        AsignacionServicio.objects.create(usuario=self.sup2, servicio=self.otra_faena)
        self.examen = tipo_cat('Examen preocupacional')
        self.licencia = tipo_cat('Licencia de conducir')
        self.carpeta_obj = Carpeta.objects.get(pk=self.carpeta()['id'])
        self.formato = Formato.objects.filter(estado=Formato.Estado.PUBLICADO).first()
        mail.outbox = []

    def tarea(self, cuenta, faena, tipos, **extra):
        self.client.force_authenticate(cuenta)
        r = self.client.post('/api/tareas-programadas/', {
            'servicio_id': faena.pk, 'formato_id': self.formato.pk, 'frecuencia': 'DIARIA', 'fecha_inicio': HOY.isoformat(),
            'hora': '08:00', 'documentos_requeridos': [t.pk for t in tipos], **extra}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return r.data['id']

    def doc(self, nombre, tipo, dias, faena=None):
        return Documento.objects.create(carpeta=self.carpeta_obj, nombre=nombre, tipo=tipo.nombre, tipo_documento=tipo,
                                        fecha_documento=HOY, fecha_vencimiento=HOY + timedelta(days=dias),
                                        servicio=faena if faena is not None else self.faena,
                                        estado=Documento.Estado.VIGENTE)

    def correr(self):
        salida = StringIO()
        call_command('tareas_diarias', stdout=salida)
        return salida.getvalue()

    def mios(self):
        return [m for m in mail.outbox if set(m.to) & {self.sup.email, self.sup2.email, self.cuentas['Prevencionista'].email}]

    def test_el_aviso_llega_solo_al_creador_de_la_tarea_que_exige_el_tipo(self):
        self.tarea(self.sup, self.faena, [self.examen])
        self.tarea(self.sup2, self.otra_faena, [self.examen])  # otra faena: no recibe
        self.tarea(self.cuentas['Prevencionista'], self.faena, [self.licencia])  # otro tipo: no recibe
        d = self.doc('Examen de Pedro', self.examen, 10)
        self.assertIn('1 correo(s) de aviso', self.correr())
        correos = self.mios()
        self.assertEqual([m.to for m in correos], [[self.sup.email]])
        self.assertIn('Examen de Pedro', correos[0].body)
        self.assertIn('vence en 10 días', correos[0].body)
        self.assertIn('Faena A', correos[0].body)
        self.assertIn('Examen de Pedro', correos[0].alternatives[0][0])
        aviso = AvisoVencimiento.objects.get(documento=d)
        self.assertEqual((aviso.destinatario, aviso.correo, aviso.fecha_vencimiento), (self.sup, self.sup.email,
                                                                                         d.fecha_vencimiento))
        self.assertTrue(Bitacora.objects.filter(accion='AVISO_VENCIMIENTO', objeto_id=str(d.pk),
                                                detalle__contains=self.sup.email).exists())

    def test_sin_duplicados_y_un_correo_por_destinatario(self):
        self.tarea(self.sup, self.faena, [self.examen, self.licencia])
        self.tarea(self.sup, self.faena, [self.examen])  # dos tareas del mismo creador: un solo aviso
        self.doc('Examen 1', self.examen, 3)
        self.doc('Licencia 1', self.licencia, 15)
        self.doc('Licencia lejana', self.licencia, 16)  # fuera de los 15 días
        self.doc('Examen vencido', self.examen, -1)
        self.correr()
        correos = self.mios()
        self.assertEqual(len(correos), 1)
        self.assertIn('Examen 1', correos[0].body)
        self.assertIn('Licencia 1', correos[0].body)
        self.assertNotIn('Licencia lejana', correos[0].body)
        self.assertNotIn('Examen vencido', correos[0].body)
        self.correr()
        self.assertEqual(len(self.mios()), 1)
        # Un documento nuevo genera otro correo, solo con él.
        self.doc('Examen 2', self.examen, 5)
        self.correr()
        correos = self.mios()
        self.assertEqual(len(correos), 2)
        self.assertIn('Examen 2', correos[1].body)
        self.assertNotIn('Examen 1', correos[1].body)

    def test_un_documento_que_ninguna_tarea_exige_no_envia_correo(self):
        self.tarea(self.sup, self.faena, [self.licencia])
        d = self.doc('Examen sin tarea', self.examen, 5)
        sin_faena = Documento.objects.create(carpeta=self.carpeta_obj, nombre='Póliza', tipo='Póliza', fecha_documento=HOY,
                                             fecha_vencimiento=HOY + timedelta(days=5), tipo_documento=self.examen,
                                             estado=Documento.Estado.VIGENTE)
        self.correr()
        self.correr()
        self.assertEqual(self.mios(), [])
        for doc, motivo in ((d, 'ninguna tarea'), (sin_faena, 'no tiene faena')):
            filas = Bitacora.objects.filter(accion='AVISO_VENCIMIENTO', objeto_id=str(doc.pk))
            self.assertEqual(filas.count(), 1)  # una sola vez, aunque el comando corra cada día
            self.assertIn(motivo, filas.get().detalle)
        # Si después una tarea lo exige, el aviso sí sale.
        self.tarea(self.sup, self.faena, [self.examen])
        self.correr()
        self.assertEqual([m.to for m in self.mios()], [[self.sup.email]])

    def test_no_avisa_a_cuentas_inactivas_ni_sin_la_faena_ni_por_tareas_terminadas(self):
        self.tarea(self.sup, self.faena, [self.examen])
        self.tarea(self.cuentas['Prevencionista'], self.faena, [self.examen], fecha_inicio=(HOY - timedelta(days=9)).isoformat(),
                   fecha_fin=(HOY - timedelta(days=1)).isoformat())
        AsignacionServicio.objects.filter(usuario=self.sup).delete()  # ya no está en la faena
        self.doc('Examen', self.examen, 5)
        self.correr()
        self.assertEqual(self.mios(), [])
        AsignacionServicio.objects.create(usuario=self.sup, servicio=self.faena)
        self.sup.is_active = False
        self.sup.save()
        self.correr()
        self.assertEqual(self.mios(), [])

    @override_settings(EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend')
    def test_sin_smtp_queda_en_la_bitacora_y_se_reintenta(self):
        self.tarea(self.sup, self.faena, [self.examen])
        d = self.doc('Examen', self.examen, 5)
        with mock.patch.dict('os.environ', {'SANTIAPP_SMTP_HOST': ''}), self.assertLogs('operacion.avisos', 'WARNING'):
            self.assertIn('0 correo(s)', self.correr())
        self.assertFalse(AvisoVencimiento.objects.filter(documento=d).exists())
        self.assertTrue(Bitacora.objects.filter(accion='AVISO_VENCIMIENTO', objeto='correo',
                                                detalle__contains='no está configurado').exists())
        with override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend'):
            self.correr()
        self.assertEqual([m.to for m in self.mios()], [[self.sup.email]])

    def test_un_fallo_de_envio_no_rompe_el_comando(self):
        self.tarea(self.sup, self.faena, [self.examen])
        d = self.doc('Examen', self.examen, 5)
        with mock.patch('operacion.avisos.EmailMultiAlternatives.send', side_effect=OSError('sin red')), \
                self.assertLogs('operacion.avisos', 'ERROR'):
            self.assertIn('0 correo(s)', self.correr())
        self.assertFalse(AvisoVencimiento.objects.filter(documento=d).exists())
        self.assertTrue(Bitacora.objects.filter(accion='AVISO_VENCIMIENTO', detalle__contains='sin red').exists())
        self.correr()
        self.assertEqual(len(self.mios()), 1)
