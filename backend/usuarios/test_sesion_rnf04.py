from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class SesionRNF04Tests(APITestCase):
    clave = 'Clave-sesion-rnf04!q'

    def setUp(self):
        get_user_model().objects.create_user(username='sesion_rnf04', password=self.clave)

    def iniciar(self):
        respuesta = self.client.post('/api/auth/login/', {
            'username': 'sesion_rnf04', 'password': self.clave,
        }, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        return respuesta.data

    def test_duracion_configurada_de_los_tokens(self):
        configuracion = settings.SIMPLE_JWT
        self.assertEqual(configuracion['ACCESS_TOKEN_LIFETIME'], timedelta(minutes=15))
        self.assertEqual(configuracion['REFRESH_TOKEN_LIFETIME'], timedelta(minutes=30))

    def test_login_entrega_tokens_con_la_duracion_definida(self):
        tokens = self.iniciar()
        acceso = AccessToken(tokens['access'])
        refresco = RefreshToken(tokens['refresh'])
        self.assertEqual(acceso['exp'] - acceso['iat'], 15 * 60)
        self.assertEqual(refresco['exp'] - refresco['iat'], 30 * 60)

    def test_renovacion_entrega_nuevo_acceso_y_nuevo_refresco(self):
        tokens = self.iniciar()
        respuesta = self.client.post('/api/auth/refresh/', {'refresh': tokens['refresh']}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertIn('access', respuesta.data)
        self.assertIn('refresh', respuesta.data)
        self.assertNotEqual(respuesta.data['refresh'], tokens['refresh'])

    def test_token_de_refresco_invalido_es_rechazado(self):
        respuesta = self.client.post('/api/auth/refresh/', {'refresh': 'no-es-un-token'}, format='json')
        self.assertEqual(respuesta.status_code, 401)
