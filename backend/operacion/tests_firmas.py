"""RF_10 CA4 (HR-16): constancia inmodificable de cada firma, con sus metadatos, en el registro y en su PDF."""
import base64
import hashlib
from importlib import import_module
from unittest import mock

from django.apps import apps
from django.db import DatabaseError, transaction

from . import pdf_registro
from .models import AsignacionServicio, Bitacora, Firma, Formato, Registro, Servicio, TrabajadorNomina
from .tests import FIRMA
from .tests_ea3 import Base
from .tests_no_apto import valores_de


class FirmasTests(Base):
    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.get_or_create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        self.nomina = [TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre=n, rut=r, cargo='Rigger')
                       for n, r in (('Ana Díaz', '11111111-1'), ('Beto Soto', '12222222-2'), ('Carla Pino', '13333333-3'))]

    def enviar(self, codigo, valores_extra=None, filas=None):
        formato = Formato.objects.get(codigo=codigo)
        version = formato.versiones.order_by('-version').first()
        valores = valores_de(version.campos, self.nomina[0].pk)
        for campo in version.campos:
            if campo['tipo'] == 'tabla' and filas:
                valores[campo['id']] = [{'trabajador': str(t.pk), 'firma': FIRMA} for t in filas]
        valores.update(valores_extra or {})
        self.como('Supervisor')
        return self.client.post('/api/registros/', {
            'formato_id': formato.pk, 'version': version.version, 'empresa_id': self.empresa.pk,
            'servicio_id': self.faena.pk, 'automaticos': {}, 'valores': valores}, format='json',
            HTTP_USER_AGENT='Mozilla/5.0 (Android 14) Prueba')

    def test_una_charla_con_tres_asistentes_crea_sus_firmas_con_metadatos(self):
        r = self.enviar('SC-PRP-CHA-01', filas=self.nomina)
        self.assertEqual(r.status_code, 201, r.data)
        registro = Registro.objects.get(pk=r.data['id'])
        firmas = list(Firma.objects.filter(registro=registro))
        self.assertEqual(len(firmas), 4)  # 3 asistentes + el supervisor
        asistentes = [f for f in firmas if f.fila is not None]
        self.assertEqual([(f.campo_id, f.fila, f.firmante_nomina) for f in asistentes],
                         [('asistentes', i, t) for i, t in enumerate(self.nomina)])
        supervisor = next(f for f in firmas if f.fila is None)
        self.assertEqual((supervisor.campo_id, supervisor.firmante_usuario, supervisor.firmante_nomina),
                         ('firma_supervisor', self.cuentas['Supervisor'], None))
        esperado = hashlib.sha256(base64.b64decode(FIRMA.split(',', 1)[1])).hexdigest()
        for f in firmas:
            self.assertEqual((f.modalidad, f.identificacion, f.imagen_sha256, f.capturada_en, f.capturada_por,
                              f.documento_id, f.dispositivo, f.ip),
                             ('PRESENCIAL', 'SELECCION_NOMINA', esperado, registro.creado, self.cuentas['Supervisor'],
                              registro.documento_id, 'Mozilla/5.0 (Android 14) Prueba', '127.0.0.1'))
        bitacora = Bitacora.objects.filter(accion='FIRMAR', objeto='firma')
        self.assertEqual(bitacora.count(), 4)
        self.assertTrue(bitacora.filter(detalle__contains='Ana Díaz (RUT 11111111-1)').exists())
        # La imagen sigue en los valores: la huella del registro no cambia de forma.
        self.assertEqual(registro.valores['asistentes'][0]['firma'], FIRMA)

    def test_las_firmas_no_se_modifican_ni_se_eliminan(self):
        self.enviar('SC-PRP-CHA-01', filas=self.nomina[:1])
        f = Firma.objects.first()
        f.ip = '10.0.0.1'
        with self.assertRaises(ValueError):
            f.save()
        with self.assertRaises(ValueError):
            f.delete()
        for operacion in (lambda: Firma.objects.filter(pk=f.pk).update(ip='10.0.0.1'),
                          lambda: Firma.objects.filter(pk=f.pk).delete()):
            with self.assertRaises(DatabaseError), transaction.atomic():
                operacion()
        self.assertEqual(Firma.objects.get(pk=f.pk).ip, '127.0.0.1')

    def test_el_pdf_muestra_quien_firmo_cuando_y_la_modalidad(self):
        with mock.patch.object(pdf_registro, 'Paragraph', wraps=pdf_registro.Paragraph) as parrafo:
            r = self.enviar('SC-PRP-CHA-01', filas=self.nomina[:2])
        self.assertEqual(r.status_code, 201, r.data)
        textos = [str(llamada.args[0]) for llamada in parrafo.call_args_list if llamada.args]
        firmo = [t for t in textos if t.startswith('Firmó:')]
        self.assertEqual(len(firmo), 3)
        self.assertTrue(any('Ana Díaz (RUT 11111111-1)' in t and 'presencial' in t for t in firmo))
        self.assertTrue(any('Supervisor Prueba' in t for t in firmo))

    def test_firmas_sueltas_del_trabajador_y_de_otro_rol(self):
        r = self.enviar('SC-PRP-EPP-01')
        self.assertEqual(r.status_code, 201, r.data)
        firmas = {f.campo_id: f for f in Firma.objects.filter(registro_id=r.data['id'])}
        self.assertEqual(firmas['firma_trabajador'].firmante_nomina, self.nomina[0])
        # La firma del prevencionista en un registro que envió el supervisor queda sin firmante identificado.
        prev = firmas['firma_prevencionista']
        self.assertEqual((prev.firmante_nomina, prev.firmante_usuario, prev.capturada_por),
                         (None, None, self.cuentas['Supervisor']))
        from .firmas import nombre_firmante
        self.assertEqual(nombre_firmante(prev), 'firmante no identificado en el sistema')

    def test_backfill_de_registros_anteriores(self):
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')
        version = formato.versiones.order_by('-version').first()
        valores = valores_de(version.campos, self.nomina[0].pk)
        valores['asistentes'] = [{'trabajador': str(t.pk), 'firma': FIRMA} for t in self.nomina[:2]]
        anterior = Registro.objects.create(formato=formato, version=version.version, empresa=self.empresa,
                                           servicio=self.faena, usuario=self.cuentas['Supervisor'], valores=valores,
                                           automaticos={})
        migracion = import_module('operacion.migrations.0016_firmas')
        migracion.firmas_de_registros_anteriores(apps, None)
        firmas = Firma.objects.filter(registro=anterior)
        self.assertEqual(firmas.count(), 3)
        self.assertEqual({f.identificacion for f in firmas}, {'SIN_DATO'})
        self.assertEqual({f.capturada_en for f in firmas}, {anterior.creado})
        self.assertEqual({f.firmante_nomina for f in firmas if f.fila is not None}, set(self.nomina[:2]))
