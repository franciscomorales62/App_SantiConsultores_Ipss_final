from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APITestCase

from .models import PerfilProfesional


class PerfilProfesionalTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        # Solo el superusuario edita a otros super administradores (fichas del equipo Santi).
        self.admin = User.objects.create_superuser(username='admin_perfil', email='a@a.test', password='x')
        self.prof = User.objects.create_user(username='prof_perfil')
        self.normal = User.objects.create_user(username='normal_perfil')
        self.admin.groups.add(Group.objects.get_or_create(name='Super administrador')[0])
        self.prof.groups.add(Group.objects.get_or_create(name='Super administrador')[0])
        self.url = f'/api/usuarios/{self.prof.pk}/perfil-profesional/'
        self.client.force_authenticate(self.admin)

    def test_get_vacio_no_crea_perfil(self):
        respuesta = self.client.get(self.url)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(respuesta.data, {
            'especialidad': '', 'telefono_laboral': '', 'puede_editar': True,
        })
        self.assertFalse(PerfilProfesional.objects.exists())

    def test_patch_parcial_y_borrado_de_campo_opcional(self):
        cambios = {'especialidad': 'Prevención', 'telefono_laboral': '+56 2 2345 6789'}
        respuesta = self.client.patch(self.url, cambios, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        respuesta = self.client.patch(self.url, {'telefono_laboral': ''}, format='json')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        perfil = PerfilProfesional.objects.get(usuario=self.prof)
        self.assertEqual(perfil.especialidad, cambios['especialidad'])
        self.assertEqual(perfil.telefono_laboral, '')

    def test_restringe_cuentas_y_valida_longitudes(self):
        respuesta = self.client.patch(self.url, {'especialidad': 'a' * 121}, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertFalse(PerfilProfesional.objects.exists())
        url_normal = f'/api/usuarios/{self.normal.pk}/perfil-profesional/'
        self.assertEqual(self.client.get(url_normal).status_code, 404)
        self.client.force_authenticate(self.normal)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.client.patch(self.url, {'especialidad': 'Otra'}, format='json').status_code, 403)

    def test_protege_perfil_de_cuenta_con_rol_administrador(self):
        # Un super administrador de grupo (no superusuario) no puede editar la ficha de otro.
        otro = get_user_model().objects.create_user(username='otro_admin_perfil')
        otro.groups.add(Group.objects.get(name='Super administrador'))
        self.client.force_authenticate(otro)
        respuesta = self.client.get(self.url)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertFalse(respuesta.data['puede_editar'])
        respuesta = self.client.patch(self.url, {'especialidad': 'Otra'}, format='json')
        self.assertEqual(respuesta.status_code, 403, respuesta.data)
