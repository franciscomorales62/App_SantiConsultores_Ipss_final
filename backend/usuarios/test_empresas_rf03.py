from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APITestCase

from .models import Empresa


class EmpresasRF03Tests(APITestCase):
    ruta = '/api/empresas/'

    def setUp(self):
        usuarios = get_user_model()
        self.admin = usuarios.objects.create_user(username='admin_empresas')
        self.admin.groups.add(Group.objects.get_or_create(name='Super administrador')[0])
        self.otro = usuarios.objects.create_user(username='usuario_empresa')
        self.client.force_authenticate(self.admin)
        self.datos = {'razon_social': 'Empresa ficticia', 'rut': '12.345.678-5',
                      'contacto': 'contacto@example.test'}

    def test_crear_editar_desactivar_y_reactivar(self):
        respuesta = self.client.post(self.ruta, self.datos, format='json')
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        self.assertEqual(respuesta.data['rut'], '12345678-5')
        detalle = f"{self.ruta}{respuesta.data['id']}/"
        for activa in (False, True):
            respuesta = self.client.patch(detalle, {'activa': activa}, format='json')
            self.assertEqual(respuesta.status_code, 200, respuesta.data)
            self.assertEqual(respuesta.data['activa'], activa)
        respuesta = self.client.patch(detalle, {'contacto': 'Otro contacto'}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(respuesta.data['contacto'], 'Otro contacto')
        self.assertEqual(self.client.delete(detalle).status_code, 405)
        self.assertEqual(Empresa.objects.count(), 1)

    def test_rechazar_rut_invalido_y_duplicado(self):
        respuesta = self.client.post(self.ruta, {**self.datos, 'rut': '12.345.678-6'}, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('rut', respuesta.data)
        self.assertEqual(self.client.post(self.ruta, self.datos, format='json').status_code, 201)
        respuesta = self.client.post(self.ruta, {**self.datos, 'rut': '123456785'}, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('rut', respuesta.data)

    def test_restringir_consulta_y_modificacion(self):
        empresa = Empresa.objects.create(**{**self.datos, 'rut': '12345678-5'})
        detalle = f'{self.ruta}{empresa.pk}/'
        self.client.force_authenticate(self.otro)
        self.assertEqual(self.client.get(self.ruta).status_code, 403)
        self.assertEqual(self.client.get(detalle).status_code, 403)
        self.assertEqual(self.client.post(self.ruta, self.datos, format='json').status_code, 403)
        self.assertEqual(self.client.patch(detalle, {'activa': False}, format='json').status_code, 403)
        empresa.refresh_from_db()
        self.assertTrue(empresa.activa)
