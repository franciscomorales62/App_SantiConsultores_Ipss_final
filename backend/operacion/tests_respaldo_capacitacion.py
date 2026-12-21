"""RF_09 CA4 (HR-39): firmas de la capacitación y PDF de respaldo de cada trabajador."""
import base64
import hashlib

from usuarios.models import Documento

from .api_capacitaciones import documento_de_asistente
from .integridad import verificar_documento
from .models import AsistenteCapacitacion, Bitacora, Firma, HistorialEstadoDocumento, RealizacionCapacitacion
from .pdf_capacitacion import generar_pdf
from .tests import FIRMA, lienzo
from .tests_realizacion_capacitacion import BIEN, UNA_MAL, Preparacion

SHA_FIRMA = hashlib.sha256(base64.b64decode(FIRMA.split(',')[1])).hexdigest()


class RespaldoTests(Preparacion):
    def respondida(self, respuestas=BIEN):
        self.registrar()
        r = self.responder(respuestas)
        self.assertEqual(r.status_code, 200, r.data)
        return r, AsistenteCapacitacion.objects.filter(trabajador=self.con_cuenta).latest('id')

    def test_la_firma_es_obligatoria_y_con_trazo(self):
        for mala in (None, '', 'Juan', lienzo(tinta=False)):
            with self.subTest(mala=str(mala)[:20]):
                self.assertEqual(self.registrar(firma=mala).status_code, 400)
        self.assertFalse(RealizacionCapacitacion.objects.exists())
        self.registrar()
        for mala in (None, lienzo(tinta=False)):
            self.assertEqual(self.responder(BIEN, firma=mala).status_code, 400)
        a = AsistenteCapacitacion.objects.get(trabajador=self.con_cuenta)
        self.assertEqual((a.resultado, a.documento), ('PENDIENTE', None))
        self.assertFalse(Documento.objects.filter(tipo='Capacitación').exists())

    def test_guarda_un_pdf_por_trabajador_en_su_carpeta(self):
        r, a = self.respondida()
        d = a.documento
        self.assertEqual((d.carpeta.nombre, d.carpeta.departamento.empresa, d.servicio, list(d.trabajadores.all())),
                         ('Capacitación', self.empresa, self.suya, [self.con_cuenta]))
        contenido = d.archivo.read()
        self.assertTrue(contenido.startswith(b'%PDF'))
        self.assertEqual((d.hash_sha256, d.tipo_mime, d.estado),
                         (hashlib.sha256(contenido).hexdigest(), 'application/pdf', 'VIGENTE'))
        self.assertTrue(HistorialEstadoDocumento.objects.filter(documento_id=d.pk).exists())
        # Sin tipo del catálogo: no da por cumplido un documento requerido.
        self.assertIsNone(d.tipo_documento)
        self.assertEqual(r.data['documento_archivo'], f'/api/documentos/{d.pk}/descargar/')
        self.assertIsNone(AsistenteCapacitacion.objects.get(trabajador=self.sin_cuenta).documento)
        self.como('Supervisor')
        self.assertEqual([x['documento_archivo'] for x in self.client.get(self.url).data[0]['asistentes']],
                         [f'/api/documentos/{d.pk}/descargar/', None])

    def test_constancia_de_las_dos_firmas(self):
        _, a = self.respondida(UNA_MAL)
        firmas = {f.campo_id: f for f in Firma.objects.filter(realizacion=a.realizacion)}
        self.assertEqual(set(firmas), {'realizador', 'asistente'})
        realizador, trabajador = firmas['realizador'], firmas['asistente']
        self.assertEqual((realizador.firmante_usuario, realizador.modalidad, realizador.imagen_sha256),
                         (self.supervisor, 'PRESENCIAL', SHA_FIRMA))
        self.assertEqual((trabajador.firmante_usuario, trabajador.firmante_nomina, trabajador.modalidad, trabajador.documento),
                         (self.trabajador, self.con_cuenta, 'DISTANCIA', a.documento))
        self.assertEqual({f.identificacion for f in firmas.values()}, {'SESION'})
        self.assertEqual(Bitacora.objects.filter(accion='FIRMAR', objeto='firma').count(), 2)

    def test_integridad_verificable(self):
        _, a = self.respondida()
        v = verificar_documento(a.documento)
        self.assertEqual((v['estado'], v['firmas']), ('INTEGRO', {'revisadas': 2, 'alteradas': []}))
        with open(a.documento.archivo.path, 'ab') as f:
            f.write(b'x')
        self.assertEqual(verificar_documento(a.documento)['estado'], 'ALTERADO')

    def test_visible_solo_para_quien_corresponde(self):
        _, a = self.respondida()
        ruta = f'/api/documentos/{a.documento_id}/descargar/'
        self.client.force_authenticate(self.trabajador)
        self.assertIn(a.documento_id, [d['id'] for d in self.client.get('/api/documentos/').data])
        self.assertEqual(self.client.get(ruta).status_code, 200)
        otro = self.cuenta_en(self.empresa, 'Trabajador', '17777777-7')  # asistió, pero el PDF no es suyo
        ajeno = self.cuenta_en(self.otra, 'Prevencionista', '12222222-2')
        for usuario in (otro, ajeno):
            self.client.force_authenticate(usuario)
            self.assertEqual(self.client.get(ruta).status_code, 404)
            self.assertIsNone(documento_de_asistente(usuario, a.documento_id))
        self.como('Prevencionista')
        self.assertEqual(self.client.get(ruta).status_code, 200)

    def test_el_pdf_admite_textos_largos_y_simbolos(self):
        _, a = self.respondida()
        r = a.realizacion
        r.contenido = '\n'.join(['Riesgo <alto> & "crítico" ' * 40] * 60)
        r.preguntas = [{'enunciado': 'E<b>' * 120, 'opciones': ['O&' * 150] * 6, 'correcta': 0}] * 50
        a.respuestas = [5] * 50
        self.assertTrue(generar_pdf(a).startswith(b'%PDF'))
