from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APITestCase


class AdministracionUsuariosTests(APITestCase):
    lista = '/api/usuarios/'

    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        roles = {nombre: Group.objects.get_or_create(name=nombre)[0]
                 for nombre in ('Administrador', 'Profesional', 'Usuario')}
        cls.superusuario = User.objects.create_superuser(
            username='raiz', email='raiz@example.test', password='Cuenta-prueba-62!'
        )
        cls.admin = User.objects.create_user(username='admin_grupo')
        cls.otro_admin = User.objects.create_user(username='otro_admin')
        cls.usuario = User.objects.create_user(username='usuario')
        cls.admin.groups.add(roles['Administrador'])
        cls.otro_admin.groups.add(roles['Administrador'])
        cls.usuario.groups.add(roles['Usuario'])

    def detalle(self, usuario):
        return f'{self.lista}{usuario.pk}/'

    def crear(self, rol):
        return self.client.post(self.lista, {
            'username': 'cuenta_nueva',
            'first_name': 'Cuenta',
            'last_name': 'Nueva',
            'email': 'nueva@example.test',
            'password': 'Clave-aislada-812!qx',
            'rol': rol,
        }, format='json')

    def capacidades(self, objetivo):
        respuesta = self.client.get(self.lista)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        filas = respuesta.data
        if isinstance(filas, dict):
            filas = filas['results']
        fila = next(u for u in filas if u['id'] == objetivo.pk)
        self.assertNotIn('password', fila)
        return fila['capacidades']

    def test_admin_no_puede_asignar_administrador_en_creacion_ni_edicion(self):
        self.client.force_authenticate(self.admin)
        respuesta = self.crear('Administrador')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('rol', respuesta.data)
        self.assertFalse(get_user_model().objects.filter(username='cuenta_nueva').exists())
        respuesta = self.client.patch(self.detalle(self.usuario), {'rol': 'Administrador'}, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('rol', respuesta.data)
        self.assertEqual(list(self.usuario.groups.values_list('name', flat=True)), ['Usuario'])
        permisos = self.capacidades(self.usuario)
        for campo in ('roles_creacion', 'roles_edicion'):
            self.assertEqual(set(permisos[campo]), {
                'Profesional', 'Usuario', 'Gerente PYME', 'Encargado RRHH',
                'Prevencionista', 'Supervisor de faena', 'Trabajador',
            })
        respuesta = self.crear('Profesional')
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        self.assertNotIn('password', respuesta.data)
        nuevo = get_user_model().objects.get(username='cuenta_nueva')
        self.assertTrue(nuevo.groups.filter(name='Profesional').exists())

    def test_superusuario_puede_asignar_administrador_en_ambas_operaciones(self):
        self.client.force_authenticate(self.superusuario)
        permisos = self.capacidades(self.usuario)
        for campo in ('roles_creacion', 'roles_edicion'):
            self.assertIn('Administrador', permisos[campo])
        respuesta = self.crear('Administrador')
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        nuevo = get_user_model().objects.get(username='cuenta_nueva')
        self.assertTrue(nuevo.groups.filter(name='Administrador').exists())
        respuesta = self.client.patch(self.detalle(self.usuario), {'rol': 'Administrador'}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(list(self.usuario.groups.values_list('name', flat=True)), ['Administrador'])

    def test_edicion_y_cambio_de_estado_de_cuenta_normal(self):
        self.client.force_authenticate(self.admin)
        cambios = {
            'first_name': 'Ana', 'last_name': 'Díaz', 'email': 'ana@example.test',
            'rol': 'Profesional',
        }
        url = self.detalle(self.usuario)
        respuesta = self.client.patch(url, cambios, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertTrue(self.usuario.groups.filter(name='Profesional').exists())
        for activo in (False, True):
            self.assertTrue(self.capacidades(self.usuario)['cambiar_estado'])
            respuesta = self.client.patch(url, {'is_active': activo}, format='json')
            self.assertEqual(respuesta.status_code, 200, respuesta.data)
            self.usuario.refresh_from_db()
            self.assertEqual(self.usuario.is_active, activo)
        respuesta = self.client.get(url)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        for campo in ('first_name', 'last_name', 'email'):
            self.assertEqual(respuesta.data[campo], cambios[campo])

    def test_cuentas_protegidas(self):
        self.client.force_authenticate(self.admin)
        for cuenta in (self.admin, self.otro_admin, self.superusuario):
            permisos = self.capacidades(cuenta)
            self.assertFalse(permisos['editar'])
            self.assertFalse(permisos['cambiar_estado'])
            self.assertFalse(permisos['roles_edicion'])
            respuesta = self.client.patch(self.detalle(cuenta), {'first_name': 'Cambio'}, format='json')
            self.assertEqual(respuesta.status_code, 400, respuesta.data)

        User = get_user_model()
        otra_raiz = User.objects.create_superuser(
            username='otra_raiz', email='otra@example.test', password='Cuenta-prueba-71!'
        )
        self.client.force_authenticate(self.superusuario)
        for cuenta in (self.superusuario, otra_raiz):
            permisos = self.capacidades(cuenta)
            self.assertTrue(permisos['editar'])
            self.assertFalse(permisos['cambiar_estado'])
            self.assertFalse(permisos['roles_edicion'])
            for datos in ({'is_active': False}, {'rol': 'Usuario'}):
                respuesta = self.client.patch(self.detalle(cuenta), datos, format='json')
                self.assertEqual(respuesta.status_code, 400, respuesta.data)
            cuenta.refresh_from_db()
            self.assertTrue(cuenta.is_active)
            self.assertFalse(cuenta.groups.exists())

    def test_usuario_normal_no_puede_administrar_cuentas(self):
        self.client.force_authenticate(self.usuario)
        self.assertEqual(self.client.get(self.lista).status_code, 403)
        respuesta = self.client.patch(self.detalle(self.admin), {'is_active': False}, format='json')
        self.assertEqual(respuesta.status_code, 403)
