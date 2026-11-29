from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APITestCase

from .models import Empresa, VinculoEmpresa


class CierreRF04Tests(APITestCase):
    ruta = '/api/usuarios/'
    login = '/api/auth/login/'
    clave = 'Clave-rf04-281!qx'

    def setUp(self):
        User = get_user_model()
        self.a = Empresa.objects.create(razon_social='Ficticia A', rut='12345678-5', contacto='A')
        self.b = Empresa.objects.create(razon_social='Ficticia B', rut='11111111-1', contacto='B')
        self.gerente = User.objects.create_user(username='gerente_cierre')
        self.gerente.groups.add(Group.objects.get(name='Administrador del cliente'))
        VinculoEmpresa.objects.create(usuario=self.gerente, empresa=self.a, rut='22222222-2')
        self.admin = User.objects.create_superuser(username='raiz_cierre', password='Raiz-cierre-271!')
        self.client.force_authenticate(self.admin)

    def crear(self, nombre, correo, empresa=None, rut='12.345.678-5', **extras):
        datos = {
            'username': nombre, 'first_name': 'Cuenta', 'last_name': 'Ficticia',
            'email': correo, 'password': self.clave, 'rol': 'Trabajador', 'rut': rut, **extras,
        }
        if empresa is not None:
            datos['empresa_id'] = empresa.pk
        return self.client.post(self.ruta, datos, format='json')

    def test_correo_ignora_mayusculas_dentro_de_empresa_y_es_independiente_entre_empresas(self):
        respuesta = self.crear('cuenta_b', 'persona@example.test', self.b)
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        self.client.force_authenticate(self.gerente)
        respuesta = self.crear('cuenta_a', 'Persona@Example.test')
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        respuesta = self.crear('repetida_a', 'persona@example.test', rut='11.111.111-1')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('email', respuesta.data)
        self.assertEqual(VinculoEmpresa.objects.filter(correo='persona@example.test').count(), 2)

    def test_editar_correo_actualiza_indice_por_empresa(self):
        primero = self.crear('uno_a', 'uno@example.test', self.a)
        self.assertEqual(primero.status_code, 201, primero.data)
        segundo = self.crear('dos_a', 'dos@example.test', self.a, '11.111.111-1')
        self.assertEqual(segundo.status_code, 201, segundo.data)
        url = f"{self.ruta}{segundo.data['id']}/"
        respuesta = self.client.patch(url, {'email': 'UNO@example.test'}, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('email', respuesta.data)
        respuesta = self.client.patch(url, {'email': 'nuevo@example.test'}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(VinculoEmpresa.objects.get(usuario_id=segundo.data['id']).correo, 'nuevo@example.test')

    def test_exige_nombre_y_correo_para_cuentas_cliente(self):
        respuesta = self.crear('sin_nombre', 'correo@example.test', self.a, first_name='')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('first_name', respuesta.data)
        respuesta = self.crear('sin_correo', '', self.a)
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('email', respuesta.data)

    def test_desactivacion_bloquea_login_y_conserva_vinculo(self):
        respuesta = self.crear('login_rf04', 'login@example.test', self.a)
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        usuario_id = respuesta.data['id']
        url = f'{self.ruta}{usuario_id}/'
        credenciales = {'username': 'login_rf04', 'password': self.clave}

        self.client.force_authenticate(user=None)
        respuesta = self.client.post(self.login, credenciales, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertIn('access', respuesta.data)

        self.client.force_authenticate(self.gerente)
        respuesta = self.client.patch(url, {'is_active': False}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertTrue(VinculoEmpresa.objects.filter(usuario_id=usuario_id).exists())

        self.client.force_authenticate(user=None)
        respuesta = self.client.post(self.login, credenciales, format='json')
        self.assertIn(respuesta.status_code, (400, 401, 403), respuesta.data)
        self.assertNotIn('access', respuesta.data)

        self.client.force_authenticate(self.gerente)
        respuesta = self.client.patch(url, {'is_active': True}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.post(self.login, credenciales, format='json').status_code, 200)
