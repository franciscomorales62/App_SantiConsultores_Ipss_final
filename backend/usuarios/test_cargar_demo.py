from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

from .management.commands.cargar_demo import CLAVE_DEMO, CUENTAS, EMPRESAS
from .models import Carpeta, Empresa


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class CargarDemoTests(APITestCase):
    def cargar(self):
        call_command('cargar_demo', stdout=StringIO())

    def test_crea_empresas_cuentas_y_carpetas(self):
        self.cargar()
        self.assertEqual(Empresa.objects.count(), len(EMPRESAS))
        self.assertEqual(get_user_model().objects.count(), len(CUENTAS))
        self.assertTrue(Carpeta.objects.filter(nombre='Contratos').exists())

    def test_es_idempotente(self):
        self.cargar()
        self.cargar()
        self.assertEqual(Empresa.objects.count(), len(EMPRESAS))
        self.assertEqual(get_user_model().objects.count(), len(CUENTAS))
        self.assertEqual(Carpeta.objects.filter(nombre='Contratos').count(), len(EMPRESAS))

    def test_cuentas_de_cliente_inician_sesion_con_correo_y_rut(self):
        self.cargar()
        respuesta = self.client.post('/api/auth/login/', {
            'email': 'gerente@montajes-demo.test', 'rut_empresa': EMPRESAS[0]['rut'],
            'password': CLAVE_DEMO,
        }, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)

    def test_administrador_inicia_sesion_con_usuario(self):
        self.cargar()
        respuesta = self.client.post('/api/auth/login/', {
            'username': 'admin_santi', 'password': CLAVE_DEMO,
        }, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
