from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APITestCase

from .models import Empresa, VinculoEmpresa


class GerentePymeTests(APITestCase):
    ruta = '/api/usuarios/'

    def setUp(self):
        self.empresa = Empresa.objects.create(razon_social='Cliente A', rut='12345678-5', contacto='A')
        self.otra = Empresa.objects.create(razon_social='Cliente B', rut='11111111-1', contacto='B')
        self.gerente = self.cuenta('gerente_a', 'Administrador del cliente', self.empresa, '12345678-5')
        self.local = self.cuenta('local_a', 'Trabajador', self.empresa, '11111111-1')
        self.ajeno = self.cuenta('ajeno_b', 'Trabajador', self.otra, '11111111-1')
        self.client.force_authenticate(self.gerente)

    def cuenta(self, nombre, rol, empresa, rut):
        cuenta = get_user_model().objects.create_user(username=nombre, email=nombre + '@example.test')
        cuenta.groups.add(Group.objects.get_or_create(name=rol)[0])
        VinculoEmpresa.objects.create(usuario=cuenta, empresa=empresa, rut=rut)
        return cuenta

    def crear(self, rol='Trabajador', **extras):
        return self.client.post(self.ruta, {
            'username': 'nuevo_local', 'email': 'nuevo_local@example.test',
            'first_name': 'Nuevo', 'last_name': 'Trabajador', 'password': 'Clave-local-871!qx',
            'rol': rol, 'rut': '22222222-2', **extras,
        }, format='json')

    def detalle(self, cuenta):
        return f'{self.ruta}{cuenta.pk}/'

    def test_contexto_y_listado_limitados_a_su_empresa(self):
        contexto = self.client.get(self.ruta + 'contexto/')
        self.assertEqual(contexto.status_code, 200, contexto.data)
        self.assertEqual(contexto.data['empresa_fija'], self.empresa.pk)
        self.assertEqual([e['id'] for e in contexto.data['empresas']], [self.empresa.pk])
        self.assertNotIn('Administrador del cliente', contexto.data['roles_creacion'])
        respuesta = self.client.get(self.ruta + f'?empresa_id={self.otra.pk}')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        filas = respuesta.data if isinstance(respuesta.data, list) else respuesta.data['results']
        self.assertEqual({u['id'] for u in filas}, {self.gerente.pk, self.local.pk})
        self.assertEqual(self.client.get('/api/empresas/').status_code, 403)

    def test_acceso_directo_a_otra_empresa(self):
        url = self.detalle(self.ajeno)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.patch(url, {'is_active': False}, format='json').status_code, 404)
        respuesta = self.client.patch(self.detalle(self.local), {'empresa_id': self.otra.pk}, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.ajeno.refresh_from_db()
        self.assertTrue(self.ajeno.is_active)
        self.local.refresh_from_db()
        self.assertEqual(self.local.vinculo_empresa.empresa_id, self.empresa.pk)

    def test_crear_editar_y_desactivar_usuario_local(self):
        respuesta = self.crear()
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        self.assertEqual(respuesta.data['vinculo_empresa']['empresa_id'], self.empresa.pk)
        respuesta = self.client.patch(self.detalle(self.local), {
            'first_name': 'Cambio', 'rol': 'Prevencionista', 'is_active': False,
        }, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.local.refresh_from_db()
        self.assertFalse(self.local.is_active)
        self.assertEqual(self.local.first_name, 'Cambio')
        self.assertEqual(list(self.local.groups.values_list('name', flat=True)), ['Prevencionista'])

    def test_no_puede_escalar_rol_ni_crear_fuera_de_su_empresa(self):
        for rol in ('Super administrador', 'Administrador del cliente'):
            self.assertEqual(self.crear(rol).status_code, 400)
            respuesta = self.client.patch(self.detalle(self.local), {'rol': rol}, format='json')
            self.assertEqual(respuesta.status_code, 400, respuesta.data)
        respuesta = self.crear(empresa_id=self.otra.pk)
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertFalse(get_user_model().objects.filter(username='nuevo_local').exists())
        respuesta = self.client.patch(self.detalle(self.gerente), {'is_active': False}, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)

    def test_admin_puede_asignar_gerente_y_empresa_inactiva_bloquea_acceso(self):
        admin = get_user_model().objects.create_user(username='admin_rf04')
        admin.groups.add(Group.objects.get_or_create(name='Super administrador')[0])
        self.client.force_authenticate(admin)
        respuesta = self.crear('Administrador del cliente', empresa_id=self.otra.pk)
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        self.assertEqual(respuesta.data['vinculo_empresa']['empresa_id'], self.otra.pk)
        self.empresa.activa = False
        self.empresa.save(update_fields=['activa'])
        self.client.force_authenticate(self.gerente)
        self.assertEqual(self.client.get(self.ruta).status_code, 403)
