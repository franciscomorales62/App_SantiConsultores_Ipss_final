"""RF_10 CA2 (HR-19): el trabajador firma su fila de un registro desde su propia sesión."""
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import DatabaseError, transaction

from usuarios.models import VinculoEmpresa

from .models import (
    AsignacionServicio, Bitacora, Firma, Formato, Notificacion, Registro, Servicio, SolicitudFirma, TrabajadorNomina,
)
from .reglas import FIRMA_PENDIENTE
from .tests import FIRMA
from .tests_ea3 import Base
from .tests_no_apto import valores_de


class FirmaPosteriorTests(Base):
    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.get_or_create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        self.ana = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Ana Díaz',
                                                   rut='16666666-K', cargo='Rigger')
        self.beto = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Beto Soto',
                                                    rut='12222222-2', cargo='Soldador')
        # La cuenta de Ana se vincula a su ficha por el RUT (HR-04); Beto no tiene cuenta.
        self.cuenta_ana = get_user_model().objects.create_user('ana', email='ana@op.test', first_name='Ana')
        self.cuenta_ana.groups.add(Group.objects.get(name='Trabajador'))
        VinculoEmpresa.objects.create(usuario=self.cuenta_ana, empresa=self.empresa, rut='16666666-K',
                                      correo='ana@op.test')

    def enviar(self, filas, extra=None):
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')
        version = formato.versiones.order_by('-version').first()
        valores = valores_de(version.campos, self.ana.pk)
        valores['asistentes'] = filas
        valores.update(extra or {})
        self.como('Supervisor')
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post('/api/registros/', {
                'formato_id': formato.pk, 'version': version.version, 'empresa_id': self.empresa.pk,
                'servicio_id': self.faena.pk, 'automaticos': {}, 'valores': valores}, format='json')

    def validar(self, pk, estado, motivo=''):
        self.como('Prevencionista')
        return self.client.post(f'/api/registros/{pk}/validacion/', {'estado': estado, 'motivo': motivo}, format='json')

    def verificar(self, pk):
        self.como('Prevencionista')
        return self.client.get(f'/api/registros/{pk}/verificar/').data['integro']

    def test_flujo_completo_firma_desde_su_sesion(self):
        r = self.enviar([{'trabajador': str(self.ana.pk), 'firma': FIRMA_PENDIENTE},
                         {'trabajador': str(self.beto.pk), 'firma': FIRMA}])
        self.assertEqual(r.status_code, 201, r.data)
        pk = r.data['id']
        self.assertEqual(r.data['firmas_pendientes'], 1)
        # Constancias al enviar: Beto y el supervisor; la de Ana todavía no.
        self.assertEqual(set(Firma.objects.filter(registro_id=pk).values_list('campo_id', 'fila')),
                         {('asistentes', 1), ('firma_supervisor', None)})
        self.assertTrue(Notificacion.objects.filter(usuario=self.cuenta_ana, tipo='FIRMA').exists())
        self.assertTrue(self.verificar(pk))
        # No se aprueba con firmas pendientes.
        r = self.validar(pk, 'APROBADO')
        self.assertEqual((r.status_code, r.data['detail']), (409, 'El registro tiene firmas pendientes de trabajadores'))

        # Ana la ve en su bandeja y firma.
        self.client.force_authenticate(self.cuenta_ana)
        bandeja = self.client.get('/api/por-firmar/').data
        self.assertEqual([(s['registro_id'], s['fila']) for s in bandeja], [(pk, 0)])
        self.assertEqual(bandeja[0]['puede_anular'], False)
        registro = Registro.objects.get(pk=pk)
        huella_antes, pdf_antes, valores_antes = registro.hash_sha256, registro.documento.hash_sha256, registro.valores
        with self.captureOnCommitCallbacks(execute=True):
            r = self.client.post(f'/api/solicitudes-firma/{bandeja[0]["id"]}/firmar/', {'firma': FIRMA}, format='json')
        self.assertEqual((r.status_code, r.data['estado']), (200, 'COMPLETADA'))
        f = Firma.objects.get(registro_id=pk, campo_id='asistentes', fila=0)
        self.assertEqual((f.modalidad, f.identificacion, f.firmante_nomina, f.firmante_usuario, f.imagen),
                         ('DISTANCIA', 'SESION', self.ana, self.cuenta_ana, FIRMA))
        registro.refresh_from_db()
        # Los valores no cambian; la huella sí (cubre la firma posterior) y el PDF se regenera.
        self.assertEqual(registro.valores, valores_antes)
        self.assertNotEqual(registro.hash_sha256, huella_antes)
        self.assertNotEqual(registro.documento.hash_sha256, pdf_antes)
        self.assertTrue(self.verificar(pk))
        self.assertTrue(Bitacora.objects.filter(accion='FIRMA_POSTERIOR', objeto_id=str(pk)).exists())
        self.assertTrue(Notificacion.objects.filter(usuario=self.cuentas['Supervisor'], tipo='FIRMA',
                                                    mensaje__contains='firmó desde su sesión').exists())
        self.como('Prevencionista')
        self.assertEqual(self.client.get('/api/registros/').data[0]['firmas_pendientes'], 0)
        self.assertEqual(self.validar(pk, 'APROBADO').status_code, 200)

    def test_la_alteracion_se_sigue_detectando(self):
        pk = self.enviar([{'trabajador': str(self.ana.pk), 'firma': FIRMA_PENDIENTE}]).data['id']
        s = SolicitudFirma.objects.get(registro_id=pk)
        self.client.force_authenticate(self.cuenta_ana)
        with self.captureOnCommitCallbacks(execute=True):
            self.client.post(f'/api/solicitudes-firma/{s.pk}/firmar/', {'firma': FIRMA}, format='json')
        self.assertTrue(self.verificar(pk))
        # La firma posterior no se puede cambiar, y si se alteran los valores, la verificación lo detecta.
        with self.assertRaises(DatabaseError), transaction.atomic():
            Firma.objects.filter(registro_id=pk, fila=0).update(imagen_sha256='0' * 64)
        registro = Registro.objects.get(pk=pk)
        Registro.objects.filter(pk=pk).update(valores={**registro.valores, 'observaciones': 'alterado'})
        self.assertFalse(self.verificar(pk))

    def test_sin_cuenta_o_fuera_de_una_fila_se_rechaza(self):
        r = self.enviar([{'trabajador': str(self.beto.pk), 'firma': FIRMA_PENDIENTE}])
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data['errores']['asistentes.0.firma'], 'Este trabajador no tiene cuenta: debe firmar aquí')
        r = self.enviar([{'trabajador': str(self.ana.pk), 'firma': FIRMA}], extra={'firma_supervisor': FIRMA_PENDIENTE})
        self.assertEqual(r.status_code, 400)
        self.assertIn('firma_supervisor', r.data['errores'])
        self.assertFalse(SolicitudFirma.objects.exists())
        # La nómina indica quién tiene cuenta.
        self.como('Supervisor')
        con_cuenta = {t['id']: t['con_cuenta'] for t in self.client.get('/api/trabajadores/').data}
        self.assertEqual((con_cuenta[self.ana.pk], con_cuenta[self.beto.pk]), (True, False))

    def test_rechazar_el_registro_anula_la_firma_pendiente(self):
        pk = self.enviar([{'trabajador': str(self.ana.pk), 'firma': FIRMA_PENDIENTE}]).data['id']
        s = SolicitudFirma.objects.get(registro_id=pk)
        # Ni el trabajador ni el supervisor la anulan por separado: se anula al rechazar el registro.
        for cuenta in (self.cuenta_ana, self.cuentas['Supervisor']):
            self.client.force_authenticate(cuenta)
            r = self.client.post(f'/api/solicitudes-firma/{s.pk}/anular/', {}, format='json')
            self.assertEqual(r.status_code, 409)
        self.assertEqual(self.validar(pk, 'RECHAZADO', 'Falta la firma de Ana').status_code, 200)
        s.refresh_from_db()
        self.assertEqual(s.estado, 'ANULADA')
        self.client.force_authenticate(self.cuenta_ana)
        self.assertEqual(self.client.get('/api/por-firmar/').data, [])
