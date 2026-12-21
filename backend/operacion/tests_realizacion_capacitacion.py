"""RF_09 CA2 y CA3 (HR-38): realización en terreno, prueba desde la cuenta del trabajador y reinducción pendiente."""
from copy import deepcopy
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.utils import timezone

from usuarios.models import VinculoEmpresa

from .models import (
    AsignacionServicio, AsistenteCapacitacion, Bitacora, Capacitacion, Notificacion, RealizacionCapacitacion, Servicio,
    TrabajadorNomina,
)
from .tests import FIRMA
from .tests_ea3 import Base, doc

# Tres preguntas: 2 correctas son 66 %, 3 son 100 %.
PREGUNTAS = [{'enunciado': f'Pregunta {i}', 'opciones': ['a', 'b', 'c'], 'correcta': i} for i in range(3)]
BIEN, UNA_MAL = [0, 1, 2], [0, 1, 0]


class Preparacion(Base):
    """Capacitación, faenas y nómina de prueba; la comparten las pruebas de HR-39."""
    url = '/api/realizaciones-capacitacion/'

    def setUp(self):
        super().setUp()
        self.supervisor = self.cuentas['Supervisor']
        AsignacionServicio.objects.filter(usuario=self.supervisor).delete()
        hoy = timezone.localdate()
        self.suya = Servicio.objects.create(empresa=self.empresa, nombre='Faena propia', mandante='M', fecha_inicio=hoy)
        self.ajena = Servicio.objects.create(empresa=self.empresa, nombre='Faena de otro', mandante='M', fecha_inicio=hoy)
        AsignacionServicio.objects.create(usuario=self.supervisor, servicio=self.suya)
        VinculoEmpresa.objects.filter(usuario=self.cuentas['Trabajador']).update(rut='16666666-K')
        # Se recarga: la cuenta de la base de pruebas guarda en memoria el RUT anterior.
        self.trabajador = get_user_model().objects.get(pk=self.cuentas['Trabajador'].pk)
        self.con_cuenta = self.nomina('Ana Díaz', '16666666-K')
        self.sin_cuenta = self.nomina('Beto Soto', '17777777-7')
        self.cap = Capacitacion.objects.create(
            empresa=self.empresa, titulo='Altura', contenido='Uso del arnés', preguntas=deepcopy(PREGUNTAS),
            puntaje_minimo=66, creada_por=self.cuentas['Prevencionista'])

    def nomina(self, nombre, rut, servicio=None, empresa=None):
        return TrabajadorNomina.objects.create(empresa=empresa or self.empresa, nombre=nombre, rut=rut,
                                               servicio=servicio or self.suya)

    def registrar(self, rol='Supervisor', **extra):
        self.como(rol)
        datos = {'capacitacion_id': self.cap.pk, 'servicio_id': self.suya.pk, 'fecha': timezone.localdate().isoformat(),
                 'hora': '08:30', 'lugar': ' Patio  norte ', 'trabajadores': [self.con_cuenta.pk, self.sin_cuenta.pk],
                 'firma': FIRMA, **extra}
        return self.client.post(self.url, datos, format='json')

    def responder(self, respuestas, pk=None, usuario=None, firma=FIRMA):
        self.client.force_authenticate(usuario or self.trabajador)
        pk = pk or AsistenteCapacitacion.objects.filter(trabajador=self.con_cuenta).latest('id').pk
        return self.client.post(f'/api/mis-capacitaciones/{pk}/responder/', {'respuestas': respuestas, 'firma': firma},
                                format='json')

    def cuenta_en(self, empresa, rol, rut):
        u = get_user_model().objects.create_user(f'c{rut}', email=f'c{rut}@op.test', first_name='Cuenta')
        u.groups.add(Group.objects.get(name=rol))
        VinculoEmpresa.objects.create(usuario=u, empresa=empresa, rut=rut, correo=u.email)
        return u

    def reinducciones(self, rol='Supervisor'):
        self.como(rol)
        return self.client.get('/api/reinducciones-pendientes/').data


class RealizacionTests(Preparacion):
    def test_el_supervisor_registra_la_realizacion_y_se_avisa(self):
        r = self.registrar()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['titulo'], r.data['servicio'], r.data['hora'], r.data['lugar']),
                         ('Altura', 'Faena propia', '08:30', 'Patio norte'))
        self.assertEqual([(a['trabajador'], a['resultado'], a['con_cuenta']) for a in r.data['asistentes']],
                         [('Ana Díaz', 'PENDIENTE', True), ('Beto Soto', 'PENDIENTE', False)])
        # Al trabajador se le avisa su prueba; al administrador, a quién hay que crearle una cuenta.
        avisos = {n.usuario: n.mensaje for n in Notificacion.objects.filter(tipo='CAPACITACION')}
        self.assertEqual(set(avisos), {self.trabajador, self.cuentas['Administrador del cliente']})
        self.assertIn('Beto Soto', avisos[self.cuentas['Administrador del cliente']])
        self.assertNotIn('Ana', avisos[self.cuentas['Administrador del cliente']])
        self.assertTrue(Bitacora.objects.filter(accion='REGISTRAR', objeto='realizacion_capacitacion').exists())

    def test_la_prueba_se_responde_una_vez_y_el_servidor_calcula(self):
        self.registrar()
        self.client.force_authenticate(self.trabajador)
        propia = self.client.get('/api/mis-capacitaciones/').data[0]
        self.assertEqual((propia['titulo'], propia['contenido'], propia['resultado']), ('Altura', 'Uso del arnés', 'PENDIENTE'))
        self.assertNotIn('correcta', str(propia))
        for malas in (None, [], [0, 1], [0, 1, 3], [0, 1, -1], [0, 1, None], [0, 1, True], [0, 1, '2']):
            with self.subTest(malas=malas):
                self.assertEqual(self.responder(malas).status_code, 400)
        r = self.responder(BIEN)
        self.assertEqual((r.status_code, r.data['puntaje'], r.data['resultado']), (200, 100, 'APROBADO'))
        self.assertNotIn('correcta', str(r.data))
        self.assertEqual(self.responder(UNA_MAL).status_code, 409)
        a = AsistenteCapacitacion.objects.get(trabajador=self.con_cuenta)
        self.assertEqual((a.puntaje, a.respuestas), (100, BIEN))
        self.assertEqual(self.reinducciones(), [])

    def test_borde_exacto_del_minimo(self):
        # 2 de 3 = 66,6 %, que se muestra como 66: aprueba con mínimo 66 y no con 67.
        for minimo, resultado in ((66, 'APROBADO'), (67, 'REPROBADO')):
            Capacitacion.objects.filter(pk=self.cap.pk).update(puntaje_minimo=minimo)
            self.registrar()
            r = self.responder(UNA_MAL)
            self.assertEqual((r.data['puntaje'], r.data['resultado']), (66, resultado))

    def test_reprobar_deja_reinduccion_pendiente_hasta_aprobar(self):
        Capacitacion.objects.filter(pk=self.cap.pk).update(puntaje_minimo=80)
        self.registrar()
        r = self.responder(UNA_MAL)
        self.assertEqual((r.data['resultado'], r.data['reinduccion_pendiente']), ('REPROBADO', True))
        for cuenta in (self.supervisor, self.cuentas['Prevencionista']):
            self.assertTrue(Notificacion.objects.filter(usuario=cuenta, mensaje__contains='nueva reinducción').exists())
        p = self.reinducciones()
        self.assertEqual([(x['trabajador'], x['titulo'], x['puntaje'], x['prueba_por_responder']) for x in p],
                         [('Ana Díaz', 'Altura', 66, False)])
        # Se registra de nuevo: sigue pendiente hasta que aprueba.
        self.registrar()
        self.assertEqual([x['prueba_por_responder'] for x in self.reinducciones()], [True])
        self.responder(UNA_MAL)
        self.assertEqual(len(self.reinducciones()), 1)
        self.registrar()
        self.responder(BIEN)
        self.assertEqual(self.reinducciones(), [])
        self.client.force_authenticate(self.trabajador)
        self.assertEqual([(x['resultado'], x['reinduccion_pendiente']) for x in self.client.get('/api/mis-capacitaciones/').data],
                         [('APROBADO', False), ('REPROBADO', False), ('REPROBADO', False)])

    def test_la_realizacion_conserva_la_prueba_de_ese_dia(self):
        self.registrar()
        self.como('Prevencionista')
        nuevas = [{'enunciado': 'Otra', 'opciones': ['x', 'y'], 'correcta': 1}]
        self.client.patch(f'/api/capacitaciones/{self.cap.pk}/', {'preguntas': nuevas, 'puntaje_minimo': 100, 'activa': False},
                          format='json')
        r = self.responder(UNA_MAL)
        self.assertEqual((r.status_code, len(r.data['preguntas']), r.data['resultado']), (200, 3, 'APROBADO'))
        self.assertEqual(self.registrar().status_code, 400)  # desactivada: no se realiza de nuevo

    def test_un_asistente_sin_cuenta_responde_cuando_se_la_crean(self):
        self.registrar()
        cuenta = self.cuenta_en(self.empresa, 'Trabajador', '17777777-7')
        self.client.force_authenticate(cuenta)
        propias = self.client.get('/api/mis-capacitaciones/').data
        self.assertEqual([p['resultado'] for p in propias], ['PENDIENTE'])
        self.assertEqual(self.responder(BIEN, propias[0]['id'], cuenta).status_code, 200)

    def test_nadie_responde_ni_ve_la_prueba_de_otro(self):
        self.registrar()
        pk = AsistenteCapacitacion.objects.get(trabajador=self.con_cuenta).pk
        otra = self.cuenta_en(self.otra, 'Trabajador', '16666666-K')  # mismo RUT en otra empresa
        self.nomina('Ana en otra', '16666666-K', empresa=self.otra,
                    servicio=Servicio.objects.create(empresa=self.otra, nombre='F', fecha_inicio=timezone.localdate()))
        for usuario in (otra, self.supervisor, self.cuentas['Prevencionista'], self.cuentas['Revisor'], self.admin):
            self.assertEqual(self.responder(BIEN, pk, usuario).status_code, 404)
            self.assertEqual(self.client.get('/api/mis-capacitaciones/').data, [])
        self.assertEqual(AsistenteCapacitacion.objects.get(pk=pk).resultado, 'PENDIENTE')

    def test_permisos_faenas_y_aislamiento(self):
        for rol in ('Administrador del cliente', 'Trabajador', 'Revisor', 'admin'):
            self.assertEqual(self.registrar(rol=rol).status_code, 403, rol)
        self.assertEqual(self.registrar(servicio_id=self.ajena.pk).status_code, 403)
        en_ajena = self.nomina('Carla', '18888888-8', servicio=self.ajena)
        r = self.registrar(rol='Prevencionista', servicio_id=self.ajena.pk, trabajadores=[en_ajena.pk])
        self.assertEqual(r.status_code, 201, r.data)
        self.registrar()
        self.como('Supervisor')
        self.assertEqual([x['servicio'] for x in self.client.get(self.url).data], ['Faena propia'])
        self.como('Administrador del cliente')
        self.assertEqual(len(self.client.get(self.url).data), 2)
        for rol in ('Trabajador', 'Revisor'):
            self.como(rol)
            self.assertEqual(self.client.get(self.url).status_code, 403)
            self.assertEqual(self.client.get('/api/reinducciones-pendientes/').status_code, 403)
        # Otra empresa no ve ni usa nada de esta.
        AsistenteCapacitacion.objects.filter(trabajador=self.con_cuenta).update(resultado='REPROBADO', puntaje=0,
                                                                                respondida=timezone.now())
        self.assertEqual(len(self.reinducciones()), 1)
        ajeno = self.cuenta_en(self.otra, 'Prevencionista', '12222222-2')
        self.client.force_authenticate(ajeno)
        self.assertEqual(self.client.get(self.url).data, [])
        self.assertEqual(self.client.get('/api/reinducciones-pendientes/').data, [])
        self.assertEqual(self.client.post(self.url, {'capacitacion_id': self.cap.pk}, format='json').status_code, 400)

    def test_datos_no_validos(self):
        fuera = self.nomina('Carla', '18888888-8', servicio=self.ajena)
        manana = (timezone.localdate() + timedelta(days=1)).isoformat()
        casos = [({'capacitacion_id': 0}, 'capacitación activa'), ({'fecha': ''}, 'fecha'), ({'fecha': manana}, 'futura'),
                 ({'hora': '25:00'}, 'Hora'), ({'hora': None}, 'Hora'), ({'lugar': ' '}, 'lugar'), ({'trabajadores': []}, 'asistente'),
                 ({'trabajadores': [fuera.pk]}, 'nómina de la faena'), ({'trabajadores': ['x']}, 'no válido')]
        for extra, texto in casos:
            with self.subTest(extra=extra):
                r = self.registrar(**extra)
                self.assertEqual(r.status_code, 400, r.data)
                self.assertIn(texto, str(r.data['detail']))
        self.assertEqual(self.registrar(rol='Prevencionista', servicio_id=None).status_code, 400)
        TrabajadorNomina.objects.filter(pk=self.sin_cuenta.pk).update(activo=False)
        self.assertEqual(self.registrar().status_code, 400)
        self.assertFalse(RealizacionCapacitacion.objects.exists())

    def test_el_asistente_descarga_el_material(self):
        material = doc(self.empresa, 'Procedimiento', None, 'PTS altura')
        Capacitacion.objects.filter(pk=self.cap.pk).update(material=material)
        ruta = f'/api/documentos/{material.pk}/descargar/'
        from .api_capacitaciones import documento_de_asistente
        self.assertIsNone(documento_de_asistente(self.trabajador, material.pk))
        self.client.force_authenticate(self.trabajador)
        self.assertEqual(self.client.get(ruta).status_code, 404)
        self.registrar()
        self.client.force_authenticate(self.trabajador)
        self.assertEqual(self.client.get('/api/mis-capacitaciones/').data[0]['material_archivo'], ruta)
        self.assertEqual(documento_de_asistente(self.trabajador, material.pk), material)
        self.assertIsNone(documento_de_asistente(self.cuentas['Revisor'], material.pk))
