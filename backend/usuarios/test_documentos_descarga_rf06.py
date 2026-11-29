import hashlib

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import reverse

from rest_framework.test import APITransactionTestCase

from .models import (
    Empresa,
    Carpeta,
    Documento,
    VinculoEmpresa,
)


class DocumentosDescargaRF06Tests(APITransactionTestCase):

    CONTENIDO = (
        b'%PDF-1.4\n'
        b'Prueba descarga segura SantiApp RF06\n'
        b'%%EOF'
    )

    def setUp(self):
        temporal = TemporaryDirectory()
        self.addCleanup(temporal.cleanup)

        self.media_root = Path(temporal.name)

        configuracion = override_settings(
            MEDIA_ROOT=temporal.name,
            FILE_UPLOAD_PERMISSIONS=0o600,
            FILE_UPLOAD_DIRECTORY_PERMISSIONS=0o700,
        )

        configuracion.enable()
        self.addCleanup(configuracion.disable)

        self.empresa_a = Empresa.objects.create(
            razon_social='Empresa descarga A',
            rut='12345678-5',
            contacto='Contacto A',
        )

        self.empresa_b = Empresa.objects.create(
            razon_social='Empresa descarga B',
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
            username='admin_descarga',
            is_staff=True,
            is_superuser=True,
        )

        self.gerente = User.objects.create_user(
            username='gerente_descarga',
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
            username='trabajador_descarga',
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

        self.client.force_authenticate(self.admin)

        self.documento_a = self.cargar_documento(
            self.carpeta_a,
            'contrato.pdf',
        )

        self.documento_b = self.cargar_documento(
            self.carpeta_b,
            'certificado.pdf',
        )

        self.client.force_authenticate(self.gerente)

    def parametros(self, carpeta):
        return {
            'empresa_id': carpeta.departamento.empresa_id,
            'departamento_id': carpeta.departamento_id,
            'carpeta_id': carpeta.pk,
        }

    def archivo(self, nombre, contenido=None):
        if contenido is None:
            contenido = self.CONTENIDO

        return SimpleUploadedFile(
            nombre,
            contenido,
            content_type='application/pdf',
        )

    def cargar_documento(
        self,
        carpeta,
        nombre,
        contenido=None,
    ):
        ruta = reverse(
            'documentos-carpeta',
            kwargs=self.parametros(carpeta),
        )

        respuesta = self.client.post(
            ruta,
            {
                'nombre': 'Documento de prueba',
                'tipo': 'Contrato laboral',
                'fecha_documento': '2026-11-28',
                'archivo': self.archivo(
                    nombre,
                    contenido,
                ),
            },
            format='multipart',
        )

        self.assertEqual(
            respuesta.status_code,
            201,
            respuesta.data,
        )

        return Documento.objects.get(
            pk=respuesta.data['id']
        )

    def ruta_descarga(self, documento, carpeta=None):
        if carpeta is None:
            carpeta = documento.carpeta

        return reverse(
            'documento-descarga',
            kwargs={
                **self.parametros(carpeta),
                'documento_id': documento.pk,
            },
        )

    def descargar(self, documento=None, carpeta=None):
        if documento is None:
            documento = self.documento_a

        return self.client.get(
            self.ruta_descarga(
                documento,
                carpeta,
            )
        )

    def leer_contenido(self, respuesta):
        self.assertEqual(respuesta.status_code, 200)
        self.assertTrue(respuesta.streaming)

        try:
            return b''.join(
                respuesta.streaming_content
            )
        finally:
            respuesta.close()

    def test_01_administrador_descarga(self):
        self.client.force_authenticate(self.admin)

        respuesta = self.descargar(self.documento_b)

        self.assertEqual(
            self.leer_contenido(respuesta),
            self.CONTENIDO,
        )

    def test_02_gerente_descarga_empresa_propia(self):
        respuesta = self.descargar()

        self.assertEqual(
            self.leer_contenido(respuesta),
            self.CONTENIDO,
        )

    def test_03_rechaza_empresa_ajena(self):
        respuesta = self.descargar(self.documento_b)

        self.assertEqual(respuesta.status_code, 404)

    def test_04_rechaza_identificadores_mezclados(self):
        parametros = self.parametros(self.carpeta_a)

        variantes = [
            {
                **parametros,
                'documento_id': self.documento_b.pk,
            },
            {
                **parametros,
                'carpeta_id': self.carpeta_b.pk,
                'documento_id': self.documento_b.pk,
            },
            {
                **parametros,
                'departamento_id': (
                    self.carpeta_b.departamento_id
                ),
                'carpeta_id': self.carpeta_b.pk,
                'documento_id': self.documento_b.pk,
            },
        ]

        for argumentos in variantes:
            with self.subTest(argumentos=argumentos):
                ruta = reverse(
                    'documento-descarga',
                    kwargs=argumentos,
                )

                respuesta = self.client.get(ruta)

                self.assertEqual(
                    respuesta.status_code,
                    404,
                )

    def test_05_trabajador_no_autorizado(self):
        self.client.force_authenticate(self.trabajador)

        respuesta = self.descargar()

        self.assertEqual(respuesta.status_code, 403)

    def test_06_requiere_autenticacion(self):
        self.client.force_authenticate(user=None)

        respuesta = self.descargar()

        self.assertEqual(respuesta.status_code, 401)

    def test_07_documento_inexistente(self):
        identificador = max(
            self.documento_a.pk,
            self.documento_b.pk,
        ) + 1000

        ruta = reverse(
            'documento-descarga',
            kwargs={
                **self.parametros(self.carpeta_a),
                'documento_id': identificador,
            },
        )

        respuesta = self.client.get(ruta)

        self.assertEqual(respuesta.status_code, 404)

    def test_08_documento_sin_archivo(self):
        documento = Documento.objects.create(
            carpeta=self.carpeta_a,
            nombre='Documento antiguo',
            tipo='Contrato laboral',
            fecha_documento='2026-11-28',
        )

        respuesta = self.descargar(documento)

        self.assertEqual(respuesta.status_code, 404)

        self.assertEqual(
            str(respuesta.data['detail']),
            'Documento no disponible.',
        )

    def test_09_archivo_fisico_inexistente(self):
        self.documento_a.archivo.storage.delete(
            self.documento_a.archivo.name
        )

        respuesta = self.descargar()

        self.assertEqual(respuesta.status_code, 404)

        self.assertEqual(
            str(respuesta.data['detail']),
            'Documento no disponible.',
        )

        self.assertTrue(
            Documento.objects.filter(
                pk=self.documento_a.pk
            ).exists()
        )

    def test_10_nombre_original_descarga(self):
        respuesta = self.descargar()

        try:
            self.assertEqual(
                respuesta.status_code,
                200,
            )

            self.assertEqual(
                respuesta['Content-Disposition'],
                'attachment; filename="contrato.pdf"',
            )

            self.assertNotIn(
                self.documento_a.archivo.name,
                respuesta['Content-Disposition'],
            )

        finally:
            respuesta.close()

    def test_11_integridad_sha256(self):
        respuesta = self.descargar()

        contenido = self.leer_contenido(respuesta)

        self.assertEqual(
            contenido,
            self.CONTENIDO,
        )

        self.assertEqual(
            hashlib.sha256(contenido).hexdigest(),
            self.documento_a.hash_sha256,
        )

        self.assertEqual(
            len(contenido),
            self.documento_a.tamano_bytes,
        )

    def test_12_tipo_mime_correcto(self):
        respuesta = self.descargar()

        try:
            self.assertEqual(
                respuesta.status_code,
                200,
            )

            self.assertEqual(
                respuesta['Content-Type'],
                'application/pdf',
            )

            self.assertEqual(
                int(respuesta['Content-Length']),
                len(self.CONTENIDO),
            )

        finally:
            respuesta.close()

    def test_13_cabeceras_seguridad(self):
        respuesta = self.descargar()

        try:
            self.assertEqual(
                respuesta.status_code,
                200,
            )

            cache = {
                valor.strip()
                for valor in respuesta[
                    'Cache-Control'
                ].split(',')
            }

            self.assertTrue(
                {
                    'private',
                    'no-store',
                    'max-age=0',
                }.issubset(cache)
            )

            self.assertEqual(
                respuesta['Pragma'],
                'no-cache',
            )

            self.assertEqual(
                respuesta['X-Content-Type-Options'],
                'nosniff',
            )

        finally:
            respuesta.close()

    def test_14_descarga_documentos_carga_masiva(self):
        ruta = reverse(
            'documentos-carga-masiva',
            kwargs=self.parametros(self.carpeta_a),
        )

        contenido_a = b'%PDF-1.4\nMasivo A\n%%EOF'
        contenido_b = b'%PDF-1.4\nMasivo B\n%%EOF'

        respuesta = self.client.post(
            ruta,
            {
                'archivos': [
                    self.archivo(
                        'masivo_a.pdf',
                        contenido_a,
                    ),
                    self.archivo(
                        'masivo_b.pdf',
                        contenido_b,
                    ),
                ],
                'tipo': 'Contrato laboral',
                'fecha_documento': '2026-11-28',
            },
            format='multipart',
        )

        self.assertEqual(
            respuesta.status_code,
            201,
            respuesta.data,
        )

        self.assertEqual(
            respuesta.data['total_guardados'],
            2,
        )

        esperados = {
            'masivo_a.pdf': contenido_a,
            'masivo_b.pdf': contenido_b,
        }

        for resultado in respuesta.data['resultados']:
            documento = Documento.objects.get(
                pk=resultado['documento_id']
            )

            descarga = self.descargar(documento)

            self.assertEqual(
                self.leer_contenido(descarga),
                esperados[documento.nombre_original],
            )

    def test_15_error_almacenamiento(self):
        almacenamiento = (
            self.documento_a.archivo.storage
        )

        with patch.object(
            almacenamiento,
            'open',
            side_effect=OSError(
                'Fallo simulado de almacenamiento'
            ),
        ):
            respuesta = self.descargar()

        self.assertEqual(respuesta.status_code, 500)

        self.assertEqual(
            str(respuesta.data['detail']),
            'No fue posible recuperar el documento.',
        )

        self.assertNotIn(
            'Fallo simulado',
            str(respuesta.data),
        )

        self.assertNotIn(
            self.documento_a.archivo.name,
            str(respuesta.data),
        )

        self.assertEqual(
            Documento.objects.count(),
            2,
        )
