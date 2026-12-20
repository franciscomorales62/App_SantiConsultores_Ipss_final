"""RF_08 CA4 (HR-13): el registro completado se guarda como PDF en su carpeta, con su faena y sus trabajadores."""
import hashlib
from unittest import mock

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group

from usuarios.models import Documento, VinculoEmpresa

from . import pdf_registro, tests_ea3
from .models import AsignacionServicio, Bitacora, Formato, Registro, Servicio, TrabajadorNomina
from .tests import FIRMA, PNG
from .tests_ea3 import Base


def sha(contenido):
    return hashlib.sha256(contenido).hexdigest()


class PdfGuardadoTests(Base):
    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.get_or_create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        self.ana = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Ana Díaz',
                                                   rut='11111111-1', cargo='Rigger')
        self.formato = Formato.objects.get(codigo='SC-PRP-CHA-01')

    def enviar(self):
        self.como('Supervisor')
        r = self.client.post('/api/registros/', {
            'formato_id': self.formato.pk, 'version': 1, 'empresa_id': self.empresa.pk, 'servicio_id': self.faena.pk,
            'automaticos': {}, 'valores': {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': str(self.ana.pk),
                                                                                  'firma': FIRMA}],
                                           'foto': [PNG], 'firma_supervisor': FIRMA}}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return Registro.objects.get(pk=r.data['id'])

    def guardado(self, documento):
        with documento.archivo.open('rb') as f:
            return f.read()

    def descargar(self, url):
        r = self.client.get(url)
        self.assertEqual(r.status_code, 200)
        return r, b''.join(r.streaming_content)

    def test_al_enviar_queda_el_pdf_con_su_hash_faena_y_trabajadores(self):
        registro = self.enviar()
        doc = Documento.objects.get(pk=registro.documento_id)
        contenido = self.guardado(doc)
        self.assertTrue(contenido.startswith(b'%PDF'))
        self.assertEqual(doc.hash_sha256, sha(contenido))
        self.assertEqual((doc.tipo_mime, doc.tamano_bytes), ('application/pdf', len(contenido)))
        self.assertTrue(doc.nombre_original.startswith('SC-PRP-CHA-01_') and doc.nombre_original.endswith('.pdf'))
        self.assertEqual((doc.servicio_id, set(doc.trabajadores.all()), doc.trabajador),
                         (self.faena.pk, {self.ana}, 'Ana Díaz'))  # ya no el nombre de quien lo envió (H-17)
        self.assertEqual((doc.tipo_documento_id, doc.estado, doc.origen),
                         (self.formato.tipo_documento_id, Documento.Estado.PENDIENTE, Documento.Origen.FORMATO))
        # Las dos descargas entregan el mismo PDF guardado, byte a byte.
        self.como('Prevencionista')
        _, por_documento = self.descargar(f'/api/documentos/{doc.pk}/descargar/')
        respuesta, por_registro = self.descargar(f'/api/registros/{registro.pk}/pdf/')
        self.assertEqual((sha(por_documento), sha(por_registro)), (doc.hash_sha256, doc.hash_sha256))
        self.assertEqual(respuesta['Content-Type'], 'application/pdf')
        # El trabajador del registro lo descarga desde su sección Documentos.
        self.ana.rut = self.cuentas['Trabajador'].vinculo_empresa.rut  # la cuenta se vincula a la ficha por RUT (HR-04)
        self.ana.save()
        self.como('Trabajador')
        self.assertEqual(sha(self.descargar(f'/api/documentos/{doc.pk}/descargar/')[1]), doc.hash_sha256)

    def test_al_aprobar_se_regenera_con_la_validacion(self):
        registro = self.enviar()
        doc = Documento.objects.get(pk=registro.documento_id)
        hash_pdf, archivo_antes, huella_registro = doc.hash_sha256, doc.archivo.name, registro.hash_sha256
        self.como('Prevencionista')
        with mock.patch.object(pdf_registro, 'Table', wraps=pdf_registro.Table) as tabla, \
                self.captureOnCommitCallbacks(execute=True):
            r = self.client.post(f'/api/registros/{registro.pk}/validacion/', {'estado': 'APROBADO'})
        self.assertEqual(r.status_code, 200, r.data)
        textos = [getattr(fila[0], 'text', fila[0]) for llamada in tabla.call_args_list for fila in llamada.args[0]]
        self.assertIn('<b>Validado por</b>', textos)
        doc.refresh_from_db()
        registro.refresh_from_db()
        self.assertEqual(doc.estado, Documento.Estado.VIGENTE)
        self.assertNotEqual(doc.hash_sha256, hash_pdf)
        self.assertEqual(doc.hash_sha256, sha(self.guardado(doc)))
        self.assertEqual(registro.hash_sha256, huella_registro)  # la huella de los datos no cambia
        self.assertFalse(doc.archivo.storage.exists(archivo_antes))  # el PDF anterior se reemplazó
        detalle = Bitacora.objects.get(accion='REGENERAR_PDF', objeto_id=str(doc.pk)).detalle
        self.assertIn(hash_pdf, detalle)
        self.assertIn(doc.hash_sha256, detalle)
        self.assertEqual(doc.historial_estados.first().proceso, 'PDF regenerado con la validación')

    def test_un_registro_anterior_sin_archivo_lo_guarda_al_descargar(self):
        registro = tests_ea3.PdfRegistroTests.crear_registro(self)
        doc = registro.documento
        self.assertFalse(doc.archivo)
        self.como('Prevencionista')
        contenido = self.descargar(f'/api/documentos/{doc.pk}/descargar/')[1]
        doc.refresh_from_db()
        self.assertTrue(doc.archivo)
        self.assertEqual(doc.hash_sha256, sha(contenido))
        # La segunda descarga entrega el mismo archivo: no se vuelve a generar.
        self.assertEqual(sha(self.descargar(f'/api/registros/{registro.pk}/pdf/')[1]), doc.hash_sha256)

    def test_aislamiento(self):
        registro = self.enviar()
        otra = Servicio.objects.create(empresa=self.empresa, nombre='Otra faena', fecha_inicio=self.faena.fecha_inicio)
        AsignacionServicio.objects.filter(usuario=self.cuentas['Supervisor']).update(servicio=otra)
        ajeno = get_user_model().objects.create_user('ajeno13', email='ajeno13@op.test')
        ajeno.groups.add(Group.objects.get(name='Administrador del cliente'))
        VinculoEmpresa.objects.create(usuario=ajeno, empresa=self.otra, rut='19999999-9', correo=ajeno.email)
        self.client.force_authenticate(ajeno)
        for url in (f'/api/documentos/{registro.documento_id}/descargar/', f'/api/registros/{registro.pk}/pdf/'):
            self.assertEqual(self.client.get(url).status_code, 404)
        # El supervisor que ya no tiene la faena no lo descarga (salvo el registro que él envió).
        self.como('Supervisor')
        self.assertEqual(self.client.get(f'/api/documentos/{registro.documento_id}/descargar/').status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'/api/documentos/{registro.documento_id}/descargar/').status_code, 401)
