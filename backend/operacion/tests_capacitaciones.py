"""RF_09 CA1 (HR-37): capacitación con contenido, prueba de selección múltiple y puntaje mínimo."""
from copy import deepcopy

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group

from usuarios.models import VinculoEmpresa

from .models import Bitacora, Capacitacion
from .tests_ea3 import Base, doc

PREGUNTAS = [
    {'enunciado': '¿Desde qué altura se usa arnés?', 'opciones': ['1,0 m', '1,8 m', '3,0 m'], 'correcta': 1},
    {'enunciado': '¿Quién revisa el arnés antes de usarlo?', 'opciones': ['El trabajador', 'Nadie'], 'correcta': 0},
]


class CapacitacionesTests(Base):
    url = '/api/capacitaciones/'

    def datos(self, **extra):
        return {'empresa_id': self.empresa.pk, 'titulo': 'Trabajo en altura', 'tipo': 'CAPACITACION',
                'contenido': 'Uso del arnés y puntos de anclaje.', 'puntaje_minimo': 70,
                'preguntas': deepcopy(PREGUNTAS), **extra}

    def crear(self, rol='Prevencionista', **extra):
        self.como(rol)
        return self.client.post(self.url, self.datos(**extra), format='json')

    def prevencionista_de_otra(self):
        u = get_user_model().objects.create_user('prev_otra', email='prev_otra@op.test', first_name='Otro')
        u.groups.add(Group.objects.get(name='Prevencionista'))
        VinculoEmpresa.objects.create(usuario=u, empresa=self.otra, rut='16666666-K', correo=u.email)
        return u

    def test_el_prevencionista_crea_la_capacitacion_con_su_prueba(self):
        material = doc(self.empresa, 'Procedimiento', None, 'PTS altura')
        r = self.crear(titulo='  Trabajo   en altura ', material_id=material.pk)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual({k: r.data[k] for k in ('titulo', 'tipo', 'puntaje_minimo', 'material', 'activa', 'preguntas',
                                                 'puede_editar')},
                         {'titulo': 'Trabajo en altura', 'tipo': 'CAPACITACION', 'puntaje_minimo': 70,
                          'material': 'PTS altura', 'activa': True, 'preguntas': PREGUNTAS, 'puede_editar': True})
        c = Capacitacion.objects.get(pk=r.data['id'])
        self.assertEqual((c.empresa, c.creada_por), (self.empresa, self.cuentas['Prevencionista']))
        self.assertTrue(Bitacora.objects.filter(accion='CREAR', objeto='capacitacion', objeto_id=str(c.pk),
                                                empresa=self.empresa, detalle__contains='2 preguntas').exists())

    def test_permisos_por_rol_y_respuesta_correcta_oculta(self):
        pk = self.crear().data['id']
        for rol in ('Administrador del cliente', 'Supervisor'):
            self.como(rol)
            for datos in (self.client.get(self.url).data[0], self.client.get(f'{self.url}{pk}/').data):
                self.assertEqual((datos['titulo'], datos['puede_editar']), ('Trabajo en altura', False))
                self.assertEqual(datos['preguntas'][0]['opciones'], PREGUNTAS[0]['opciones'])
                self.assertNotIn('correcta', str(datos))
            self.assertEqual(self.client.patch(f'{self.url}{pk}/', {'titulo': 'X'}, format='json').status_code, 403)
            self.assertEqual(self.crear(rol=rol).status_code, 403)
        for rol in ('Trabajador', 'Revisor'):
            self.como(rol)
            self.assertEqual(self.client.get(self.url).status_code, 403)
            self.assertEqual(self.client.get(f'{self.url}{pk}/').status_code, 403)
            self.assertEqual(self.client.patch(f'{self.url}{pk}/', {'titulo': 'X'}, format='json').status_code, 403)
            self.assertEqual(self.crear(rol=rol).status_code, 403)
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get(self.url).status_code, 401)
        self.assertEqual(self.crear(rol='admin').status_code, 201)

    def test_aislamiento_entre_empresas(self):
        pk = self.crear().data['id']
        ajeno = self.prevencionista_de_otra()
        self.client.force_authenticate(ajeno)
        self.assertEqual(self.client.get(self.url).data, [])
        self.assertEqual(self.client.get(f'{self.url}{pk}/').status_code, 404)
        self.assertEqual(self.client.patch(f'{self.url}{pk}/', {'titulo': 'X'}, format='json').status_code, 404)
        self.assertEqual(self.client.post(self.url, self.datos(), format='json').status_code, 403)
        # El material tampoco puede ser de otra empresa, ni siquiera para el super administrador.
        externo = doc(self.otra, 'Procedimiento', None, 'PTS ajeno')
        for rol in ('Prevencionista', 'admin'):
            r = self.crear(rol=rol, material_id=externo.pk)
            self.assertEqual((r.status_code, str(r.data['detail'])), (400, 'El material debe ser un documento de la empresa'))
        # Editar no cambia la empresa de la capacitación.
        self.como('admin')
        self.client.patch(f'{self.url}{pk}/', {'empresa_id': self.otra.pk, 'titulo': 'Nueva'}, format='json')
        self.assertEqual(Capacitacion.objects.get(pk=pk).empresa, self.empresa)

    def test_validacion_de_los_datos_y_de_la_prueba(self):
        base = PREGUNTAS[0]
        casos = [
            ({'titulo': ' '}, 'título'), ({'titulo': 'x' * 181}, '180'), ({'tipo': 'OTRO'}, 'reinducción'),
            ({'contenido': ''}, 'contenido'), ({'puntaje_minimo': 0}, 'entre 1 y 100'), ({'puntaje_minimo': 101}, 'entre 1 y 100'),
            ({'puntaje_minimo': '70'}, 'entero'), ({'puntaje_minimo': True}, 'entero'), ({'activa': 'no'}, 'verdadero'),
            ({'preguntas': []}, 'al menos una pregunta'), ({'preguntas': 'x'}, 'al menos una pregunta'),
            ({'preguntas': ['x']}, 'Pregunta 1'), ({'preguntas': [base] * 51}, 'hasta 50'),
            ({'preguntas': [base, {**base, 'enunciado': ' '}]}, 'Pregunta 2: escribe'),
            ({'preguntas': [{**base, 'opciones': ['Una']}]}, 'de 2 a 6'),
            ({'preguntas': [{**base, 'opciones': [str(i) for i in range(7)]}]}, 'de 2 a 6'),
            ({'preguntas': [{**base, 'opciones': ['Sí', '']}]}, 'opción vacía'),
            ({'preguntas': [{**base, 'opciones': ['Sí', ' sí ']}]}, 'repetidas'),
            ({'preguntas': [{**base, 'correcta': 3}]}, 'respuesta correcta'),
            ({'preguntas': [{**base, 'correcta': None}]}, 'respuesta correcta'),
            ({'preguntas': [{**base, 'correcta': True}]}, 'respuesta correcta'),
        ]
        for extra, texto in casos:
            with self.subTest(extra=str(extra)[:60]):
                r = self.crear(**extra)
                self.assertEqual(r.status_code, 400, r.data)
                self.assertIn(texto, str(r.data['detail']))
        self.assertFalse(Capacitacion.objects.exists())

    def test_editar_y_desactivar(self):
        pk = self.crear().data['id']
        r = self.client.patch(f'{self.url}{pk}/', {'puntaje_minimo': 80}, format='json')
        self.assertEqual((r.status_code, r.data['puntaje_minimo'], r.data['titulo']), (200, 80, 'Trabajo en altura'))
        self.assertEqual(self.client.patch(f'{self.url}{pk}/', {'preguntas': []}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(f'{self.url}{pk}/', {'activa': False}, format='json').status_code, 200)
        # Sin cambios no se agrega una fila a la bitácora.
        self.client.patch(f'{self.url}{pk}/', {'activa': False}, format='json')
        acciones = list(Bitacora.objects.filter(objeto='capacitacion', objeto_id=str(pk)).order_by('id')
                        .values_list('accion', 'detalle'))
        self.assertEqual([a for a, _ in acciones], ['CREAR', 'EDITAR', 'DESACTIVAR'])
        self.assertIn('puntaje mínimo', acciones[1][1])
        # Desactivada: el supervisor ya no la ve; el prevencionista sí, para reactivarla.
        self.assertEqual(len(self.client.get(self.url).data), 1)
        self.como('Supervisor')
        self.assertEqual(self.client.get(self.url).data, [])
        self.assertEqual(self.client.get(f'{self.url}{pk}/').status_code, 404)
