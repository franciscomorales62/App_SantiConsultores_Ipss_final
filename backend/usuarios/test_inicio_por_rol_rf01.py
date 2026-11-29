from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Empresa, VinculoEmpresa
from .permisos_empresa import ROLES_CLIENTE


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class InicioPorRolRF01Tests(APITestCase):
    ruta = '/api/auth/sesion/'
    clave = 'Clave-inicio-381!qx'

    def setUp(self):
        self.empresa = Empresa.objects.create(razon_social='Ficticia', rut='12345678-5', contacto='A')

    def crear(self, nombre, rol, vincular=False, rut='22222222-2'):
        cuenta = get_user_model().objects.create_user(username=nombre, password=self.clave)
        cuenta.groups.add(Group.objects.get_or_create(name=rol)[0])
        if vincular:
            VinculoEmpresa.objects.create(usuario=cuenta, empresa=self.empresa, rut=rut)
        return cuenta

    def solicitar_con_jwt(self, cuenta):
        respuesta = self.client.post('/api/auth/login/', {
            'username': cuenta.username, 'password': self.clave,
        }, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        token = respuesta.data['access']
        return self.client.get(self.ruta, HTTP_AUTHORIZATION='Bearer ' + token)

    def test_administrador_recibe_inicio_administrativo(self):
        cuenta = self.crear('admin_inicio', 'Super administrador')
        respuesta = self.solicitar_con_jwt(cuenta)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(respuesta.data, {
            'rol': 'Super administrador', 'inicio': 'Inicio',
            'admin_santi': True, 'puede_gestionar_usuarios': True, 'debe_cambiar_clave': False,
            'secciones': ['Inicio', 'Usuarios', 'Profesionales', 'Empresas', 'Documentos'],
        })

    def test_gerente_abre_usuarios(self):
        cuenta = self.crear('gerente_inicio', 'Administrador del cliente', vincular=True)
        respuesta = self.solicitar_con_jwt(cuenta)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(respuesta.data, {
            'rol': 'Administrador del cliente', 'inicio': 'Usuarios',
            'admin_santi': False, 'puede_gestionar_usuarios': True, 'debe_cambiar_clave': False,
            'secciones': ['Inicio', 'Usuarios', 'Documentos'],
        })

    def test_otros_roles_reciben_inicio_sin_gestion_de_usuarios(self):
        ruts = ('11111111-1', '22222222-2', '33333333-3', '44444444-4')
        for numero, (rol, rut) in enumerate(zip(ROLES_CLIENTE[1:], ruts, strict=True)):
            with self.subTest(rol=rol):
                cuenta = self.crear(f'cuenta_inicio_{numero}', rol, vincular=True, rut=rut)
                respuesta = self.solicitar_con_jwt(cuenta)
                self.assertEqual(respuesta.status_code, 200, respuesta.data)
                self.assertEqual(respuesta.data, {
                    'rol': rol, 'inicio': 'Inicio',
                    'admin_santi': False, 'puede_gestionar_usuarios': False, 'debe_cambiar_clave': False,
                    'secciones': ['Inicio'],
                })

    def test_sesion_requiere_jwt_y_empresa_activa(self):
        self.assertEqual(self.client.get(self.ruta).status_code, 401)
        cuenta = self.crear('cliente_inactivo_inicio', 'Administrador del cliente', vincular=True)
        respuesta = self.client.post('/api/auth/login/', {
            'username': cuenta.username, 'password': self.clave,
        }, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.empresa.activa = False
        self.empresa.save(update_fields=['activa'])
        respuesta = self.client.get(self.ruta, HTTP_AUTHORIZATION='Bearer ' + respuesta.data['access'])
        self.assertEqual(respuesta.status_code, 403, respuesta.data)
