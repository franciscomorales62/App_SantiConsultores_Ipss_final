"""RF_10 CA5 y CA6, RNF_03 (HR-20): verificar la integridad de documentos, registros y constancias de firma."""
import hashlib
from datetime import date
from unittest import mock

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core import mail
from django.core.files.base import ContentFile

from usuarios.models import Carpeta, Departamento, Documento, VinculoEmpresa

from . import solicitudes
from .integridad import verificar_firmas
from .models import Bitacora, Firma, Registro, SolicitudFirma
from .reglas import FIRMA_PENDIENTE
from .tests import FIRMA
from .tests_ea3 import Base
from . import tests_firma_posterior as posterior

ORIGINAL = b'%PDF-1.4\n% certificado de prueba\n'


class IntegridadDocumentoTests(Base):
    def setUp(self):
        super().setUp()
        dep, _ = Departamento.objects.get_or_create(empresa=self.empresa, codigo='RRHH')
        self.carpeta, _ = Carpeta.objects.get_or_create(departamento=dep, nombre='Certificados')
        self.doc = self.cargar('Certificado de altura', ORIGINAL)
        smtp = mock.patch('operacion.avisos.smtp_disponible', return_value=mail.get_connection())
        smtp.start()
        self.addCleanup(smtp.stop)

    def cargar(self, nombre, contenido, huella=True):
        d = Documento(carpeta=self.carpeta, nombre=nombre, tipo='Certificado', fecha_documento=date.today(),
                      nombre_original='c.pdf', tipo_mime='application/pdf',
                      hash_sha256=hashlib.sha256(contenido).hexdigest() if huella else '')
        d.archivo.save('c.pdf', ContentFile(contenido), save=False)
        d.save()
        return d

    def verificar(self, doc, rol='Prevencionista'):
        self.como(rol)
        return self.client.get(f'/api/documentos/{doc.pk}/verificar/')

    def test_integro_y_alterado_en_disco(self):
        r = self.verificar(self.doc)
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data['estado'], r.data['integro']), ('INTEGRO', True))
        self.assertEqual(r.data['hash_actual'], hashlib.sha256(ORIGINAL).hexdigest())
        self.assertTrue(Bitacora.objects.filter(accion='VERIFICAR', objeto='documento', objeto_id=str(self.doc.pk),
                                                detalle__endswith='INTEGRO').exists())
        # Alguien cambia el archivo en el almacenamiento.
        with open(self.doc.archivo.path, 'wb') as f:
            f.write(ORIGINAL + b'% alterado\n')
        r = self.verificar(self.doc)
        self.assertEqual((r.data['estado'], r.data['integro']), ('ALTERADO', False))
        self.assertNotEqual(r.data['hash_actual'], r.data['hash_registrado'])
        # O lo borra.
        self.doc.archivo.storage.delete(self.doc.archivo.name)
        r = self.verificar(self.doc)
        self.assertEqual((r.data['estado'], r.data['hash_actual']), ('ALTERADO', None))

    def test_sin_huella_o_sin_archivo(self):
        sin_huella = self.cargar('Antiguo', b'viejo', huella=False)
        self.assertEqual(self.verificar(sin_huella).data['estado'], 'SIN_HUELLA')
        vacio = Documento.objects.create(carpeta=self.carpeta, nombre='Requisito', tipo='x', fecha_documento=date.today())
        r = self.verificar(vacio)
        self.assertEqual((r.data['estado'], r.data['integro']), ('SIN_ARCHIVO', False))

    def test_aislamiento(self):
        ajeno = get_user_model().objects.create_user('ajeno_int')
        ajeno.groups.add(Group.objects.get(name='Prevencionista'))
        VinculoEmpresa.objects.create(usuario=ajeno, empresa=self.otra, rut='17777777-7', correo='ai@otra.test')
        self.client.force_authenticate(ajeno)
        self.assertEqual(self.client.get(f'/api/documentos/{self.doc.pk}/verificar/').status_code, 404)
        # El trabajador solo ve sus propios documentos.
        self.assertEqual(self.verificar(self.doc, 'Trabajador').status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'/api/documentos/{self.doc.pk}/verificar/').status_code, 401)

    def test_constancia_de_firma(self):
        s = solicitudes.crear(self.doc, self.empresa, self.cuentas['Supervisor'], [self.cuentas['Prevencionista'].pk])
        f = s.firmantes.get()
        solicitudes.firmar(f, FIRMA)
        s.refresh_from_db()
        r = self.verificar(self.doc)
        self.assertEqual(r.data['estado'], 'INTEGRO')
        self.assertEqual([(c['solicitud_id'], c['estado']) for c in r.data['constancias']], [(s.pk, 'INTEGRO')])
        self.assertEqual(r.data['firmas'], {'revisadas': 1, 'alteradas': []})
        with open(s.constancia.path, 'ab') as a:
            a.write(b'%')
        r = self.verificar(self.doc)
        self.assertEqual((r.data['estado'], r.data['constancias'][0]['estado']), ('ALTERADO', 'ALTERADO'))

    def test_firma_con_imagen_cambiada(self):
        # La base de datos impide cambiar una Firma; esto prueba la comparación por si se hiciera por fuera.
        self.assertEqual(verificar_firmas([Firma(imagen=FIRMA, imagen_sha256='0' * 64)])['alteradas'], [None])


class IntegridadRegistroTests(posterior.FirmaPosteriorTests):
    """El documento de un registro: su PDF guardado y la huella de los datos del registro."""
    # Solo las pruebas de esta clase (no se repiten las de la clase base).
    test_flujo_completo_firma_desde_su_sesion = test_la_alteracion_se_sigue_detectando = None
    test_sin_cuenta_o_fuera_de_una_fila_se_rechaza = test_rechazar_el_registro_anula_la_firma_pendiente = None

    def test_registro_alterado(self):
        pk = self.enviar([{'trabajador': str(self.ana.pk), 'firma': FIRMA_PENDIENTE}]).data['id']
        doc = Registro.objects.get(pk=pk).documento
        self.como('Prevencionista')
        r = self.client.get(f'/api/documentos/{doc.pk}/verificar/')
        self.assertEqual((r.data['estado'], r.data['registro']['estado']), ('INTEGRO', 'INTEGRO'))
        # Con la firma posterior sigue íntegro (la huella y el PDF se actualizan juntos).
        s = SolicitudFirma.objects.get(registro_id=pk)
        self.client.force_authenticate(self.cuenta_ana)
        with self.captureOnCommitCallbacks(execute=True):
            self.client.post(f'/api/solicitudes-firma/{s.pk}/firmar/', {'firma': FIRMA}, format='json')
        self.como('Prevencionista')
        self.assertEqual(self.client.get(f'/api/documentos/{doc.pk}/verificar/').data['estado'], 'INTEGRO')
        # Alterar los valores en la base de datos se detecta.
        registro = Registro.objects.get(pk=pk)
        Registro.objects.filter(pk=pk).update(valores={**registro.valores, 'observaciones': 'alterado'})
        r = self.client.get(f'/api/documentos/{doc.pk}/verificar/')
        self.assertEqual((r.data['estado'], r.data['registro']['estado']), ('ALTERADO', 'ALTERADO'))
        self.assertFalse(self.client.get(f'/api/registros/{pk}/verificar/').data['integro'])
