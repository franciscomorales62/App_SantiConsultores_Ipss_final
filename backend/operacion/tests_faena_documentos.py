"""RF_05 CA3 y CA4 (HR-08): documento asociado a una faena y a trabajadores de la nómina; búsqueda por faena."""
from datetime import date, timedelta
from importlib import import_module

from django.apps import apps
from django.core.files.uploadedfile import SimpleUploadedFile

from usuarios.models import Carpeta, Documento, VinculoEmpresa

from .models import AsignacionServicio, Formato, Registro, Servicio, TrabajadorNomina
from .tests import FIRMA, PDF, PNG
from .tests_ea3 import Base, tipo_cat


class FaenaYTrabajadoresTests(Base):
    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        self.otra_faena = Servicio.objects.create(empresa=self.empresa, nombre='Faena Sur', mandante='Codelco',
                                                  fecha_inicio=date.today())
        self.ajena = Servicio.objects.create(empresa=self.otra, nombre='Ajena', fecha_inicio=date.today())
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        self.ana = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Ana Díaz',
                                                   rut='11111111-1', cargo='Rigger')
        self.luis = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Luis Mora',
                                                    rut='22222222-2', cargo='Soldador')
        self.de_otra = TrabajadorNomina.objects.create(empresa=self.otra, nombre='Externo', rut='33333333-3',
                                                       cargo='Chofer')
        self.tipo = tipo_cat('Examen preocupacional')
        self.carpeta_id = self.carpeta()['id']

    def masiva(self, **extra):
        return self.client.post('/api/documentos/carga-masiva/', {
            'empresa_id': self.empresa.pk, 'carpeta_id': self.carpeta_id, 'tipo_id': self.tipo.pk,
            'archivos': [{'nombre': 'a.pdf', 'contenido': PDF}, {'nombre': 'b.pdf', 'contenido': PDF}], **extra},
            format='json')

    def buscar(self, consulta=''):
        r = self.client.get(f'/api/documentos/?empresa={self.empresa.pk}{consulta}')
        self.assertEqual(r.status_code, 200, r.data)
        return {d['id'] for d in r.data}

    def test_la_carga_masiva_asocia_faena_y_varios_trabajadores_a_todo_el_lote(self):
        self.como('Prevencionista')
        r = self.masiva(servicio_id=self.faena.pk, trabajadores=[self.ana.pk, self.luis.pk])
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(len(r.data['guardados']), 2)
        for guardado in r.data['guardados']:
            self.assertEqual(guardado['servicio_id'], self.faena.pk)
            self.assertEqual(guardado['servicio'], self.faena.nombre)
            self.assertEqual({t['id'] for t in guardado['trabajadores']}, {self.ana.pk, self.luis.pk})
            self.assertEqual(guardado['trabajador'], 'Ana Díaz, Luis Mora')
        # Sin faena ni trabajadores: documento de la empresa.
        r = self.masiva()
        self.assertEqual((r.data['guardados'][0]['servicio_id'], r.data['guardados'][0]['trabajadores']), (None, []))

    def test_multipart_recibe_la_lista_de_trabajadores(self):
        self.como('Prevencionista')
        archivo = SimpleUploadedFile('a.pdf', b'%PDF-1.4\n', content_type='application/pdf')
        r = self.client.post('/api/documentos/carga-masiva/', {
            'empresa_id': self.empresa.pk, 'carpeta_id': self.carpeta_id, 'tipo_id': self.tipo.pk,
            'servicio_id': self.faena.pk, 'trabajadores': [self.ana.pk, self.luis.pk], 'archivos': [archivo]},
            format='multipart')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual({t['id'] for t in r.data['guardados'][0]['trabajadores']}, {self.ana.pk, self.luis.pk})

    def test_rechaza_faenas_y_trabajadores_de_otra_empresa(self):
        self.como('Prevencionista')
        for extra, mensaje in (({'servicio_id': self.ajena.pk}, 'La faena no pertenece a la empresa'),
                               ({'servicio_id': 'x'}, 'La faena no pertenece a la empresa'),
                               ({'trabajadores': [self.de_otra.pk]}, 'nómina de la empresa'),
                               ({'trabajadores': [self.ana.pk, 999999]}, 'nómina de la empresa'),
                               ({'trabajadores': ['abc']}, 'Trabajador no válido')):
            r = self.masiva(**extra)
            self.assertEqual(r.status_code, 400, extra)
            self.assertIn(mensaje, str(r.data))
        self.assertFalse(Documento.objects.filter(carpeta__departamento__empresa=self.empresa).exists())
        # Igual en el documento escaneado.
        r = self.client.post('/api/documentos/', {
            'empresa_id': self.empresa.pk, 'nombre': 'Anexo', 'departamento': 'RRHH', 'carpeta': 'Carpeta de ingreso',
            'trabajadores': [self.de_otra.pk], 'archivos': [PDF]}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_el_escaneo_asocia_faena_y_trabajadores(self):
        self.como('Prevencionista')
        r = self.client.post('/api/documentos/', {
            'empresa_id': self.empresa.pk, 'nombre': 'Anexo', 'departamento': 'RRHH', 'carpeta': 'Carpeta de ingreso',
            'servicio_id': self.otra_faena.pk, 'trabajadores': [self.luis.pk], 'archivos': [PDF]}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['servicio_id'], r.data['trabajador'], [t['id'] for t in r.data['trabajadores']]),
                         (self.otra_faena.pk, 'Luis Mora', [self.luis.pk]))

    def test_el_supervisor_carga_y_ve_solo_en_sus_faenas(self):
        self.como('Prevencionista')
        propia = self.masiva(servicio_id=self.faena.pk).data['guardados'][0]['id']
        otra = self.masiva(servicio_id=self.otra_faena.pk).data['guardados'][0]['id']
        empresa = self.masiva().data['guardados'][0]['id']
        self.como('Supervisor')
        self.assertIn('Elige una de tus faenas', str(self.masiva().data))
        self.assertEqual(self.masiva(servicio_id=self.otra_faena.pk).status_code, 403)
        nuevo = self.masiva(servicio_id=self.faena.pk)
        self.assertEqual(nuevo.status_code, 200, nuevo.data)
        visibles = self.buscar()
        self.assertTrue({propia, empresa} <= visibles)
        self.assertNotIn(otra, visibles)
        self.assertEqual(self.client.get(f'/api/documentos/{otra}/descargar/').status_code, 404)

    def test_busqueda_por_faena_trabajador_y_estado(self):
        self.como('Prevencionista')
        en_faena = self.masiva(servicio_id=self.faena.pk, trabajadores=[self.ana.pk]).data['guardados'][0]['id']
        de_luis = {d['id'] for d in self.masiva(servicio_id=self.otra_faena.pk, trabajadores=[self.luis.pk]).data['guardados']}
        en_otra = min(de_luis)
        sin_faena = self.masiva(fecha_vencimiento=(date.today() - timedelta(days=1)).isoformat()).data['guardados'][0]['id']
        self.assertIn(en_faena, self.buscar(f'&servicio={self.faena.pk}'))
        self.assertNotIn(en_otra, self.buscar(f'&servicio={self.faena.pk}'))
        self.assertIn(sin_faena, self.buscar('&servicio=sin'))
        self.assertNotIn(en_faena, self.buscar('&servicio=sin'))
        self.assertEqual(self.buscar(f'&trabajador_id={self.luis.pk}'), de_luis)
        self.assertIn(sin_faena, self.buscar('&estado=VENCIDO'))
        self.assertNotIn(en_faena, self.buscar('&estado=VENCIDO'))
        self.assertIn(en_faena, self.buscar('&estado=VIGENTE'))
        for malo in ('&servicio=x', '&trabajador_id=x', '&estado=OTRO'):
            self.assertEqual(self.client.get(f'/api/documentos/?empresa={self.empresa.pk}{malo}').status_code, 400)

    def test_el_trabajador_ve_sus_documentos_por_la_relacion(self):
        self.como('Prevencionista')
        suyo = self.masiva(trabajadores=[self.ana.pk, self.luis.pk]).data['guardados'][0]['id']
        ajeno = self.masiva(trabajadores=[self.luis.pk]).data['guardados'][0]['id']
        # La cuenta del trabajador es la ficha de Ana (mismo RUT, HR-04).
        rut = VinculoEmpresa.objects.get(usuario=self.cuentas['Trabajador'], empresa=self.empresa).rut
        TrabajadorNomina.objects.filter(pk=self.ana.pk).update(rut=rut)
        self.como('Trabajador')
        visibles = self.buscar()
        self.assertIn(suyo, visibles)
        self.assertNotIn(ajeno, visibles)

    def test_el_documento_del_registro_toma_la_faena_y_los_trabajadores(self):
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')
        self.como('Supervisor')
        r = self.client.post('/api/registros/', {
            'formato_id': formato.pk, 'version': 1, 'empresa_id': self.empresa.pk, 'servicio_id': self.faena.pk,
            'valores': {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': str(self.ana.pk), 'firma': FIRMA},
                                                            {'trabajador': str(self.luis.pk), 'firma': FIRMA}],
                        'foto': [PNG], 'firma_supervisor': FIRMA},
            'automaticos': {}}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        documento = Registro.objects.get(pk=r.data['id']).documento
        self.assertEqual(documento.servicio, self.faena)
        self.assertEqual(set(documento.trabajadores.all()), {self.ana, self.luis})


class BackfillFaenaYTrabajadoresTests(Base):
    def test_enlaza_por_nombre_unico_y_por_el_registro(self):
        carpeta = Carpeta.objects.get(pk=self.carpeta()['id'])
        ana = TrabajadorNomina.objects.create(empresa=self.empresa, nombre='Ana Díaz', rut='11111111-1', cargo='x')
        TrabajadorNomina.objects.create(empresa=self.empresa, nombre='Pedro Soto', rut='22222222-2', cargo='x')
        TrabajadorNomina.objects.create(empresa=self.empresa, nombre='pedro  soto', rut='33333333-3', cargo='x')

        def crear(trabajador):
            return Documento.objects.create(carpeta=carpeta, nombre='D', tipo='C', fecha_documento=date.today(),
                                            trabajador=trabajador)

        unico, homonimo, nadie = crear('  ana DÍAZ '), crear('Pedro Soto'), crear('Otra Persona')
        import_module('usuarios.migrations.0017_backfill_documento_faena_trabajadores').enlazar(apps, None)
        self.assertEqual(list(unico.trabajadores.all()), [ana])
        self.assertFalse(homonimo.trabajadores.exists())  # con homónimos no se enlaza
        self.assertFalse(nadie.trabajadores.exists())
        self.assertEqual(Documento.objects.get(pk=unico.pk).trabajador, '  ana DÍAZ ')  # el texto se conserva
