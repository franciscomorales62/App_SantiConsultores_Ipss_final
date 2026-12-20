from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from operacion.models import Bitacora
from .models import Empresa, VinculoEmpresa


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class CierreSesionHR06Tests(APITestCase):
    """RF_01 (HR-06): cerrar sesión revoca el refresh token también en el servidor."""
    clave = 'Clave-cierre-hr06!q'

    def setUp(self):
        self.usuario = get_user_model().objects.create_user(
            username='cierre_hr06', email='cierre@example.test', password=self.clave)

    def iniciar(self, email='cierre@example.test'):
        respuesta = self.client.post('/api/auth/login/', {'email': email, 'password': self.clave}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        return respuesta.data

    def renovar(self, refresh):
        return self.client.post('/api/auth/refresh/', {'refresh': refresh}, format='json')

    def cerrar(self, refresh):
        return self.client.post('/api/auth/logout/', {'refresh': refresh}, format='json')

    def test_el_refresh_usado_al_cerrar_sesion_ya_no_sirve(self):
        tokens = self.iniciar()
        # Sin token de acceso: la sesión se cierra aunque el acceso ya haya vencido.
        self.assertEqual(self.cerrar(tokens['refresh']).status_code, 204)
        self.assertEqual(self.renovar(tokens['refresh']).status_code, 401)
        self.assertTrue(Bitacora.objects.filter(accion='LOGOUT', usuario=self.usuario, objeto='sesion').exists())
        # Cerrar dos veces la misma sesión no deja otra entrada en la bitácora.
        self.assertEqual(self.cerrar(tokens['refresh']).status_code, 400)
        self.assertEqual(Bitacora.objects.filter(accion='LOGOUT', usuario=self.usuario).count(), 1)

    def test_cerrar_una_sesion_no_afecta_a_otra(self):
        una, otra = self.iniciar(), self.iniciar()
        self.assertEqual(self.cerrar(una['refresh']).status_code, 204)
        self.assertEqual(self.renovar(otra['refresh']).status_code, 200)

    def test_cada_refresh_sirve_una_sola_vez(self):
        tokens = self.iniciar()
        nueva = self.renovar(tokens['refresh'])
        self.assertEqual(nueva.status_code, 200, nueva.data)
        self.assertEqual(self.renovar(tokens['refresh']).status_code, 401)
        # El refresh rotado sigue funcionando y también se puede revocar.
        self.assertEqual(self.cerrar(nueva.data['refresh']).status_code, 204)
        self.assertEqual(self.renovar(nueva.data['refresh']).status_code, 401)

    def test_token_invalido_o_ausente(self):
        self.assertEqual(self.cerrar('no-es-un-token').status_code, 400)
        self.assertEqual(self.client.post('/api/auth/logout/', {}, format='json').status_code, 400)
        self.assertFalse(Bitacora.objects.filter(accion='LOGOUT').exists())

    def test_la_renovacion_conserva_las_cuentas_para_cambiar_de_empresa(self):
        a = Empresa.objects.create(razon_social='Ficticia A', rut='12345678-5', contacto='A')
        b = Empresa.objects.create(razon_social='Ficticia B', rut='11111111-1', contacto='B')
        cuentas = []
        for i, empresa in enumerate((a, b)):
            cuenta = get_user_model().objects.create_user(username=f'persona_{i}', email='persona@example.test', password=self.clave)
            VinculoEmpresa.objects.create(empresa=empresa, usuario=cuenta, rut='22222222-2', correo='persona@example.test')
            cuentas.append(cuenta.pk)
        respuesta = self.client.post('/api/auth/login/', {'email': 'persona@example.test', 'password': self.clave,
                                                          'rut_empresa': a.rut}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        nueva = self.renovar(respuesta.data['refresh'])
        self.assertEqual(sorted(RefreshToken(nueva.data['refresh'])['cuentas']), sorted(cuentas))
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + nueva.data['access'])
        cambio = self.client.post('/api/auth/cambiar-empresa/', {'seleccion': b.rut}, format='json')
        self.assertEqual(cambio.status_code, 200, cambio.data)
