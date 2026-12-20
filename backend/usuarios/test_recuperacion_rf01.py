import os
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import ClaveInicial, Empresa, IntentosAcceso, VinculoEmpresa


@override_settings(
    EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
    CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache',
                        'LOCATION': 'santiapp-pruebas-recuperacion'}},
    SANTIAPP_PUBLIC_URL='https://santiapp.example.test/',
)
class RecuperacionRF01Tests(APITestCase):
    pedir = '/api/auth/recuperar/'
    confirmar = '/api/auth/restablecer/'
    verificar = '/api/auth/verificar-restablecimiento/'
    anterior = 'Clave-anterior-713!qx'
    nueva = 'Clave-recuperada-962!qx'

    def setUp(self):
        cache.clear()
        variables = patch.dict(os.environ, SANTIAPP_PUBLIC_URL='', SANTIAPP_SMTP_HOST='')
        variables.start()
        self.addCleanup(variables.stop)
        self.addCleanup(cache.clear)
        self.usuario = get_user_model().objects.create_user(
            username='recuperacion_rf01', email='recuperacion@example.test', password=self.anterior,
        )

    def solicitar(self, email=None, **datos):
        return self.client.post(self.pedir, {'email': email or self.usuario.email, **datos}, format='json')

    def solicitud_del_correo(self):
        enlace = next(linea for linea in mail.outbox[-1].body.splitlines() if linea.startswith('https://'))
        return parse_qs(urlsplit(enlace).fragment.split('?', 1)[1])['solicitud'][0]

    def cambiar(self, solicitud):
        return self.client.post(self.confirmar, {'solicitud': solicitud, 'password': self.nueva}, format='json')

    def consultar_enlace(self, solicitud):
        return self.client.post(self.verificar, {'solicitud': solicitud}, format='json')

    def test_envio_cambio_y_uso_unico(self):
        respuesta = self.solicitar()
        self.assertEqual(respuesta.status_code, 202, respuesta.data)
        self.assertEqual(mail.outbox[-1].to, [self.usuario.email])
        mensaje = mail.outbox[-1]
        html, tipo = mensaje.alternatives[0]
        self.assertEqual(tipo, 'text/html')
        self.assertIn('Restablecer contraseña</a>', html)
        enlace = next(linea for linea in mensaje.body.splitlines() if linea.startswith('https://'))
        self.assertIn(f'href="{enlace}"', html)
        solicitud = self.solicitud_del_correo()
        self.assertEqual(self.consultar_enlace(solicitud).status_code, 204)
        self.assertEqual(self.consultar_enlace(solicitud).status_code, 204)
        respuesta = self.cambiar(solicitud)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.usuario.refresh_from_db()
        self.assertTrue(self.usuario.check_password(self.nueva))
        self.assertFalse(self.usuario.check_password(self.anterior))
        self.assertEqual(self.consultar_enlace(solicitud).status_code, 400)
        respuesta = self.client.post(self.confirmar, {
            'solicitud': solicitud, 'password': 'Otro-intento-183!qx',
        }, format='json')
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.usuario.refresh_from_db()
        self.assertTrue(self.usuario.check_password(self.nueva))

    def test_enlace_vence_en_una_hora(self):
        with patch('django.core.signing.time.time', return_value=1700000000):
            self.assertEqual(self.solicitar().status_code, 202)
            solicitud = self.solicitud_del_correo()
        with patch('django.core.signing.time.time', return_value=1700003601):
            self.assertEqual(self.consultar_enlace(solicitud).status_code, 400)
            self.assertEqual(self.cambiar(solicitud).status_code, 400)
        self.usuario.refresh_from_db()
        self.assertTrue(self.usuario.check_password(self.anterior))

    def test_respuesta_uniforme_y_limite_de_solicitudes(self):
        antes = len(getattr(mail, 'outbox', []))
        real = self.solicitar()
        self.assertEqual(real.status_code, 202)
        for _ in range(4):
            ausente = self.solicitar('ausente@example.test')
            self.assertEqual(ausente.status_code, 202)
            self.assertEqual(ausente.data, real.data)
        self.assertEqual(len(mail.outbox), antes + 1)
        self.assertEqual(self.solicitar().status_code, 429)

    def test_recuperacion_elige_empresa_con_correo_compartido(self):
        a = Empresa.objects.create(razon_social='Ficticia A', rut='12345678-5', contacto='A')
        b = Empresa.objects.create(razon_social='Ficticia B', rut='11111111-1', contacto='B')
        otra = get_user_model().objects.create_user(
            username='otra_recuperacion', email=self.usuario.email, password=self.anterior,
        )
        for empresa, cuenta in ((a, self.usuario), (b, otra)):
            VinculoEmpresa.objects.create(
                empresa=empresa, usuario=cuenta, rut='22222222-2', correo=self.usuario.email,
            )
        respuesta = self.solicitar(rut_empresa=b.rut)
        self.assertEqual(respuesta.status_code, 202, respuesta.data)
        self.assertEqual(self.cambiar(self.solicitud_del_correo()).status_code, 200)
        otra.refresh_from_db()
        self.usuario.refresh_from_db()
        self.assertTrue(otra.check_password(self.nueva))
        self.assertTrue(self.usuario.check_password(self.anterior))

    def test_una_cuenta_inactiva_no_recibe_enlace(self):
        self.usuario.is_active = False
        self.usuario.save(update_fields=['is_active'])
        antes = len(getattr(mail, 'outbox', []))
        self.assertEqual(self.solicitar().status_code, 202)
        self.assertEqual(len(getattr(mail, 'outbox', [])), antes)

    def test_el_enlace_abre_la_ruta_de_la_app(self):
        self.solicitar()
        enlace = next(linea for linea in mail.outbox[-1].body.splitlines() if linea.startswith('https://'))
        self.assertTrue(enlace.startswith('https://santiapp.example.test/#/restablecer?solicitud='), enlace)

    def test_cuentas_de_empresas_cliente_reciben_un_correo_por_empresa(self):
        """RF_01 CA4 (HR-05): sin RUT también se encuentran las cuentas de cliente; cada enlace es de su empresa."""
        a = Empresa.objects.create(razon_social='Ficticia A', rut='12345678-5', contacto='A')
        b = Empresa.objects.create(razon_social='Ficticia B', rut='11111111-1', contacto='B')
        cliente_a = get_user_model().objects.create_user(username='cliente_a', email='persona@cliente.test', password=self.anterior)
        cliente_b = get_user_model().objects.create_user(username='cliente_b', email='persona@cliente.test', password=self.anterior)
        for empresa, cuenta in ((a, cliente_a), (b, cliente_b)):
            VinculoEmpresa.objects.create(empresa=empresa, usuario=cuenta, rut='22222222-2', correo='persona@cliente.test')
        antes = len(getattr(mail, 'outbox', []))
        respuesta = self.solicitar('Persona@Cliente.test')
        self.assertEqual((respuesta.status_code, respuesta.data['detail']), (202, 'Si los datos coinciden con una cuenta habilitada, recibirás un enlace por correo.'))
        enviados = mail.outbox[antes:]
        self.assertEqual(sorted(m.subject for m in enviados),
                         ['Restablece tu contraseña de SantiApp · Ficticia A', 'Restablece tu contraseña de SantiApp · Ficticia B'])
        para_b = next(m for m in enviados if m.subject.endswith('Ficticia B'))
        self.assertIn('Cuenta: Ficticia B', para_b.body)
        enlace = next(linea for linea in para_b.body.splitlines() if linea.startswith('https://'))
        solicitud = parse_qs(urlsplit(enlace).fragment.split('?', 1)[1])['solicitud'][0]
        self.assertEqual(self.cambiar(solicitud).status_code, 200)
        cliente_a.refresh_from_db()
        cliente_b.refresh_from_db()
        self.assertTrue(cliente_b.check_password(self.nueva))
        self.assertTrue(cliente_a.check_password(self.anterior))  # cada enlace cambia solo la cuenta de su empresa
        # Una empresa desactivada no recibe enlaces.
        a.activa = False
        a.save()
        antes = len(mail.outbox)
        self.solicitar('persona@cliente.test')
        self.assertEqual([m.subject for m in mail.outbox[antes:]], ['Restablece tu contraseña de SantiApp · Ficticia B'])

    def test_restablecer_desbloquea_quita_la_clave_inicial_y_queda_en_bitacora(self):
        from django.utils import timezone
        from datetime import timedelta
        from operacion.models import Bitacora
        IntentosAcceso.objects.create(usuario=self.usuario, fallidos=5, bloqueado_hasta=timezone.now() + timedelta(minutes=15))
        ClaveInicial.objects.create(usuario=self.usuario)
        self.solicitar()
        self.assertTrue(Bitacora.objects.filter(accion='SOLICITAR_RESTABLECER', usuario=self.usuario).exists())
        self.assertEqual(self.cambiar(self.solicitud_del_correo()).status_code, 200)
        intentos = IntentosAcceso.objects.get(usuario=self.usuario)
        self.assertEqual((intentos.fallidos, intentos.bloqueado_hasta), (0, None))
        self.assertFalse(ClaveInicial.objects.filter(usuario=self.usuario).exists())
        self.assertTrue(Bitacora.objects.filter(accion='RESTABLECER_CLAVE', usuario=self.usuario).exists())
        # Ya puede ingresar con la clave nueva.
        ingreso = self.client.post('/api/auth/login/', {'email': self.usuario.email, 'password': self.nueva}, format='json')
        self.assertEqual(ingreso.status_code, 200, ingreso.data)

    @override_settings(SANTIAPP_PUBLIC_URL='')
    def test_sin_url_publica_responde_igual_y_deja_log(self):
        antes = len(getattr(mail, 'outbox', []))
        with self.assertLogs('usuarios.recuperacion_clave', level='ERROR') as registro:
            respuesta = self.solicitar()
        self.assertEqual(respuesta.status_code, 202)
        self.assertEqual(respuesta.data['detail'], 'Si los datos coinciden con una cuenta habilitada, recibirás un enlace por correo.')
        self.assertEqual(len(getattr(mail, 'outbox', [])), antes)
        self.assertIn('La URL pública de SantiApp no está configurada', registro.output[0])
