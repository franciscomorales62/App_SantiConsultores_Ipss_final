"""RF_13 CA2 (HR-27): el supervisor programa tareas en sus faenas; cargos, procedimiento y documentos requeridos."""
from datetime import date

from usuarios.models import Carpeta, Documento

from .models import AsignacionServicio, Bitacora, Formato, Servicio, TareaProgramada
from .tests_ea3 import Base, tipo_cat


class TareasDeFaenaTests(Base):
    def setUp(self):
        super().setUp()
        self.supervisor = self.cuentas['Supervisor']
        AsignacionServicio.objects.filter(usuario=self.supervisor).delete()
        self.suya = Servicio.objects.create(empresa=self.empresa, nombre='Faena del supervisor', mandante='M',
                                            fecha_inicio=date.today())
        self.ajena = Servicio.objects.create(empresa=self.empresa, nombre='Faena de otro', mandante='M',
                                             fecha_inicio=date.today())
        AsignacionServicio.objects.create(usuario=self.supervisor, servicio=self.suya)
        self.formato = Formato.objects.filter(estado=Formato.Estado.PUBLICADO).first()
        carpeta = Carpeta.objects.get(pk=self.carpeta()['id'])
        self.pts = Documento.objects.create(carpeta=carpeta, nombre='PTS izaje', tipo='Procedimiento',
                                            fecha_documento=date.today(), servicio=self.suya)
        self.examen = tipo_cat('Examen preocupacional')
        self.licencia = tipo_cat('Licencia de conducir')

    def programar(self, rol='Supervisor', servicio=None, **extra):
        self.como(rol)
        datos = {'servicio_id': (servicio or self.suya).pk, 'formato_id': self.formato.pk, 'frecuencia': 'DIARIA',
                 'fecha_inicio': date.today().isoformat(), 'hora': '08:30', **extra}
        return self.client.post('/api/tareas-programadas/', datos, format='json')

    def test_el_supervisor_programa_una_tarea_completa_en_su_faena(self):
        r = self.programar(nombre='  Izaje   de vigas ', cargos=['Rigger', ' rigger ', 'Operador de grúa', ''],
                           procedimiento_id=self.pts.pk, documentos_requeridos=[self.examen.pk, self.licencia.pk])
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual({k: r.data[k] for k in ('nombre', 'cargos', 'procedimiento_id', 'procedimiento', 'creada_por_id',
                                                  'puede_eliminar')},
                         {'nombre': 'Izaje de vigas', 'cargos': ['Rigger', 'Operador de grúa'],
                          'procedimiento_id': self.pts.pk, 'procedimiento': 'PTS izaje',
                          'creada_por_id': self.supervisor.pk, 'puede_eliminar': True})
        self.assertEqual({d['nombre'] for d in r.data['documentos_requeridos']},
                         {'Examen preocupacional', 'Licencia de conducir'})
        self.assertTrue(r.data['creada_por'])
        t = TareaProgramada.objects.get(pk=r.data['id'])
        self.assertEqual(t.creada_por, self.supervisor)
        self.assertTrue(Bitacora.objects.filter(accion='PROGRAMAR', objeto='tarea', objeto_id=str(t.pk),
                                                detalle__contains='Izaje de vigas').exists())
        # El calendario muestra los mismos datos de la tarea.
        evento = self.client.get('/api/calendario/').data[0]
        self.assertEqual((evento['nombre'], evento['creada_por_id']), ('Izaje de vigas', self.supervisor.pk))

    def test_403_en_una_faena_que_no_tiene_asignada(self):
        r = self.programar(servicio=self.ajena)
        self.assertEqual((r.status_code, str(r.data['detail'])), (403, 'Solo puedes programar tareas en tus faenas'))
        self.assertFalse(TareaProgramada.objects.exists())
        for rol in ('Trabajador', 'Revisor'):
            self.assertEqual(self.programar(rol=rol).status_code, 403)

    def test_el_supervisor_no_elimina_la_tarea_de_otro(self):
        ajena = self.programar(rol='Prevencionista').data['id']
        propia = self.programar().data['id']
        self.como('Supervisor')
        tareas = {t['id']: t['puede_eliminar'] for t in self.client.get('/api/tareas-programadas/').data}
        self.assertEqual(tareas, {ajena: False, propia: True})
        r = self.client.delete(f'/api/tareas-programadas/{ajena}/')
        self.assertEqual((r.status_code, str(r.data['detail'])), (403, 'Solo puedes eliminar las tareas que creaste'))
        self.assertEqual(self.client.delete(f'/api/tareas-programadas/{propia}/').status_code, 204)
        # La de una faena que no tiene asignada ni siquiera la ve.
        otra = self.programar(rol='Prevencionista', servicio=self.ajena).data['id']
        self.como('Supervisor')
        self.assertEqual(self.client.delete(f'/api/tareas-programadas/{otra}/').status_code, 404)
        # El prevencionista elimina cualquiera de su empresa.
        self.como('Prevencionista')
        self.assertEqual(self.client.delete(f'/api/tareas-programadas/{ajena}/').status_code, 204)

    def test_validaciones_del_procedimiento_cargos_y_documentos(self):
        dep_otra = self.otra.departamentos.first()
        ajeno = Documento.objects.create(carpeta=Carpeta.objects.create(departamento=dep_otra, nombre='X'),
                                         nombre='PTS ajeno', tipo='P', fecha_documento=date.today())
        r = self.programar(procedimiento_id=ajeno.pk)
        self.assertEqual(r.status_code, 400)
        self.assertIn('procedimiento', str(r.data))
        # El supervisor no ve los documentos de otra faena: tampoco puede usarlos como procedimiento.
        de_otra_faena = Documento.objects.create(carpeta=self.pts.carpeta, nombre='PTS ajeno', tipo='P',
                                                 fecha_documento=date.today(), servicio=self.ajena)
        self.assertEqual(self.programar(procedimiento_id=de_otra_faena.pk).status_code, 400)
        self.assertEqual(self.programar(cargos='Rigger').status_code, 400)
        self.assertEqual(self.programar(cargos=['x' * 121]).status_code, 400)
        self.assertEqual(self.programar(cargos=[f'C{i}' for i in range(21)]).status_code, 400)
        self.assertEqual(self.programar(documentos_requeridos=[999999]).status_code, 400)
        self.assertEqual(self.programar(nombre='n' * 181).status_code, 400)
        self.assertFalse(TareaProgramada.objects.exists())
        # Sin los campos nuevos sigue funcionando como antes.
        r = self.programar(rol='Administrador del cliente')
        self.assertEqual((r.status_code, r.data['nombre'], r.data['cargos'], r.data['procedimiento_id'],
                          r.data['documentos_requeridos']), (201, '', [], None, []))
