"""Pruebas de RF_07 (requisitos y alertas), RF_12 (bitácora) y RF_13 (calendario de faena)."""
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import IntegrityError, transaction
from rest_framework.test import APITestCase

from usuarios.models import Carpeta, Departamento, Documento, TipoDocumento, VinculoEmpresa

from .models import Bitacora, Formato, Observacion, Registro, Servicio, TareaProgramada
from .models import Requisito
from .tests import Base as BaseOperacion


class Base(BaseOperacion):
    def setUp(self):
        super().setUp()
        # Se parte sin los requisitos ni el calendario de la demo.
        Requisito.objects.all().delete()
        TareaProgramada.objects.all().delete()


def tipo_cat(nombre, **extra):
    """Tipo del catálogo (HR-07), sin distinguir mayúsculas. `extra` se aplica también si ya existía (la demo crea
    algunos, como la licencia de conducir de HR-11)."""
    tipo = TipoDocumento.objects.filter(nombre__iexact=nombre).first()
    if tipo is None:
        return TipoDocumento.objects.create(nombre=nombre, **extra)
    if extra:
        TipoDocumento.objects.filter(pk=tipo.pk).update(**extra)
        tipo.refresh_from_db()
    return tipo


def doc(empresa, tipo, vence, nombre='Doc'):
    dep, _ = Departamento.objects.get_or_create(empresa=empresa, codigo='RRHH')
    carpeta, _ = Carpeta.objects.get_or_create(departamento=dep, nombre='Requisitos')
    return Documento.objects.create(carpeta=carpeta, nombre=nombre, tipo=tipo, tipo_documento=tipo_cat(tipo),
                                    fecha_documento=date.today(),
                                    fecha_vencimiento=vence, archivo='x', nombre_original='x.pdf', tipo_mime='application/pdf',
                                    hash_sha256='0' * 64)


class RequisitosTests(Base):
    def crear(self, **extra):
        datos = {'empresa_id': self.empresa.pk, 'mandante': 'Minera Ficticia', 'nombre': 'Certificado F30',
                 'tipo_id': tipo_cat('F30').pk, 'dias_aviso': 15, **extra}
        return self.client.post('/api/requisitos/', datos, format='json')

    def test_admin_del_cliente_define_requisito_y_ve_su_estado(self):
        self.como('Administrador del cliente')
        r = self.crear()
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['estado'], 'FALTA')
        doc(self.empresa, 'f30', date.today() + timedelta(days=10))
        self.assertEqual(self.client.get('/api/requisitos/').data[0]['estado'], 'POR_VENCER')
        doc(self.empresa, 'F30', date.today() + timedelta(days=200))
        self.assertEqual(self.client.get('/api/requisitos/').data[0]['estado'], 'VIGENTE')

    def test_validaciones_y_permisos(self):
        self.como('Supervisor')
        self.assertEqual(self.crear().status_code, 403)
        self.como('Administrador del cliente')
        self.assertEqual(self.crear(mandante='').status_code, 400)
        self.assertEqual(self.crear(dias_aviso=0).status_code, 400)
        self.assertEqual(self.crear(empresa_id=self.otra.pk).status_code, 403)
        self.assertEqual(self.crear().status_code, 201)
        self.assertEqual(self.crear().status_code, 400)  # duplicado

    def test_desactivar_y_aislamiento(self):
        self.como('Administrador del cliente')
        rid = self.crear().data['id']
        self.como('admin')
        self.client.post('/api/requisitos/', {'empresa_id': self.otra.pk, 'mandante': 'M', 'nombre': 'N',
                                              'tipo_id': tipo_cat('T').pk}, format='json')
        self.como('Administrador del cliente')
        self.assertEqual(len(self.client.get('/api/requisitos/').data), 1)
        self.assertEqual(self.client.delete(f'/api/requisitos/{rid}/').status_code, 204)
        self.assertEqual(self.client.get('/api/requisitos/').data, [])


class AlertasTests(Base):
    def test_alertas_ordenadas_por_gravedad(self):
        hoy = date.today()
        vencido = doc(self.empresa, 'Licencia', hoy - timedelta(days=1), 'Licencia vencida')
        doc(self.empresa, 'Examen', hoy + timedelta(days=5), 'Examen por vencer')
        doc(self.empresa, 'Contrato', hoy + timedelta(days=300), 'Contrato vigente')
        doc(self.otra, 'Licencia', hoy - timedelta(days=3), 'De otra empresa')
        Observacion.objects.create(documento=vencido, autor=self.cuentas['Revisor'], rol='REVISOR', texto='Actualizar',
                                   actualizar_hasta=hoy - timedelta(days=2))
        self.como('Administrador del cliente')
        self.crear_requisito()
        tipos = [a['tipo'] for a in self.client.get('/api/alertas/').data]
        self.assertEqual(tipos, ['VENCIDO', 'FALTA', 'OBSERVACION', 'POR_VENCER'])

    def crear_requisito(self):
        self.client.post('/api/requisitos/', {'empresa_id': self.empresa.pk, 'mandante': 'M', 'nombre': 'Seguro',
                                              'tipo_id': tipo_cat('Seguro').pk}, format='json')


class BitacoraTests(Base):
    def test_registra_ingresos_y_acciones_y_es_inmodificable(self):
        u = self.cuentas['Administrador del cliente']
        u.set_password('Clave1234x')
        u.save()
        self.client.post('/api/auth/login/', {'email': u.email, 'password': 'mala'}, format='json')
        self.client.post('/api/auth/login/', {'email': u.email, 'password': 'Clave1234x'}, format='json')
        acciones = list(Bitacora.objects.filter(usuario=u).values_list('accion', flat=True))
        self.assertIn('INGRESO', acciones)
        self.assertIn('INGRESO_FALLIDO', acciones)
        entrada = Bitacora.objects.filter(usuario=u).first()
        with self.assertRaises(ValueError):
            entrada.detalle = 'cambio'
            entrada.save()
        with self.assertRaises(ValueError):
            entrada.delete()
        # Aunque se salte el ORM, PostgreSQL rechaza la modificación.
        with self.assertRaises(Exception), transaction.atomic():
            Bitacora.objects.filter(pk=entrada.pk).update(detalle='cambio')
        with self.assertRaises(Exception), transaction.atomic():
            Bitacora.objects.filter(pk=entrada.pk).delete()

    def test_consulta_por_rol_y_empresa(self):
        Bitacora.objects.create(empresa=self.otra, usuario_nombre='x', accion='ENVIAR', objeto='registro')
        Bitacora.objects.create(empresa=self.empresa, usuario_nombre='y', accion='ENVIAR', objeto='registro')
        self.como('Supervisor')
        self.assertEqual(self.client.get('/api/bitacora/').status_code, 403)
        self.como('Administrador del cliente')
        self.assertEqual([b['usuario'] for b in self.client.get('/api/bitacora/').data], ['y'])
        self.como('admin')
        self.assertEqual(len(self.client.get('/api/bitacora/?accion=ENVIAR').data), 2)


class CalendarioTests(Base):
    def setUp(self):
        super().setUp()
        self.servicio = Servicio.objects.filter(empresa=self.empresa).first()
        self.formato = Formato.objects.filter(estado=Formato.Estado.PUBLICADO).first()

    def programar(self, **extra):
        datos = {'servicio_id': self.servicio.pk, 'formato_id': self.formato.pk, 'frecuencia': 'DIARIA',
                 'fecha_inicio': date.today().isoformat(), 'hora': '08:30', **extra}
        return self.client.post('/api/tareas-programadas/', datos, format='json')

    def test_programa_y_expande_el_calendario(self):
        self.como('Prevencionista')
        self.assertEqual(self.programar().status_code, 201)
        lunes = date.today() - timedelta(days=date.today().weekday())
        self.assertEqual(self.programar(frecuencia='SEMANAL', fecha_inicio=lunes.isoformat()).status_code, 201)
        hasta = date.today() + timedelta(days=6)
        eventos = self.client.get(f'/api/calendario/?desde={date.today()}&hasta={hasta}').data
        diarias = [e for e in eventos if e['frecuencia'] == 'DIARIA']
        semanales = [e for e in eventos if e['frecuencia'] == 'SEMANAL']
        self.assertEqual(len(diarias), 7)
        self.assertEqual(len(semanales), 1)
        self.assertTrue(all(e['estado'] == 'PENDIENTE' for e in diarias))

    def test_marca_cumplida_y_atrasada(self):
        self.como('Prevencionista')
        ayer = date.today() - timedelta(days=1)
        self.programar(fecha_inicio=ayer.isoformat())
        Registro.objects.create(formato=self.formato, version=1, empresa=self.empresa, servicio=self.servicio,
                                usuario=self.cuentas['Supervisor'], valores={}, automaticos={})
        estados = {e['fecha']: e['estado'] for e in
                   self.client.get(f'/api/calendario/?desde={ayer}&hasta={date.today()}').data}
        self.assertEqual(estados, {ayer.isoformat(): 'ATRASADA', date.today().isoformat(): 'CUMPLIDA'})

    def test_validaciones_permisos_y_aislamiento(self):
        from .models import AsignacionServicio
        AsignacionServicio.objects.filter(usuario=self.cuentas['Supervisor']).delete()
        self.como('Supervisor')
        self.assertEqual(self.programar().status_code, 403)  # HR-27: el supervisor programa solo en sus faenas
        self.como('Prevencionista')
        self.assertEqual(self.programar(frecuencia='X').status_code, 400)
        self.assertEqual(self.programar(hora='25:00').status_code, 400)
        self.assertEqual(self.programar(fecha_fin='2000-01-01').status_code, 400)
        otro = Servicio.objects.filter(empresa=self.otra).first() or Servicio.objects.create(
            empresa=self.otra, nombre='Ajeno', fecha_inicio=date.today())
        self.assertEqual(self.programar(servicio_id=otro.pk).status_code, 400)
        self.assertEqual(self.client.get('/api/calendario/?desde=2026-01-01&hasta=2026-12-31').status_code, 400)
        tid = self.programar().data['id']
        self.assertEqual(self.client.delete(f'/api/tareas-programadas/{tid}/').status_code, 204)
        self.assertFalse(TareaProgramada.objects.exists())
        self.assertTrue(Bitacora.objects.filter(objeto='tarea', accion='ELIMINAR').exists())


def _png():
    import base64
    import io
    from PIL import Image
    b = io.BytesIO()
    Image.new('RGBA', (40, 20), (11, 118, 168, 255)).save(b, 'PNG')
    return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()


PNG = _png()


class PdfRegistroTests(Base):
    """Respaldo en PDF pedido por la clienta (reunión 10-12-2026) para entregar a las autoridades."""

    def crear_registro(self):
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')
        servicio = Servicio.objects.filter(empresa=self.empresa).first()
        trabajador = servicio.trabajadores.first() if hasattr(servicio, 'trabajadores') else None
        dep, _ = Departamento.objects.get_or_create(empresa=self.empresa, codigo='PREVENCION')
        carpeta, _ = Carpeta.objects.get_or_create(departamento=dep, nombre='Charlas')
        documento = Documento.objects.create(carpeta=carpeta, nombre='Charla', tipo='Registro', fecha_documento=date.today(),
                                             origen=Documento.Origen.FORMATO)
        valores = {'tema': 'Uso de EPP', 'riesgos': 'Golpes <y> caídas', 'medidas': 'Zona segura',
                   'asistentes': [{'trabajador': str(trabajador.pk) if trabajador else 'Juan', 'firma': PNG}],
                   'foto': [PNG, 'data:image/png;base64,roto'], 'firma_supervisor': PNG}
        return Registro.objects.create(formato=formato, version=formato.versiones.order_by('-version').first().version,
                                       empresa=self.empresa, servicio=servicio, usuario=self.cuentas['Supervisor'],
                                       valores=valores, automaticos={}, documento=documento)

    def test_descarga_pdf_del_registro_y_queda_en_bitacora(self):
        r = self.crear_registro()
        self.como('Prevencionista')
        resp = self.client.get(f'/api/registros/{r.pk}/pdf/')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp['Content-Type'], 'application/pdf')
        self.assertTrue(b''.join(resp.streaming_content).startswith(b'%PDF'))
        self.assertIn('SC-PRP-CHA-01', resp['Content-Disposition'])
        self.assertTrue(Bitacora.objects.filter(accion='DESCARGAR_PDF', objeto_id=str(r.pk)).exists())
        # El documento del registro en su carpeta también se descarga como PDF.
        resp = self.client.get(f'/api/documentos/{r.documento_id}/descargar/')
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(b''.join(resp.streaming_content).startswith(b'%PDF'))

    def test_permisos_y_aislamiento(self):
        r = self.crear_registro()
        self.como('Trabajador')
        self.assertEqual(self.client.get(f'/api/registros/{r.pk}/pdf/').status_code, 403)
        self.como('admin')
        self.assertEqual(self.client.get(f'/api/registros/{r.pk}/pdf/').status_code, 200)
        r.empresa = self.otra
        r.save()
        self.como('Prevencionista')
        self.assertEqual(self.client.get(f'/api/registros/{r.pk}/pdf/').status_code, 404)

    def test_pdf_no_muestra_trabajadores_de_otra_empresa(self):
        """RNF_02: aunque un registro traiga el id de un trabajador ajeno, el PDF no revela su nombre ni su RUT."""
        from reportlab import rl_config
        from .models import TrabajadorNomina
        from .pdf_registro import generar_pdf
        ajeno = TrabajadorNomina.objects.create(
            empresa=self.otra, servicio=Servicio.objects.create(empresa=self.otra, nombre='Ajena', fecha_inicio=date.today()),
            nombre='Persona Ajena', rut='9999999-9', cargo='Soldador')
        r = self.crear_registro()
        r.valores['asistentes'].append({'trabajador': str(ajeno.pk), 'firma': PNG})
        r.save()
        compresion = rl_config.pageCompression
        rl_config.pageCompression = 0
        self.addCleanup(setattr, rl_config, 'pageCompression', compresion)
        contenido = generar_pdf(r)
        self.assertIn(b'Montajes Ficticios', contenido)  # el texto del PDF sí es legible sin compresión
        self.assertNotIn(b'Persona Ajena', contenido)
        self.assertNotIn(b'9999999-9', contenido)

    def test_huella_cambia_si_cambian_los_datos(self):
        from .pdf_registro import huella
        r = self.crear_registro()
        antes = huella(r)
        r.valores['tema'] = 'Otro'
        self.assertNotEqual(antes, huella(r))
