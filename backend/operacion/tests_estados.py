"""RF_07 CA3, CA4, CA6-CA8 y CA10 (HR-09): estado de documento calculado y guardado en el servidor."""
from datetime import date, timedelta
from importlib import import_module

from django.apps import apps
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group

from usuarios.models import Carpeta, Documento, VinculoEmpresa

from .estados import actualizar_por_fecha, estado_documento
from .models import AsignacionServicio, Bitacora, Formato, Registro, Servicio, TrabajadorNomina
from .tests import FIRMA, PDF, PNG
from .tests_ea3 import Base, tipo_cat

HOY = date.today()


def dias(n):
    return HOY + timedelta(days=n)


class EstadosDocumentoTests(Base):
    def setUp(self):
        super().setUp()
        self.examen = tipo_cat('Examen preocupacional')
        self.licencia = tipo_cat('Licencia de conducir', requiere_aprobacion=True)
        self.carpeta_id = self.carpeta()['id']

    def cargar(self, tipo, vence=None):
        self.como('Prevencionista')
        datos = {'empresa_id': self.empresa.pk, 'carpeta_id': self.carpeta_id, 'tipo_id': tipo.pk,
                 'archivos': [{'nombre': 'a.pdf', 'contenido': PDF}]}
        if vence:
            datos['fecha_vencimiento'] = vence.isoformat()
        r = self.client.post('/api/documentos/carga-masiva/', datos, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        return r.data['guardados'][0]

    def validar(self, documento_id, estado, motivo='', rol='Prevencionista'):
        self.como(rol)
        return self.client.post(f'/api/documentos/{documento_id}/validacion/', {'estado': estado, 'motivo': motivo},
                                format='json')

    def buscar(self, consulta=''):
        self.como('Administrador del cliente')
        r = self.client.get(f'/api/documentos/?empresa={self.empresa.pk}{consulta}')
        self.assertEqual(r.status_code, 200, r.data)
        return {d['id']: d['estado'] for d in r.data}

    def test_tabla_de_casos(self):
        carpeta = Carpeta.objects.get(pk=self.carpeta_id)
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')

        def caso(vence=None, validacion='', registro=None):
            d = Documento.objects.create(carpeta=carpeta, nombre='D', tipo='T', fecha_documento=HOY,
                                         fecha_vencimiento=vence, validacion=validacion)
            if registro:
                Registro.objects.create(formato=formato, version=1, empresa=self.empresa, usuario=self.admin,
                                        valores={}, automaticos={}, documento=d, estado=registro)
            return estado_documento(d, HOY)

        tabla = [
            ('sin vencimiento: nunca vence (CA10)', caso(), 'VIGENTE'),
            ('vencido ayer', caso(dias(-1)), 'VENCIDO'),
            ('vence hoy', caso(HOY), 'POR_VENCER'),
            ('vence en 15 días', caso(dias(15)), 'POR_VENCER'),
            ('vence en 16 días', caso(dias(16)), 'VIGENTE'),
            ('cargado sin aprobar', caso(dias(90), 'POR_VALIDAR'), 'PENDIENTE'),
            ('sin aprobar y vencido', caso(dias(-5), 'POR_VALIDAR'), 'PENDIENTE'),
            ('aprobado', caso(dias(90), 'APROBADO'), 'VIGENTE'),
            ('aprobado y vencido', caso(dias(-1), 'APROBADO'), 'VENCIDO'),
            ('documento rechazado', caso(dias(90), 'RECHAZADO'), 'RECHAZADO'),
            ('registro enviado', caso(registro='ENVIADO'), 'PENDIENTE'),
            ('registro aprobado', caso(dias(3), registro='APROBADO'), 'POR_VENCER'),
            ('registro rechazado', caso(registro='RECHAZADO'), 'RECHAZADO'),
        ]
        for nombre, obtenido, esperado in tabla:
            with self.subTest(nombre):
                self.assertEqual(obtenido, esperado)

    def test_la_carga_guarda_el_estado_y_la_busqueda_lo_filtra(self):
        vigente = self.cargar(self.examen, dias(60))
        por_vencer = self.cargar(self.examen, dias(10))
        vencido = self.cargar(self.examen, dias(-1))
        pendiente = self.cargar(self.licencia, dias(60))
        self.assertEqual([d['estado'] for d in (vigente, por_vencer, vencido, pendiente)],
                         ['VIGENTE', 'POR_VENCER', 'VENCIDO', 'PENDIENTE'])
        self.assertEqual((vigente['validacion'], pendiente['validacion']), (None, 'POR_VALIDAR'))
        self.assertEqual(set(self.buscar('&estado=POR_VENCER')), {por_vencer['id']})
        self.assertEqual(set(self.buscar('&estado=VENCIDO,PENDIENTE')), {vencido['id'], pendiente['id']})
        self.assertEqual(self.buscar()[vigente['id']], 'VIGENTE')
        self.assertEqual(self.client.get(f'/api/documentos/?estado=VIGENTE,OTRO').status_code, 400)

    def test_aprobar_y_rechazar_un_documento_que_requiere_aprobacion(self):
        doc = self.cargar(self.licencia, dias(60))['id']
        for rol in ('Supervisor', 'Revisor', 'Trabajador'):
            self.assertEqual(self.validar(doc, 'APROBADO', rol=rol).status_code, 403)
        self.assertIn('motivo', str(self.validar(doc, 'RECHAZADO').data))
        self.assertEqual(self.validar(doc, 'OTRO').status_code, 400)
        r = self.validar(doc, 'APROBADO', rol='Administrador del cliente')
        self.assertEqual((r.status_code, r.data['estado'], r.data['validacion']), (200, 'VIGENTE', 'APROBADO'))
        self.assertEqual(Documento.objects.get(pk=doc).validado_por, self.cuentas['Administrador del cliente'])
        self.assertTrue(Bitacora.objects.filter(accion='APROBADO', objeto='documento', objeto_id=str(doc)).exists())
        self.assertEqual(self.validar(doc, 'RECHAZADO', 'Tarde').status_code, 409)  # una sola validación

        otro = self.cargar(self.licencia, dias(60))['id']
        r = self.validar(otro, 'RECHAZADO', 'Licencia ilegible')
        self.assertEqual((r.data['estado'], r.data['motivo_rechazo']), ('RECHAZADO', 'Licencia ilegible'))
        self.assertTrue(Bitacora.objects.filter(accion='RECHAZADO', objeto='documento', objeto_id=str(otro)).exists())
        # Un documento cuyo tipo no requiere aprobación no espera validación.
        self.assertEqual(self.validar(self.cargar(self.examen)['id'], 'APROBADO').status_code, 409)

    def test_la_aprobacion_queda_fijada_al_cargar(self):
        doc = self.cargar(self.examen, dias(60))['id']
        self.examen.requiere_aprobacion = True
        self.examen.save()
        self.assertEqual(self.buscar()[doc], 'VIGENTE')  # lo ya cargado no pasa a PENDIENTE
        self.assertEqual(self.cargar(self.examen)['estado'], 'PENDIENTE')

    def test_aislamiento_de_la_validacion(self):
        doc = self.cargar(self.licencia)['id']
        ajeno = get_user_model().objects.create_user('ajeno', email='ajeno@op.test')
        ajeno.groups.add(Group.objects.get(name='Administrador del cliente'))
        VinculoEmpresa.objects.create(usuario=ajeno, empresa=self.otra, rut='19999999-9', correo=ajeno.email)
        self.client.force_authenticate(ajeno)
        r = self.client.post(f'/api/documentos/{doc}/validacion/', {'estado': 'APROBADO'}, format='json')
        self.assertEqual(r.status_code, 404)
        self.assertEqual(Documento.objects.get(pk=doc).estado, 'PENDIENTE')

    def test_el_documento_del_registro_sigue_la_validacion_del_registro(self):
        faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=faena)
        ana = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=faena, nombre='Ana Díaz',
                                              rut='11111111-1', cargo='Rigger')
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')

        def enviar():
            self.como('Supervisor')
            r = self.client.post('/api/registros/', {
                'formato_id': formato.pk, 'version': 1, 'empresa_id': self.empresa.pk, 'servicio_id': faena.pk,
                'valores': {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': str(ana.pk), 'firma': FIRMA}],
                            'foto': [PNG], 'firma_supervisor': FIRMA},
                'automaticos': {}}, format='json')
            self.assertEqual(r.status_code, 201, r.data)
            return Registro.objects.get(pk=r.data['id'])

        aprobado, rechazado = enviar(), enviar()
        self.assertEqual(self.buscar()[aprobado.documento_id], 'PENDIENTE')
        r = self.validar(aprobado.documento_id, 'APROBADO')
        self.assertEqual((r.status_code, r.data['detail']), (409, 'Este documento se valida desde su registro'))
        self.client.post(f'/api/registros/{aprobado.pk}/validacion/', {'estado': 'APROBADO'})
        self.client.post(f'/api/registros/{rechazado.pk}/validacion/', {'estado': 'RECHAZADO', 'motivo': 'Sin fotos'})
        self.como('Administrador del cliente')
        docs = {d['id']: d for d in self.client.get('/api/documentos/').data}
        self.assertEqual(docs[aprobado.documento_id]['estado'], 'VIGENTE')
        self.assertEqual((docs[rechazado.documento_id]['estado'], docs[rechazado.documento_id]['motivo_rechazo']),
                         ('RECHAZADO', 'Sin fotos'))

    def test_el_paso_del_tiempo_y_las_alertas(self):
        vence_pronto = self.cargar(self.examen, dias(10))['id']
        vence_en_20 = self.cargar(self.examen, dias(20))['id']
        pendiente = self.cargar(self.licencia, dias(-3))['id']
        # Simula días sin recálculo: el estado guardado quedó atrasado.
        Documento.objects.filter(pk=vence_pronto).update(fecha_vencimiento=dias(-1))
        self.como('Administrador del cliente')
        alertas = {a['documento_id']: a['tipo'] for a in self.client.get('/api/alertas/').data if a['documento_id']}
        self.assertEqual(alertas.get(vence_pronto), 'VENCIDO')
        self.assertNotIn(vence_en_20, alertas)  # el "por vencer" es a 15 días
        self.assertNotIn(pendiente, alertas)  # lo que espera validación no vence
        self.assertEqual(actualizar_por_fecha(dias(6)), 1)  # en 6 días, el de 20 pasa a por vencer
        self.assertEqual(Documento.objects.get(pk=vence_en_20).estado, 'POR_VENCER')
        self.assertEqual(actualizar_por_fecha(dias(6)), 0)

    def test_el_requisito_usa_el_estado_del_servidor(self):
        self.como('Administrador del cliente')
        r = self.client.post('/api/requisitos/', {'empresa_id': self.empresa.pk, 'mandante': 'Minera', 'nombre': 'Licencia',
                                                  'tipo_id': self.licencia.pk}, format='json')
        self.assertEqual((r.status_code, r.data['dias_aviso'], r.data['estado']), (201, 15, 'FALTA'))

        def estado():
            self.como('Administrador del cliente')
            return self.client.get('/api/requisitos/').data[0]['estado']

        rechazado = self.cargar(self.licencia, dias(60))['id']
        self.assertEqual(estado(), 'PENDIENTE')
        self.validar(rechazado, 'RECHAZADO', 'Ilegible')
        self.assertEqual(estado(), 'FALTA')  # un rechazado no cumple
        aprobado = self.cargar(self.licencia, dias(10))['id']
        self.validar(aprobado, 'APROBADO')
        self.assertEqual(estado(), 'POR_VENCER')


class BackfillEstadoTests(Base):
    def test_calcula_el_estado_de_los_documentos_existentes(self):
        carpeta = Carpeta.objects.get(pk=self.carpeta()['id'])
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')

        def crear(vence=None, registro=None, motivo=''):
            d = Documento.objects.create(carpeta=carpeta, nombre='D', tipo='T', fecha_documento=HOY,
                                         fecha_vencimiento=vence)
            if registro:
                Registro.objects.create(formato=formato, version=1, empresa=self.empresa, usuario=self.admin,
                                        valores={}, automaticos={}, documento=d, estado=registro, motivo=motivo)
            return d

        casos = {crear(): 'VIGENTE', crear(dias(-1)): 'VENCIDO', crear(dias(7)): 'POR_VENCER',
                 crear(registro='ENVIADO'): 'PENDIENTE', crear(dias(90), 'APROBADO'): 'VIGENTE',
                 crear(registro='RECHAZADO', motivo='Incompleto'): 'RECHAZADO'}
        import_module('usuarios.migrations.0019_backfill_documento_estado').calcular(apps, None)
        for documento, esperado in casos.items():
            documento.refresh_from_db()
            self.assertEqual(documento.estado, esperado)
            self.assertEqual(documento.validacion, '')  # lo ya cargado no queda esperando aprobación
        rechazado = next(d for d, e in casos.items() if e == 'RECHAZADO')
        self.assertEqual(rechazado.motivo_rechazo, 'Incompleto')
