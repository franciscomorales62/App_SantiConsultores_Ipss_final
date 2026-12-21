"""RF_11 CA1 y CA2, RF_03 CA3 (HR-23; H-14): porcentaje de cumplimiento calculado en el servidor."""
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import connection
from django.test.utils import CaptureQueriesContext

from usuarios.models import Carpeta, Departamento, Documento, VinculoEmpresa

from .cumplimiento import porcentaje_de, semaforo
from .models import AsignacionServicio, DocumentoRequerido, Requisito, Servicio, TrabajadorNomina
from .tests_ea3 import Base, doc, tipo_cat

E = Documento.Estado
# Vencimiento coherente con cada estado: el servidor aplica el paso del tiempo antes de contar (HR-09).
VENCE = {E.VIGENTE: 200, E.POR_VENCER: 5, E.VENCIDO: -5}


class CumplimientoTests(Base):
    def setUp(self):
        super().setUp()
        # Se parte sin los requeridos de la demo: cada prueba arma los suyos.
        DocumentoRequerido.objects.all().delete()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        Servicio.objects.filter(pk=self.faena.pk).update(mandante='Minera Uno')
        self.otra_faena = Servicio.objects.create(empresa=self.empresa, nombre='Faena B', mandante='Minera Dos',
                                                  fecha_inicio=date.today())
        self.ana = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Ana Díaz',
                                                   rut='16666666-K', cargo='Rigger')
        self.beto = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.otra_faena, nombre='Beto Soto',
                                                    rut='12222222-2', cargo='Soldador')
        self.f30 = tipo_cat('F30', departamento='RRHH', por_trabajador=False)

    def requisito(self, tipo=None, mandante='Minera Uno', empresa=None):
        tipo = tipo or self.f30
        return Requisito.objects.create(empresa=empresa or self.empresa, mandante=mandante, nombre=tipo.nombre,
                                        tipo_documento=tipo.nombre, tipo=tipo)

    def requeridos(self, estados, trabajador=None, departamento='PREVENCION'):
        """Un requerido por estado, cada uno de un tipo propio; los que no son FALTA, con un documento del trabajador."""
        trabajador = trabajador or self.ana
        dep, _ = Departamento.objects.get_or_create(empresa=self.empresa, codigo=departamento)
        carpeta, _ = Carpeta.objects.get_or_create(departamento=dep, nombre='Exámenes')
        n = DocumentoRequerido.objects.count()
        for i, estado in enumerate(estados, start=n):
            tipo = tipo_cat(f'Examen {i}', departamento=departamento, por_trabajador=True)
            documento = None if estado == 'FALTA' else Documento.objects.create(
                carpeta=carpeta, nombre=f'Examen {i}', tipo=tipo.nombre, tipo_documento=tipo,
                fecha_documento=date.today(), estado=estado,
                fecha_vencimiento=date.today() + timedelta(days=VENCE[estado]) if estado in VENCE else None)
            if documento:
                documento.trabajadores.add(trabajador)
            DocumentoRequerido.objects.create(trabajador=trabajador, servicio_id=trabajador.servicio_id, tipo=tipo,
                                              documento=documento,
                                              estado=E.PENDIENTE if documento is None else estado)

    def cumplimiento(self, rol='Prevencionista', **params):
        self.como(rol)
        return self.client.get('/api/cumplimiento/', params)

    def grupo(self, r, clave):
        return next(g for g in r.data['grupos'] if g['clave'] == clave)

    def test_requisitos_sin_documentos_dan_cero_rojo(self):
        """H-14: antes una empresa sin documentos mostraba 100 % verde."""
        self.requisito()
        self.requisito(tipo_cat('Póliza de seguro', por_trabajador=False))
        g = self.grupo(self.cumplimiento(), f'empresa-{self.empresa.pk}')
        self.assertEqual((g['requeridos'], g['cumplidos'], g['faltan'], g['pendientes']), (2, 0, 2, 2))
        self.assertEqual((g['porcentaje'], g['semaforo'], g['sin_requisitos']), (0, 'ROJO', False))
        # Con el F30 cargado y vigente: 1 de 2.
        doc(self.empresa, 'F30', date.today() + timedelta(days=200))
        g = self.grupo(self.cumplimiento(), f'empresa-{self.empresa.pk}')
        self.assertEqual((g['vigentes'], g['porcentaje'], g['semaforo']), (1, 50, 'ROJO'))

    def test_sin_requisitos_no_es_cien_por_ciento(self):
        r = self.cumplimiento('admin')
        g = self.grupo(r, f'empresa-{self.otra.pk}')
        self.assertEqual((g['sin_requisitos'], g['porcentaje'], g['semaforo'], g['requeridos']), (True, None, None, 0))

    def test_rechazados_pendientes_y_vencidos_no_suman(self):
        self.requeridos([E.VIGENTE, E.POR_VENCER, E.RECHAZADO, E.PENDIENTE, E.VENCIDO, 'FALTA'])
        # Requisito de empresa con su documento rechazado (por ejemplo, el de un registro rechazado): no cumple.
        self.requisito()
        Documento.objects.filter(pk=doc(self.empresa, 'F30', None).pk).update(estado=E.RECHAZADO)
        g = self.grupo(self.cumplimiento(), f'empresa-{self.empresa.pk}')
        self.assertEqual((g['requeridos'], g['cumplidos'], g['vigentes'], g['por_vencer'], g['vencidos'],
                          g['pendientes'], g['faltan'], g['rechazados']), (7, 2, 1, 1, 1, 3, 2, 1))
        self.assertEqual((g['porcentaje'], g['semaforo']), (29, 'ROJO'))

    def test_umbrales_del_semaforo(self):
        self.assertEqual([semaforo(p) for p in (100, 90, 89, 70, 69, 0, None)],
                         ['VERDE', 'VERDE', 'AMARILLO', 'AMARILLO', 'ROJO', 'ROJO', None])
        # Redondeo como en la pantalla: 0,5 hacia arriba.
        self.assertEqual((porcentaje_de(1, 8), porcentaje_de(5, 8), porcentaje_de(0, 0)), (13, 63, None))
        clave = f'empresa-{self.empresa.pk}'
        self.requeridos([E.VIGENTE] * 9 + [E.RECHAZADO])
        self.assertEqual(self.grupo(self.cumplimiento(), clave)['semaforo'], 'VERDE')  # 90 %
        self.requeridos([E.PENDIENTE] * 3)
        g = self.grupo(self.cumplimiento(), clave)
        self.assertEqual((g['porcentaje'], g['semaforo']), (69, 'ROJO'))  # 9 de 13
        DocumentoRequerido.objects.filter(estado=E.PENDIENTE).first().delete()
        DocumentoRequerido.objects.filter(estado=E.PENDIENTE).first().delete()
        g = self.grupo(self.cumplimiento(), clave)
        self.assertEqual((g['porcentaje'], g['semaforo']), (82, 'AMARILLO'))  # 9 de 11

    def test_niveles_faena_departamento_y_carpeta(self):
        self.requeridos([E.VIGENTE, 'FALTA'])                       # Ana, faena 1, Prevención
        self.requeridos([E.VIGENTE], trabajador=self.beto)          # Beto, faena B, Prevención
        self.requisito()                                            # F30 de Minera Uno (faena 1), RRHH, sin documento
        self.requisito(tipo_cat('Póliza de seguro', por_trabajador=False), mandante='Minera Sin Faena')
        r = self.cumplimiento(nivel='faena')
        uno, dos = self.grupo(r, f'faena-{self.faena.pk}'), self.grupo(r, f'faena-{self.otra_faena.pk}')
        self.assertEqual((uno['requeridos'], uno['cumplidos'], uno['mandante']), (3, 1, 'Minera Uno'))
        self.assertEqual((dos['requeridos'], dos['porcentaje'], dos['semaforo']), (1, 100, 'VERDE'))
        # Una faena: solo sus unidades; la de otra empresa no se encuentra.
        r = self.cumplimiento(nivel='faena', servicio=self.otra_faena.pk)
        self.assertEqual([g['clave'] for g in r.data['grupos']], [f'faena-{self.otra_faena.pk}'])
        ajena = Servicio.objects.create(empresa=self.otra, nombre='Ajena', fecha_inicio=date.today())
        self.assertEqual(self.cumplimiento(nivel='faena', servicio=ajena.pk).status_code, 404)

        r = self.cumplimiento(nivel='departamento')
        prev = self.grupo(r, f'departamento-{self.empresa.pk}-PREVENCION')
        rrhh = self.grupo(r, f'departamento-{self.empresa.pk}-RRHH')
        self.assertEqual((prev['requeridos'], prev['cumplidos'], prev['departamento']), (3, 2, 'PRP'))
        self.assertEqual((rrhh['requeridos'], rrhh['cumplidos']), (1, 0))
        self.assertTrue(self.grupo(r, f'departamento-{self.empresa.pk}-OPERACIONES')['sin_requisitos'])
        self.assertEqual(self.grupo(r, f'departamento-{self.empresa.pk}-')['nombre'], 'Sin departamento')  # la póliza

        r = self.cumplimiento(nivel='carpeta')
        carpeta = Carpeta.objects.get(departamento__empresa=self.empresa, departamento__codigo='PREVENCION',
                                      nombre='Exámenes')
        examenes = self.grupo(r, f'carpeta-{self.empresa.pk}-{carpeta.pk}')
        self.assertEqual((examenes['nombre'], examenes['requeridos'], examenes['cumplidos']),
                         ('Prevención de Riesgos · Exámenes', 2, 2))
        sin = self.grupo(r, f'carpeta-{self.empresa.pk}-sin-PREVENCION')
        self.assertEqual((sin['nombre'], sin['requeridos'], sin['carpeta_id']),
                         ('Prevención de Riesgos · Sin documento cargado', 1, None))
        self.assertEqual(self.cumplimiento(nivel='otro').status_code, 400)

    def test_inactivos_y_tipos_desmarcados_no_cuentan(self):
        self.requeridos(['FALTA'])
        self.requeridos(['FALTA'], trabajador=self.beto)
        TrabajadorNomina.objects.filter(pk=self.beto.pk).update(activo=False)
        # Un requisito de un tipo por trabajador ya está en los requeridos: no se cuenta dos veces.
        self.requisito(tipo_cat('Examen preocupacional', por_trabajador=True))
        g = self.grupo(self.cumplimiento(), f'empresa-{self.empresa.pk}')
        self.assertEqual(g['requeridos'], 1)

    def test_aislamiento_y_roles(self):
        self.requeridos(['FALTA'], trabajador=self.beto)
        self.requisito(empresa=self.otra)
        # Cada rol de la empresa ve solo la suya, entera: el supervisor también ve la faena que no tiene asignada.
        AsignacionServicio.objects.get_or_create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        for rol in ('Administrador del cliente', 'Supervisor', 'Prevencionista', 'Revisor'):
            r = self.cumplimiento(rol)
            self.assertEqual(r.status_code, 200, rol)
            self.assertEqual([g['empresa_id'] for g in r.data['grupos']], [self.empresa.pk], rol)
            self.assertEqual(r.data['grupos'][0]['requeridos'], 1, rol)
        self.assertEqual(self.cumplimiento('Prevencionista', empresa=self.otra.pk).status_code, 404)
        self.assertEqual(self.cumplimiento('Trabajador').status_code, 403)
        # SUPER_ADMIN: vista maestra con todas las empresas.
        r = self.cumplimiento('admin')
        self.assertEqual(self.grupo(r, f'empresa-{self.otra.pk}')['requeridos'], 1)
        self.assertEqual(len(self.cumplimiento('admin', empresa=self.otra.pk).data['grupos']), 1)
        # Una cuenta de la otra empresa no ve las cifras de esta.
        ajeno = get_user_model().objects.create_user('ajeno_cum')
        ajeno.groups.add(Group.objects.get(name='Prevencionista'))
        VinculoEmpresa.objects.create(usuario=ajeno, empresa=self.otra, rut='17777777-7', correo='ac@otra.test')
        self.client.force_authenticate(ajeno)
        r = self.client.get('/api/cumplimiento/')
        self.assertEqual([g['empresa_id'] for g in r.data['grupos']], [self.otra.pk])
        self.assertEqual(self.client.get('/api/cumplimiento/', {'empresa': self.empresa.pk}).status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get('/api/cumplimiento/').status_code, 401)

    def test_requisitos_y_alertas_sin_consultas_por_requisito(self):
        """H-25: la cantidad de consultas no crece con la cantidad de requisitos."""
        self.como('Prevencionista')

        def consultas(url):
            with CaptureQueriesContext(connection) as c:
                self.assertEqual(self.client.get(url).status_code, 200)
            return len(c.captured_queries)

        self.requisito()
        uno = {u: consultas(u) for u in ('/api/requisitos/', '/api/alertas/', '/api/cumplimiento/')}
        for i in range(5):
            self.requisito(tipo_cat(f'Certificado {i}', por_trabajador=False))
        cinco = {u: consultas(u) for u in uno}
        self.assertEqual(cinco, uno)
        estados = {r['nombre']: r['estado'] for r in self.client.get('/api/requisitos/').data}
        self.assertEqual(set(estados.values()), {'FALTA'})
