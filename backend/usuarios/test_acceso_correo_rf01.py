from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from .models import Empresa, VinculoEmpresa


class AccesoCorreoRF01Tests(APITestCase):
    ruta = '/api/auth/login/'
    clave = 'Clave-correo-rf01-817!'

    def setUp(self):
        User = get_user_model()
        self.interno = User.objects.create_user(
            username='interno_rf01', email='interno@example.test', password=self.clave,
        )
        self.a = Empresa.objects.create(razon_social='Cliente A', rut='12345678-5', contacto='A')
        self.b = Empresa.objects.create(razon_social='Cliente B', rut='11111111-1', contacto='B')
        self.primero = User.objects.create_user(
            username='cliente_a_rf01', email='persona@example.test', password=self.clave,
        )
        self.segundo = User.objects.create_user(
            username='cliente_b_rf01', email='persona@example.test', password=self.clave,
        )
        for empresa, cuenta in ((self.a, self.primero), (self.b, self.segundo)):
            VinculoEmpresa.objects.create(
                empresa=empresa, usuario=cuenta, rut='22222222-2', correo='persona@example.test',
            )

    def entrar(self, **datos):
        return self.client.post(self.ruta, {'password': self.clave, **datos}, format='json')

    def test_acceso_interno_por_correo(self):
        respuesta = self.entrar(email='INTERNO@example.test')
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(str(AccessToken(respuesta.data['access'])['user_id']), str(self.interno.pk))

    def test_mismo_correo_identifica_cuentas_por_rut_de_empresa(self):
        for rut, cuenta in (('12.345.678-5', self.primero), ('11111111-1', self.segundo)):
            respuesta = self.entrar(email='persona@example.test', rut_empresa=rut)
            self.assertEqual(respuesta.status_code, 200, respuesta.data)
            self.assertEqual(str(AccessToken(respuesta.data['access'])['user_id']), str(cuenta.pk))

    def test_sin_rut_con_varias_empresas_pide_elegir(self):
        # Cambio 29-11-2026: se ingresa con correo y clave; si la persona está en varias empresas, elige una.
        respuesta = self.entrar(email='persona@example.test')
        self.assertEqual(respuesta.status_code, 409, respuesta.data)
        self.assertEqual(respuesta.data['codigo'], 'elegir_empresa')
        self.assertEqual({e['empresa'] for e in respuesta.data['empresas']}, {'Cliente A', 'Cliente B'})

    def test_rechazos_devuelven_el_mismo_mensaje(self):
        intentos = (
            {'email': 'persona@example.test', 'rut_empresa': '99999999-9'},
            {'email': 'ausente@example.test'},
            {'email': 'interno@example.test', 'password': 'incorrecta'},
        )
        for datos in intentos:
            respuesta = self.entrar(**datos)
            self.assertEqual(respuesta.status_code, 401, respuesta.data)
            self.assertEqual(respuesta.data['detail'], 'Credenciales no válidas.')

    def test_desactivacion_de_empresa_impide_acceso_por_ambas_vias(self):
        self.a.activa = False
        self.a.save(update_fields=['activa'])
        respuesta = self.entrar(email='persona@example.test', rut_empresa=self.a.rut)
        self.assertEqual(respuesta.status_code, 401, respuesta.data)
        respuesta = self.entrar(username=self.primero.username)
        self.assertEqual(respuesta.status_code, 401, respuesta.data)
        respuesta = self.entrar(email='persona@example.test', rut_empresa=self.b.rut)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)


class IngresoSinRutTests(APITestCase):
    """Ingreso con correo y clave; si la persona está en varias empresas elige una y puede cambiar sin reingresar."""
    clave = 'Faena2026Norte'

    def setUp(self):
        from django.contrib.auth.models import Group
        User = get_user_model()
        self.a = Empresa.objects.create(razon_social='Cliente A', rut='12345678-5', contacto='A')
        self.b = Empresa.objects.create(razon_social='Cliente B', rut='11111111-1', contacto='B')
        self.c = Empresa.objects.create(razon_social='Cliente C', rut='76111222-8', contacto='C')
        self.cuentas = {}
        for empresa, clave in ((self.a, self.clave), (self.b, self.clave), (self.c, 'OtraClave2026')):
            u = User.objects.create_user(username=f'p_{empresa.pk}', email='p@x.test', password=clave, first_name='Pía')
            u.groups.add(Group.objects.get(name='Prevencionista'))
            VinculoEmpresa.objects.create(usuario=u, empresa=empresa, rut='22222222-2', correo='p@x.test')
            self.cuentas[empresa.pk] = u
        self.solo = User.objects.create_user(username='solo', email='solo@x.test', password=self.clave)
        self.solo.groups.add(Group.objects.get(name='Trabajador'))
        VinculoEmpresa.objects.create(usuario=self.solo, empresa=self.a, rut='33333333-3', correo='solo@x.test')

    def entrar(self, **datos):
        return self.client.post('/api/auth/login/', {'password': self.clave, **datos}, format='json')

    def test_una_sola_empresa_entra_directo_sin_rut(self):
        r = self.entrar(email='solo@x.test')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(str(AccessToken(r.data['access'])['user_id']), str(self.solo.pk))

    def test_varias_empresas_lista_solo_donde_calza_la_clave_y_luego_entra_con_la_elegida(self):
        r = self.entrar(email='p@x.test')
        self.assertEqual(r.status_code, 409, r.data)
        self.assertEqual({e['empresa'] for e in r.data['empresas']}, {'Cliente A', 'Cliente B'})  # C tiene otra clave
        r = self.entrar(email='p@x.test', rut_empresa=r.data['empresas'][1]['seleccion'])
        self.assertEqual(str(AccessToken(r.data['access'])['user_id']), str(self.cuentas[self.b.pk].pk))
        r = self.entrar(email='p@x.test', password='OtraClave2026')
        self.assertEqual((r.status_code, str(AccessToken(r.data['access'])['user_id'])), (200, str(self.cuentas[self.c.pk].pk)))

    def test_cambiar_empresa_sin_reingresar_la_clave(self):
        tokens = self.entrar(email='p@x.test', rut_empresa=self.a.rut).data
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + tokens['access'])
        yo = self.client.get('/api/auth/yo/').data
        self.assertEqual([(e['empresa'], e['actual']) for e in yo['empresas_disponibles']],
                         [('Cliente A', True), ('Cliente B', False)])
        r = self.client.post('/api/auth/cambiar-empresa/', {'seleccion': self.b.rut}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + r.data['access'])
        self.assertEqual(self.client.get('/api/auth/yo/').data['empresa_id'], self.b.pk)
        # A una empresa donde no verificó la clave no puede cambiarse.
        self.assertEqual(self.client.post('/api/auth/cambiar-empresa/', {'seleccion': self.c.rut}, format='json').status_code, 401)

    def test_cambiar_la_clave_actualiza_las_cuentas_de_la_persona_con_la_misma_clave(self):
        self.client.force_authenticate(self.cuentas[self.a.pk])
        r = self.client.post('/api/auth/cambiar-clave/', {'clave_actual': self.clave, 'clave_nueva': 'Nueva2026Sur'})
        self.assertEqual(r.status_code, 204)
        for empresa, esperada in ((self.a, 'Nueva2026Sur'), (self.b, 'Nueva2026Sur'), (self.c, 'OtraClave2026')):
            self.cuentas[empresa.pk].refresh_from_db()
            self.assertTrue(self.cuentas[empresa.pk].check_password(esperada), empresa.razon_social)
