"""Roles de la pauta SC-PAU-APP-01 y clave inicial con cambio obligatorio (29-11-2026)."""
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APITestCase

from .models import ClaveInicial, Empresa, VinculoEmpresa
from .permisos_empresa import ROLES


class RolesPautaTests(APITestCase):
    def test_las_migraciones_crean_exactamente_los_6_roles_de_la_pauta(self):
        self.assertEqual(set(Group.objects.values_list('name', flat=True)), set(ROLES))
        self.assertEqual(set(ROLES), {
            'Super administrador', 'Administrador del cliente', 'Supervisor',
            'Prevencionista', 'Trabajador', 'Revisor',
        })

    def test_roles_antiguos_ya_no_se_pueden_asignar(self):
        admin = get_user_model().objects.create_superuser('raiz_roles', 'r@r.test', 'x')
        self.client.force_authenticate(admin)
        for rol in ('Gerente PYME', 'Encargado RRHH', 'Supervisor de faena', 'Profesional', 'Usuario'):
            r = self.client.post('/api/usuarios/', {'username': 'x', 'email': 'x@x.test', 'rol': rol}, format='json')
            self.assertEqual(r.status_code, 400, rol)
            self.assertIn('rol', r.data)


class ClaveInicialTests(APITestCase):
    def setUp(self):
        self.empresa = Empresa.objects.create(razon_social='Ficticia', rut='76111222-8', contacto='c')
        admin = get_user_model().objects.create_user('admin_cli', email='admin@ficticia.test')
        admin.groups.add(Group.objects.get(name='Administrador del cliente'))
        VinculoEmpresa.objects.create(usuario=admin, empresa=self.empresa, rut='15111222-6', correo=admin.email)
        self.client.force_authenticate(admin)

    def crear_sin_clave(self):
        r = self.client.post('/api/usuarios/', {
            'username': 'nuevo_sup', 'first_name': 'Nuevo', 'email': 'nuevo@ficticia.test',
            'rol': 'Supervisor', 'rut': '11111111-1',
        }, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return get_user_model().objects.get(username='nuevo_sup')

    def ingresar(self, clave):
        self.client.force_authenticate(None)
        return self.client.post('/api/auth/login/', {
            'email': 'nuevo@ficticia.test', 'password': clave, 'rut_empresa': '76.111.222-8',
        }, format='json')

    def test_cuenta_sin_clave_parte_con_1234_y_debe_cambiarla(self):
        usuario = self.crear_sin_clave()
        self.assertTrue(usuario.check_password('1234'))
        self.assertTrue(ClaveInicial.objects.filter(usuario=usuario).exists())
        r = self.ingresar('1234')
        self.assertEqual(r.status_code, 200, r.data)
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + r.data['access'])
        self.assertTrue(self.client.get('/api/auth/sesion/').data['debe_cambiar_clave'])

    def test_cambio_de_clave_exige_politica_y_quita_la_marca(self):
        usuario = self.crear_sin_clave()
        self.client.force_authenticate(usuario)
        url = '/api/auth/cambiar-clave/'
        self.assertEqual(self.client.post(url, {'clave_actual': 'mala', 'clave_nueva': 'Montaje2026Norte'}).status_code, 400)
        self.assertEqual(self.client.post(url, {'clave_actual': '1234', 'clave_nueva': '1234'}).status_code, 400)
        self.assertEqual(self.client.post(url, {'clave_actual': '1234', 'clave_nueva': 'corta1'}).status_code, 400)
        r = self.client.post(url, {'clave_actual': '1234', 'clave_nueva': 'Montaje2026Norte'})
        self.assertEqual(r.status_code, 204)
        self.assertFalse(ClaveInicial.objects.filter(usuario=usuario).exists())
        self.assertEqual(self.ingresar('1234').status_code, 401)
        self.assertEqual(self.ingresar('Montaje2026Norte').status_code, 200)

    def test_si_el_administrador_indica_una_clave_no_queda_marcada(self):
        r = self.client.post('/api/usuarios/', {
            'username': 'con_clave', 'first_name': 'Con', 'email': 'cc@ficticia.test', 'rol': 'Trabajador',
            'rut': '22222222-2', 'password': 'Montaje2026Norte',
        }, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertFalse(ClaveInicial.objects.exists())


class YoTests(APITestCase):
    def test_devuelve_el_usuario_con_codigo_de_rol(self):
        empresa = Empresa.objects.create(razon_social='F', rut='76111222-8', contacto='c', telefono='+56 9 1')
        u = get_user_model().objects.create_user('yo', email='yo@f.test', first_name='Ana', last_name='Soto')
        u.groups.add(Group.objects.get(name='Revisor'))
        VinculoEmpresa.objects.create(usuario=u, empresa=empresa, rut='11111111-1', correo=u.email)
        self.client.force_authenticate(u)
        r = self.client.get('/api/auth/yo/')
        self.assertEqual(r.data, {'id': u.pk, 'nombre': 'Ana Soto', 'correo': 'yo@f.test', 'rol': 'REVISOR',
                                  'empresa_id': empresa.pk, 'rut': '11111111-1', 'activo': True,
                                  'debe_cambiar_clave': False, 'empresa': {
                                      'id': empresa.pk, 'razon_social': 'F', 'rut': '76111222-8', 'contacto': 'c',
                                      'telefono': '+56 9 1', 'activa': True,
                                      'fecha_creacion': r.data['empresa']['fecha_creacion']},
                                  'empresas_disponibles': [{'seleccion': '76111222-8', 'empresa': 'F',
                                                            'rut': '76111222-8', 'actual': True}],
                                  'servicios': [], 'servicio_id': None})
        sin_rol = get_user_model().objects.create_user('sinrol')
        self.client.force_authenticate(sin_rol)
        self.assertEqual(self.client.get('/api/auth/yo/').status_code, 403)
