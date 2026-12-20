"""RF_10 CA3 (HR-17): identificación del firmante presencial.

Mecanismo de la clienta (17-12-2026): el supervisor elige al trabajador de la nómina de su faena y le pide la cédula
de identidad en persona (fuera del software). La app liga cada firma al trabajador elegido y a quien lo declaró.
"""
import datetime
from unittest import mock

from . import pdf_registro
from .models import AsignacionServicio, Firma, Formato, Servicio, TrabajadorNomina
from .tests import FIRMA
from .tests_ea3 import Base
from .tests_no_apto import valores_de


class FirmantePresencialTests(Base):
    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.get_or_create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        self.ana = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Ana Díaz',
                                                   rut='11111111-1', cargo='Rigger')
        otra = Servicio.objects.create(empresa=self.empresa, nombre='Otra faena', fecha_inicio=datetime.date(2026, 1, 1))
        self.de_otra_faena = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=otra, nombre='Omar Ruiz',
                                                             rut='14444444-4', cargo='Soldador')

    def enviar(self, filas):
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')
        version = formato.versiones.order_by('-version').first()
        valores = valores_de(version.campos, self.ana.pk)
        valores['asistentes'] = filas
        self.como('Supervisor')
        return self.client.post('/api/registros/', {
            'formato_id': formato.pk, 'version': version.version, 'empresa_id': self.empresa.pk,
            'servicio_id': self.faena.pk, 'automaticos': {}, 'valores': valores}, format='json')

    def test_una_fila_con_firma_y_sin_trabajador_se_rechaza(self):
        r = self.enviar([{'trabajador': '', 'firma': FIRMA}])
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data['errores']['asistentes.0.trabajador'], 'Elige al trabajador que firma en esta fila')
        self.assertFalse(Firma.objects.exists())

    def test_un_trabajador_de_otra_faena_se_rechaza(self):
        r = self.enviar([{'trabajador': str(self.de_otra_faena.pk), 'firma': FIRMA}])
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data['errores']['asistentes.0.trabajador'], 'El trabajador no pertenece a la nómina de la faena')
        self.assertFalse(Firma.objects.exists())

    def test_la_firma_guarda_la_identificacion_y_quien_la_verifico(self):
        with mock.patch.object(pdf_registro, 'Paragraph', wraps=pdf_registro.Paragraph) as parrafo:
            r = self.enviar([{'trabajador': str(self.ana.pk), 'firma': FIRMA}])
        self.assertEqual(r.status_code, 201, r.data)
        f = Firma.objects.get(registro_id=r.data['id'], campo_id='asistentes')
        self.assertEqual((f.identificacion, f.firmante_nomina, f.capturada_por),
                         ('SELECCION_NOMINA', self.ana, self.cuentas['Supervisor']))
        textos = [str(c.args[0]) for c in parrafo.call_args_list if c.args and str(c.args[0]).startswith('Firmó:')]
        supervisor = self.cuentas['Supervisor'].get_full_name().strip() or self.cuentas['Supervisor'].username
        self.assertIn(f'Firmó: Ana Díaz (RUT 11111111-1)', textos[0])
        self.assertIn(f'Identidad verificada presencialmente por: {supervisor}', textos[0])
        # La firma del propio supervisor no lleva la verificación: firmó con su sesión.
        self.assertTrue(any('Identidad verificada' not in t for t in textos))
