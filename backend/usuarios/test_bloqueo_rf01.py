from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import Empresa, IntentosAcceso, VinculoEmpresa


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class BloqueoRF01Tests(APITestCase):
    ruta = '/api/auth/login/'
    clave = 'Prueba-bloqueo-167!'

    def setUp(self):
        User = get_user_model()
        self.cuenta = User.objects.create_user(
            username='bloqueo_rf01', email='bloqueo@example.test', password=self.clave,
        )

    def entrar(self, clave, por_correo=False, **datos):
        identidad = {'email': self.cuenta.email} if por_correo else {'username': self.cuenta.username}
        return self.client.post(self.ruta, {**identidad, **datos, 'password': clave}, format='json')

    def comprobar_rechazo(self, respuesta):
        self.assertEqual(respuesta.status_code, 401, respuesta.data)
        self.assertEqual(respuesta.data['detail'], 'Credenciales no válidas.')
        self.assertNotIn('access', respuesta.data)

    def comprobar_bloqueo(self, respuesta):
        self.assertEqual(respuesta.status_code, 401, respuesta.data)
        self.assertEqual(respuesta.data['codigo'], 'cuenta_bloqueada')
        self.assertEqual(
            respuesta.data['detail'],
            'Cuenta bloqueada temporalmente.'
        )
        self.assertNotIn('access', respuesta.data)
        self.assertNotIn('refresh', respuesta.data)

    def test_bloquea_al_quinto_intento_y_expira_en_quince_minutos(self):
        inicio = timezone.now()
        reloj = 'usuarios.acceso_correo.timezone.now'
        with patch(reloj, return_value=inicio):
            for intento in range(5):
                self.comprobar_rechazo(self.entrar('incorrecta', por_correo=intento % 2 == 0))
            datos = IntentosAcceso.objects.get(usuario=self.cuenta)
            self.assertEqual(datos.fallidos, 5)
            self.assertEqual(datos.bloqueado_hasta, inicio + timedelta(minutes=15))
        with patch(reloj, return_value=inicio + timedelta(minutes=14, seconds=59)):
            self.comprobar_rechazo(self.entrar('incorrecta'))
            self.comprobar_bloqueo(
                self.entrar(self.clave, por_correo=True)
            )
        datos.refresh_from_db()
        self.assertEqual(datos.bloqueado_hasta, inicio + timedelta(minutes=15))
        with patch(reloj, return_value=inicio + timedelta(minutes=15)):
            respuesta = self.entrar(self.clave)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        datos.refresh_from_db()
        self.assertEqual(datos.fallidos, 0)
        self.assertIsNone(datos.bloqueado_hasta)

    def test_acceso_correcto_reinicia_intentos_consecutivos(self):
        for _ in range(4):
            self.comprobar_rechazo(self.entrar('incorrecta'))
        respuesta = self.entrar(self.clave)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.comprobar_rechazo(self.entrar('incorrecta', por_correo=True))
        datos = IntentosAcceso.objects.get(usuario=self.cuenta)
        self.assertEqual(datos.fallidos, 1)
        self.assertIsNone(datos.bloqueado_hasta)

    def test_el_bloqueo_no_afecta_el_mismo_correo_en_otra_empresa(self):
        User = get_user_model()
        a = Empresa.objects.create(razon_social='Cliente A', rut='12345678-5', contacto='A')
        b = Empresa.objects.create(razon_social='Cliente B', rut='11111111-1', contacto='B')
        otra = User.objects.create_user(
            username='otra_rf01', email=self.cuenta.email, password=self.clave,
        )
        for empresa, usuario in ((a, self.cuenta), (b, otra)):
            VinculoEmpresa.objects.create(
                empresa=empresa, usuario=usuario, rut='22222222-2', correo=self.cuenta.email,
            )
        for _ in range(5):
            self.comprobar_rechazo(self.entrar('incorrecta', por_correo=True, rut_empresa=a.rut))
        respuesta = self.entrar(self.clave, por_correo=True, rut_empresa=b.rut)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.comprobar_bloqueo(self.entrar(self.clave))

    def test_identidad_inexistente_no_genera_contador(self):
        self.comprobar_rechazo(self.entrar('incorrecta', por_correo=True, email='ausente@example.test'))
        self.assertFalse(IntentosAcceso.objects.exists())
