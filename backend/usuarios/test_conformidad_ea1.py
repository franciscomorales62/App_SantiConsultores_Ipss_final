"""Conformidad del prototipo con criterios de aceptacion definidos en la EA1.

Este archivo verifica criterios de RNF_04, RF_02 y RF_06 tal como quedaron
escritos en el informe de la Evaluacion 1.

Las pruebas marcadas con @expectedFailure documentan una NO CONFORMIDAD
conocida: el criterio de la EA1 aun no se cumple en el codigo actual. Se dejan
registradas (y no se ocultan) para que el informe de avance las declare como
pendientes. Cuando el codigo se corrija, la prueba pasara a "unexpected
success" y se debe quitar el decorador.
"""
from tempfile import TemporaryDirectory
from unittest import expectedFailure

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Carpeta, Documento, Empresa, VinculoEmpresa

PDF = b'%PDF-1.4\nDocumento ficticio EA1\n%%EOF'
JPG = b'\xff\xd8\xff\xe0' + b'\x00' * 32
PNG = b'\x89PNG\r\n\x1a\n' + b'\x00' * 32
MB = 1024 * 1024


class BaseConformidad(APITestCase):
    def setUp(self):
        temporal = TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        configuracion = override_settings(MEDIA_ROOT=temporal.name)
        configuracion.enable()
        self.addCleanup(configuracion.disable)

        self.empresa = Empresa.objects.create(razon_social='Ficticia EA1', rut='76111222-8', contacto='A')
        self.departamento = self.empresa.departamentos.get(codigo='RRHH')
        self.carpeta = Carpeta.objects.create(departamento=self.departamento, nombre='Contratos')
        self.admin = get_user_model().objects.create_user(
            username='admin_ea1', is_staff=True, is_superuser=True,
        )

    def cuenta(self, usuario, rol, rut):
        cuenta = get_user_model().objects.create_user(username=usuario, email=usuario + '@ficticio.test')
        cuenta.groups.add(Group.objects.get_or_create(name=rol)[0])
        VinculoEmpresa.objects.create(usuario=cuenta, empresa=self.empresa, rut=rut, correo=cuenta.email)
        return cuenta

    def ruta_carpeta(self):
        return (f'/api/empresas/{self.empresa.pk}/departamentos/{self.departamento.pk}/'
                f'carpetas/{self.carpeta.pk}/')


class PoliticaContrasenasRNF04Tests(BaseConformidad):
    """RNF_04: al menos 8 caracteres e incluir letras y numeros."""

    def crear_usuario(self, clave):
        # El grupo se crea aqui para aislar la politica de claves del defecto d02.
        Group.objects.get_or_create(name='Trabajador')
        self.client.force_authenticate(self.admin)
        return self.client.post('/api/usuarios/', {
            'username': 'nuevo_rnf04', 'email': 'nuevo_rnf04@ficticio.test', 'first_name': 'Nuevo',
            'password': clave, 'rol': 'Trabajador', 'empresa_id': self.empresa.pk, 'rut': '11111111-1',
        }, format='json')

    def comprobar_rechazo(self, clave):
        respuesta = self.crear_usuario(clave)
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn('password', respuesta.data)
        self.assertFalse(get_user_model().objects.filter(username='nuevo_rnf04').exists())

    def test_p01_rechaza_clave_de_menos_de_8_caracteres(self):
        self.comprobar_rechazo('Ab3x9k')

    def test_p02_rechaza_clave_solo_numerica(self):
        self.comprobar_rechazo('83920174651')

    def test_p03_rechaza_clave_comun(self):
        self.comprobar_rechazo('password')

    def test_p04_acepta_clave_con_letras_y_numeros(self):
        respuesta = self.crear_usuario('Montaje2026Norte')
        self.assertEqual(respuesta.status_code, 201, respuesta.data)

    @expectedFailure
    def test_p05_no_conformidad_rechaza_clave_solo_con_letras(self):
        """NO CONFORMIDAD: el sistema acepta una clave sin numeros."""
        self.comprobar_rechazo('montajesdelnorte')


class RolesInternosRF04Tests(BaseConformidad):
    """RF_04: el Administrador crea usuarios internos en una instalacion nueva."""

    def crear(self, rol):
        self.client.force_authenticate(self.admin)
        return self.client.post('/api/usuarios/', {
            'username': 'interno_' + rol.split()[0].lower(), 'email': rol.split()[0].lower() + '@ficticio.test',
            'first_name': 'Interno', 'password': 'Montaje2026Norte', 'rol': rol,
        }, format='json')

    def test_d01_crea_usuario_profesional_si_el_rol_ya_existe(self):
        Group.objects.get_or_create(name='Super administrador')
        self.assertEqual(self.crear('Super administrador').status_code, 201)

    def test_d02_crea_rol_en_base_de_datos_nueva(self):
        """CORREGIDO (29-11-2026): antes las migraciones no creaban los grupos y crear un usuario
        en una base nueva daba error 500 (Group.DoesNotExist). La migración 0011 crea los 6 roles
        de la pauta."""
        Group.objects.filter(name='Super administrador').delete()
        self.assertEqual(self.crear('Super administrador').status_code, 201)


class MatrizPermisosRF02Tests(BaseConformidad):
    """RF_02: matriz de permisos 'Gestionar documentos autorizados'."""

    def setUp(self):
        super().setUp()
        Documento.objects.create(carpeta=self.carpeta, nombre='Contrato ficticio', tipo='Contrato',
                                 fecha_documento='2026-11-28')

    def consultar_documentos(self, rol, rut):
        self.client.force_authenticate(self.cuenta('cuenta_' + rol.split()[0].lower(), rol, rut))
        return self.client.get(self.ruta_carpeta() + 'documentos/')

    def test_m01_gerente_consulta_documentos_de_su_empresa(self):
        self.assertEqual(self.consultar_documentos('Administrador del cliente', '15111222-6').status_code, 200)

    def test_m02_trabajador_no_gestiona_documentos_de_la_empresa(self):
        self.assertEqual(self.consultar_documentos('Trabajador', '19555666-0').status_code, 403)

    def test_m03_supervisor_no_gestiona_documentos_de_la_empresa(self):
        self.assertEqual(self.consultar_documentos('Supervisor', '18444555-7').status_code, 403)

    @expectedFailure
    def test_m04_no_conformidad_rrhh_consulta_documentos_de_su_empresa(self):
        """NO CONFORMIDAD: la matriz indica 'Si' para RRHH; hoy recibe 403."""
        self.assertEqual(self.consultar_documentos('Revisor', '16222333-K').status_code, 200)

    @expectedFailure
    def test_m05_no_conformidad_prevencionista_consulta_documentos_de_su_empresa(self):
        """NO CONFORMIDAD: la matriz indica 'Si' para Prevencionista; hoy recibe 403."""
        self.assertEqual(self.consultar_documentos('Prevencionista', '17333444-3').status_code, 200)


class LimitesCargaRF06Tests(BaseConformidad):
    """RF_06: formatos PDF/JPG/PNG, hasta 10 MB por archivo y 50 por lote."""

    def setUp(self):
        super().setUp()
        self.client.force_authenticate(self.admin)

    def cargar(self, nombre, contenido):
        return self.client.post(self.ruta_carpeta() + 'documentos/', {
            'nombre': nombre, 'tipo': 'Respaldo', 'fecha_documento': '2026-11-28',
            'archivo': SimpleUploadedFile(nombre, contenido),
        }, format='multipart')

    def test_l01_acepta_imagen_jpg(self):
        self.assertEqual(self.cargar('foto.jpg', JPG).status_code, 201)

    def test_l02_acepta_imagen_png(self):
        self.assertEqual(self.cargar('foto.png', PNG).status_code, 201)

    def test_l03_acepta_pdf_de_menos_de_10_mb(self):
        self.assertEqual(self.cargar('liviano.pdf', b'%PDF-' + b'X' * (9 * MB)).status_code, 201)

    @expectedFailure
    def test_l04_no_conformidad_rechaza_archivo_de_mas_de_10_mb(self):
        """NO CONFORMIDAD: el codigo usa un limite de 20 MiB; un PDF de 15 MB se acepta."""
        respuesta = self.cargar('pesado.pdf', b'%PDF-' + b'X' * (15 * MB))
        self.assertEqual(respuesta.status_code, 400)

    @expectedFailure
    def test_l05_no_conformidad_carga_masiva_admite_50_archivos(self):
        """NO CONFORMIDAD: el codigo limita el lote a 20 archivos; un lote de 50 se rechaza."""
        respuesta = self.client.post(self.ruta_carpeta() + 'documentos/carga-masiva/', {
            'tipo': 'Respaldo', 'fecha_documento': '2026-11-28',
            'archivos': [SimpleUploadedFile(f'doc_{i}.pdf', PDF) for i in range(50)],
        }, format='multipart')
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
