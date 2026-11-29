"""RNF_02 - Aislamiento de datos entre empresas.

Criterio de medicion (EA1): 0 accesos exitosos en al menos 20 casos de acceso
cruzado entre empresas (lectura, busqueda, descarga y modificacion, incluyendo
manipulacion de URL y parametros).

Escenario: dos empresas ficticias (A y B), cada una con su Administrador del cliente,
trabajador, carpeta y documento. Cada caso intenta, desde una cuenta de A,
acceder o modificar un recurso de B (o al reves). El resultado esperado es el
rechazo (403 o 404), sin datos de la otra empresa en la respuesta y sin
cambios en la base de datos ni en el almacenamiento.
"""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Carpeta, Documento, Empresa, VinculoEmpresa

PDF = b'%PDF-1.4\nDocumento ficticio RNF_02\n%%EOF'
CLAVE = 'Clave-aislamiento-02!x'
RECHAZOS = (403, 404)


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class AislamientoEntreEmpresasRNF02Tests(APITestCase):

    def setUp(self):
        temporal = TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.media_root = Path(temporal.name)
        configuracion = override_settings(MEDIA_ROOT=temporal.name)
        configuracion.enable()
        self.addCleanup(configuracion.disable)

        self.a = Empresa.objects.create(razon_social='Ficticia Alfa SpA', rut='76111222-8', contacto='A')
        self.b = Empresa.objects.create(razon_social='Ficticia Beta Ltda', rut='77333444-7', contacto='B')

        self.dep_a = self.a.departamentos.get(codigo='RRHH')
        self.dep_b = self.b.departamentos.get(codigo='RRHH')
        self.carpeta_a = Carpeta.objects.create(departamento=self.dep_a, nombre='Contratos Alfa')
        self.carpeta_b = Carpeta.objects.create(departamento=self.dep_b, nombre='Contratos Beta')
        self.doc_a = self.documento(self.carpeta_a, 'Contrato secreto Alfa')
        self.doc_b = self.documento(self.carpeta_b, 'Contrato secreto Beta')

        self.gerente_a = self.cuenta('gerente_alfa', 'Administrador del cliente', self.a, '15111222-6')
        self.gerente_b = self.cuenta('gerente_beta', 'Administrador del cliente', self.b, '14666777-5')
        self.trabajador_b = self.cuenta('trabajador_beta', 'Trabajador', self.b, '19555666-0')

        self.client.force_authenticate(self.gerente_a)

    # ----- apoyo -----

    def cuenta(self, usuario, rol, empresa, rut):
        cuenta = get_user_model().objects.create_user(
            username=usuario, email=usuario + '@ficticio.test', first_name=usuario, password=CLAVE,
        )
        cuenta.groups.add(Group.objects.get_or_create(name=rol)[0])
        VinculoEmpresa.objects.create(usuario=cuenta, empresa=empresa, rut=rut, correo=cuenta.email)
        return cuenta

    def documento(self, carpeta, nombre):
        documento = Documento(
            carpeta=carpeta, nombre=nombre, tipo='Contrato', fecha_documento='2026-11-28',
            nombre_original=nombre + '.pdf', tipo_mime='application/pdf', tamano_bytes=len(PDF),
        )
        documento.archivo.save(nombre + '.pdf', ContentFile(PDF), save=False)
        documento.save()
        return documento

    @staticmethod
    def base(empresa, departamento, carpeta=None):
        ruta = f'/api/empresas/{empresa.pk}/departamentos/{departamento.pk}/carpetas/'
        return ruta if carpeta is None else f'{ruta}{carpeta.pk}/'

    def assertRechazado(self, respuesta, *textos_ajenos):
        """El acceso cruzado se rechaza y no expone datos de la otra empresa."""
        self.assertIn(respuesta.status_code, RECHAZOS, getattr(respuesta, 'data', None))
        contenido = json.dumps(getattr(respuesta, 'data', None), ensure_ascii=False, default=str)
        for texto in ('Ficticia Beta Ltda', 'Contratos Beta', 'Contrato secreto Beta', *textos_ajenos):
            self.assertNotIn(texto, contenido)

    # ----- lectura y busqueda -----

    def test_c01_listar_departamentos_de_otra_empresa(self):
        self.assertRechazado(self.client.get(f'/api/empresas/{self.b.pk}/departamentos/'))

    def test_c02_listar_carpetas_de_otra_empresa(self):
        self.assertRechazado(self.client.get(self.base(self.b, self.dep_b)))

    def test_c03_ver_detalle_de_carpeta_ajena(self):
        self.assertRechazado(self.client.get(self.base(self.b, self.dep_b, self.carpeta_b)))

    def test_c04_listar_documentos_de_carpeta_ajena(self):
        self.assertRechazado(self.client.get(self.base(self.b, self.dep_b, self.carpeta_b) + 'documentos/'))

    def test_c05_buscar_documentos_ajenos_con_filtros(self):
        ruta = self.base(self.b, self.dep_b, self.carpeta_b) + 'documentos/?nombre=secreto&tipo=Contrato'
        self.assertRechazado(self.client.get(ruta))

    def test_c06_ver_usuario_de_otra_empresa(self):
        self.assertRechazado(self.client.get(f'/api/usuarios/{self.trabajador_b.pk}/'), 'trabajador_beta')

    def test_c07_listado_de_usuarios_no_incluye_otra_empresa(self):
        respuesta = self.client.get(f'/api/usuarios/?empresa_id={self.b.pk}')
        self.assertEqual(respuesta.status_code, 200)
        filas = respuesta.data if isinstance(respuesta.data, list) else respuesta.data['results']
        ids = {fila['id'] for fila in filas}
        self.assertNotIn(self.gerente_b.pk, ids)
        self.assertNotIn(self.trabajador_b.pk, ids)

    def test_c08_contexto_solo_ofrece_la_empresa_propia(self):
        respuesta = self.client.get('/api/usuarios/contexto/')
        self.assertEqual(respuesta.status_code, 200)
        self.assertEqual([e['id'] for e in respuesta.data['empresas']], [self.a.pk])

    def test_c09_listar_empresas_cliente(self):
        self.assertRechazado(self.client.get('/api/empresas/'))

    def test_c10_ver_ficha_de_otra_empresa(self):
        self.assertRechazado(self.client.get(f'/api/empresas/{self.b.pk}/'))

    # ----- descarga -----

    def test_c11_descargar_documento_ajeno(self):
        ruta = self.base(self.b, self.dep_b, self.carpeta_b) + f'documentos/{self.doc_b.pk}/descargar/'
        respuesta = self.client.get(ruta)
        self.assertRechazado(respuesta)
        self.assertNotIn(PDF, b''.join(getattr(respuesta, 'streaming_content', [respuesta.content])))

    def test_c12_descargar_documento_ajeno_desde_ruta_propia(self):
        ruta = self.base(self.a, self.dep_a, self.carpeta_a) + f'documentos/{self.doc_b.pk}/descargar/'
        self.assertRechazado(self.client.get(ruta))

    def test_c13_gerente_b_no_descarga_documento_de_a(self):
        self.client.force_authenticate(self.gerente_b)
        ruta = self.base(self.a, self.dep_a, self.carpeta_a) + f'documentos/{self.doc_a.pk}/descargar/'
        self.assertRechazado(self.client.get(ruta), 'Contrato secreto Alfa')

    # ----- manipulacion de identificadores en la URL -----

    def test_c14_empresa_propia_con_departamento_ajeno(self):
        ruta = f'/api/empresas/{self.a.pk}/departamentos/{self.dep_b.pk}/carpetas/'
        self.assertRechazado(self.client.get(ruta))

    def test_c15_empresa_y_departamento_propios_con_carpeta_ajena(self):
        ruta = self.base(self.a, self.dep_a, self.carpeta_b) + 'documentos/'
        self.assertRechazado(self.client.get(ruta))

    def test_c16_empresa_ajena_con_departamento_propio(self):
        ruta = f'/api/empresas/{self.b.pk}/departamentos/{self.dep_a.pk}/carpetas/'
        self.assertRechazado(self.client.get(ruta))

    # ----- modificacion -----

    def test_c17_crear_carpeta_en_otra_empresa(self):
        self.assertRechazado(self.client.post(self.base(self.b, self.dep_b), {'nombre': 'Intrusa'}, format='json'))
        self.assertFalse(Carpeta.objects.filter(nombre='Intrusa').exists())

    def test_c18_renombrar_carpeta_ajena(self):
        ruta = self.base(self.b, self.dep_b, self.carpeta_b)
        self.assertRechazado(self.client.patch(ruta, {'nombre': 'Renombrada'}, format='json'))
        self.carpeta_b.refresh_from_db()
        self.assertEqual(self.carpeta_b.nombre, 'Contratos Beta')

    def test_c19_eliminar_carpeta_ajena(self):
        vacia = Carpeta.objects.create(departamento=self.dep_b, nombre='Vacia Beta')
        self.assertRechazado(self.client.delete(self.base(self.b, self.dep_b, vacia)))
        self.assertTrue(Carpeta.objects.filter(pk=vacia.pk).exists())

    def test_c20_cargar_documento_en_carpeta_ajena(self):
        ruta = self.base(self.b, self.dep_b, self.carpeta_b) + 'documentos/'
        respuesta = self.client.post(ruta, {
            'nombre': 'Intruso', 'tipo': 'Contrato', 'fecha_documento': '2026-11-28',
            'archivo': SimpleUploadedFile('intruso.pdf', PDF),
        }, format='multipart')
        self.assertRechazado(respuesta)
        self.assertFalse(Documento.objects.filter(nombre='Intruso').exists())

    def test_c21_carga_masiva_en_carpeta_ajena(self):
        ruta = self.base(self.b, self.dep_b, self.carpeta_b) + 'documentos/carga-masiva/'
        respuesta = self.client.post(ruta, {
            'tipo': 'Contrato', 'fecha_documento': '2026-11-28',
            'archivos': [SimpleUploadedFile('masivo.pdf', PDF)],
        }, format='multipart')
        self.assertRechazado(respuesta)
        self.assertEqual(Documento.objects.filter(carpeta=self.carpeta_b).count(), 1)

    def test_c22_desactivar_usuario_de_otra_empresa(self):
        respuesta = self.client.patch(f'/api/usuarios/{self.trabajador_b.pk}/', {'is_active': False}, format='json')
        self.assertRechazado(respuesta, 'trabajador_beta')
        self.trabajador_b.refresh_from_db()
        self.assertTrue(self.trabajador_b.is_active)

    def test_c23_crear_usuario_dentro_de_otra_empresa(self):
        respuesta = self.client.post('/api/usuarios/', {
            'username': 'infiltrado', 'email': 'infiltrado@ficticio.test', 'first_name': 'Infiltrado',
            'password': 'Clave-infiltrado-23!x', 'rol': 'Trabajador', 'rut': '17333444-3',
            'empresa_id': self.b.pk,
        }, format='json')
        self.assertEqual(respuesta.status_code, 400)
        self.assertFalse(VinculoEmpresa.objects.filter(empresa=self.b, rut='17333444-3').exists())
        self.assertFalse(get_user_model().objects.filter(username='infiltrado').exists())

    def test_c24_modificar_datos_de_otra_empresa(self):
        respuesta = self.client.patch(f'/api/empresas/{self.b.pk}/', {'activa': False}, format='json')
        self.assertRechazado(respuesta)
        self.b.refresh_from_db()
        self.assertTrue(self.b.activa)

    # ----- otros roles y autenticacion -----

    def test_c25_trabajador_no_accede_a_documentos_de_otra_empresa(self):
        self.client.force_authenticate(self.trabajador_b)
        self.assertRechazado(self.client.get(self.base(self.a, self.dep_a, self.carpeta_a) + 'documentos/'),
                             'Contrato secreto Alfa')

    def test_c26_credenciales_de_a_no_inician_sesion_con_rut_de_b(self):
        self.client.force_authenticate(None)
        respuesta = self.client.post('/api/auth/login/', {
            'email': self.gerente_a.email, 'rut_empresa': self.b.rut, 'password': CLAVE,
        }, format='json')
        self.assertEqual(respuesta.status_code, 401)
        self.assertNotIn('access', respuesta.data)

    def test_c27_token_real_de_a_no_accede_a_b(self):
        """Mismo ataque que c04, pero con un JWT real obtenido en el login."""
        self.client.force_authenticate(None)
        login = self.client.post('/api/auth/login/', {
            'email': self.gerente_a.email, 'rut_empresa': self.a.rut, 'password': CLAVE,
        }, format='json')
        self.assertEqual(login.status_code, 200, login.data)
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + login.data['access'])
        self.assertRechazado(self.client.get(self.base(self.b, self.dep_b, self.carpeta_b) + 'documentos/'))

    # ----- control positivo -----

    def test_c28_control_cada_gerente_si_accede_a_su_propia_empresa(self):
        """Confirma que los rechazos anteriores se deben al aislamiento y no a un fallo general."""
        propia = self.client.get(self.base(self.a, self.dep_a, self.carpeta_a) + 'documentos/')
        self.assertEqual(propia.status_code, 200)
        self.assertEqual([d['nombre'] for d in propia.data], ['Contrato secreto Alfa'])
        self.client.force_authenticate(self.gerente_b)
        propia_b = self.client.get(self.base(self.b, self.dep_b, self.carpeta_b) + 'documentos/')
        self.assertEqual([d['nombre'] for d in propia_b.data], ['Contrato secreto Beta'])
