"""HR-21 (H-10): el validador ve el contenido del registro (valores, firmas, pendientes y huella) antes de aprobar."""
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group

from usuarios.models import VinculoEmpresa

from . import tests_firma_posterior as posterior
from .models import Registro, SolicitudFirma
from .reglas import FIRMA_PENDIENTE
from .tests import FIRMA


class RegistroDetalleTests(posterior.FirmaPosteriorTests):
    # Solo las pruebas de esta clase (no se repiten las de la clase base).
    test_flujo_completo_firma_desde_su_sesion = test_la_alteracion_se_sigue_detectando = None
    test_sin_cuenta_o_fuera_de_una_fila_se_rechaza = test_rechazar_el_registro_anula_la_firma_pendiente = None

    def detalle(self, pk, rol='Prevencionista'):
        self.como(rol)
        return self.client.get(f'/api/registros/{pk}/')

    def test_el_validador_ve_valores_firmas_y_pendientes(self):
        pk = self.enviar([{'trabajador': str(self.ana.pk), 'firma': FIRMA_PENDIENTE},
                          {'trabajador': str(self.beto.pk), 'firma': FIRMA}]).data['id']
        r = self.detalle(pk)
        self.assertEqual(r.status_code, 200, r.data)
        d = r.data
        registro = Registro.objects.get(pk=pk)
        self.assertEqual((d['formato'], d['estado'], d['hash_sha256'], d['servicio']),
                         (registro.formato.nombre, 'ENVIADO', registro.hash_sha256, self.faena.nombre))
        self.assertEqual(d['enviado_por'], 'Supervisor Prueba')
        # Los campos son los de la versión del registro, y los valores traen las firmas dibujadas.
        self.assertIn('asistentes', [c['id'] for c in d['campos']])
        self.assertEqual(d['valores']['asistentes'][1]['firma'], FIRMA)
        self.assertEqual({t['nombre'] for t in d['trabajadores']}, {'Ana Díaz', 'Beto Soto'})
        # Cada firma con su constancia (HR-16), con el mismo texto que el PDF.
        firmas = {(f['campo_id'], f['fila']): f for f in d['firmas']}
        self.assertEqual(set(firmas), {('asistentes', 1), ('firma_supervisor', None)})
        beto = firmas[('asistentes', 1)]
        self.assertEqual((beto['firmante'], beto['modalidad'], beto['imagen']),
                         ('Beto Soto (RUT 12222222-2)', 'PRESENCIAL', None))
        self.assertTrue(beto['descripcion'].startswith('Firmó: Beto Soto (RUT 12222222-2) · '))
        self.assertIn('Identidad verificada presencialmente por: Supervisor Prueba', beto['descripcion'])
        # La fila de Ana sigue pendiente (HR-19).
        self.assertEqual((d['firmas_pendientes'], d['pendientes']),
                         (1, [{'campo_id': 'asistentes', 'fila': 0, 'trabajador': 'Ana Díaz'}]))

        # Ana firma desde su sesión: el detalle muestra su firma posterior con la imagen.
        s = SolicitudFirma.objects.get(registro_id=pk)
        self.client.force_authenticate(self.cuenta_ana)
        with self.captureOnCommitCallbacks(execute=True):
            self.client.post(f'/api/solicitudes-firma/{s.pk}/firmar/', {'firma': FIRMA}, format='json')
        d = self.detalle(pk).data
        ana = next(f for f in d['firmas'] if (f['campo_id'], f['fila']) == ('asistentes', 0))
        self.assertEqual((ana['modalidad'], ana['identificacion'], ana['imagen']), ('DISTANCIA', 'SESION', FIRMA))
        self.assertIn('identificado por su sesión en SantiApp', ana['descripcion'])
        self.assertEqual((d['firmas_pendientes'], d['pendientes']), (0, []))
        self.assertIsNone(d['validado_por'])

        self.validar(pk, 'APROBADO')
        d = self.detalle(pk).data
        self.assertEqual((d['estado'], d['validado_por']), ('APROBADO', 'Prevencionista Prueba'))
        self.assertIsNotNone(d['fecha_validacion'])

    def test_la_lista_muestra_los_mas_recientes_primero(self):
        primero = self.enviar([{'trabajador': str(self.beto.pk), 'firma': FIRMA}]).data['id']
        segundo = self.enviar([{'trabajador': str(self.ana.pk), 'firma': FIRMA}]).data['id']
        self.como('Prevencionista')
        ids = [r['id'] for r in self.client.get('/api/registros/').data]
        self.assertLess(ids.index(segundo), ids.index(primero))

    def test_aislamiento(self):
        pk = self.enviar([{'trabajador': str(self.beto.pk), 'firma': FIRMA}]).data['id']
        self.assertEqual(self.detalle(pk, 'Supervisor').status_code, 200)
        self.assertEqual(self.detalle(pk, 'Administrador del cliente').status_code, 200)
        # El trabajador ve el registro como documento PDF, no aquí.
        r = self.detalle(pk, 'Trabajador')
        self.assertEqual((r.status_code, r.data['detail']), (403, 'Tu rol no puede descargar registros'))
        User = get_user_model()
        ajeno = User.objects.create_user('ajeno_det')
        ajeno.groups.add(Group.objects.get(name='Prevencionista'))
        VinculoEmpresa.objects.create(usuario=ajeno, empresa=self.otra, rut='17777777-7', correo='ad@otra.test')
        self.client.force_authenticate(ajeno)
        self.assertEqual(self.client.get(f'/api/registros/{pk}/').status_code, 404)
        # Un supervisor sin esa faena no lo ve (mismas reglas que la lista).
        otro = User.objects.create_user('otro_sup_det')
        otro.groups.add(Group.objects.get(name='Supervisor'))
        VinculoEmpresa.objects.create(usuario=otro, empresa=self.empresa, rut='18888888-8', correo='os@op.test')
        self.client.force_authenticate(otro)
        self.assertEqual(self.client.get(f'/api/registros/{pk}/').status_code, 404)
        self.assertEqual(self.detalle(pk + 999).status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'/api/registros/{pk}/').status_code, 401)
