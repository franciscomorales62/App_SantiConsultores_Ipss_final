"""RF_10 CA1, CA2 y CA5 (HR-18): solicitudes de firma a distancia, por firmantes en orden."""
import hashlib
from datetime import date
from unittest import mock

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core import mail
from django.core.files.base import ContentFile
from django.test import override_settings

from usuarios.models import Carpeta, Departamento, Documento, VinculoEmpresa

from . import solicitudes
from .models import Bitacora, Firma, Notificacion, SolicitudFirma
from .tests import FIRMA
from .tests_ea3 import Base

ORIGINAL = b'%PDF-1.4\n% contrato de prueba\n'
LOCMEM = override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')


@LOCMEM
class SolicitudesFirmaTests(Base):
    def setUp(self):
        super().setUp()
        dep, _ = Departamento.objects.get_or_create(empresa=self.empresa, codigo='RRHH')
        carpeta, _ = Carpeta.objects.get_or_create(departamento=dep, nombre='Contratos')
        self.doc = Documento(carpeta=carpeta, nombre='Contrato de faena', tipo='Contrato', fecha_documento=date.today(),
                             nombre_original='contrato.pdf', tipo_mime='application/pdf',
                             hash_sha256=hashlib.sha256(ORIGINAL).hexdigest())
        self.doc.archivo.save('contrato.pdf', ContentFile(ORIGINAL), save=False)
        self.doc.save()
        self.prev, self.trab = self.cuentas['Prevencionista'], self.cuentas['Trabajador']
        # Con SMTP "configurado" para que los avisos también salgan por correo (backend locmem).
        smtp = mock.patch('operacion.avisos.smtp_disponible', return_value=mail.get_connection())
        smtp.start()
        self.addCleanup(smtp.stop)

    def solicitar(self, firmantes, rol='Supervisor', doc=None):
        self.como(rol)
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(f'/api/documentos/{(doc or self.doc).pk}/solicitudes-firma/',
                                    {'firmantes': [u.pk for u in firmantes], 'mensaje': 'Firmar hoy'}, format='json')

    def accion(self, usuario, pk, que, datos):
        self.client.force_authenticate(usuario)
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(f'/api/solicitudes-firma/{pk}/{que}/', datos, format='json')

    def test_flujo_en_orden_hasta_la_constancia(self):
        r = self.solicitar([self.prev, self.trab])
        self.assertEqual(r.status_code, 201, r.data)
        pk = r.data['id']
        self.assertEqual([(f['orden'], f['estado']) for f in r.data['firmantes']], [(1, 'POR_FIRMAR'), (2, 'ESPERANDO')])
        self.doc.refresh_from_db()
        self.assertEqual(self.doc.estado, 'PENDIENTE')
        # Aviso al primer firmante, en la app y por correo.
        self.assertEqual(list(Notificacion.objects.filter(tipo='FIRMA').values_list('usuario', flat=True)), [self.prev.pk])
        self.assertEqual([m.to for m in mail.outbox], [[self.prev.email]])

        # El segundo no puede firmar antes que el primero.
        r = self.accion(self.trab, pk, 'firmar', {'firma': FIRMA})
        self.assertEqual((r.status_code, r.data['detail']), (409, 'Aún no es tu turno de firmar'))
        self.client.force_authenticate(self.trab)
        self.assertEqual(self.client.get('/api/por-firmar/').data, [])

        r = self.accion(self.prev, pk, 'firmar', {'firma': FIRMA})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((r.data['estado'], [f['estado'] for f in r.data['firmantes']]),
                         ('EN_CURSO', ['FIRMADO', 'POR_FIRMAR']))
        self.client.force_authenticate(self.trab)
        bandeja = self.client.get('/api/por-firmar/').data
        self.assertEqual([s['id'] for s in bandeja], [pk])
        # El trabajador no ve el contrato en Documentos, pero puede descargarlo para firmarlo.
        self.assertEqual(self.client.get(bandeja[0]['archivo']).status_code, 200)

        r = self.accion(self.trab, pk, 'firmar', {'firma': FIRMA})
        self.assertEqual((r.status_code, r.data['estado']), (200, 'COMPLETADA'))
        s = SolicitudFirma.objects.get(pk=pk)
        firmas = list(Firma.objects.filter(solicitud=s).order_by('id'))
        self.assertEqual([(f.firmante_usuario, f.modalidad, f.identificacion) for f in firmas],
                         [(self.prev, 'DISTANCIA', 'SESION'), (self.trab, 'DISTANCIA', 'SESION')])
        # El documento sale de PENDIENTE; su archivo original no cambia.
        self.doc.refresh_from_db()
        self.assertEqual(self.doc.estado, 'VIGENTE')
        self.assertEqual(self.doc.archivo.read(), ORIGINAL)
        # Constancia: guardada, con su hash, y con el SHA-256 del original y los firmantes.
        contenido = s.constancia.read()
        self.assertEqual(hashlib.sha256(contenido).hexdigest(), s.constancia_sha256)
        self.assertEqual(s.documento_sha256, hashlib.sha256(ORIGINAL).hexdigest())
        with mock.patch.object(solicitudes, 'Paragraph', wraps=solicitudes.Paragraph) as parrafo:
            solicitudes.generar_constancia(s)
        texto = ' '.join(str(c.args[0]) for c in parrafo.call_args_list if c.args)
        self.assertIn(s.documento_sha256, texto)
        self.assertIn('Prevencionista Prueba', texto)
        self.assertIn('identificado por su sesión', texto)
        # Se descarga desde el documento (CA5) y el creador recibe el aviso de término.
        self.como('Supervisor')
        r = self.client.get(f'/api/documentos/{self.doc.pk}/solicitudes-firma/')
        self.assertEqual(r.data[0]['constancia'], f'/api/solicitudes-firma/{pk}/constancia/')
        self.assertEqual(b''.join(self.client.get(r.data[0]['constancia']).streaming_content), contenido)
        self.assertTrue(Notificacion.objects.filter(usuario=self.cuentas['Supervisor'], tipo='FIRMA').exists())
        acciones = set(Bitacora.objects.filter(objeto__in=('solicitud_firma', 'firma')).values_list('accion', flat=True))
        self.assertEqual(acciones, {'SOLICITAR_FIRMA', 'FIRMAR', 'FIRMAS_COMPLETAS'})

    def test_firmantes_de_otra_empresa_o_inactivos_se_rechazan(self):
        ajeno = get_user_model().objects.create_user('ajeno', email='ajeno@otra.test')
        ajeno.groups.add(Group.objects.get(name='Prevencionista'))
        VinculoEmpresa.objects.create(usuario=ajeno, empresa=self.otra, rut='15555555-5', correo=ajeno.email)
        inactivo = get_user_model().objects.create_user('inactivo', is_active=False)
        VinculoEmpresa.objects.create(usuario=inactivo, empresa=self.empresa, rut='16666666-6', correo='i@op.test')
        for firmantes in ([ajeno], [self.prev, inactivo], [self.admin]):
            r = self.solicitar(firmantes)
            self.assertEqual(r.status_code, 400)
            self.assertIn('cuentas activas de la empresa', r.data['detail'])
        self.assertEqual(self.solicitar([self.prev, self.prev]).status_code, 400)
        self.assertFalse(SolicitudFirma.objects.exists())
        # Los firmantes posibles son solo de la empresa.
        self.como('Supervisor')
        ids = {c['id'] for c in self.client.get(f'/api/documentos/{self.doc.pk}/firmantes-posibles/').data}
        self.assertIn(self.trab.pk, ids)
        self.assertNotIn(ajeno.pk, ids)

    def test_firma_vacia_rechazo_y_anulacion(self):
        pk = self.solicitar([self.prev]).data['id']
        for datos in ({}, {'firma': 'data:image/png;base64,AAAA'}):
            self.assertEqual(self.accion(self.prev, pk, 'firmar', datos).status_code, 400)
        self.assertEqual(self.accion(self.prev, pk, 'rechazar', {}).status_code, 400)
        r = self.accion(self.prev, pk, 'rechazar', {'motivo': 'El RUT está mal'})
        self.assertEqual((r.status_code, r.data['estado'], r.data['motivo']), (200, 'RECHAZADA', 'El RUT está mal'))
        self.doc.refresh_from_db()
        self.assertEqual(self.doc.estado, 'VIGENTE')
        self.assertEqual(self.accion(self.prev, pk, 'firmar', {'firma': FIRMA}).status_code, 409)
        # Una nueva solicitud; otro rol no la anula, quien la creó sí.
        pk = self.solicitar([self.prev]).data['id']
        self.assertEqual(self.solicitar([self.trab]).status_code, 409)  # ya hay una abierta
        self.assertEqual(self.accion(self.prev, pk, 'anular', {}).status_code, 403)
        r = self.accion(self.cuentas['Supervisor'], pk, 'anular', {'motivo': 'Cambió el contrato'})
        self.assertEqual((r.status_code, r.data['estado']), (200, 'ANULADA'))
        self.client.force_authenticate(self.prev)
        self.assertEqual(self.client.get('/api/por-firmar/').data, [])

    def test_roles_y_aislamiento(self):
        for rol in ('Trabajador', 'Revisor'):
            self.assertEqual(self.solicitar([self.prev], rol=rol).status_code, 403)
        pk = self.solicitar([self.prev]).data['id']
        # Un usuario de otra empresa no ve ni firma la solicitud.
        ajeno = get_user_model().objects.create_user('ajeno2')
        ajeno.groups.add(Group.objects.get(name='Prevencionista'))
        VinculoEmpresa.objects.create(usuario=ajeno, empresa=self.otra, rut='17777777-7', correo='a2@otra.test')
        self.assertEqual(self.accion(ajeno, pk, 'firmar', {'firma': FIRMA}).status_code, 404)
        self.assertEqual(self.accion(ajeno, pk, 'anular', {}).status_code, 404)
        self.assertEqual(self.client.get(f'/api/documentos/{self.doc.pk}/solicitudes-firma/').status_code, 404)
        self.assertEqual(self.client.get(f'/api/documentos/{self.doc.pk}/descargar/').status_code, 404)
        self.assertEqual(self.client.get('/api/por-firmar/').data, [])
        self.assertEqual(self.client.get('/api/solicitudes-firma/').data, [])
        # Las enviadas: solo las propias.
        self.como('Supervisor')
        self.assertEqual([s['id'] for s in self.client.get('/api/solicitudes-firma/?estado=PENDIENTE').data], [pk])
        self.como('Prevencionista')
        self.assertEqual(self.client.get('/api/solicitudes-firma/').data, [])

    def test_documento_sin_archivo_o_de_registro(self):
        sin_archivo = Documento.objects.create(carpeta=self.doc.carpeta, nombre='Vacío', tipo='x',
                                               fecha_documento=date.today())
        self.assertEqual(self.solicitar([self.prev], doc=sin_archivo).status_code, 400)
        Documento.objects.filter(pk=self.doc.pk).update(origen=Documento.Origen.FORMATO)
        self.assertEqual(self.solicitar([self.prev]).status_code, 409)
