import hashlib
import stat

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import UUID

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError
from django.test import override_settings
from django.urls import reverse

from rest_framework.test import APITestCase

from .almacenamiento_documental import MAX_ARCHIVO_BYTES
from .models import Carpeta, Documento, Empresa, VinculoEmpresa


class DocumentosRF06Tests(APITestCase):

    CONTENIDO = b'%PDF-1.4\nPrueba sintetica SantiApp RF06\n%%EOF'

    def setUp(self):
        self.temporal = TemporaryDirectory()
        self.addCleanup(self.temporal.cleanup)

        self.media_root = Path(self.temporal.name)

        configuracion = override_settings(
            MEDIA_ROOT=self.temporal.name,
            FILE_UPLOAD_PERMISSIONS=0o600,
            FILE_UPLOAD_DIRECTORY_PERMISSIONS=0o700,
        )

        configuracion.enable()
        self.addCleanup(configuracion.disable)

        self.empresa_a = Empresa.objects.create(
            razon_social='Empresa ficticia A',
            rut='12345678-5',
            contacto='Contacto A',
        )

        self.empresa_b = Empresa.objects.create(
            razon_social='Empresa ficticia B',
            rut='11111111-1',
            contacto='Contacto B',
        )

        self.carpeta_a = Carpeta.objects.create(
            departamento=self.empresa_a.departamentos.get(
                codigo='RRHH'
            ),
            nombre='Contratos',
        )

        self.carpeta_b = Carpeta.objects.create(
            departamento=self.empresa_b.departamentos.get(
                codigo='RRHH'
            ),
            nombre='Contratos',
        )

        User = get_user_model()

        self.admin = User.objects.create_user(
            username='admin_rf06',
            is_staff=True,
            is_superuser=True,
        )

        self.gerente = User.objects.create_user(
            username='gerente_rf06',
        )

        self.gerente.groups.add(
            Group.objects.get_or_create(
                name='Administrador del cliente'
            )[0]
        )

        VinculoEmpresa.objects.create(
            usuario=self.gerente,
            empresa=self.empresa_a,
            rut='22222222-2',
        )

        self.trabajador = User.objects.create_user(
            username='trabajador_rf06',
        )

        self.trabajador.groups.add(
            Group.objects.get_or_create(
                name='Trabajador'
            )[0]
        )

        VinculoEmpresa.objects.create(
            usuario=self.trabajador,
            empresa=self.empresa_a,
            rut='33333333-3',
        )

        self.client.force_authenticate(self.gerente)

    def ruta(self, carpeta):
        departamento = carpeta.departamento

        return reverse(
            'documentos-carpeta',
            kwargs={
                'empresa_id': departamento.empresa_id,
                'departamento_id': departamento.pk,
                'carpeta_id': carpeta.pk,
            },
        )

    def datos(
        self,
        nombre_archivo='contrato.pdf',
        contenido=None,
    ):
        if contenido is None:
            contenido = self.CONTENIDO

        return {
            'nombre': 'Contrato de prueba',
            'tipo': 'Contrato laboral',
            'fecha_documento': '2026-11-28',
            'archivo': SimpleUploadedFile(
                nombre_archivo,
                contenido,
                content_type='application/octet-stream',
            ),
        }

    def cargar(self, carpeta=None, datos=None):
        if carpeta is None:
            carpeta = self.carpeta_a

        if datos is None:
            datos = self.datos()

        return self.client.post(
            self.ruta(carpeta),
            datos,
            format='multipart',
        )

    def archivos_fisicos(self):
        return [
            ruta
            for ruta in self.media_root.rglob('*')
            if ruta.is_file()
        ]

    def comprobar_sin_documentos(self):
        self.assertEqual(Documento.objects.count(), 0)
        self.assertEqual(self.archivos_fisicos(), [])

    def comprobar_carga(self, respuesta, usuario, carpeta):
        self.assertEqual(
            respuesta.status_code,
            201,
            respuesta.data,
        )

        documento = Documento.objects.get(
            pk=respuesta.data['id']
        )

        self.assertEqual(documento.carpeta_id, carpeta.pk)
        self.assertEqual(documento.cargado_por_id, usuario.pk)
        self.assertEqual(
            documento.nombre_original,
            'contrato.pdf',
        )

        self.assertEqual(
            documento.tamano_bytes,
            len(self.CONTENIDO),
        )

        self.assertEqual(
            documento.tipo_mime,
            'application/pdf',
        )

        self.assertEqual(
            documento.hash_sha256,
            hashlib.sha256(self.CONTENIDO).hexdigest(),
        )

        self.assertIsNotNone(documento.fecha_carga)

        ruta = Path(documento.archivo.path)

        self.assertTrue(ruta.is_file())
        self.assertEqual(ruta.read_bytes(), self.CONTENIDO)

        self.assertEqual(
            stat.S_IMODE(ruta.stat().st_mode),
            0o600,
        )

        self.assertEqual(
            stat.S_IMODE(ruta.parent.stat().st_mode),
            0o700,
        )

        relativa = ruta.relative_to(self.media_root)

        self.assertEqual(
            relativa.parts[:-1],
            (
                f'empresa_{carpeta.departamento.empresa_id}',
                f'departamento_{carpeta.departamento_id}',
                f'carpeta_{carpeta.pk}',
            ),
        )

        UUID(ruta.stem)

        self.assertEqual(ruta.suffix, '.pdf')
        self.assertNotIn('archivo', respuesta.data)
        self.assertNotIn('ruta', respuesta.data)

        return documento

    def test_01_administrador_puede_cargar(self):
        self.client.force_authenticate(self.admin)

        respuesta = self.cargar(self.carpeta_b)

        self.comprobar_carga(
            respuesta,
            self.admin,
            self.carpeta_b,
        )

    def test_02_gerente_puede_cargar_en_su_empresa(self):
        respuesta = self.cargar()

        self.comprobar_carga(
            respuesta,
            self.gerente,
            self.carpeta_a,
        )

    def test_03_gerente_no_carga_en_empresa_ajena(self):
        respuesta = self.cargar(self.carpeta_b)

        self.assertEqual(respuesta.status_code, 404)
        self.comprobar_sin_documentos()

    def test_04_rechaza_identificadores_mezclados(self):
        ruta = reverse(
            'documentos-carpeta',
            kwargs={
                'empresa_id': self.empresa_a.pk,
                'departamento_id': self.carpeta_a.departamento_id,
                'carpeta_id': self.carpeta_b.pk,
            },
        )

        respuesta = self.client.post(
            ruta,
            self.datos(),
            format='multipart',
        )

        self.assertEqual(respuesta.status_code, 404)
        self.comprobar_sin_documentos()

    def test_05_trabajador_no_puede_cargar(self):
        self.client.force_authenticate(self.trabajador)

        respuesta = self.cargar()

        self.assertEqual(respuesta.status_code, 403)
        self.comprobar_sin_documentos()

    def test_06_carga_requiere_autenticacion(self):
        self.client.force_authenticate(user=None)

        respuesta = self.cargar()

        self.assertEqual(respuesta.status_code, 401)
        self.comprobar_sin_documentos()

    def test_07_rechaza_extension_no_permitida(self):
        respuesta = self.cargar(
            datos=self.datos('programa.exe')
        )

        self.assertEqual(respuesta.status_code, 400)
        self.comprobar_sin_documentos()

    def test_08_rechaza_archivo_demasiado_grande(self):
        contenido = b'%PDF-' + b'X' * MAX_ARCHIVO_BYTES

        respuesta = self.cargar(
            datos=self.datos(
                'grande.pdf',
                contenido,
            )
        )

        self.assertEqual(respuesta.status_code, 400)
        self.comprobar_sin_documentos()

    def test_09_rechaza_solicitud_sin_archivo(self):
        datos = self.datos()
        datos.pop('archivo')

        respuesta = self.cargar(datos=datos)

        self.assertEqual(respuesta.status_code, 400)
        self.comprobar_sin_documentos()

    def test_10_rechaza_metadatos_incompletos(self):
        for campo in ('nombre', 'tipo', 'fecha_documento'):
            with self.subTest(campo=campo):
                datos = self.datos()
                datos.pop(campo)

                respuesta = self.cargar(datos=datos)

                self.assertEqual(respuesta.status_code, 400)
                self.comprobar_sin_documentos()

    def test_11_rechaza_contenido_incorrecto(self):
        respuesta = self.cargar(
            datos=self.datos(
                'falso.pdf',
                b'Esto no es un PDF',
            )
        )

        self.assertEqual(respuesta.status_code, 400)
        self.comprobar_sin_documentos()

    def test_12_metadatos_internos_no_manipulables(self):
        datos = self.datos()

        datos.update({
            'carpeta': self.carpeta_b.pk,
            'cargado_por': self.admin.pk,
            'hash_sha256': '0' * 64,
            'tamano_bytes': 1,
            'tipo_mime': 'text/plain',
            'nombre_original': 'manipulado.pdf',
            'fecha_carga': '2000-01-01T00:00:00Z',
        })

        respuesta = self.cargar(datos=datos)

        documento = self.comprobar_carga(
            respuesta,
            self.gerente,
            self.carpeta_a,
        )

        self.assertNotEqual(
            documento.fecha_carga.year,
            2000,
        )

    def test_13_limpia_archivo_si_falla_base_de_datos(self):
        with patch.object(
            Documento,
            'save',
            side_effect=IntegrityError('Fallo simulado RF06'),
        ):
            with self.assertRaises(IntegrityError):
                self.cargar()

        self.comprobar_sin_documentos()

    def test_14_nombres_iguales_generan_uuid_diferentes(self):
        primera = self.cargar()
        segunda = self.cargar()

        self.assertEqual(primera.status_code, 201)
        self.assertEqual(segunda.status_code, 201)

        documentos = list(Documento.objects.all())

        self.assertEqual(len(documentos), 2)

        self.assertNotEqual(
            documentos[0].archivo.name,
            documentos[1].archivo.name,
        )

        self.assertEqual(len(self.archivos_fisicos()), 2)

    def test_15_documento_cargado_aparece_en_consulta(self):
        carga = self.cargar()

        self.assertEqual(carga.status_code, 201)

        respuesta = self.client.get(
            self.ruta(self.carpeta_a)
        )

        self.assertEqual(respuesta.status_code, 200)

        self.assertIn(
            carga.data['id'],
            [documento['id'] for documento in respuesta.data],
        )

        self.assertNotIn('archivo', respuesta.data[0])
