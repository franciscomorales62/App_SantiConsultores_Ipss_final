"""Pruebas de la app operacion: contrato frontend–backend v2.0 (RF_05 a RF_12)."""
import base64
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

from usuarios.models import Documento, Empresa, VinculoEmpresa

from .models import Formato, Registro
from .reglas import errores_configuracion, validar_registro

PNG = 'data:image/png;base64,' + base64.b64encode(b'\x89PNG\r\n\x1a\n' + b'\x00' * 40).decode()
PDF = 'data:application/pdf;base64,' + base64.b64encode(b'%PDF-1.4\nficticio\n%%EOF').decode()


class Base(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.empresa = Empresa.objects.create(razon_social='Montajes Ficticios', rut='76111222-8', contacto='c')
        cls.otra = Empresa.objects.create(razon_social='Otra Ficticia', rut='77333444-7', contacto='c')
        call_command('cargar_operacion_demo', stdout=open('/dev/null', 'w'))
        User = get_user_model()
        cls.admin = User.objects.create_superuser('raiz_op', 'raiz@op.test', 'x')
        cls.cuentas = {}
        for i, rol in enumerate(('Administrador del cliente', 'Supervisor', 'Prevencionista', 'Trabajador', 'Revisor')):
            u = User.objects.create_user(f'u{i}', email=f'u{i}@op.test', first_name=rol.split()[0], last_name='Prueba')
            u.groups.add(Group.objects.get(name=rol))
            VinculoEmpresa.objects.create(usuario=u, empresa=cls.empresa, rut=f'1{i}111111-{"1"}', correo=u.email)
            cls.cuentas[rol] = u

    def setUp(self):
        temporal = TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        ajuste = override_settings(MEDIA_ROOT=temporal.name)
        ajuste.enable()
        self.addCleanup(ajuste.disable)

    def como(self, rol):
        self.client.force_authenticate(self.admin if rol == 'admin' else self.cuentas[rol])

    def carpeta(self, nombre='Reportes diarios'):
        self.como('admin')
        carpetas = self.client.get(f'/api/carpetas/?empresa={self.empresa.pk}').data
        return next(c for c in carpetas if c['nombre'] == nombre)


class ReglasTests(APITestCase):
    def test_configuracion_valida_y_errores(self):
        self.assertEqual(errores_configuracion([]), ['Agrega al menos un campo'])
        campos = [{'id': 'a', 'etiqueta': '', 'tipo': 'lista'}, {'id': 'a', 'etiqueta': 'N', 'tipo': 'numero', 'min': 5, 'max': 1},
                  {'id': 'b', 'etiqueta': 'S', 'tipo': 'sna'}, {'id': 'c', 'etiqueta': 'T', 'tipo': 'tabla'}]
        e = ' | '.join(errores_configuracion(campos))
        for texto in ('sin etiqueta', 'repetido', 'necesita opciones', 'mínimo es mayor', 'al menos un ítem', 'necesita columnas'):
            self.assertIn(texto, e)

    def test_regla_si_es_no_exige_foto_y_observacion(self):
        campos = [{'id': 'v', 'etiqueta': 'V', 'tipo': 'sna', 'obligatorio': True, 'items': ['Guarda'],
                   'no_exige_evidencia': True}]
        self.assertEqual(set(validar_registro(campos, {'v': {'Guarda': 'NO'}})), {'v__obs', 'v__fotos'})
        self.assertEqual(validar_registro(campos, {'v': {'Guarda': 'NO'}, 'v__obs': 'suelta', 'v__fotos': [PNG]}), {})
        self.assertIn('v', validar_registro(campos, {'v': {}}))

    def test_numeros_tablas_y_fotos(self):
        campos = [{'id': 'n', 'etiqueta': 'N', 'tipo': 'numero', 'obligatorio': True, 'min': 0, 'max': 100},
                  {'id': 'f', 'etiqueta': 'F', 'tipo': 'foto', 'obligatorio': True, 'min_fotos': 2},
                  {'id': 't', 'etiqueta': 'T', 'tipo': 'tabla', 'obligatorio': True,
                   'columnas': [{'id': 'x', 'etiqueta': 'X', 'tipo': 'texto', 'obligatorio': True}]}]
        e = validar_registro(campos, {'n': 150, 'f': [PNG], 't': [{'x': ''}]})
        self.assertEqual(e, {'n': 'Máximo 100', 'f': 'Se requieren al menos 2 fotos', 't.0.x': 'Campo obligatorio'})
        self.assertEqual(validar_registro(campos, {'n': 'abc', 'f': [PNG, PNG], 't': []})['n'], 'Debe ser un número')


class ServiciosYNominaTests(Base):
    def test_cada_empresa_ve_solo_su_nomina(self):
        self.como('Supervisor')
        servicios = self.client.get('/api/servicios/').data
        self.assertTrue(servicios and all(s['empresa_id'] == self.empresa.pk for s in servicios))
        nomina = self.client.get(f'/api/trabajadores/?servicio={servicios[0]["id"]}').data
        self.assertTrue(nomina and all(t['servicio_id'] == servicios[0]['id'] for t in nomina))
        self.como('admin')
        self.assertGreater(len(self.client.get('/api/trabajadores/').data), len(nomina))


class CarpetasTests(Base):
    def test_base_sin_empresa_y_materializada_por_empresa(self):
        self.como('Supervisor')
        base = self.client.get('/api/carpetas/').data
        self.assertEqual(len(base), 17)
        self.assertTrue(all(c['empresa_id'] is None for c in base))
        propias = self.client.get(f'/api/carpetas/?empresa={self.empresa.pk}').data
        self.assertEqual({c['nombre'] for c in propias}, {c['nombre'] for c in base})
        self.assertEqual(self.client.get(f'/api/carpetas/?empresa={self.otra.pk}').status_code, 403)

    def test_crear_renombrar_eliminar_y_reglas(self):
        self.carpeta()
        self.como('Administrador del cliente')
        r = self.client.post('/api/carpetas/', {'empresa_id': self.empresa.pk, 'departamento': 'OPE', 'nombre': 'Planos'})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['empresa_id'], self.empresa.pk)
        self.assertEqual(self.client.post('/api/carpetas/', {'empresa_id': self.empresa.pk, 'departamento': 'OPE',
                                                            'nombre': 'planos'}).status_code, 400)
        cid = r.data['id']
        r = self.client.patch(f'/api/carpetas/{cid}/', {'nombre': 'Planos aprobados', 'empresa_id': self.empresa.pk})
        self.assertEqual(r.data['nombre'], 'Planos aprobados')
        base = self.carpeta('Charlas y difusión')
        self.como('Administrador del cliente')
        r = self.client.patch(f'/api/carpetas/{base["id"]}/', {'nombre': 'X', 'empresa_id': self.empresa.pk})
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.client.delete(f'/api/carpetas/{cid}/?empresa={self.empresa.pk}').status_code, 204)
        self.como('Supervisor')
        self.assertEqual(self.client.post('/api/carpetas/', {'empresa_id': self.empresa.pk, 'departamento': 'OPE',
                                                            'nombre': 'Z'}).status_code, 403)


class DocumentosTests(Base):
    def test_carga_masiva_guarda_validos_y_rechaza_con_motivo(self):
        carpeta = self.carpeta()
        self.como('Prevencionista')
        r = self.client.post('/api/documentos/carga-masiva/', {
            'empresa_id': self.empresa.pk, 'carpeta_id': carpeta['id'], 'tipo': 'Certificado', 'fecha_vencimiento': '2027-01-31',
            'archivos': [{'nombre': 'a.pdf', 'contenido': PDF}, {'nombre': 'b.png', 'contenido': PNG},
                         {'nombre': 'falso.pdf', 'contenido': PNG}, {'nombre': 'x.exe', 'contenido': PDF}],
        }, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual([g['nombre_original'] for g in r.data['guardados']], ['a.pdf', 'b.png'])
        self.assertEqual([x['archivo'] for x in r.data['rechazados']], ['falso.pdf', 'x.exe'])
        self.assertEqual(r.data['guardados'][0]['fecha_vencimiento'], '2027-01-31')
        descarga = self.client.get(r.data['guardados'][0]['archivos'][0])
        self.assertEqual(descarga.status_code, 200)

    def test_carga_masiva_multipart_con_archivos_reales(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        carpeta = self.carpeta()
        self.como('Administrador del cliente')
        r = self.client.post('/api/documentos/carga-masiva/', {
            'empresa_id': self.empresa.pk, 'carpeta_id': carpeta['id'], 'tipo': 'Contrato',
            'archivos': [SimpleUploadedFile('c.pdf', base64.b64decode(PDF.split(',')[1])),
                         SimpleUploadedFile('vacio.pdf', b'')],
        }, format='multipart')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(([g['nombre_original'] for g in r.data['guardados']], r.data['rechazados'][0]['archivo']),
                         (['c.pdf'], 'vacio.pdf'))

    def test_limites_y_permisos_de_carga(self):
        carpeta = self.carpeta()
        datos = {'empresa_id': self.empresa.pk, 'carpeta_id': carpeta['id'], 'tipo': 'R', 'archivos': []}
        self.como('Administrador del cliente')
        self.assertEqual(self.client.post('/api/documentos/carga-masiva/', datos, format='json').status_code, 400)
        datos['archivos'] = [{'nombre': f'{i}.pdf', 'contenido': PDF} for i in range(51)]
        self.assertIn('50', str(self.client.post('/api/documentos/carga-masiva/', datos, format='json').data))
        datos['archivos'] = datos['archivos'][:1]
        for rol in ('Trabajador', 'Revisor'):
            self.como(rol)
            self.assertEqual(self.client.post('/api/documentos/carga-masiva/', datos, format='json').status_code, 403)
        datos['empresa_id'] = self.otra.pk
        self.como('Administrador del cliente')
        self.assertEqual(self.client.post('/api/documentos/carga-masiva/', datos, format='json').status_code, 403)

    def test_escaneo_observacion_del_revisor_y_trabajador_ve_solo_lo_suyo(self):
        self.como('Prevencionista')
        r = self.client.post('/api/documentos/', {
            'empresa_id': self.empresa.pk, 'nombre': 'Anexo', 'departamento': 'RRHH', 'carpeta': 'Carpeta de ingreso',
            'trabajador': 'Trabajador Prueba', 'fecha_vencimiento': '2027-06-30', 'obligatorio': True, 'archivos': [PDF],
        }, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['origen'], r.data['trabajador']), ('ESCANEO', 'Trabajador Prueba'))
        self.assertEqual(self.client.post('/api/documentos/', {'empresa_id': self.empresa.pk, 'nombre': 'x',
                                                              'carpeta': 'Carpeta de ingreso', 'departamento': 'RRHH',
                                                              'archivos': []}, format='json').status_code, 400)
        doc = r.data['id']
        self.como('Supervisor')
        self.assertEqual(self.client.post(f'/api/documentos/{doc}/observaciones/', {'texto': 'x'}).status_code, 403)
        self.como('Revisor')
        self.assertEqual(self.client.post(f'/api/documentos/{doc}/observaciones/', {'texto': ' '}).status_code, 400)
        r = self.client.post(f'/api/documentos/{doc}/observaciones/', {'texto': 'Falta firma', 'actualizar_hasta': '2026-12-15'})
        self.assertEqual(r.data['observaciones'][0]['rol'], 'REVISOR')
        self.assertEqual(r.data['observaciones'][0]['actualizar_hasta'], '2026-12-15')
        Documento.objects.create(carpeta_id=Documento.objects.get(pk=doc).carpeta_id, nombre='Ajeno', tipo='C',
                                 fecha_documento='2026-11-01', trabajador='Otra Persona')
        self.como('Trabajador')
        self.assertEqual([d['nombre'] for d in self.client.get('/api/documentos/').data], ['Anexo'])


class FormatosTests(Base):
    ficha = {'codigo': 'SC-OPE-PLA-01', 'nombre': 'Planilla nueva', 'departamento': 'OPE', 'carpeta_id': 15, 'ola': 2,
             'captura': ['F'], 'frecuencia': 'DIARIA', 'hora_limite': None, 'llena': 'Supervisor', 'firma': 'Supervisor',
             'valida': 'Prevencionista', 'evidencia': '', 'estado': 'PUBLICADO'}

    def test_crear_versionar_publicar_sin_programar(self):
        self.como('Administrador del cliente')
        r = self.client.post('/api/formatos/', self.ficha, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['estado'], 'SIN_CONFIGURAR')  # el estado que llega se ignora
        fid = r.data['id']
        self.assertEqual(self.client.post(f'/api/formatos/{fid}/estado/', {'estado': 'PUBLICADO'}).status_code, 400)
        campos = [{'id': 'obs', 'etiqueta': 'Observación', 'tipo': 'texto', 'obligatorio': True}]
        r = self.client.post(f'/api/formatos/{fid}/versiones/', {'campos': campos, 'autor': 'Admin'}, format='json')
        self.assertEqual((r.data['estado'], len(r.data['versiones'])), ('BORRADOR', 1))
        self.client.post(f'/api/formatos/{fid}/estado/', {'estado': 'PUBLICADO'})
        r = self.client.post(f'/api/formatos/{fid}/versiones/', {'campos': campos + [
            {'id': 'n', 'etiqueta': 'N', 'tipo': 'numero', 'obligatorio': False}]}, format='json')
        self.assertEqual((r.data['estado'], [v['version'] for v in r.data['versiones']]), ('PUBLICADO', [1, 2]))
        self.assertEqual(r.data['versiones'][0]['campos'], campos)  # la versión 1 no cambia

    def test_validaciones_y_permisos(self):
        self.como('Administrador del cliente')
        self.assertEqual(self.client.post('/api/formatos/', {**self.ficha, 'codigo': 'MAL'}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/api/formatos/', {**self.ficha, 'codigo': 'SC-PRP-CHA-01'}, format='json').status_code, 400)
        fid = Formato.objects.get(codigo='SC-PRP-INS-01').pk
        r = self.client.post(f'/api/formatos/{fid}/versiones/', {'campos': [{'id': 'a', 'etiqueta': '', 'tipo': 'texto'}]}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(f'/api/formatos/{fid}/', {**self.ficha, 'codigo': 'SC-PRP-INS-01', 'nombre': 'Inspección'}, format='json')
        self.assertEqual((r.data['nombre'], r.data['estado']), ('Inspección', 'SIN_CONFIGURAR'))
        self.como('Supervisor')
        self.assertEqual(self.client.post('/api/formatos/', self.ficha, format='json').status_code, 403)
        self.assertEqual(len(self.client.get('/api/formatos/').data), 24)


class RegistrosTests(Base):
    def valores(self):
        return {'actividades': 'Montaje eje A', 'avance': 40, 'dotacion': 8, 'incidentes': 'No', 'fotos': [PNG, PNG],
                'firma_supervisor': PNG}

    def enviar(self, valores, rol='Supervisor', empresa=None):
        self.como(rol)
        formato = Formato.objects.get(codigo='SC-OPE-RDA-01')
        return self.client.post('/api/registros/', {
            'formato_id': formato.pk, 'version': 1, 'empresa_id': (empresa or self.empresa).pk, 'servicio_id': None,
            'valores': valores, 'automaticos': {'fecha': '2026-11-29', 'hora': '08:00', 'usuario': 'falso', 'dispositivo': 'test'},
        }, format='json')

    def test_registro_valido_crea_documento_y_fija_datos_automaticos(self):
        r = self.enviar(self.valores())
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['estado'], r.data['automaticos']['usuario']), ('ENVIADO', 'Supervisor Prueba'))
        doc = Registro.objects.get(pk=r.data['id']).documento
        self.assertEqual((doc.origen, doc.carpeta.nombre), ('FORMATO', 'Reportes diarios'))

    def test_el_servidor_rechaza_registros_incompletos_y_formatos_no_publicados(self):
        r = self.enviar({**self.valores(), 'fotos': [PNG]})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data['errores'], {'fotos': 'Se requieren al menos 2 fotos'})
        Formato.objects.filter(codigo='SC-OPE-RDA-01').update(estado='PAUSADO')
        self.assertIn('no está publicado', str(self.enviar(self.valores()).data))
        Formato.objects.filter(codigo='SC-OPE-RDA-01').update(estado='PUBLICADO')
        self.assertEqual(self.enviar(self.valores(), rol='Trabajador').status_code, 403)
        self.assertEqual(self.enviar(self.valores(), empresa=self.otra).status_code, 403)

    def test_validacion_exige_motivo_y_rol_validador(self):
        rid = self.enviar(self.valores()).data['id']
        url = f'/api/registros/{rid}/validacion/'
        self.assertEqual(self.client.post(url, {'estado': 'APROBADO'}).status_code, 403)
        self.como('Prevencionista')
        self.assertIn('motivo', str(self.client.post(url, {'estado': 'RECHAZADO'}).data))
        r = self.client.post(url, {'estado': 'RECHAZADO', 'motivo': 'Fotos borrosas'})
        self.assertEqual((r.data['estado'], r.data['motivo']), ('RECHAZADO', 'Fotos borrosas'))
        self.como('admin')
        self.assertEqual(len(self.client.get('/api/registros/').data), 1)
