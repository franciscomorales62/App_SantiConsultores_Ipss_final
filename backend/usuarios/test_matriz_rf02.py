from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Empresa, VinculoEmpresa
from .permisos_empresa import ROLES_CLIENTE


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class MatrizRF02Tests(APITestCase):
    clave = 'Clave-matriz-186!qx'
    sesiones = '/api/auth/sesion/'
    usuarios = '/api/usuarios/'
    empresas = '/api/empresas/'

    def setUp(self):
        self.a = Empresa.objects.create(razon_social='Ficticia A', rut='12345678-5', contacto='A')
        self.b = Empresa.objects.create(razon_social='Ficticia B', rut='11111111-1', contacto='B')
        self.profesional = self.cuenta('prof_matriz', 'Super administrador')
        self.ajeno = self.cuenta('ajeno_matriz', 'Trabajador', self.b)
        self.perfil = f'{self.usuarios}{self.profesional.pk}/perfil-profesional/'

    def cuenta(self, nombre, rol, empresa=None):
        cuenta = get_user_model().objects.create_user(username=nombre, password=self.clave)
        cuenta.groups.add(Group.objects.get_or_create(name=rol)[0])
        if empresa is not None:
            VinculoEmpresa.objects.create(usuario=cuenta, empresa=empresa, rut=f'{cuenta.pk}-K')
        return cuenta

    def iniciar(self, cuenta):
        self.client.credentials()
        respuesta = self.client.post('/api/auth/login/', {
            'username': cuenta.username, 'password': self.clave,
        }, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + respuesta.data['access'])

    def test_acceso_directo_sin_jwt(self):
        for ruta in (self.sesiones, self.usuarios, self.empresas, self.perfil):
            with self.subTest(ruta=ruta):
                self.assertEqual(self.client.get(ruta).status_code, 401)

    def test_administrador_ve_y_consulta_los_modulos_disponibles(self):
        self.iniciar(self.cuenta('admin_matriz', 'Super administrador'))
        respuesta = self.client.get(self.sesiones)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(respuesta.data['secciones'], ['Inicio', 'Usuarios', 'Profesionales', 'Empresas', 'Documentos'])
        for ruta in (self.usuarios, self.empresas, self.perfil):
            respuesta = self.client.get(ruta)
            self.assertEqual(respuesta.status_code, 200, respuesta.data)

    def test_gerente_solo_ve_y_administra_usuarios_de_su_empresa(self):
        self.iniciar(self.cuenta('gerente_matriz', 'Administrador del cliente', self.a))
        respuesta = self.client.get(self.sesiones)
        self.assertEqual(respuesta.data['secciones'], ['Inicio', 'Usuarios', 'Documentos'])
        self.assertEqual(self.client.get(self.usuarios).status_code, 200)
        self.assertEqual(self.client.get(self.empresas).status_code, 403)
        self.assertEqual(self.client.post(self.empresas, {}, format='json').status_code, 403)
        self.assertEqual(self.client.get(self.perfil).status_code, 403)
        ruta_ajena = f'{self.usuarios}{self.ajeno.pk}/'
        self.assertEqual(self.client.get(ruta_ajena).status_code, 404)
        self.assertEqual(self.client.patch(ruta_ajena, {'is_active': False}, format='json').status_code, 404)

    def test_cuatro_roles_operativos_no_pueden_administrar_modulos(self):
        for numero, rol in enumerate(ROLES_CLIENTE[1:]):
            with self.subTest(rol=rol):
                self.iniciar(self.cuenta(f'operativo_matriz_{numero}', rol, self.a))
                respuesta = self.client.get(self.sesiones)
                self.assertEqual(respuesta.data['secciones'], ['Inicio'])
                for ruta in (self.usuarios, self.empresas, self.perfil):
                    self.assertEqual(self.client.get(ruta).status_code, 403)
                self.assertEqual(self.client.post(self.usuarios, {}, format='json').status_code, 403)
                self.assertEqual(self.client.patch(self.perfil, {'especialidad': 'Prueba'}, format='json').status_code, 403)
