"""RF_15 CA3 (HR-41): evaluación, resolución y firmas de una negativa, con su PDF."""
import hashlib

from usuarios.models import Documento

from .integridad import verificar_documento
from .models import AsignacionServicio, Bitacora, Firma, NegativaTarea, Notificacion
from .pdf_negativa import generar_pdf
from .tests import FIRMA, lienzo
from .tests_negativas import FOTO, Preparacion


class ResolucionTests(Preparacion):
    def setUp(self):
        super().setUp()
        r = self.registrar(self.trabajador, evidencias=[{'nombre': 'andamio.png', 'contenido': FOTO}])
        self.negativa = NegativaTarea.objects.get(pk=r.data['id'])
        Notificacion.objects.all().delete()

    def resolver(self, usuario=None, pk=None, **extra):
        self.client.force_authenticate(usuario or self.prev)
        datos = {'evaluacion': 'El andamio no cumple', 'resolucion': 'REANUDADA', 'medidas': 'Instalar barandas',
                 'firma': FIRMA, **extra}
        return self.client.post(f'{self.url}{pk or self.negativa.pk}/resolucion/', datos, format='json')

    def firmar(self, usuario, firma=FIRMA, pk=None):
        self.client.force_authenticate(usuario)
        return self.client.post(f'{self.url}{pk or self.negativa.pk}/firmar/', {'firma': firma}, format='json')

    def firmas(self):
        return {f.campo_id: f for f in Firma.objects.filter(negativa=self.negativa)}

    def avisados(self):
        return {n.usuario: n.mensaje for n in Notificacion.objects.filter(tipo='NEGATIVA')}

    def test_resuelve_con_las_dos_firmas_en_persona(self):
        r = self.resolver(firma_trabajador=FIRMA)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((r.data['estado'], r.data['resolucion'], r.data['medidas'], r.data['firma_trabajador_pendiente']),
                         ('RESUELTA', 'REANUDADA', 'Instalar barandas', False))
        f = self.firmas()
        self.assertEqual((f['prevencionista'].firmante_usuario, f['prevencionista'].identificacion), (self.prev, 'SESION'))
        t = f['trabajador']
        self.assertEqual((t.firmante_nomina, t.firmante_usuario, t.modalidad, t.identificacion, t.capturada_por),
                         (self.ana, None, 'PRESENCIAL', 'SELECCION_NOMINA', self.prev))
        d = NegativaTarea.objects.get().documento
        contenido = d.archivo.read()
        self.assertTrue(contenido.startswith(b'%PDF'))
        self.assertEqual((d.carpeta.nombre, d.servicio, list(d.trabajadores.all()), d.tipo_documento, d.obligatorio, d.hash_sha256),
                         ('Incidentes y hallazgos', self.suya, [self.ana], None, False, hashlib.sha256(contenido).hexdigest()))
        self.assertEqual(r.data['documento_archivo'], f'/api/documentos/{d.pk}/descargar/')
        self.assertTrue(Bitacora.objects.filter(accion='RESOLVER', objeto='negativa_tarea', usuario=self.prev).exists())
        self.assertEqual(Bitacora.objects.filter(accion='FIRMAR').count(), 2)

    def test_el_trabajador_firma_despues_desde_su_cuenta(self):
        r = self.resolver()
        self.assertEqual((r.data['estado'], r.data['firma_trabajador_pendiente'], r.data['documento_archivo']), ('RESUELTA', True, None))
        avisos = self.avisados()
        self.assertEqual(set(avisos), {self.trabajador, self.supervisor})  # el supervisor de la faena se entera
        self.assertIn('Falta tu firma', avisos[self.trabajador])
        self.assertNotIn('Falta tu firma', avisos[self.supervisor])
        self.assertIn('Instalar barandas', avisos[self.supervisor])
        self.client.force_authenticate(self.trabajador)
        self.assertTrue(self.client.get(self.url).data[0]['es_propia'])
        r = self.firmar(self.trabajador)
        self.assertEqual((r.status_code, r.data['firma_trabajador_pendiente']), (200, False))
        t = self.firmas()['trabajador']
        self.assertEqual((t.firmante_usuario, t.firmante_nomina, t.modalidad, t.identificacion), (self.trabajador, self.ana, 'DISTANCIA', 'SESION'))
        self.assertIn('firmó la resolución', self.avisados()[self.prev])
        self.assertEqual(self.client.get(r.data['documento_archivo']).status_code, 200)

    def test_firma_posterior_en_persona_de_un_trabajador_sin_cuenta(self):
        n = self.registrar().data['id']  # Beto no tiene cuenta
        self.assertEqual(self.resolver(pk=n).status_code, 200)
        r = self.firmar(self.prev, pk=n)
        self.assertEqual((r.status_code, r.data['firma_trabajador_pendiente'], r.data['es_propia']), (200, False, False))
        t = Firma.objects.get(negativa_id=n, campo_id='trabajador')
        self.assertEqual((t.firmante_nomina, t.modalidad, t.capturada_por), (self.beto, 'PRESENCIAL', self.prev))

    def test_solo_el_prevencionista_resuelve(self):
        for rol in ('Supervisor', 'Administrador del cliente', 'Trabajador', 'Revisor'):
            self.assertEqual(self.resolver(self.cuentas[rol]).status_code, 403, rol)
        self.assertEqual(self.resolver(self.admin).status_code, 403)
        self.assertEqual(self.resolver(self.cuenta_en(self.otra, 'Prevencionista', '12222222-2')).status_code, 404)
        # Tampoco el prevencionista que se negó.
        de_beto = self.registrar().data['id']
        self.assertEqual(self.resolver(self.cuenta_en(self.empresa, 'Prevencionista', '17777777-7'), pk=de_beto).status_code, 403)
        self.assertEqual(set(NegativaTarea.objects.values_list('estado', flat=True)), {'ABIERTA'})
        self.assertFalse(Firma.objects.exists())

    def test_quien_puede_firmar_por_el_trabajador(self):
        self.assertEqual(self.firmar(self.trabajador).status_code, 409)  # aún abierta
        self.resolver()
        self.assertEqual(self.firmar(self.supervisor).status_code, 403)
        self.assertEqual(self.firmar(self.cuentas['Administrador del cliente']).status_code, 403)
        self.assertEqual(self.firmar(self.cuenta_en(self.empresa, 'Trabajador', '17777777-7')).status_code, 404)
        self.assertEqual(self.firmar(self.cuenta_en(self.otra, 'Prevencionista', '12222222-2')).status_code, 404)
        self.assertEqual(set(self.firmas()), {'prevencionista'})

    def test_un_supervisor_de_la_nomina_ve_y_firma_la_suya(self):
        n = self.registrar().data['id']
        self.resolver(pk=n)
        otro = self.cuenta_en(self.empresa, 'Supervisor', '17777777-7')  # sin faenas asignadas
        self.assertFalse(AsignacionServicio.objects.filter(usuario=otro).exists())
        self.assertEqual(self.ids(otro), [n])
        self.assertEqual(self.firmar(otro, pk=n).status_code, 200)

    def test_una_negativa_resuelta_no_cambia(self):
        self.resolver(firma_trabajador=FIRMA)
        self.assertEqual(self.resolver(resolucion='DETENIDA').status_code, 409)
        self.assertEqual(self.firmar(self.trabajador).status_code, 409)
        self.assertEqual(NegativaTarea.objects.get().resolucion, 'REANUDADA')
        self.assertEqual((Firma.objects.count(), Documento.objects.filter(tipo='Negativa').count()), (2, 1))

    def test_datos_obligatorios(self):
        blanco = lienzo(tinta=False)
        for extra, texto in (({'evaluacion': ' '}, 'evaluación'), ({'resolucion': 'OTRA'}, 'resolución'), ({'resolucion': ['DETENIDA']}, 'resolución'),
                             ({'medidas': ' '}, 'medidas'), ({'evaluacion': 'x' * 5001}, '5000'), ({'firma': None}, 'firma'),
                             ({'firma': blanco}, 'blanco'), ({'firma_trabajador': blanco}, 'blanco')):
            with self.subTest(extra=str(extra)[:40]):
                r = self.resolver(**extra)
                self.assertEqual(r.status_code, 400, r.data)
                self.assertIn(texto, str(r.data['detail']))
        self.assertEqual(NegativaTarea.objects.get().estado, 'ABIERTA')
        self.assertFalse(Firma.objects.exists())
        # Sin medidas, solo si la tarea no se reanuda.
        self.assertEqual(self.resolver(resolucion='DETENIDA', medidas='').status_code, 200)
        self.assertEqual(self.firmar(self.trabajador, blanco).status_code, 400)

    def test_integridad_verificable(self):
        self.resolver(firma_trabajador=FIRMA)
        d = NegativaTarea.objects.get().documento
        v = verificar_documento(d)
        self.assertEqual((v['estado'], v['firmas']), ('INTEGRO', {'revisadas': 2, 'alteradas': []}))
        with open(d.archivo.path, 'ab') as f:
            f.write(b'x')
        self.assertEqual(verificar_documento(d)['estado'], 'ALTERADO')

    def test_el_pdf_admite_textos_largos_y_simbolos(self):
        self.resolver(firma_trabajador=FIRMA)
        n = NegativaTarea.objects.get()
        n.riesgo = n.evaluacion = n.medidas = ('Riesgo <alto> & "crítico" ' * 190)[:5000]
        n.tarea = '<b>&' * 45
        self.assertTrue(generar_pdf(n).startswith(b'%PDF'))
