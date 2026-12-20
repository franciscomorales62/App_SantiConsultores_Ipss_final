"""RF_07 CA2, CA3 y CA6 (HR-11): documentos requeridos a cada trabajador asignado a una faena."""
from datetime import date, timedelta
from io import StringIO

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management import call_command

from usuarios.models import TipoDocumento, VinculoEmpresa

from .models import AsignacionServicio, DocumentoRequerido, Requisito, Servicio, TrabajadorNomina
from .requeridos import sincronizar_requeridos
from .tests import PDF
from .tests_ea3 import Base, tipo_cat


def dias(n):
    return date.today() + timedelta(days=n)


class RequeridosTests(Base):
    def setUp(self):
        super().setUp()
        # Se parte sin los requeridos ni los tipos personales de la demo.
        DocumentoRequerido.objects.all().delete()
        TipoDocumento.objects.update(por_trabajador=False)
        self.examen = tipo_cat('Examen preocupacional', base_legal=True, por_trabajador=True)
        self.licencia = tipo_cat('Licencia de conducir', base_legal=False, por_trabajador=True,
                                 requiere_aprobacion=True)
        self.f30 = tipo_cat('F30', base_legal=True, por_trabajador=False)  # documento de la empresa
        self.minera = Servicio.objects.create(empresa=self.empresa, nombre='Faena Minera', mandante='Minera Ficticia',
                                              fecha_inicio=date.today())
        self.forestal = Servicio.objects.create(empresa=self.empresa, nombre='Faena Forestal', mandante='Forestal Sur',
                                                fecha_inicio=date.today())
        for tipo in (self.licencia, self.f30):
            # El mandante se compara sin distinguir mayúsculas ni espacios.
            Requisito.objects.create(empresa=self.empresa, mandante='  minera   FICTICIA ', nombre=tipo.nombre,
                                     tipo_documento=tipo.nombre, tipo=tipo)
        self.carpeta_id = self.carpeta()['id']

    def crear(self, faena, nombre='Rosa Fuentes', rut='12.345.678-5'):
        self.como('Administrador del cliente')
        r = self.client.post('/api/trabajadores/', {'empresa_id': self.empresa.pk, 'nombre': nombre, 'rut': rut,
                                                    'servicio_id': faena.pk if faena else None}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return r.data['id']

    def editar(self, trabajador_id, **cambios):
        self.como('Administrador del cliente')
        r = self.client.patch(f'/api/trabajadores/{trabajador_id}/', cambios, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def requeridos(self, trabajador_id, consulta='', rol='Administrador del cliente'):
        self.como(rol)
        r = self.client.get(f'/api/trabajadores/{trabajador_id}/requeridos/{consulta}')
        self.assertEqual(r.status_code, 200, r.data)
        return {x['tipo']: x['estado'] for x in r.data}

    def cargar(self, tipo, trabajador_id, vence):
        self.como('Prevencionista')
        r = self.client.post('/api/documentos/carga-masiva/', {
            'empresa_id': self.empresa.pk, 'carpeta_id': self.carpeta_id, 'tipo_id': tipo.pk,
            'trabajadores': [trabajador_id], 'fecha_vencimiento': vence.isoformat() if vence else '',
            'archivos': [{'nombre': 'a.pdf', 'contenido': PDF}]}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        return r.data['guardados'][0]['id']

    def test_asignar_genera_la_lista_por_base_legal_y_mandante(self):
        rosa = self.crear(self.minera)
        self.assertEqual(self.requeridos(rosa), {'Examen preocupacional': 'PENDIENTE', 'Licencia de conducir': 'PENDIENTE'})
        luis = self.crear(self.forestal, 'Luis Soto', '11.111.111-1')
        self.assertEqual(self.requeridos(luis), {'Examen preocupacional': 'PENDIENTE'})  # sin requisitos del mandante
        ana = self.crear(None, 'Ana Díaz', '22.222.222-2')
        self.assertEqual(self.requeridos(ana), {})  # sin faena no se le exige nada
        self.assertEqual(DocumentoRequerido.objects.filter(tipo=self.f30).count(), 0)  # el F30 es de la empresa
        self.como('Administrador del cliente')
        r = self.client.get(f'/api/trabajadores/{rosa}/requeridos/').data[0]
        self.assertEqual({k: r[k] for k in ('trabajador', 'servicio', 'documento_id', 'fecha_vencimiento', 'departamento')},
                         {'trabajador': 'Rosa Fuentes', 'servicio': 'Faena Minera', 'documento_id': None,
                          'fecha_vencimiento': None, 'departamento': 'PRP'})

    def test_cambiar_de_faena_o_de_mandante(self):
        rosa = self.crear(self.minera)
        self.editar(rosa, servicio_id=self.forestal.pk)
        self.assertEqual(self.requeridos(rosa), {'Examen preocupacional': 'PENDIENTE'})  # los de la faena anterior se van
        self.assertFalse(DocumentoRequerido.objects.filter(servicio=self.minera).exists())
        self.como('Administrador del cliente')
        r = self.client.patch(f'/api/servicios/{self.forestal.pk}/', {'mandante': 'Minera Ficticia'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIn('Licencia de conducir', self.requeridos(rosa))  # el nuevo mandante agrega lo suyo
        self.client.patch(f'/api/servicios/{self.forestal.pk}/', {'mandante': 'Otro'}, format='json')
        self.assertIn('Licencia de conducir', self.requeridos(rosa))  # y no se quita al volver a cambiar
        self.editar(rosa, servicio_id=None)
        self.assertEqual(self.requeridos(rosa), {})
        self.editar(rosa, servicio_id=self.minera.pk)
        self.editar(rosa, activo=False)
        DocumentoRequerido.objects.filter(trabajador_id=rosa).delete()
        self.editar(rosa, activo=True)  # al reactivarse vuelve a tener su lista
        self.assertEqual(len(self.requeridos(rosa)), 2)

    def test_cargar_el_documento_lo_cumple(self):
        rosa = self.crear(self.minera)
        self.cargar(self.examen, rosa, dias(-10))
        self.assertEqual(self.requeridos(rosa)['Examen preocupacional'], 'VENCIDO')
        vigente = self.cargar(self.examen, rosa, dias(200))  # el más reciente vigente es el que cuenta
        self.assertEqual(self.requeridos(rosa)['Examen preocupacional'], 'VIGENTE')
        self.assertEqual(DocumentoRequerido.objects.get(tipo=self.examen).documento_id, vigente)
        # La licencia requiere aprobación: cargada queda PENDIENTE hasta que se aprueba.
        licencia = self.cargar(self.licencia, rosa, dias(10))
        self.assertEqual(DocumentoRequerido.objects.get(tipo=self.licencia).documento_id, licencia)
        self.assertEqual(self.requeridos(rosa)['Licencia de conducir'], 'PENDIENTE')
        self.como('Prevencionista')
        self.client.post(f'/api/documentos/{licencia}/validacion/', {'estado': 'APROBADO'}, format='json')
        self.assertEqual(self.requeridos(rosa)['Licencia de conducir'], 'POR_VENCER')
        # El paso del tiempo también llega al requerido.
        call_command('tareas_diarias', fecha=dias(11).isoformat(), stdout=StringIO())
        self.assertEqual(DocumentoRequerido.objects.get(tipo=self.licencia).estado, 'VENCIDO')
        # Un documento de otro trabajador no cumple el requerido de Rosa.
        luis = self.crear(self.minera, 'Luis Soto', '11.111.111-1')
        self.cargar(self.examen, luis, dias(300))
        self.assertEqual(DocumentoRequerido.objects.get(tipo=self.examen, trabajador_id=rosa).documento_id, vigente)

    def test_un_requerido_nuevo_toma_el_documento_ya_cargado(self):
        ana = self.crear(None, 'Ana Díaz', '22.222.222-2')
        self.cargar(self.examen, ana, dias(100))
        self.editar(ana, servicio_id=self.forestal.pk)
        self.assertEqual(self.requeridos(ana), {'Examen preocupacional': 'VIGENTE'})

    def test_nuevos_tipos_y_requisitos_se_agregan(self):
        rosa = self.crear(self.forestal)
        self.como('admin')
        r = self.client.post('/api/tipos-documento/', {'nombre': 'Curso de altura', 'base_legal': True,
                                                       'por_trabajador': True}, format='json')
        self.assertEqual((r.status_code, r.data['por_trabajador']), (201, True))
        self.assertIn('Curso de altura', self.requeridos(rosa))
        self.como('Administrador del cliente')
        r = self.client.post('/api/requisitos/', {'empresa_id': self.empresa.pk, 'mandante': 'forestal sur',
                                                  'nombre': 'Licencia', 'tipo_id': self.licencia.pk}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertIn('Licencia de conducir', self.requeridos(rosa))
        # Si el tipo deja de exigirse por trabajador, la lista lo oculta.
        self.como('admin')
        self.client.patch(f'/api/tipos-documento/{self.licencia.pk}/', {'por_trabajador': False}, format='json')
        self.assertNotIn('Licencia de conducir', self.requeridos(rosa))
        self.assertEqual(sincronizar_requeridos(TrabajadorNomina.objects.all()), 0)  # repetir no duplica

    def test_filtro_por_estado_y_lista_de_la_faena(self):
        rosa = self.crear(self.minera)
        luis = self.crear(self.minera, 'Luis Soto', '11.111.111-1')
        self.cargar(self.examen, rosa, dias(100))
        self.assertEqual(self.requeridos(rosa, '?estado=PENDIENTE'), {'Licencia de conducir': 'PENDIENTE'})
        self.assertEqual(self.requeridos(rosa, '?estado=VIGENTE,VENCIDO'), {'Examen preocupacional': 'VIGENTE'})
        self.como('Administrador del cliente')
        self.assertEqual(self.client.get(f'/api/trabajadores/{rosa}/requeridos/?estado=FALTA').status_code, 400)
        r = self.client.get(f'/api/servicios/{self.minera.pk}/requeridos/?estado=PENDIENTE')
        self.assertEqual(sorted((x['trabajador'], x['tipo']) for x in r.data),
                         [('Luis Soto', 'Examen preocupacional'), ('Luis Soto', 'Licencia de conducir'),
                          ('Rosa Fuentes', 'Licencia de conducir')])
        self.editar(luis, activo=False)  # la faena muestra solo la nómina activa
        r = self.client.get(f'/api/servicios/{self.minera.pk}/requeridos/')
        self.assertEqual({x['trabajador'] for x in r.data}, {'Rosa Fuentes'})

    def test_aislamiento(self):
        rosa = self.crear(self.minera)
        # Otra empresa no ve al trabajador ni la faena.
        ajeno = get_user_model().objects.create_user('ajeno', email='ajeno@op.test')
        ajeno.groups.add(Group.objects.get(name='Administrador del cliente'))
        VinculoEmpresa.objects.create(usuario=ajeno, empresa=self.otra, rut='19999999-9', correo=ajeno.email)
        self.client.force_authenticate(ajeno)
        self.assertEqual(self.client.get(f'/api/trabajadores/{rosa}/requeridos/').status_code, 404)
        self.assertEqual(self.client.get(f'/api/servicios/{self.minera.pk}/requeridos/').status_code, 404)
        # El supervisor ve solo los de sus faenas.
        self.como('Supervisor')
        self.assertEqual(self.client.get(f'/api/trabajadores/{rosa}/requeridos/').status_code, 404)
        self.assertEqual(self.client.get(f'/api/servicios/{self.minera.pk}/requeridos/').status_code, 404)
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=self.minera)
        self.assertEqual(len(self.requeridos(rosa, rol='Supervisor')), 2)
        self.assertEqual(self.client.get(f'/api/servicios/{self.minera.pk}/requeridos/').status_code, 200)
        # El trabajador ve solo su propia ficha y no la lista de la faena.
        self.como('Trabajador')
        self.assertEqual(self.client.get(f'/api/trabajadores/{rosa}/requeridos/').status_code, 404)
        self.assertEqual(self.client.get(f'/api/servicios/{self.minera.pk}/requeridos/').status_code, 403)
        rut = VinculoEmpresa.objects.get(usuario=self.cuentas['Trabajador'], empresa=self.empresa).rut
        TrabajadorNomina.objects.filter(pk=rosa).update(rut=rut)
        self.assertEqual(len(self.requeridos(rosa, rol='Trabajador')), 2)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'/api/trabajadores/{rosa}/requeridos/').status_code, 401)
