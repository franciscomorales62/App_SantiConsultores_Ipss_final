"""RF_07 CA1 (HR-07): catálogo de tipos de documento y cruce requisito ↔ documento por la FK."""
from datetime import date, timedelta
from importlib import import_module

from django.apps import apps

from usuarios.models import Documento, TipoDocumento

from .models import AsignacionServicio, Bitacora, Formato, Registro, Requisito, Servicio
from .tests import FIRMA, PDF, PNG
from .tests_ea3 import Base, doc, tipo_cat


class CatalogoTiposDocumentoTests(Base):
    def crear_tipo(self, **datos):
        return self.client.post('/api/tipos-documento/', {'nombre': 'Licencia de conducir', **datos}, format='json')

    def test_lo_administra_santi_y_todos_lo_leen(self):
        self.como('Administrador del cliente')
        self.assertEqual(self.crear_tipo().status_code, 403)
        self.como('admin')
        r = self.crear_tipo(departamento='OPE', vigencia_dias=730, base_legal=False, requiere_aprobacion=True)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual({k: r.data[k] for k in ('nombre', 'departamento', 'vigencia_dias', 'requiere_aprobacion', 'activo')},
                         {'nombre': 'Licencia de conducir', 'departamento': 'OPE', 'vigencia_dias': 730,
                          'requiere_aprobacion': True, 'activo': True})
        self.assertTrue(Bitacora.objects.filter(accion='CREAR', objeto='tipo_documento', objeto_id=str(r.data['id'])).exists())
        # Validaciones: nombre único sin distinguir mayúsculas, vigencia y departamento.
        self.assertIn('Ya existe', str(self.crear_tipo(nombre='  licencia DE conducir ').data))
        self.assertEqual(self.crear_tipo(nombre='Otro', vigencia_dias=0).status_code, 400)
        self.assertEqual(self.crear_tipo(nombre='Otro', departamento='XYZ').status_code, 400)
        self.assertEqual(self.crear_tipo(nombre='').status_code, 400)

        tid = r.data['id']
        self.como('Supervisor')
        self.assertIn(tid, [t['id'] for t in self.client.get('/api/tipos-documento/').data])
        self.assertEqual(self.client.patch(f'/api/tipos-documento/{tid}/', {'activo': False}, format='json').status_code, 403)
        self.como('admin')
        r = self.client.patch(f'/api/tipos-documento/{tid}/', {'activo': False, 'vigencia_dias': None}, format='json')
        self.assertEqual((r.status_code, r.data['activo'], r.data['vigencia_dias']), (200, False, None))
        self.assertTrue(Bitacora.objects.filter(accion='DESACTIVAR', objeto='tipo_documento').exists())
        self.assertIn(tid, [t['id'] for t in self.client.get('/api/tipos-documento/?todos=1').data])
        self.como('Administrador del cliente')
        self.assertNotIn(tid, [t['id'] for t in self.client.get('/api/tipos-documento/?todos=1').data])
        # Un tipo desactivado ya no se ofrece para requisitos nuevos.
        requisito = self.client.post('/api/requisitos/', {'empresa_id': self.empresa.pk, 'mandante': 'M', 'nombre': 'N',
                                                          'tipo_id': tid}, format='json')
        self.assertEqual(requisito.status_code, 400)
        sin_tipo = self.client.post('/api/requisitos/', {'empresa_id': self.empresa.pk, 'mandante': 'M', 'nombre': 'N',
                                                         'tipo_documento': 'Texto libre'}, format='json')
        self.assertIn('catálogo', str(sin_tipo.data))

    def test_un_requisito_desactivado_se_puede_volver_a_crear(self):
        self.como('Administrador del cliente')
        datos = {'empresa_id': self.empresa.pk, 'mandante': 'M', 'nombre': 'F30', 'tipo_id': tipo_cat('F30').pk}
        rid = self.client.post('/api/requisitos/', datos, format='json').data['id']
        self.assertEqual(self.client.post('/api/requisitos/', datos, format='json').status_code, 400)
        self.client.delete(f'/api/requisitos/{rid}/')
        self.assertEqual(self.client.post('/api/requisitos/', datos, format='json').status_code, 201)


class VencimientoYCruceTests(Base):
    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=self.faena)

    def estado_requisito(self):
        self.como('Administrador del cliente')
        return self.client.get('/api/requisitos/').data[0]['estado']

    def requisito(self, tipo):
        Requisito.objects.create(empresa=self.empresa, mandante='Minera', nombre='Requisito', tipo=tipo,
                                 tipo_documento=tipo.nombre)

    def test_sin_fecha_de_vencimiento_se_calcula_con_la_vigencia_del_tipo(self):
        examen = tipo_cat('Examen preocupacional', vigencia_dias=365)
        carpeta = self.carpeta()
        self.como('Prevencionista')
        base = {'empresa_id': self.empresa.pk, 'carpeta_id': carpeta['id'], 'tipo_id': examen.pk,
                'archivos': [{'nombre': 'a.pdf', 'contenido': PDF}]}
        r = self.client.post('/api/documentos/carga-masiva/', base, format='json')
        guardado = r.data['guardados'][0]
        self.assertEqual((guardado['fecha_vencimiento'], guardado['tipo'], guardado['tipo_documento_id']),
                         ((date.today() + timedelta(days=365)).isoformat(), 'Examen preocupacional', examen.pk))
        # Una fecha indicada manda sobre la vigencia.
        r = self.client.post('/api/documentos/carga-masiva/', {**base, 'fecha_vencimiento': '2027-03-01'}, format='json')
        self.assertEqual(r.data['guardados'][0]['fecha_vencimiento'], '2027-03-01')
        # Documento escaneado: el tipo es opcional.
        escaneo = {'empresa_id': self.empresa.pk, 'nombre': 'Examen escaneado', 'departamento': carpeta['departamento'],
                   'carpeta': carpeta['nombre'], 'archivos': [PNG]}
        r = self.client.post('/api/documentos/', {**escaneo, 'tipo_id': examen.pk}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['tipo'], r.data['fecha_vencimiento']),
                         ('Examen preocupacional', (date.today() + timedelta(days=365)).isoformat()))
        r = self.client.post('/api/documentos/', escaneo, format='json')
        self.assertEqual((r.data['tipo'], r.data['tipo_documento_id'], r.data['fecha_vencimiento']), ('Escaneo', None, None))
        # La carga masiva exige un tipo del catálogo.
        sin_tipo = {**base}
        del sin_tipo['tipo_id']
        self.assertIn('catálogo', str(self.client.post('/api/documentos/carga-masiva/', sin_tipo, format='json').data))

    def test_el_cruce_usa_la_fk_y_no_el_texto(self):
        f30 = tipo_cat('F30')
        self.requisito(f30)
        doc(self.empresa, 'Otro', date.today() + timedelta(days=200))
        Documento.objects.update(tipo='F30')  # mismo texto, sin la FK: no cumple
        Documento.objects.update(tipo_documento=None)
        self.assertEqual(self.estado_requisito(), 'FALTA')
        Documento.objects.update(tipo='Certificado de antecedentes', tipo_documento=f30)  # otro texto, con la FK
        self.assertEqual(self.estado_requisito(), 'VIGENTE')

    def test_un_registro_aprobado_de_un_formato_con_tipo_cumple_su_requisito(self):
        reporte = tipo_cat('Reporte diario de avance', vigencia_dias=30)
        self.requisito(reporte)
        formato = Formato.objects.get(codigo='SC-OPE-RDA-01')
        self.como('admin')
        r = self.client.patch(f'/api/formatos/{formato.pk}/', {'tipo_documento_id': reporte.pk}, format='json')
        self.assertEqual((r.status_code, r.data['tipo_documento_id']), (200, reporte.pk))

        def enviar():
            self.como('Supervisor')
            r = self.client.post('/api/registros/', {
                'formato_id': formato.pk, 'version': 1, 'empresa_id': self.empresa.pk, 'servicio_id': self.faena.pk,
                'valores': {'actividades': 'Montaje', 'avance': 40, 'dotacion': 8, 'incidentes': 'No',
                            'fotos': [PNG, PNG], 'firma_supervisor': FIRMA},
                'automaticos': {'fecha': '2026-12-20', 'hora': '08:00', 'dispositivo': 'test'}}, format='json')
            self.assertEqual(r.status_code, 201, r.data)
            return r.data['id']

        rechazado, aprobado = enviar(), enviar()
        documento = Registro.objects.get(pk=aprobado).documento
        self.assertEqual((documento.tipo_documento, documento.tipo, documento.fecha_vencimiento),
                         (reporte, reporte.nombre, date.today() + timedelta(days=30)))
        self.assertEqual(self.estado_requisito(), 'PENDIENTE')  # HR-09: enviados, esperan validación
        self.como('Prevencionista')
        self.client.post(f'/api/registros/{rechazado}/validacion/', {'estado': 'RECHAZADO', 'motivo': 'Incompleto'})
        self.assertEqual(self.estado_requisito(), 'PENDIENTE')  # un rechazado no cumple; el otro sigue esperando
        self.como('Prevencionista')
        self.client.post(f'/api/registros/{aprobado}/validacion/', {'estado': 'APROBADO'})
        self.assertEqual(self.estado_requisito(), 'VIGENTE')  # vence en 30 días y el aviso por defecto es de 15
        Requisito.objects.update(dias_aviso=30)
        self.assertEqual(self.estado_requisito(), 'POR_VENCER')  # los días de aviso del requisito mandan


class BackfillCatalogoTests(Base):
    def test_crea_un_tipo_por_texto_y_enlaza_requisitos_y_documentos(self):
        Requisito.objects.create(empresa=self.empresa, mandante='M', nombre='Póliza', tipo_documento='Póliza  Ley 16.744')
        duplicado = Requisito.objects.create(empresa=self.empresa, mandante='M', nombre='Póliza 2',
                                             tipo_documento='póliza ley 16.744')
        conocido = doc(self.empresa, 'F30', None)
        Documento.objects.filter(pk=conocido.pk).update(tipo_documento=None, tipo='f30')
        nuevo = doc(self.empresa, 'X', None)
        Documento.objects.filter(pk=nuevo.pk).update(tipo_documento=None, tipo='Contrato a plazo')
        origen = doc(self.empresa, 'X', None)
        Documento.objects.filter(pk=origen.pk).update(tipo_documento=None, tipo='Escaneo')

        import_module('operacion.migrations.0009_backfill_tipos_documento').crear_catalogo(apps, None)

        poliza = TipoDocumento.objects.get(nombre__iexact='póliza ley 16.744')
        self.assertEqual(poliza.nombre, 'Póliza Ley 16.744')
        self.assertEqual(set(Requisito.objects.values_list('tipo', flat=True)), {poliza.pk})
        duplicado.refresh_from_db()
        self.assertFalse(duplicado.activo)  # el mismo mandante exigía dos veces el mismo tipo
        self.assertEqual(Documento.objects.get(pk=conocido.pk).tipo_documento, tipo_cat('F30'))  # reutiliza el existente
        self.assertEqual(Documento.objects.get(pk=nuevo.pk).tipo_documento.nombre, 'Contrato a plazo')
        self.assertIsNone(Documento.objects.get(pk=origen.pk).tipo_documento)
        self.assertFalse(TipoDocumento.objects.filter(nombre__iexact='escaneo').exists())
