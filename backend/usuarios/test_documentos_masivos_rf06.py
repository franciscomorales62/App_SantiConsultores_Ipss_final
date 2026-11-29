import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError
from django.test import override_settings
from django.urls import reverse

from rest_framework.test import APITestCase

from .models import (
    Empresa,
    Carpeta,
    Documento,
    VinculoEmpresa,
)


class DocumentosMasivosRF06Tests(APITestCase):

    CONTENIDO = b'%PDF-1.4\nPrueba masiva RF06\n%%EOF'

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
            razon_social='Empresa masiva A',
            rut='12345678-5',
            contacto='Contacto A',
        )

        self.empresa_b = Empresa.objects.create(
            razon_social='Empresa masiva B',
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
            username='admin_masiva',
            is_staff=True,
            is_superuser=True,
        )

        self.gerente = User.objects.create_user(
            username='gerente_masiva',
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
            username='trabajador_masiva',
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

    def ruta(self, carpeta, nombre='documentos-carga-masiva'):
        return reverse(
            nombre,
            kwargs={
                'empresa_id': carpeta.departamento.empresa_id,
                'departamento_id': carpeta.departamento_id,
                'carpeta_id': carpeta.pk,
            },
        )

    def archivo(self, nombre='contrato.pdf', contenido=None):
        if contenido is None:
            contenido = self.CONTENIDO

        return SimpleUploadedFile(
            nombre,
            contenido,
            content_type='application/octet-stream',
        )

    def datos(self, archivos=None):
        if archivos is None:
            archivos = [
                self.archivo('contrato.pdf'),
                self.archivo('certificado.pdf'),
            ]

        return {
            'archivos': archivos,
            'tipo': 'Contrato laboral',
            'fecha_documento': '2026-11-28',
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

    def comprobar_vacio(self):
        self.assertEqual(Documento.objects.count(), 0)
        self.assertEqual(self.archivos_fisicos(), [])

    def comprobar_totales(
        self, respuesta, codigo, recibidos, guardados, rechazados
    ):
        self.assertEqual(
            respuesta.status_code,
            codigo,
            respuesta.data,
        )

        self.assertEqual(
            respuesta.data['total_recibidos'], recibidos
        )

        self.assertEqual(
            respuesta.data['total_guardados'], guardados
        )

        self.assertEqual(
            respuesta.data['total_rechazados'], rechazados
        )

        self.assertEqual(
            len(respuesta.data['resultados']), recibidos
        )

        self.assertEqual(
            Documento.objects.count(), guardados
        )

        self.assertEqual(
            len(self.archivos_fisicos()), guardados
        )

    def test_01_administrador_carga_multiple(self):
        self.client.force_authenticate(self.admin)

        respuesta = self.cargar(self.carpeta_b)

        self.comprobar_totales(respuesta, 201, 2, 2, 0)

        self.assertEqual(
            Documento.objects.filter(
                carpeta=self.carpeta_b,
                cargado_por=self.admin,
            ).count(),
            2,
        )

    def test_02_gerente_carga_multiple(self):
        respuesta = self.cargar()

        self.comprobar_totales(respuesta, 201, 2, 2, 0)

        self.assertEqual(
            Documento.objects.filter(
                carpeta=self.carpeta_a,
                cargado_por=self.gerente,
            ).count(),
            2,
        )

    def test_03_rechaza_empresa_ajena(self):
        respuesta = self.cargar(self.carpeta_b)

        self.assertEqual(respuesta.status_code, 404)
        self.comprobar_vacio()

    def test_04_rechaza_identificadores_mezclados(self):
        ruta = reverse(
            'documentos-carga-masiva',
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
        self.comprobar_vacio()

    def test_05_trabajador_no_autorizado(self):
        self.client.force_authenticate(self.trabajador)

        respuesta = self.cargar()

        self.assertEqual(respuesta.status_code, 403)
        self.comprobar_vacio()

    def test_06_requiere_autenticacion(self):
        self.client.force_authenticate(user=None)

        respuesta = self.cargar()

        self.assertEqual(respuesta.status_code, 401)
        self.comprobar_vacio()

    def test_07_carga_parcial(self):
        archivos = [
            self.archivo('valido.pdf'),
            self.archivo('programa.exe'),
            self.archivo('falso.pdf', b'Contenido incorrecto'),
            self.archivo('otro.pdf'),
        ]

        respuesta = self.cargar(
            datos=self.datos(archivos)
        )

        self.comprobar_totales(respuesta, 200, 4, 2, 2)

        resultados = respuesta.data['resultados']

        self.assertEqual(
            [r['indice'] for r in resultados],
            [1, 2, 3, 4],
        )

        self.assertEqual(
            [r['estado'] for r in resultados],
            ['guardado', 'rechazado', 'rechazado', 'guardado'],
        )

        self.assertIn('errores', resultados[1])
        self.assertIn('errores', resultados[2])

    def test_08_todos_los_archivos_invalidos(self):
        archivos = [
            self.archivo('programa.exe'),
            self.archivo('falso.pdf', b'No es PDF'),
        ]

        respuesta = self.cargar(
            datos=self.datos(archivos)
        )

        self.comprobar_totales(respuesta, 400, 2, 0, 2)

    def test_09_rechaza_lote_vacio(self):
        respuesta = self.cargar(
            datos=self.datos([])
        )

        self.assertEqual(respuesta.status_code, 400)
        self.comprobar_vacio()

    def test_10_rechaza_mas_de_cincuenta_archivos(self):
        archivos = [
            self.archivo(f'documento_{i}.pdf')
            for i in range(51)
        ]

        respuesta = self.cargar(
            datos=self.datos(archivos)
        )

        self.assertEqual(respuesta.status_code, 400)
        self.comprobar_vacio()

    def test_11_rechaza_limite_acumulado(self):
        with patch(
            'usuarios.estructura_documental.MAX_BYTES_LOTE',
            len(self.CONTENIDO),
        ):
            respuesta = self.cargar()

        self.assertEqual(respuesta.status_code, 400)
        self.assertIn('archivos', respuesta.data)
        self.comprobar_vacio()

    def test_12_rechaza_metadatos_incompletos(self):
        for campo in ('tipo', 'fecha_documento'):
            with self.subTest(campo=campo):
                datos = self.datos()
                datos.pop(campo)

                respuesta = self.cargar(datos=datos)

                self.assertEqual(respuesta.status_code, 400)
                self.comprobar_vacio()

    def test_13_nombres_duplicados(self):
        archivos = [
            self.archivo('contrato.pdf'),
            self.archivo('contrato.pdf'),
        ]

        respuesta = self.cargar(
            datos=self.datos(archivos)
        )

        self.comprobar_totales(respuesta, 201, 2, 2, 0)

        documentos = list(Documento.objects.all())

        self.assertEqual(
            documentos[0].nombre_original,
            documentos[1].nombre_original,
        )

        self.assertNotEqual(
            documentos[0].archivo.name,
            documentos[1].archivo.name,
        )

    def test_14_integridad_sha256(self):
        contenido_a = b'%PDF-1.4\nDocumento A\n%%EOF'
        contenido_b = b'%PDF-1.4\nDocumento B\n%%EOF'

        archivos = [
            self.archivo('a.pdf', contenido_a),
            self.archivo('b.pdf', contenido_b),
        ]

        respuesta = self.cargar(
            datos=self.datos(archivos)
        )

        self.comprobar_totales(respuesta, 201, 2, 2, 0)

        for nombre, contenido in (
            ('a.pdf', contenido_a),
            ('b.pdf', contenido_b),
        ):
            documento = Documento.objects.get(
                nombre_original=nombre
            )

            self.assertEqual(
                documento.hash_sha256,
                hashlib.sha256(contenido).hexdigest(),
            )

            self.assertEqual(
                documento.tamano_bytes,
                len(contenido),
            )

            self.assertEqual(
                Path(documento.archivo.path).read_bytes(),
                contenido,
            )

    def test_15_consulta_documentos_cargados(self):
        carga = self.cargar()

        self.assertEqual(carga.status_code, 201)

        respuesta = self.client.get(
            self.ruta(
                self.carpeta_a,
                nombre='documentos-carpeta',
            )
        )

        self.assertEqual(respuesta.status_code, 200)

        esperados = {
            resultado['documento_id']
            for resultado in carga.data['resultados']
        }

        obtenidos = {
            documento['id']
            for documento in respuesta.data
        }

        self.assertEqual(esperados, obtenidos)

        for documento in respuesta.data:
            self.assertNotIn('archivo', documento)

    def test_16_protege_metadatos_internos(self):
        datos = self.datos()

        datos.update({
            'carpeta': self.carpeta_b.pk,
            'cargado_por': self.admin.pk,
            'hash_sha256': '0' * 64,
            'tamano_bytes': 1,
            'tipo_mime': 'text/plain',
        })

        respuesta = self.cargar(datos=datos)

        self.comprobar_totales(respuesta, 201, 2, 2, 0)

        for documento in Documento.objects.all():
            self.assertEqual(
                documento.carpeta_id,
                self.carpeta_a.pk,
            )

            self.assertEqual(
                documento.cargado_por_id,
                self.gerente.pk,
            )

            self.assertEqual(
                documento.hash_sha256,
                hashlib.sha256(self.CONTENIDO).hexdigest(),
            )

            self.assertEqual(
                documento.tamano_bytes,
                len(self.CONTENIDO),
            )

            self.assertEqual(
                documento.tipo_mime,
                'application/pdf',
            )

        for resultado in respuesta.data['resultados']:
            self.assertNotIn('archivo', resultado['documento'])
            self.assertNotIn('ruta', resultado['documento'])

    def test_17_no_elimina_carpeta_con_documentos(self):
        carga = self.cargar()

        self.assertEqual(carga.status_code, 201)

        ruta_carpeta = self.ruta(
            self.carpeta_a,
            nombre='documentos-carpeta',
        ).removesuffix('documentos/')

        respuesta = self.client.delete(ruta_carpeta)

        self.assertEqual(respuesta.status_code, 409)

        self.assertTrue(
            Carpeta.objects.filter(
                pk=self.carpeta_a.pk
            ).exists()
        )

        self.assertEqual(Documento.objects.count(), 2)
        self.assertEqual(len(self.archivos_fisicos()), 2)

    def test_18_fallo_persistencia_segundo_documento(self):
        guardar_original = Documento.save
        intentos = 0

        def guardar_simulado(instancia, *args, **kwargs):
            nonlocal intentos

            intentos += 1

            if intentos == 2:
                raise IntegrityError(
                    'Fallo simulado de persistencia masiva'
                )

            return guardar_original(
                instancia, *args, **kwargs
            )

        self.client.raise_request_exception = False

        with patch.object(
            Documento,
            'save',
            new=guardar_simulado,
        ):
            respuesta = self.cargar()

        self.assertEqual(respuesta.status_code, 500)

        self.assertEqual(Documento.objects.count(), 1)
        self.assertEqual(len(self.archivos_fisicos()), 1)

        documento = Documento.objects.get()

        self.assertEqual(
            documento.nombre_original,
            'contrato.pdf',
        )

        self.assertTrue(
            Path(documento.archivo.path).is_file()
        )
