from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APITestCase

from .models import Carpeta, Departamento, Empresa, VinculoEmpresa


class EstructuraDocumentalRF05Tests(APITestCase):
    def setUp(self):
        self.a = Empresa.objects.create(razon_social='Ficticia A', rut='12345678-5', contacto='A')
        self.b = Empresa.objects.create(razon_social='Ficticia B', rut='11111111-1', contacto='B')
        self.departamento = self.a.departamentos.get(codigo='RRHH')
        self.ajeno = self.b.departamentos.get(codigo='RRHH')
        self.admin = self.crear_cuenta('admin_rf05', 'Super administrador')
        self.gerente = self.crear_cuenta('gerente_rf05', 'Administrador del cliente', self.a)
        self.trabajador = self.crear_cuenta('trabajador_rf05', 'Trabajador', self.a)

    def crear_cuenta(self, nombre, rol, empresa=None):
        cuenta = get_user_model().objects.create_user(username=nombre)
        cuenta.groups.add(Group.objects.get_or_create(name=rol)[0])
        if empresa is not None:
            VinculoEmpresa.objects.create(usuario=cuenta, empresa=empresa, rut=f'{cuenta.pk}-K')
        return cuenta

    def departamentos(self, empresa):
        return f'/api/empresas/{empresa.pk}/departamentos/'

    def carpetas(self, empresa, departamento):
        return self.departamentos(empresa) + f'{departamento.pk}/carpetas/'

    def test_nueva_empresa_tiene_cuatro_departamentos(self):
        self.client.force_authenticate(self.admin)
        respuesta = self.client.post('/api/empresas/', {
            'razon_social': 'Ficticia C', 'rut': '22.222.222-2', 'contacto': 'C',
        }, format='json')
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        nueva = Empresa.objects.get(pk=respuesta.data['id'])
        respuesta = self.client.get(self.departamentos(nueva))
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual([d['codigo'] for d in respuesta.data], list(Departamento.Codigo.values))

    def test_crear_renombrar_y_rechazar_duplicados(self):
        self.client.force_authenticate(self.gerente)
        ruta = self.carpetas(self.a, self.departamento)
        creada = self.client.post(ruta, {'nombre': 'Contratos'}, format='json')
        self.assertEqual(creada.status_code, 201, creada.data)
        duplicada = self.client.post(ruta, {'nombre': 'CONTRATOS'}, format='json')
        self.assertEqual(duplicada.status_code, 400, duplicada.data)
        self.assertIn('nombre', duplicada.data)
        detalle = ruta + f"{creada.data['id']}/"
        actualizada = self.client.patch(detalle, {'nombre': 'Contratos vigentes'}, format='json')
        self.assertEqual(actualizada.status_code, 200, actualizada.data)
        self.assertEqual(Carpeta.objects.get(pk=creada.data['id']).nombre, 'Contratos vigentes')

    def test_gerente_no_accede_a_otra_empresa_ni_mezclando_identificadores(self):
        carpeta = Carpeta.objects.create(departamento=self.ajeno, nombre='Restringida')
        self.client.force_authenticate(self.gerente)
        self.assertEqual(self.client.get(self.departamentos(self.b)).status_code, 404)
        self.assertEqual(self.client.get(self.carpetas(self.a, self.ajeno)).status_code, 404)
        detalle = self.carpetas(self.a, self.departamento) + f'{carpeta.pk}/'
        self.assertEqual(self.client.get(detalle).status_code, 404)
        self.assertEqual(self.client.patch(detalle, {'nombre': 'Modificada'}, format='json').status_code, 404)
        carpeta.refresh_from_db()
        self.assertEqual(carpeta.nombre, 'Restringida')

    def test_trabajador_no_administra_carpetas(self):
        self.client.force_authenticate(self.trabajador)
        self.assertEqual(self.client.get(self.departamentos(self.a)).status_code, 403)
        ruta = self.carpetas(self.a, self.departamento)
        self.assertEqual(self.client.post(ruta, {'nombre': 'Prohibida'}, format='json').status_code, 403)
