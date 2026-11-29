from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from .models import Empresa, VinculoEmpresa


class AccesoCorreoRF01Tests(APITestCase):
    ruta = '/api/auth/login/'
    clave = 'Clave-correo-rf01-817!'

    def setUp(self):
        User = get_user_model()
        self.interno = User.objects.create_user(
            username='interno_rf01', email='interno@example.test', password=self.clave,
        )
        self.a = Empresa.objects.create(razon_social='Cliente A', rut='12345678-5', contacto='A')
        self.b = Empresa.objects.create(razon_social='Cliente B', rut='11111111-1', contacto='B')
        self.primero = User.objects.create_user(
            username='cliente_a_rf01', email='persona@example.test', password=self.clave,
        )
        self.segundo = User.objects.create_user(
            username='cliente_b_rf01', email='persona@example.test', password=self.clave,
        )
        for empresa, cuenta in ((self.a, self.primero), (self.b, self.segundo)):
            VinculoEmpresa.objects.create(
                empresa=empresa, usuario=cuenta, rut='22222222-2', correo='persona@example.test',
            )

    def entrar(self, **datos):
        return self.client.post(self.ruta, {'password': self.clave, **datos}, format='json')

    def test_acceso_interno_por_correo(self):
        respuesta = self.entrar(email='INTERNO@example.test')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(str(AccessToken(respuesta.data['access'])['user_id']), str(self.interno.pk))

    def test_mismo_correo_identifica_cuentas_por_rut_de_empresa(self):
        for rut, cuenta in (('12.345.678-5', self.primero), ('11111111-1', self.segundo)):
            respuesta = self.entrar(email='persona@example.test', rut_empresa=rut)
            self.assertEqual(respuesta.status_code, 200, respuesta.data)
            self.assertEqual(str(AccessToken(respuesta.data['access'])['user_id']), str(cuenta.pk))

    def test_rechazos_devuelven_el_mismo_mensaje(self):
        intentos = (
            {'email': 'persona@example.test'},
            {'email': 'persona@example.test', 'rut_empresa': '99999999-9'},
            {'email': 'ausente@example.test'},
            {'email': 'interno@example.test', 'password': 'incorrecta'},
        )
        for datos in intentos:
            respuesta = self.entrar(**datos)
            self.assertEqual(respuesta.status_code, 401, respuesta.data)
            self.assertEqual(respuesta.data['detail'], 'Credenciales no válidas.')

    def test_desactivacion_de_empresa_impide_acceso_por_ambas_vias(self):
        self.a.activa = False
        self.a.save(update_fields=['activa'])
        respuesta = self.entrar(email='persona@example.test', rut_empresa=self.a.rut)
        self.assertEqual(respuesta.status_code, 401, respuesta.data)
        respuesta = self.entrar(username=self.primero.username)
        self.assertEqual(respuesta.status_code, 401, respuesta.data)
        respuesta = self.entrar(email='persona@example.test', rut_empresa=self.b.rut)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
