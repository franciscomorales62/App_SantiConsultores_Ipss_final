from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APITestCase

from .models import Empresa, VinculoEmpresa


class UsuariosRF04Tests(APITestCase):
    ruta = '/api/usuarios/'

    def setUp(self):
        User = get_user_model()
        self.admin = User.objects.create_user(username='admin_vinculos')
        self.admin.groups.add(Group.objects.get_or_create(name='Super administrador')[0])
        Group.objects.get_or_create(name='Trabajador')
        self.empresa = Empresa.objects.create(razon_social='Ficticia A', rut='12345678-5', contacto='A')
        self.otra = Empresa.objects.create(razon_social='Ficticia B', rut='11111111-1', contacto='B')
        self.client.force_authenticate(self.admin)

    def crear(self, nombre, empresa, rut='12.345.678-5'):
        return self.client.post(self.ruta, {
            'username': nombre, 'email': f'{nombre}@example.test', 'password': 'Clave-vinculo-812!',
            'first_name': 'Trabajador', 'last_name': 'Ficticio', 'rol': 'Trabajador',
            'empresa_id': empresa.pk, 'rut': rut,
        }, format='json')

    def test_rut_unico_por_empresa(self):
        respuesta = self.crear('cuenta_a', self.empresa)
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        self.assertEqual(respuesta.data['vinculo_empresa']['rut'], '12345678-5')
        respuesta = self.crear('duplicada', self.empresa, '123456785')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('rut', respuesta.data)
        self.assertFalse(get_user_model().objects.filter(username='duplicada').exists())
        self.assertEqual(self.crear('cuenta_b', self.otra).status_code, 201)

    def test_vincular_cuenta_existente_y_editar_rut(self):
        usuario = get_user_model().objects.create_user(
            username='preexistente', first_name='Cuenta', email='anterior@example.test',
        )
        url = f'{self.ruta}{usuario.pk}/'
        respuesta = self.client.patch(url, {'empresa_id': self.empresa.pk}, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        respuesta = self.client.patch(url, {'empresa_id': self.empresa.pk, 'rut': '12.345.678-5'}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        respuesta = self.client.patch(url, {'rut': '11.111.111-1'}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(VinculoEmpresa.objects.get(usuario=usuario).rut, '11111111-1')
        respuesta = self.client.patch(url, {'first_name': 'Actualizado'}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(self.client.get(url).data['vinculo_empresa']['empresa_id'], self.empresa.pk)

    def test_rechaza_empresa_inactiva_y_vinculo_de_cuenta_protegida(self):
        self.empresa.activa = False
        self.empresa.save(update_fields=['activa'])
        respuesta = self.crear('empresa_inactiva', self.empresa)
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('empresa_id', respuesta.data)
        raiz = get_user_model().objects.create_superuser(username='raiz_vinculos', password='Cuenta-raiz-12!')
        self.client.force_authenticate(raiz)
        respuesta = self.client.patch(f'{self.ruta}{raiz.pk}/', {
            'empresa_id': self.otra.pk, 'rut': '12.345.678-5',
        }, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertFalse(VinculoEmpresa.objects.exists())
