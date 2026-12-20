"""RF_08 CA5 (HR-14): resultado de aptitud calculado en el servidor y aviso de AST NO APTO al prevencionista."""
from unittest import mock

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core import mail
from django.test import override_settings

from usuarios.models import VinculoEmpresa

from .models import AsignacionServicio, Bitacora, Formato, Notificacion, Registro, Servicio, TrabajadorNomina
from .reglas import PREGUNTA_APTITUD, evalua_aptitud, resultado_registro
from .tests import FIRMA, PNG
from .tests_ea3 import Base

OTRO_CRITICO = 'EPP certificado, en buen estado y adecuado al riesgo'


def valores_de(campos, trabajador_id, respuestas=None):
    """Valores válidos para cualquier formato; `respuestas` cambia ítems Sí/No/N.A. (por defecto todos SI)."""
    valores = {}

    def valor(c):
        tipo = c.get('tipo')
        if tipo == 'lista':
            return c['opciones'][0]
        if tipo == 'checklist':
            return [c['opciones'][0]]
        if tipo == 'trabajador':
            return str(trabajador_id)
        if tipo == 'firma':
            return FIRMA
        if tipo == 'foto':
            return [PNG]
        if tipo == 'numero':
            return c.get('min') or 1
        return 'texto'

    for c in campos:
        if c['tipo'] == 'tabla':
            valores[c['id']] = [{col['id']: valor(col) for col in c['columnas']}]
        elif c['tipo'] == 'sna':
            valores[c['id']] = {**{i: 'SI' for i in c['items']}, **(respuestas or {})}
            if 'NO' in (respuestas or {}).values():
                valores[f'{c["id"]}__obs'] = 'Se detiene la tarea'
                valores[f'{c["id"]}__fotos'] = [PNG]
        elif c['tipo'] not in ('titulo', 'seccion'):
            valores[c['id']] = valor(c)
    return valores


class NoAptoTests(Base):
    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.get_or_create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        self.ana = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Ana Díaz',
                                                   rut='11111111-1', cargo='Rigger')
        self.prev = self.cuentas['Prevencionista']
        # Un prevencionista de otra empresa no debe recibir el aviso.
        self.prev_otra = get_user_model().objects.create_user('prev_otra', email='prev_otra@op.test')
        self.prev_otra.groups.add(Group.objects.get(name='Prevencionista'))
        VinculoEmpresa.objects.create(usuario=self.prev_otra, empresa=self.otra, rut='18888888-8',
                                      correo=self.prev_otra.email)
        mail.outbox = []

    def enviar(self, codigo, respuestas=None, automaticos=None):
        formato = Formato.objects.get(codigo=codigo)
        version = formato.versiones.order_by('-version').first()
        self.como('Supervisor')
        with self.captureOnCommitCallbacks(execute=True):
            r = self.client.post('/api/registros/', {
                'formato_id': formato.pk, 'version': version.version, 'empresa_id': self.empresa.pk,
                'servicio_id': self.faena.pk, 'automaticos': automaticos or {},
                'valores': valores_de(version.campos, self.ana.pk, respuestas)}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return Registro.objects.get(pk=r.data['id'])

    def test_la_aptitud_en_no_da_no_apto_en_el_servidor_aunque_el_cliente_diga_apto(self):
        r = self.enviar('SC-PRP-AST-01', {PREGUNTA_APTITUD: 'NO'},
                        automaticos={'resultado': 'APTO', 'criticos_en_no': []})
        self.assertEqual((r.automaticos['resultado'], r.automaticos['criticos_en_no']), ('NO_APTO', [PREGUNTA_APTITUD]))
        avisos = Notificacion.objects.filter(registro=r)
        self.assertEqual([n.usuario for n in avisos], [self.prev])  # solo el de su empresa
        mensaje = avisos.get().mensaje
        for texto in ('AST NO APTO', self.faena.nombre, 'fatiga, alcohol o drogas', PREGUNTA_APTITUD,
                      self.cuentas['Supervisor'].first_name):
            self.assertIn(texto, mensaje)
        self.assertTrue(Bitacora.objects.filter(accion='NO_APTO', objeto_id=str(r.pk)).exists())
        # Sin SMTP configurado en pruebas se usa locmem: el correo le llega al prevencionista.
        self.assertEqual([m.to for m in mail.outbox], [[self.prev.email]])
        self.assertIn('AST NO APTO', mail.outbox[0].subject)
        # La huella del registro cubre el resultado calculado por el servidor.
        from .pdf_registro import verificar
        self.assertTrue(verificar(r)[0])

    def test_otro_critico_en_no_tambien_detiene_el_ast_sin_destacar_aptitud(self):
        r = self.enviar('SC-PRP-AST-01', {OTRO_CRITICO: 'NO', PREGUNTA_APTITUD: 'NA'})
        self.assertEqual(r.automaticos['resultado'], 'NO_APTO')
        self.assertNotIn('fatiga', Notificacion.objects.get(registro=r).mensaje)

    def test_un_ast_apto_no_avisa(self):
        r = self.enviar('SC-PRP-AST-01')
        self.assertEqual((r.automaticos['resultado'], r.automaticos['criticos_en_no']), ('APTO', []))
        self.assertFalse(Notificacion.objects.exists())
        self.assertEqual(mail.outbox, [])

    def test_el_checklist_de_esmeril_calcula_su_resultado_pero_no_avisa(self):
        formato = Formato.objects.get(codigo='SC-PRP-CHK-01')
        campo = next(c for c in formato.versiones.order_by('-version').first().campos if c['tipo'] == 'sna')
        no_critico = next(i for i in campo['items'] if i not in campo['criticos'])
        r = self.enviar('SC-PRP-CHK-01', {campo['criticos'][0]: 'NO'})
        self.assertEqual(r.automaticos['resultado'], 'NO_APTO')
        self.assertFalse(Notificacion.objects.exists())
        self.assertEqual(self.enviar('SC-PRP-CHK-01', {no_critico: 'NO'}).automaticos['resultado'], 'OBS')
        # Un formato sin campos Sí/No/N.A. no lleva resultado.
        charla = Formato.objects.get(codigo='SC-PRP-CHA-01').versiones.order_by('-version').first()
        self.assertEqual(resultado_registro(charla.campos, {}), (None, []))
        self.assertFalse(evalua_aptitud([campo]))

    @override_settings(EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend')
    def test_sin_smtp_el_aviso_queda_en_la_app(self):
        with mock.patch.dict('os.environ', {'SANTIAPP_SMTP_HOST': ''}), self.assertLogs('operacion.notificaciones', 'WARNING'):
            r = self.enviar('SC-PRP-AST-01', {PREGUNTA_APTITUD: 'NO'})
        self.assertTrue(Notificacion.objects.filter(registro=r, usuario=self.prev).exists())
        self.assertTrue(Bitacora.objects.filter(objeto='correo', detalle__contains='no está configurado').exists())

    def test_notificaciones_propias_y_marcar_leida(self):
        r = self.enviar('SC-PRP-AST-01', {PREGUNTA_APTITUD: 'NO'})
        aviso = Notificacion.objects.get(registro=r)
        self.como('Prevencionista')
        lista = self.client.get('/api/notificaciones/').data
        self.assertEqual([(n['id'], n['tipo'], n['leida'], n['registro_id']) for n in lista],
                         [(aviso.pk, 'NO_APTO', False, r.pk)])
        self.assertTrue(self.client.post(f'/api/notificaciones/{aviso.pk}/leida/').data['leida'])
        aviso.refresh_from_db()
        self.assertTrue(aviso.leida)
        # Aislamiento: nadie más ve ni marca el aviso ajeno.
        for rol in ('Supervisor', 'Administrador del cliente'):
            self.como(rol)
            self.assertEqual(self.client.get('/api/notificaciones/').data, [])
            self.assertEqual(self.client.post(f'/api/notificaciones/{aviso.pk}/leida/').status_code, 404)
        self.client.force_authenticate(self.prev_otra)
        self.assertEqual(self.client.post(f'/api/notificaciones/{aviso.pk}/leida/').status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get('/api/notificaciones/').status_code, 401)

    def test_registros_anteriores_sin_resultado_siguen_funcionando(self):
        r = self.enviar('SC-PRP-AST-01')
        automaticos = dict(r.automaticos)
        automaticos.pop('resultado')
        automaticos.pop('criticos_en_no')
        Registro.objects.filter(pk=r.pk).update(automaticos=automaticos)
        self.como('Prevencionista')
        self.assertEqual(self.client.get('/api/registros/').status_code, 200)
        self.assertEqual(self.client.get(f'/api/registros/{r.pk}/pdf/').status_code, 200)
        self.assertEqual(self.client.post(f'/api/registros/{r.pk}/validacion/', {'estado': 'APROBADO'}).status_code, 200)
