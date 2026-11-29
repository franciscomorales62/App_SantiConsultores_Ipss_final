from datetime import date

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APITestCase

from .models import Carpeta, Documento, Empresa, VinculoEmpresa


class DocumentosRF05Tests(APITestCase):
    def setUp(self):
        self.a = Empresa.objects.create(razon_social='Ficticia A', rut='12345678-5', contacto='A')
        self.b = Empresa.objects.create(razon_social='Ficticia B', rut='11111111-1', contacto='B')
        self.carpeta = Carpeta.objects.create(
            departamento=self.a.departamentos.get(codigo='RRHH'), nombre='Contratos',
        )
        self.otra = Carpeta.objects.create(
            departamento=self.b.departamentos.get(codigo='RRHH'), nombre='Contratos',
        )
        self.gerente = get_user_model().objects.create_user(username='gerente_documentos')
        self.gerente.groups.add(Group.objects.get_or_create(name='Administrador del cliente')[0])
        VinculoEmpresa.objects.create(usuario=self.gerente, empresa=self.a, rut='22222222-2')
        self.client.force_authenticate(self.gerente)

    def ruta(self, carpeta):
        departamento = carpeta.departamento
        return (f'/api/empresas/{departamento.empresa_id}/departamentos/'
                f'{departamento.pk}/carpetas/{carpeta.pk}/')

    def agregar(self, carpeta, nombre, tipo, dia):
        return Documento.objects.create(
            carpeta=carpeta, nombre=nombre, tipo=tipo, fecha_documento=date(2026, 11, dia),
        )

    def test_busqueda_por_nombre_tipo_y_rango_inclusivo(self):
        esperado = self.agregar(self.carpeta, 'Contrato Ana', 'Contrato laboral', 5)
        self.agregar(self.carpeta, 'Contrato Beto', 'Contrato laboral', 15)
        self.agregar(self.carpeta, 'Contrato firmado', 'Comprobante', 5)
        self.agregar(self.otra, 'Contrato ajeno', 'Contrato laboral', 5)
        ruta = self.ruta(self.carpeta) + 'documentos/'
        respuesta = self.client.get(ruta, {
            'nombre': 'CONTRATO', 'tipo': 'laboral', 'desde': '2026-11-05', 'hasta': '2026-11-05',
        })
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual([d['id'] for d in respuesta.data], [esperado.pk])
        self.assertEqual(self.client.get(ruta, {'desde': '2026-11-06', 'hasta': '2026-11-05'}).status_code, 400)

    def test_solo_se_pueden_eliminar_carpetas_vacias(self):
        documento = self.agregar(self.carpeta, 'Contrato Ana', 'Contrato', 5)
        respuesta = self.client.delete(self.ruta(self.carpeta))
        self.assertEqual(respuesta.status_code, 409, respuesta.data)
        self.assertTrue(Documento.objects.filter(pk=documento.pk).exists())
        vacia = Carpeta.objects.create(departamento=self.carpeta.departamento, nombre='Vacía')
        self.assertEqual(self.client.delete(self.ruta(vacia)).status_code, 204)
        self.assertFalse(Carpeta.objects.filter(pk=vacia.pk).exists())

    def test_gerente_no_busca_ni_elimina_carpetas_ajenas(self):
        ruta_ajena = self.ruta(self.otra)
        self.assertEqual(self.client.get(ruta_ajena + 'documentos/').status_code, 404)
        self.assertEqual(self.client.delete(ruta_ajena).status_code, 404)
        alterada = self.ruta(self.carpeta).rsplit('/', 2)[0] + f'/{self.otra.pk}/documentos/'
        self.assertEqual(self.client.get(alterada).status_code, 404)
        self.assertTrue(Carpeta.objects.filter(pk=self.otra.pk).exists())
