"""Pruebas de la app operacion: contrato frontend–backend v2.0 (RF_05 a RF_12)."""
import base64
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

from usuarios.models import Documento, Empresa, TipoDocumento, VinculoEmpresa

from .models import AsignacionServicio, Bitacora, Formato, Registro, Servicio, TrabajadorNomina
from .reglas import error_firma, errores_configuracion, validar_registro

PNG = 'data:image/png;base64,' + base64.b64encode(b'\x89PNG\r\n\x1a\n' + b'\x00' * 40).decode()
PDF = 'data:application/pdf;base64,' + base64.b64encode(b'%PDF-1.4\nficticio\n%%EOF').decode()


def lienzo(tinta=True, fondo=(0, 0, 0, 0), formato='PNG', tamano=(520, 160)):
    """Imagen como la que exporta el canvas de firma: transparente y, si hay tinta, con un trazo."""
    import io
    from PIL import Image, ImageDraw
    img = Image.new('RGBA', tamano, fondo)
    if tinta:
        ImageDraw.Draw(img).line((20, 120, 140, 30, 260, 110, 400, 40), fill=(4, 50, 74, 255), width=3)
    b = io.BytesIO()
    (img.convert('RGB') if formato == 'JPEG' else img).save(b, formato)
    tipo = 'jpeg' if formato == 'JPEG' else 'png'
    return f'data:image/{tipo};base64,' + base64.b64encode(b.getvalue()).decode()


FIRMA = lienzo()


class Base(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.empresa = Empresa.objects.create(razon_social='Montajes Ficticios', rut='76111222-8', contacto='c')
        cls.otra = Empresa.objects.create(razon_social='Otra Ficticia', rut='77333444-7', contacto='c')
        call_command('cargar_operacion_demo', stdout=open('/dev/null', 'w'))
        User = get_user_model()
        cls.admin = User.objects.create_superuser('raiz_op', 'raiz@op.test', 'x')
        cls.cuentas = {}
        for i, rol in enumerate(('Administrador del cliente', 'Supervisor', 'Prevencionista', 'Trabajador', 'Revisor')):
            u = User.objects.create_user(f'u{i}', email=f'u{i}@op.test', first_name=rol.split()[0], last_name='Prueba')
            u.groups.add(Group.objects.get(name=rol))
            VinculoEmpresa.objects.create(usuario=u, empresa=cls.empresa, rut=f'1{i}111111-{"1"}', correo=u.email)
            cls.cuentas[rol] = u

    def setUp(self):
        temporal = TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        ajuste = override_settings(MEDIA_ROOT=temporal.name)
        ajuste.enable()
        self.addCleanup(ajuste.disable)

    def como(self, rol):
        self.client.force_authenticate(self.admin if rol == 'admin' else self.cuentas[rol])

    def carpeta(self, nombre='Reportes diarios'):
        self.como('admin')
        carpetas = self.client.get(f'/api/carpetas/?empresa={self.empresa.pk}').data
        return next(c for c in carpetas if c['nombre'] == nombre)


class ReglasTests(APITestCase):
    def test_configuracion_valida_y_errores(self):
        self.assertEqual(errores_configuracion([]), ['Agrega al menos un campo'])
        campos = [{'id': 'a', 'etiqueta': '', 'tipo': 'lista'}, {'id': 'a', 'etiqueta': 'N', 'tipo': 'numero', 'min': 5, 'max': 1},
                  {'id': 'b', 'etiqueta': 'S', 'tipo': 'sna'}, {'id': 'c', 'etiqueta': 'T', 'tipo': 'tabla'}]
        e = ' | '.join(errores_configuracion(campos))
        for texto in ('sin etiqueta', 'repetido', 'necesita opciones', 'mínimo es mayor', 'al menos un ítem', 'necesita columnas'):
            self.assertIn(texto, e)

    def test_regla_si_es_no_exige_foto_y_observacion(self):
        campos = [{'id': 'v', 'etiqueta': 'V', 'tipo': 'sna', 'obligatorio': True, 'items': ['Guarda'],
                   'no_exige_evidencia': True}]
        self.assertEqual(set(validar_registro(campos, {'v': {'Guarda': 'NO'}})), {'v__obs', 'v__fotos'})
        self.assertEqual(validar_registro(campos, {'v': {'Guarda': 'NO'}, 'v__obs': 'suelta', 'v__fotos': [PNG]}), {})
        self.assertIn('v', validar_registro(campos, {'v': {}}))

    def test_numeros_tablas_y_fotos(self):
        campos = [{'id': 'n', 'etiqueta': 'N', 'tipo': 'numero', 'obligatorio': True, 'min': 0, 'max': 100},
                  {'id': 'f', 'etiqueta': 'F', 'tipo': 'foto', 'obligatorio': True, 'min_fotos': 2},
                  {'id': 't', 'etiqueta': 'T', 'tipo': 'tabla', 'obligatorio': True,
                   'columnas': [{'id': 'x', 'etiqueta': 'X', 'tipo': 'texto', 'obligatorio': True}]}]
        e = validar_registro(campos, {'n': 150, 'f': [PNG], 't': [{'x': ''}]})
        self.assertEqual(e, {'n': 'Máximo 100', 'f': 'Se requieren al menos 2 fotos', 't.0.x': 'Campo obligatorio'})
        self.assertEqual(validar_registro(campos, {'n': 'abc', 'f': [PNG, PNG], 't': []})['n'], 'Debe ser un número')

    def test_firma_dibujada_valida_y_rechazos(self):
        """RF_10 (firma en canvas): un lienzo sin trazo también es un PNG, por eso se mira la tinta."""
        self.assertIsNone(error_firma(FIRMA))
        self.assertIn('en blanco', error_firma(lienzo(tinta=False)))
        self.assertIn('en blanco', error_firma(lienzo(tinta=False, fondo=(255, 255, 255, 255))))
        self.assertIn('PNG', error_firma(lienzo(formato='JPEG')))
        self.assertIn('PNG', error_firma('Juan Pérez'))
        self.assertIn('dañada', error_firma(PNG))
        self.assertIn('dañada', error_firma('data:image/png;base64,FIRMA'))
        self.assertIn('PNG', error_firma(lienzo(tamano=(4000, 10))))
        campos = [{'id': 'f', 'etiqueta': 'Firma', 'tipo': 'firma', 'obligatorio': False}]
        self.assertEqual(validar_registro(campos, {'f': ''}), {})  # opcional y vacía: válida
        self.assertIn('en blanco', validar_registro(campos, {'f': lienzo(tinta=False)})['f'])

    def test_trabajador_repetido_en_la_lista_de_asistentes(self):
        campos = [{'id': 'a', 'etiqueta': 'A', 'tipo': 'tabla', 'obligatorio': True, 'columnas': [
            {'id': 'trabajador', 'etiqueta': 'T', 'tipo': 'trabajador', 'obligatorio': True},
            {'id': 'firma', 'etiqueta': 'F', 'tipo': 'firma', 'obligatorio': True}]}]
        filas = [{'trabajador': '1', 'firma': FIRMA}, {'trabajador': '2', 'firma': FIRMA}, {'trabajador': 1, 'firma': FIRMA}]
        self.assertEqual(validar_registro(campos, {'a': filas}), {'a.2.trabajador': 'Este trabajador ya está en la lista'})


class ServiciosYNominaTests(Base):
    def test_cada_empresa_ve_solo_su_nomina(self):
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'],
                                          servicio=Servicio.objects.filter(empresa=self.empresa).first())
        self.como('Supervisor')
        servicios = self.client.get('/api/servicios/').data
        self.assertTrue(servicios and all(s['empresa_id'] == self.empresa.pk for s in servicios))
        nomina = self.client.get(f'/api/trabajadores/?servicio={servicios[0]["id"]}').data
        self.assertTrue(nomina and all(t['servicio_id'] == servicios[0]['id'] for t in nomina))
        self.como('admin')
        self.assertGreater(len(self.client.get('/api/trabajadores/').data), len(nomina))


class FaenasTests(Base):
    """RF_13 CA1: crear y editar faenas desde la app (HR-01)."""

    def faena(self, **cambios):
        datos = {'empresa_id': self.empresa.pk, 'nombre': 'Montaje nave 4', 'mandante': 'Minera Ficticia Uno',
                 'lugar': 'Planta Aguas Blancas', 'fecha_inicio': '2026-12-01', 'fecha_termino': '2026-12-30'}
        datos.update(cambios)
        return datos

    def crear(self, rol='Administrador del cliente', **cambios):
        self.como(rol)
        return self.client.post('/api/servicios/', self.faena(**cambios), format='json')

    def test_administrador_crea_faena_completa_y_queda_en_bitacora(self):
        r = self.crear()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual({k: r.data[k] for k in ('nombre', 'mandante', 'lugar', 'fecha_inicio', 'fecha_termino', 'activa')},
                         {'nombre': 'Montaje nave 4', 'mandante': 'Minera Ficticia Uno', 'lugar': 'Planta Aguas Blancas',
                          'fecha_inicio': '2026-12-01', 'fecha_termino': '2026-12-30', 'activa': True})
        s = Servicio.objects.get(pk=r.data['id'])
        self.assertEqual((s.empresa, s.creada_por), (self.empresa, self.cuentas['Administrador del cliente']))
        self.assertTrue(Bitacora.objects.filter(accion='CREAR', objeto='faena', objeto_id=str(s.pk)).exists())
        self.assertFalse(AsignacionServicio.objects.filter(servicio=s).exists())

    def test_prevencionista_y_super_admin_crean_faenas(self):
        self.assertEqual(self.crear('Prevencionista').status_code, 201)
        self.assertEqual(self.crear('admin', empresa_id=self.otra.pk).status_code, 201)

    def test_campos_obligatorios_y_fechas(self):
        for campo in ('nombre', 'mandante', 'lugar', 'fecha_inicio', 'fecha_termino'):
            r = self.crear(**{campo: ''})
            self.assertEqual(r.status_code, 400, campo)
        r = self.crear(fecha_inicio='2026-12-30', fecha_termino='2026-12-01')
        self.assertEqual(r.status_code, 400)
        self.assertIn('anterior', str(r.data))
        self.assertEqual(self.crear(fecha_inicio='30-12-2026').status_code, 400)
        self.assertEqual(self.crear(nombre='x' * 181).status_code, 400)
        self.assertEqual(self.crear(fecha_termino='2026-12-01', fecha_inicio='2026-12-01').status_code, 201)

    def test_supervisor_crea_queda_asignado_y_solo_edita_las_suyas(self):
        r = self.crear('Supervisor')
        self.assertEqual(r.status_code, 201, r.data)
        supervisor = self.cuentas['Supervisor']
        self.assertTrue(AsignacionServicio.objects.filter(usuario=supervisor, servicio_id=r.data['id']).exists())
        self.assertTrue(r.data['puede_editar'])
        propia = self.client.patch(f'/api/servicios/{r.data["id"]}/', {'lugar': 'Patio norte'}, format='json')
        self.assertEqual((propia.status_code, propia.data['lugar']), (200, 'Patio norte'))
        ajena = Servicio.objects.filter(empresa=self.empresa).exclude(pk=r.data['id']).first()
        self.assertEqual(self.client.patch(f'/api/servicios/{ajena.pk}/', {'lugar': 'X'}, format='json').status_code, 403)
        listado = {s['id']: s['puede_editar'] for s in self.client.get('/api/servicios/').data}
        self.assertEqual(listado, {r.data['id']: True})  # HR-03: la faena no asignada ni siquiera aparece

    def test_trabajador_y_revisor_no_crean_ni_editan(self):
        s = Servicio.objects.filter(empresa=self.empresa).first()
        for rol in ('Trabajador', 'Revisor'):
            self.assertEqual(self.crear(rol).status_code, 403, rol)
            self.assertEqual(self.client.patch(f'/api/servicios/{s.pk}/', {'lugar': 'X'}, format='json').status_code, 403, rol)
            self.assertFalse(self.client.get('/api/servicios/').data[0]['puede_editar'])

    def test_aislamiento_entre_empresas(self):
        self.assertEqual(self.crear(empresa_id=self.otra.pk).status_code, 403)
        ajena = Servicio.objects.filter(empresa=self.otra).first() or Servicio.objects.create(
            empresa=self.otra, nombre='Ajena', fecha_inicio='2026-01-01')
        self.como('Administrador del cliente')
        self.assertEqual(self.client.patch(f'/api/servicios/{ajena.pk}/', {'lugar': 'X'}, format='json').status_code, 404)

    def test_editar_valida_fechas_contra_lo_guardado_y_desactivar(self):
        r = self.crear()
        url = f'/api/servicios/{r.data["id"]}/'
        self.assertEqual(self.client.patch(url, {'fecha_termino': '2026-11-01'}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'nombre': '  '}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'activa': 'no'}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(url, {}, format='json').status_code, 400)
        r = self.client.patch(url, {'activa': False}, format='json')
        self.assertEqual((r.status_code, r.data['activa']), (200, False))
        self.assertTrue(Bitacora.objects.filter(accion='DESACTIVAR', objeto='faena', objeto_id=str(r.data['id'])).exists())
        r = self.client.patch(url, {'nombre': 'Montaje nave 4B', 'activa': True}, format='json')
        self.assertEqual((r.data['nombre'], r.data['activa']), ('Montaje nave 4B', True))
        self.assertIn('Montaje nave 4 → Montaje nave 4B', Bitacora.objects.filter(accion='EDITAR', objeto='faena').last().detalle)

    def test_faena_desactivada_no_recibe_registros(self):
        r = self.crear()
        self.client.patch(f'/api/servicios/{r.data["id"]}/', {'activa': False}, format='json')
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio_id=r.data['id'])
        self.como('Supervisor')
        formato = Formato.objects.get(codigo='SC-OPE-RDA-01')
        enviado = self.client.post('/api/registros/', {
            'formato_id': formato.pk, 'version': 1, 'empresa_id': self.empresa.pk, 'servicio_id': r.data['id'],
            'valores': {'actividades': 'Montaje', 'avance': 40, 'dotacion': 8, 'incidentes': 'No', 'fotos': [PNG, PNG],
                        'firma_supervisor': FIRMA},
            'automaticos': {}}, format='json')
        self.assertEqual(enviado.status_code, 400)
        self.assertIn('desactivada', str(enviado.data))



class NominaTests(Base):
    """RF_13 CA1: la nómina de trabajadores se administra desde la app (HR-02)."""

    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        self.otra_faena = Servicio.objects.create(empresa=self.empresa, nombre='Faena B', mandante='M', lugar='L',
                                                  fecha_inicio='2026-12-01', fecha_termino='2026-12-31')

    def crear(self, rol='Administrador del cliente', **cambios):
        self.como(rol)
        datos = {'empresa_id': self.empresa.pk, 'nombre': 'Rosa Fuentes', 'rut': '12.345.678-5', 'cargo': 'Rigger',
                 'servicio_id': self.faena.pk}
        datos.update(cambios)
        return self.client.post('/api/trabajadores/', datos, format='json')

    def test_crear_trabajador_normaliza_rut_y_queda_en_bitacora(self):
        r = self.crear()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual({k: r.data[k] for k in ('nombre', 'rut', 'cargo', 'servicio_id', 'activo', 'puede_editar')},
                         {'nombre': 'Rosa Fuentes', 'rut': '12345678-5', 'cargo': 'Rigger', 'servicio_id': self.faena.pk,
                          'activo': True, 'puede_editar': True})
        self.assertTrue(Bitacora.objects.filter(accion='CREAR', objeto='trabajador', objeto_id=str(r.data['id'])).exists())
        self.assertEqual(self.crear(rut='11.111.111-1', servicio_id=None).data['servicio_id'], None)

    def test_rut_invalido_o_duplicado_y_nombre_obligatorio(self):
        self.assertEqual(self.crear().status_code, 201)
        duplicado = self.crear(rut='12345678-5', nombre='Otra')
        self.assertEqual(duplicado.status_code, 400)
        self.assertIn('Ya hay un trabajador con ese RUT', duplicado.data['detail'])
        malo = self.crear(rut='12.345.678-9')
        self.assertEqual((malo.status_code, malo.data['detail']), (400, 'El dígito verificador del RUT no coincide.'))
        self.assertEqual(self.crear(rut='abc').data['detail'], 'Ingresa un RUT válido.')
        self.assertEqual(self.crear(rut='11111111-1', nombre=' ').data['detail'], 'Indica el nombre del trabajador')
        # El mismo RUT sí puede estar en la nómina de otra empresa.
        self.assertEqual(self.crear('admin', empresa_id=self.otra.pk, servicio_id=None).status_code, 201)

    def test_inactivo_no_aparece_al_llenar_formatos(self):
        t = self.crear().data
        r = self.client.patch(f'/api/trabajadores/{t["id"]}/', {'activo': False}, format='json')
        self.assertEqual((r.status_code, r.data['activo']), (200, False))
        self.assertTrue(Bitacora.objects.filter(accion='DESACTIVAR', objeto='trabajador', objeto_id=str(t['id'])).exists())
        self.assertNotIn(t['id'], [x['id'] for x in self.client.get('/api/trabajadores/').data])
        self.assertNotIn(t['id'], [x['id'] for x in self.client.get(f'/api/trabajadores/?servicio={self.faena.pk}').data])
        self.assertIn(t['id'], [x['id'] for x in self.client.get('/api/trabajadores/?todos=1').data])

    def test_cambio_de_faena_queda_en_bitacora(self):
        t = self.crear().data
        r = self.client.patch(f'/api/trabajadores/{t["id"]}/', {'servicio_id': self.otra_faena.pk, 'cargo': 'Capataz'},
                              format='json')
        self.assertEqual((r.status_code, r.data['servicio_id'], r.data['cargo']), (200, self.otra_faena.pk, 'Capataz'))
        b = Bitacora.objects.get(accion='ASIGNAR_FAENA', objeto='trabajador', objeto_id=str(t['id']))
        self.assertIn(f'{self.faena.nombre} → Faena B', b.detalle)
        self.assertTrue(Bitacora.objects.filter(accion='EDITAR', objeto='trabajador', detalle__contains='Rigger → Capataz').exists())
        self.otra_faena.activa = False
        self.otra_faena.save()
        r = self.client.patch(f'/api/trabajadores/{t["id"]}/', {'servicio_id': self.faena.pk}, format='json')
        self.assertEqual(r.status_code, 200)
        r = self.client.patch(f'/api/trabajadores/{t["id"]}/', {'servicio_id': self.otra_faena.pk}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('desactivada', r.data['detail'])

    def test_supervisor_solo_administra_la_nomina_de_sus_faenas(self):
        sup = self.cuentas['Supervisor']
        AsignacionServicio.objects.create(usuario=sup, servicio=self.faena)
        propio = self.crear('Supervisor')
        self.assertEqual(propio.status_code, 201, propio.data)
        self.assertEqual(self.crear('Supervisor', rut='11111111-1', servicio_id=self.otra_faena.pk).status_code, 403)
        self.assertEqual(self.crear('Supervisor', rut='11111111-1', servicio_id=None).status_code, 400)
        ajeno = self.crear('Prevencionista', rut='22222222-2', servicio_id=self.otra_faena.pk).data
        self.como('Supervisor')
        self.assertEqual(self.client.patch(f'/api/trabajadores/{ajeno["id"]}/', {'cargo': 'X'}, format='json').status_code, 403)
        self.assertEqual(self.client.patch(f'/api/trabajadores/{propio.data["id"]}/', {'servicio_id': self.otra_faena.pk},
                                           format='json').status_code, 403)
        lista = {t['id']: t['puede_editar'] for t in self.client.get('/api/trabajadores/?todos=1').data}
        self.assertTrue(lista[propio.data['id']])
        self.assertNotIn(ajeno['id'], lista)  # HR-03: la nómina de una faena no asignada no se entrega

    def test_trabajador_y_revisor_no_administran_la_nomina(self):
        t = self.crear().data
        for rol in ('Trabajador', 'Revisor'):
            self.assertEqual(self.crear(rol, rut='11111111-1').status_code, 403)
            self.assertEqual(self.client.patch(f'/api/trabajadores/{t["id"]}/', {'cargo': 'X'}, format='json').status_code, 403)
        self.assertEqual(self.client.get('/api/trabajadores/').data[0]['puede_editar'], False)

    def test_aislamiento_entre_empresas(self):
        self.assertEqual(self.crear(empresa_id=self.otra.pk, servicio_id=None).status_code, 403)
        ajeno = self.crear('admin', empresa_id=self.otra.pk, servicio_id=None).data
        self.como('Administrador del cliente')
        self.assertEqual(self.client.patch(f'/api/trabajadores/{ajeno["id"]}/', {'cargo': 'X'}, format='json').status_code, 404)
        faena_ajena = Servicio.objects.create(empresa=self.otra, nombre='Ajena', mandante='M', lugar='L',
                                              fecha_inicio='2026-12-01', fecha_termino='2026-12-31')
        r = self.crear(rut='11111111-1', servicio_id=faena_ajena.pk)
        self.assertEqual((r.status_code, r.data['detail']), (400, 'La faena no pertenece a la empresa'))
        self.assertTrue(all(t['empresa_id'] == self.empresa.pk for t in self.client.get('/api/trabajadores/?todos=1').data))

class CarpetasTests(Base):
    def test_base_sin_empresa_y_materializada_por_empresa(self):
        self.como('Supervisor')
        base = self.client.get('/api/carpetas/').data
        self.assertEqual(len(base), 17)
        self.assertTrue(all(c['empresa_id'] is None for c in base))
        propias = self.client.get(f'/api/carpetas/?empresa={self.empresa.pk}').data
        self.assertEqual({c['nombre'] for c in propias}, {c['nombre'] for c in base})
        self.assertEqual(self.client.get(f'/api/carpetas/?empresa={self.otra.pk}').status_code, 403)

    def test_crear_renombrar_eliminar_y_reglas(self):
        self.carpeta()
        self.como('Administrador del cliente')
        r = self.client.post('/api/carpetas/', {'empresa_id': self.empresa.pk, 'departamento': 'OPE', 'nombre': 'Planos'})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['empresa_id'], self.empresa.pk)
        self.assertEqual(self.client.post('/api/carpetas/', {'empresa_id': self.empresa.pk, 'departamento': 'OPE',
                                                            'nombre': 'planos'}).status_code, 400)
        cid = r.data['id']
        r = self.client.patch(f'/api/carpetas/{cid}/', {'nombre': 'Planos aprobados', 'empresa_id': self.empresa.pk})
        self.assertEqual(r.data['nombre'], 'Planos aprobados')
        base = self.carpeta('Charlas y difusión')
        self.como('Administrador del cliente')
        r = self.client.patch(f'/api/carpetas/{base["id"]}/', {'nombre': 'X', 'empresa_id': self.empresa.pk})
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.client.delete(f'/api/carpetas/{cid}/?empresa={self.empresa.pk}').status_code, 204)
        self.como('Supervisor')
        self.assertEqual(self.client.post('/api/carpetas/', {'empresa_id': self.empresa.pk, 'departamento': 'OPE',
                                                            'nombre': 'Z'}).status_code, 403)


class DocumentosTests(Base):
    def tipo(self, nombre, **extra):
        """Id de un tipo del catálogo (HR-07)."""
        return (TipoDocumento.objects.filter(nombre__iexact=nombre).first()
                or TipoDocumento.objects.create(nombre=nombre, **extra)).pk

    def test_carga_masiva_guarda_validos_y_rechaza_con_motivo(self):
        carpeta = self.carpeta()
        self.como('Prevencionista')
        r = self.client.post('/api/documentos/carga-masiva/', {
            'empresa_id': self.empresa.pk, 'carpeta_id': carpeta['id'], 'tipo_id': self.tipo('Certificado'), 'fecha_vencimiento': '2027-01-31',
            'archivos': [{'nombre': 'a.pdf', 'contenido': PDF}, {'nombre': 'b.png', 'contenido': PNG},
                         {'nombre': 'falso.pdf', 'contenido': PNG}, {'nombre': 'x.exe', 'contenido': PDF}],
        }, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual([g['nombre_original'] for g in r.data['guardados']], ['a.pdf', 'b.png'])
        self.assertEqual([x['archivo'] for x in r.data['rechazados']], ['falso.pdf', 'x.exe'])
        self.assertEqual(r.data['guardados'][0]['fecha_vencimiento'], '2027-01-31')
        descarga = self.client.get(r.data['guardados'][0]['archivos'][0])
        self.assertEqual(descarga.status_code, 200)

    def test_carga_masiva_multipart_con_archivos_reales(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        carpeta = self.carpeta()
        self.como('Administrador del cliente')
        r = self.client.post('/api/documentos/carga-masiva/', {
            'empresa_id': self.empresa.pk, 'carpeta_id': carpeta['id'], 'tipo_id': self.tipo('Contrato'),
            'archivos': [SimpleUploadedFile('c.pdf', base64.b64decode(PDF.split(',')[1])),
                         SimpleUploadedFile('vacio.pdf', b'')],
        }, format='multipart')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(([g['nombre_original'] for g in r.data['guardados']], r.data['rechazados'][0]['archivo']),
                         (['c.pdf'], 'vacio.pdf'))

    def test_limites_y_permisos_de_carga(self):
        carpeta = self.carpeta()
        datos = {'empresa_id': self.empresa.pk, 'carpeta_id': carpeta['id'], 'tipo_id': self.tipo('R'), 'archivos': []}
        self.como('Administrador del cliente')
        self.assertEqual(self.client.post('/api/documentos/carga-masiva/', datos, format='json').status_code, 400)
        datos['archivos'] = [{'nombre': f'{i}.pdf', 'contenido': PDF} for i in range(51)]
        self.assertIn('50', str(self.client.post('/api/documentos/carga-masiva/', datos, format='json').data))
        datos['archivos'] = datos['archivos'][:1]
        for rol in ('Trabajador', 'Revisor'):
            self.como(rol)
            self.assertEqual(self.client.post('/api/documentos/carga-masiva/', datos, format='json').status_code, 403)
        datos['empresa_id'] = self.otra.pk
        self.como('Administrador del cliente')
        self.assertEqual(self.client.post('/api/documentos/carga-masiva/', datos, format='json').status_code, 403)

    def test_escaneo_observacion_del_revisor_y_trabajador_ve_solo_lo_suyo(self):
        # HR-04: la cuenta ve lo suyo según su ficha de nómina (mismo RUT que su vínculo con la empresa).
        ficha = TrabajadorNomina.objects.create(empresa=self.empresa, nombre='Trabajador Prueba', rut='13111111-1',
                                                cargo='Rigger')
        self.como('Prevencionista')
        r = self.client.post('/api/documentos/', {
            'empresa_id': self.empresa.pk, 'nombre': 'Anexo', 'departamento': 'RRHH', 'carpeta': 'Carpeta de ingreso',
            'trabajadores': [ficha.pk], 'fecha_vencimiento': '2027-06-30', 'obligatorio': True, 'archivos': [PDF],
        }, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['origen'], r.data['trabajador']), ('ESCANEO', 'Trabajador Prueba'))
        self.assertEqual(self.client.post('/api/documentos/', {'empresa_id': self.empresa.pk, 'nombre': 'x',
                                                              'carpeta': 'Carpeta de ingreso', 'departamento': 'RRHH',
                                                              'archivos': []}, format='json').status_code, 400)
        doc = r.data['id']
        self.como('Supervisor')
        self.assertEqual(self.client.post(f'/api/documentos/{doc}/observaciones/', {'texto': 'x'}).status_code, 403)
        self.como('Revisor')
        self.assertEqual(self.client.post(f'/api/documentos/{doc}/observaciones/', {'texto': ' '}).status_code, 400)
        r = self.client.post(f'/api/documentos/{doc}/observaciones/', {'texto': 'Falta firma', 'actualizar_hasta': '2026-12-15'})
        self.assertEqual(r.data['observaciones'][0]['rol'], 'REVISOR')
        self.assertEqual(r.data['observaciones'][0]['actualizar_hasta'], '2026-12-15')
        Documento.objects.create(carpeta_id=Documento.objects.get(pk=doc).carpeta_id, nombre='Ajeno', tipo='C',
                                 fecha_documento='2026-11-01', trabajador='Otra Persona')
        self.como('Trabajador')
        self.assertEqual([d['nombre'] for d in self.client.get('/api/documentos/').data], ['Anexo'])


class FormatosTests(Base):
    ficha = {'codigo': 'SC-OPE-PLA-01', 'nombre': 'Planilla nueva', 'departamento': 'OPE', 'carpeta_id': 15, 'ola': 2,
             'captura': ['F'], 'frecuencia': 'DIARIA', 'hora_limite': None, 'llena': 'Supervisor', 'firma': 'Supervisor',
             'valida': 'Prevencionista', 'evidencia': '', 'estado': 'PUBLICADO'}

    def test_crear_versionar_publicar_sin_programar(self):
        self.como('admin')
        r = self.client.post('/api/formatos/', self.ficha, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['estado'], 'SIN_CONFIGURAR')  # el estado que llega se ignora
        fid = r.data['id']
        self.assertEqual(self.client.post(f'/api/formatos/{fid}/estado/', {'estado': 'PUBLICADO'}).status_code, 400)
        campos = [{'id': 'obs', 'etiqueta': 'Observación', 'tipo': 'texto', 'obligatorio': True}]
        r = self.client.post(f'/api/formatos/{fid}/versiones/', {'campos': campos, 'autor': 'Admin'}, format='json')
        self.assertEqual((r.data['estado'], len(r.data['versiones'])), ('BORRADOR', 1))
        self.client.post(f'/api/formatos/{fid}/estado/', {'estado': 'PUBLICADO'})
        r = self.client.post(f'/api/formatos/{fid}/versiones/', {'campos': campos + [
            {'id': 'n', 'etiqueta': 'N', 'tipo': 'numero', 'obligatorio': False}]}, format='json')
        self.assertEqual((r.data['estado'], [v['version'] for v in r.data['versiones']]), ('PUBLICADO', [1, 2]))
        self.assertEqual(r.data['versiones'][0]['campos'], campos)  # la versión 1 no cambia

    def test_validaciones_y_permisos(self):
        self.como('admin')
        self.assertEqual(self.client.post('/api/formatos/', {**self.ficha, 'codigo': 'MAL'}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/api/formatos/', {**self.ficha, 'codigo': 'SC-PRP-CHA-01'}, format='json').status_code, 400)
        fid = Formato.objects.get(codigo='SC-PRP-INS-01').pk
        r = self.client.post(f'/api/formatos/{fid}/versiones/', {'campos': [{'id': 'a', 'etiqueta': '', 'tipo': 'texto'}]}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(f'/api/formatos/{fid}/', {**self.ficha, 'codigo': 'SC-PRP-INS-01', 'nombre': 'Inspección'}, format='json')
        self.assertEqual((r.data['nombre'], r.data['estado']), ('Inspección', 'SIN_CONFIGURAR'))
        self.como('Supervisor')
        self.assertEqual(self.client.post('/api/formatos/', self.ficha, format='json').status_code, 403)
        self.assertEqual(len(self.client.get('/api/formatos/').data), 25)

    def test_admin_del_cliente_no_modifica_formatos_comunes(self):
        """RNF_02: los formatos los usan todas las empresas; un cliente no puede editarlos, versionarlos ni retirarlos."""
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')
        self.como('Administrador del cliente')
        self.assertEqual(self.client.post('/api/formatos/', self.ficha, format='json').status_code, 403)
        self.assertEqual(self.client.patch(f'/api/formatos/{formato.pk}/', {'nombre': 'X'}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f'/api/formatos/{formato.pk}/versiones/', {'campos': [
            {'id': 'a', 'etiqueta': 'A', 'tipo': 'texto'}]}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f'/api/formatos/{formato.pk}/estado/', {'estado': 'RETIRADO'}).status_code, 403)
        formato.refresh_from_db()
        self.assertEqual((formato.nombre, formato.estado), ('Charla diaria de 5 minutos', 'PUBLICADO'))


class RegistrosTests(Base):
    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=self.faena)

    def valores(self):
        return {'actividades': 'Montaje eje A', 'avance': 40, 'dotacion': 8, 'incidentes': 'No', 'fotos': [PNG, PNG],
                'firma_supervisor': FIRMA}

    def enviar(self, valores, rol='Supervisor', empresa=None):
        self.como(rol)
        formato = Formato.objects.get(codigo='SC-OPE-RDA-01')
        return self.client.post('/api/registros/', {
            'formato_id': formato.pk, 'version': 1, 'empresa_id': (empresa or self.empresa).pk,
            'servicio_id': self.faena.pk if empresa is None else None,
            'valores': valores, 'automaticos': {'fecha': '2026-11-29', 'hora': '08:00', 'usuario': 'falso', 'dispositivo': 'test'},
        }, format='json')

    def test_registro_valido_crea_documento_y_fija_datos_automaticos(self):
        r = self.enviar(self.valores())
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['estado'], r.data['automaticos']['usuario']), ('ENVIADO', 'Supervisor Prueba'))
        doc = Registro.objects.get(pk=r.data['id']).documento
        self.assertEqual((doc.origen, doc.carpeta.nombre), ('FORMATO', 'Reportes diarios'))

    def test_el_servidor_rechaza_registros_incompletos_y_formatos_no_publicados(self):
        r = self.enviar({**self.valores(), 'fotos': [PNG]})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data['errores'], {'fotos': 'Se requieren al menos 2 fotos'})
        Formato.objects.filter(codigo='SC-OPE-RDA-01').update(estado='PAUSADO')
        self.assertIn('no está publicado', str(self.enviar(self.valores()).data))
        Formato.objects.filter(codigo='SC-OPE-RDA-01').update(estado='PUBLICADO')
        self.assertEqual(self.enviar(self.valores(), rol='Trabajador').status_code, 403)
        self.assertEqual(self.enviar(self.valores(), empresa=self.otra).status_code, 403)

    def test_validacion_exige_motivo_y_rol_validador(self):
        rid = self.enviar(self.valores()).data['id']
        url = f'/api/registros/{rid}/validacion/'
        self.assertEqual(self.client.post(url, {'estado': 'APROBADO'}).status_code, 403)
        self.como('Prevencionista')
        self.assertIn('motivo', str(self.client.post(url, {'estado': 'RECHAZADO'}).data))
        r = self.client.post(url, {'estado': 'RECHAZADO', 'motivo': 'Fotos borrosas'})
        self.assertEqual((r.data['estado'], r.data['motivo']), ('RECHAZADO', 'Fotos borrosas'))
        self.como('admin')
        self.assertEqual(len(self.client.get('/api/registros/').data), 1)

    def test_firma_en_blanco_no_se_acepta(self):
        r = self.enviar({**self.valores(), 'firma_supervisor': lienzo(tinta=False)})
        self.assertEqual(r.status_code, 400)
        self.assertIn('en blanco', r.data['errores']['firma_supervisor'])
        self.assertFalse(Registro.objects.exists())

    def test_validacion_es_unica(self):
        rid = self.enviar(self.valores()).data['id']
        url = f'/api/registros/{rid}/validacion/'
        self.como('Prevencionista')
        self.assertEqual(self.client.post(url, {'estado': 'APROBADO'}).status_code, 200)
        r = self.client.post(url, {'estado': 'RECHAZADO', 'motivo': 'Cambio de opinión'})
        self.assertEqual(r.status_code, 409)
        self.assertEqual(Registro.objects.get(pk=rid).estado, 'APROBADO')

    def test_trabajador_no_recibe_datos_de_toda_la_empresa(self):
        """RF_02 CA3: el menú oculta estas secciones y la API tampoco las entrega."""
        self.enviar(self.valores())
        self.como('Trabajador')
        for url in ('/api/registros/', '/api/requisitos/', '/api/alertas/', '/api/calendario/', '/api/tareas-programadas/'):
            self.assertEqual(self.client.get(url).status_code, 403, url)
        self.assertEqual(self.client.get('/api/trabajadores/').data, [])
        self.como('Supervisor')
        self.assertEqual(len(self.client.get('/api/registros/').data), 1)
        self.assertTrue(self.client.get('/api/trabajadores/').data)

    def test_huella_se_registra_al_enviar_y_detecta_alteraciones(self):
        """RNF_03: la huella guardada al enviar no cambia; si alguien altera los datos en la base, la verificación falla."""
        r = self.enviar(self.valores())
        rid, registrada = r.data['id'], r.data['hash_sha256']
        self.assertEqual(len(registrada), 64)
        self.como('Prevencionista')
        v = self.client.get(f'/api/registros/{rid}/verificar/').data
        self.assertEqual((v['integro'], v['hash_registrado'], v['hash_actual']), (True, registrada, registrada))
        Registro.objects.filter(pk=rid).update(valores={**self.valores(), 'avance': 95})
        v = self.client.get(f'/api/registros/{rid}/verificar/').data
        self.assertFalse(v['integro'])
        self.assertEqual(v['hash_registrado'], registrada)
        self.assertTrue(Bitacora.objects.filter(accion='VERIFICAR', objeto_id=str(rid)).exists())
        self.como('Trabajador')
        self.assertEqual(self.client.get(f'/api/registros/{rid}/verificar/').status_code, 403)


class NominaEnRegistrosTests(Base):
    """RNF_02: un registro solo puede nombrar trabajadores de la nómina de su empresa."""

    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        self.propio = TrabajadorNomina.objects.filter(empresa=self.empresa, servicio=self.faena).first()
        servicio = Servicio.objects.create(empresa=self.otra, nombre='Faena ajena', fecha_inicio='2026-12-01')
        self.ajeno = TrabajadorNomina.objects.create(empresa=self.otra, servicio=servicio, nombre='Persona Ajena',
                                                     rut='9999999-9', cargo='Soldador')

    def charla(self, *ids):
        self.como('Supervisor')
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')
        return self.client.post('/api/registros/', {
            'formato_id': formato.pk, 'version': 1, 'empresa_id': self.empresa.pk, 'servicio_id': self.faena.pk,
            'valores': {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': str(i), 'firma': FIRMA} for i in ids],
                        'foto': [PNG], 'firma_supervisor': FIRMA},
            'automaticos': {},
        }, format='json')

    def test_trabajador_de_otra_empresa_se_rechaza(self):
        r = self.charla(self.ajeno.pk)
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data['errores'], {'asistentes.0.trabajador': 'El trabajador no pertenece a la nómina de la faena'})
        self.assertEqual(self.charla('no-es-id').status_code, 400)

    def test_trabajador_repetido_se_rechaza_y_la_nomina_propia_se_acepta(self):
        r = self.charla(self.propio.pk, self.propio.pk)
        self.assertEqual(r.data['errores'], {'asistentes.1.trabajador': 'Este trabajador ya está en la lista'})
        self.assertEqual(self.charla(self.propio.pk).status_code, 201)


class FaenasAsignadasTests(Base):
    """RF_02 CA4 (HR-03): el supervisor trabaja en sus faenas asignadas y cada registro queda ligado a su faena."""

    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        self.otra_faena = Servicio.objects.create(empresa=self.empresa, nombre='Faena B', mandante='Mandante B', lugar='L',
                                                  fecha_inicio='2026-12-01', fecha_termino='2027-12-31')
        self.supervisor = self.cuentas['Supervisor']
        AsignacionServicio.objects.create(usuario=self.supervisor, servicio=self.faena)
        self.del_a = TrabajadorNomina.objects.filter(empresa=self.empresa, servicio=self.faena).first()
        self.del_b = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.otra_faena, nombre='Rosa Faena B',
                                                     rut='12345678-5', cargo='Rigger')

    def charla(self, servicio_id, *trabajadores, rol='Supervisor'):
        self.como(rol)
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')
        return self.client.post('/api/registros/', {
            'formato_id': formato.pk, 'version': formato.versiones.order_by('-version').first().version,
            'empresa_id': self.empresa.pk, 'servicio_id': servicio_id,
            'valores': {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': str(t.pk), 'firma': FIRMA}
                                                             for t in trabajadores or (self.del_a,)],
                        'foto': [PNG], 'firma_supervisor': FIRMA},
            'automaticos': {}}, format='json')

    def test_registro_queda_en_su_faena_y_el_calendario_lo_marca_cumplido(self):
        from django.utils import timezone
        r = self.charla(self.faena.pk)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['servicio_id'], Registro.objects.get(pk=r.data['id']).servicio), (self.faena.pk, self.faena))
        hoy = timezone.localdate().isoformat()
        eventos = self.client.get(f'/api/calendario/?desde={hoy}&hasta={hoy}').data
        charla = next(e for e in eventos if e['codigo'] == 'SC-PRP-CHA-01')
        self.assertEqual((charla['servicio_id'], charla['estado']), (self.faena.pk, 'CUMPLIDA'))

    def test_el_pdf_muestra_la_faena(self):
        from unittest import mock

        from . import pdf_registro
        # HR-13: el PDF se genera y se guarda al enviar el registro.
        with mock.patch.object(pdf_registro, 'Table', wraps=pdf_registro.Table) as tabla:
            rid = self.charla(self.faena.pk).data['id']
        self.assertEqual(self.client.get(f'/api/registros/{rid}/pdf/').status_code, 200)
        textos = [[getattr(celda, 'text', celda) for celda in fila] for llamada in tabla.call_args_list for fila in llamada.args[0]]
        self.assertIn(['<b>Servicio / faena</b>', f'{self.faena.nombre} · mandante {self.faena.mandante or "—"}'], textos)

    def test_supervisor_no_ve_ni_registra_en_una_faena_no_asignada(self):
        r = self.charla(self.otra_faena.pk, self.del_b)
        self.assertEqual((r.status_code, r.data['detail']), (403, 'No tienes asignada esa faena'))
        r = self.charla(None)
        self.assertEqual((r.status_code, r.data['detail']), (400, 'Elige una de tus faenas para el registro'))
        ajeno = self.charla(self.otra_faena.pk, self.del_b, rol='Prevencionista')
        self.assertEqual(ajeno.status_code, 201, ajeno.data)
        self.como('Supervisor')
        self.assertEqual([s['id'] for s in self.client.get('/api/servicios/').data], [self.faena.pk])
        self.assertNotIn(ajeno.data['id'], [x['id'] for x in self.client.get('/api/registros/').data])
        self.assertEqual(self.client.get(f'/api/registros/{ajeno.data["id"]}/pdf/').status_code, 404)
        nomina = self.client.get('/api/trabajadores/').data
        self.assertTrue(nomina and all(t['servicio_id'] in (self.faena.pk, None) for t in nomina))
        self.assertEqual(self.client.get(f'/api/trabajadores/?servicio={self.otra_faena.pk}').data, [])
        from operacion.models import TareaProgramada
        TareaProgramada.objects.create(servicio=self.otra_faena, formato=Formato.objects.get(codigo='SC-PRP-CHA-01'),
                                       frecuencia='DIARIA', fecha_inicio='2026-01-01', hora='08:00')
        self.assertTrue(all(t['servicio_id'] == self.faena.pk for t in self.client.get('/api/tareas-programadas/').data))
        self.assertTrue(all(e['servicio_id'] == self.faena.pk for e in self.client.get('/api/calendario/').data))
        self.como('Prevencionista')  # el prevencionista sigue viendo toda su empresa
        self.assertIn(self.otra_faena.pk, {t['servicio_id'] for t in self.client.get('/api/tareas-programadas/').data})
        self.assertEqual(len(self.client.get('/api/servicios/').data), Servicio.objects.filter(empresa=self.empresa).count())

    def test_trabajadores_deben_ser_de_la_nomina_de_la_faena(self):
        r = self.charla(self.faena.pk, self.del_a, self.del_b)
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data['errores'], {'asistentes.1.trabajador': 'El trabajador no pertenece a la nómina de la faena'})

    def test_otros_roles_registran_en_cualquier_faena_de_la_empresa_o_sin_faena(self):
        self.assertEqual(self.charla(self.otra_faena.pk, self.del_b, rol='Prevencionista').status_code, 201)
        sin_faena = self.charla(None, self.del_b, rol='Prevencionista')
        self.assertEqual((sin_faena.status_code, sin_faena.data['servicio_id']), (201, None))
        for invalido in (0, 'x', True):
            r = self.charla(invalido, rol='Prevencionista')
            self.assertEqual((r.status_code, r.data['detail']), (400, 'La faena no pertenece a la empresa'), invalido)
        ajena = Servicio.objects.create(empresa=self.otra, nombre='Ajena', fecha_inicio='2026-12-01')
        self.assertEqual(self.charla(ajena.pk, rol='Prevencionista').status_code, 400)

    def test_asignar_y_quitar_supervisores_queda_en_bitacora(self):
        url = f'/api/servicios/{self.otra_faena.pk}/supervisores/'
        self.como('Prevencionista')
        r = self.client.get(url)
        self.assertEqual((r.status_code, r.data), (200, [{'id': self.supervisor.pk, 'nombre': 'Supervisor Prueba',
                                                          'correo': self.supervisor.email, 'asignado': False}]))
        r = self.client.put(url, {'usuario_ids': [self.supervisor.pk]}, format='json')
        self.assertEqual((r.status_code, r.data[0]['asignado']), (200, True))
        self.assertTrue(AsignacionServicio.objects.filter(usuario=self.supervisor, servicio=self.otra_faena).exists())
        self.assertTrue(Bitacora.objects.filter(accion='ASIGNAR', objeto='faena', objeto_id=str(self.otra_faena.pk),
                                                detalle__contains='Supervisor Prueba').exists())
        self.como('Supervisor')  # ahora la ve y registra en ella
        self.assertEqual(self.charla(self.otra_faena.pk, self.del_b).status_code, 201)
        self.como('Administrador del cliente')
        r = self.client.put(url, {'usuario_ids': []}, format='json')
        self.assertEqual((r.status_code, r.data[0]['asignado']), (200, False))
        self.assertTrue(Bitacora.objects.filter(accion='DESASIGNAR', objeto='faena', objeto_id=str(self.otra_faena.pk)).exists())
        self.assertEqual(self.charla(self.otra_faena.pk, self.del_b).status_code, 403)

    def test_permisos_y_validaciones_de_la_asignacion(self):
        url = f'/api/servicios/{self.faena.pk}/supervisores/'
        self.como('Supervisor')  # ve en solo lectura las suyas
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.get(f'/api/servicios/{self.otra_faena.pk}/supervisores/').status_code, 403)
        self.assertEqual(self.client.put(url, {'usuario_ids': []}, format='json').status_code, 403)
        for rol in ('Trabajador', 'Revisor'):
            self.como(rol)
            self.assertEqual(self.client.get(url).status_code, 403, rol)
            self.assertEqual(self.client.put(url, {'usuario_ids': []}, format='json').status_code, 403, rol)
        self.como('Administrador del cliente')
        for malo in ({}, {'usuario_ids': 'x'}, {'usuario_ids': [True]},
                     {'usuario_ids': [self.cuentas['Prevencionista'].pk]}):
            self.assertEqual(self.client.put(url, malo, format='json').status_code, 400, malo)
        User = get_user_model()
        externo = User.objects.create_user('sup_otra', email='sup@otra.test')
        externo.groups.add(Group.objects.get(name='Supervisor'))
        VinculoEmpresa.objects.create(usuario=externo, empresa=self.otra, rut='19999999-1', correo=externo.email)
        self.assertEqual(self.client.put(url, {'usuario_ids': [externo.pk]}, format='json').status_code, 400)
        ajena = Servicio.objects.create(empresa=self.otra, nombre='Ajena', fecha_inicio='2026-12-01')
        self.assertEqual(self.client.get(f'/api/servicios/{ajena.pk}/supervisores/').status_code, 404)
        self.como('admin')
        r = self.client.put(f'/api/servicios/{ajena.pk}/supervisores/', {'usuario_ids': [externo.pk]}, format='json')
        self.assertEqual((r.status_code, [s['id'] for s in r.data if s['asignado']]), (200, [externo.pk]))

    def test_sesion_entrega_las_faenas_y_alertas_de_requisitos_por_mandante(self):
        self.como('Supervisor')
        yo = self.client.get('/api/auth/yo/').data
        self.assertEqual((yo['servicios'], yo['servicio_id']), ([self.faena.pk], self.faena.pk))
        AsignacionServicio.objects.create(usuario=self.supervisor, servicio=self.otra_faena)
        yo = self.client.get('/api/auth/yo/').data
        self.assertEqual((sorted(yo['servicios']), yo['servicio_id']), (sorted([self.faena.pk, self.otra_faena.pk]), None))
        self.otra_faena.activa = False
        self.otra_faena.save()
        self.assertEqual(self.client.get('/api/auth/yo/').data['servicios'], [self.faena.pk])
        self.como('Prevencionista')
        self.assertEqual(self.client.get('/api/auth/yo/').data['servicios'],
                         list(Servicio.objects.filter(empresa=self.empresa, activa=True).order_by('id').values_list('id', flat=True)))
        self.como('Trabajador')
        self.assertEqual(self.client.get('/api/auth/yo/').data['servicios'], [])
        # Alertas de requisitos: el supervisor ve las de los mandantes de sus faenas.
        AsignacionServicio.objects.filter(servicio=self.otra_faena).delete()
        from operacion.models import Requisito
        Requisito.objects.create(empresa=self.empresa, mandante='Mandante B', nombre='Solo de B', tipo_documento='ZZ')
        self.como('Supervisor')
        titulos = {a['titulo'] for a in self.client.get('/api/alertas/').data if a['tipo'] == 'FALTA'}
        self.assertNotIn('Solo de B', titulos)
        self.assertTrue(titulos)  # los de su faena siguen apareciendo
        self.como('Prevencionista')
        self.assertIn('Solo de B', {a['titulo'] for a in self.client.get('/api/alertas/').data})


class TrabajadorVeLoSuyoTests(Base):
    """RF_02 CA3 (HR-04): la cuenta del trabajador se vincula con su ficha de nómina por el RUT."""

    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        # La cuenta 'Trabajador' de Base tiene el RUT 13111111-1 en su vínculo.
        self.ficha = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Trabajador Prueba',
                                                     rut='13111111-1', cargo='Rigger')
        self.otro = TrabajadorNomina.objects.filter(empresa=self.empresa, servicio=self.faena).exclude(pk=self.ficha.pk).first()

    def charla(self, *fichas):
        self.como('Supervisor')
        formato = Formato.objects.get(codigo='SC-PRP-CHA-01')
        r = self.client.post('/api/registros/', {
            'formato_id': formato.pk, 'version': 1, 'empresa_id': self.empresa.pk, 'servicio_id': self.faena.pk,
            'valores': {'tema': 'Uso de EPP', 'asistentes': [{'trabajador': str(f.pk), 'firma': FIRMA} for f in fichas],
                        'foto': [PNG], 'firma_supervisor': FIRMA},
            'automaticos': {}}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return Registro.objects.get(pk=r.data['id'])

    def documentos(self, cuenta=None):
        self.client.force_authenticate(cuenta or self.cuentas['Trabajador'])
        r = self.client.get('/api/documentos/')
        self.assertEqual(r.status_code, 200)
        return {d['id'] for d in r.data}

    def test_ve_el_pdf_de_la_charla_donde_firmo_y_no_el_de_otra(self):
        propia, ajena = self.charla(self.ficha, self.otro), self.charla(self.otro)
        self.assertEqual(set(propia.trabajadores.all()), {self.ficha, self.otro})
        self.assertEqual(list(ajena.trabajadores.all()), [self.otro])
        visibles = self.documentos()
        self.assertIn(propia.documento_id, visibles)
        self.assertNotIn(ajena.documento_id, visibles)
        r = self.client.get(f'/api/documentos/{propia.documento_id}/descargar/')
        self.assertEqual((r.status_code, r['Content-Type']), (200, 'application/pdf'))
        self.assertEqual(self.client.get(f'/api/documentos/{ajena.documento_id}/descargar/').status_code, 404)
        # Los registros de la empresa siguen cerrados para el trabajador (P0).
        self.assertEqual(self.client.get('/api/registros/').status_code, 403)
        self.assertEqual(self.client.get(f'/api/registros/{propia.pk}/pdf/').status_code, 403)

    def test_un_homonimo_en_otra_ficha_no_ve_documentos_ajenos(self):
        propia = self.charla(self.ficha)
        carpeta = propia.documento.carpeta
        contrato = Documento.objects.create(carpeta=carpeta, nombre='Contrato', tipo='Contrato',
                                            fecha_documento='2026-11-01', trabajador='Trabajador Prueba')
        contrato.trabajadores.add(self.ficha)  # HR-08: asociado a su ficha
        solo_nombre = Documento.objects.create(carpeta=carpeta, nombre='Anexo', tipo='Contrato',
                                               fecha_documento='2026-11-01', trabajador='Trabajador Prueba')
        # El texto `trabajador` ya no da acceso: solo la relación con la ficha (HR-08).
        self.assertEqual(self.documentos(), {propia.documento_id, contrato.pk})
        self.assertNotIn(solo_nombre.pk, self.documentos())
        # Otra persona con el mismo nombre (otro RUT) y su propia cuenta.
        homonima = TrabajadorNomina.objects.create(empresa=self.empresa, servicio=self.faena, nombre='Trabajador Prueba',
                                                   rut='12345678-5', cargo='Soldador')
        cuenta = get_user_model().objects.create_user('homonimo', email='h@op.test', first_name='Trabajador',
                                                      last_name='Prueba')
        cuenta.groups.add(Group.objects.get(name='Trabajador'))
        VinculoEmpresa.objects.create(usuario=cuenta, empresa=self.empresa, rut=homonima.rut, correo=cuenta.email)
        self.assertEqual(self.documentos(cuenta), set())
        self.assertEqual(self.documentos(), {propia.documento_id, contrato.pk})

    def test_cuenta_sin_ficha_recibe_lista_vacia(self):
        self.charla(self.otro)
        self.ficha.delete()
        self.assertEqual(self.documentos(), set())
        from .api import nomina_de
        self.assertIsNone(nomina_de(self.cuentas['Trabajador'], self.otra))  # tampoco tiene ficha en otra empresa

    def test_backfill_enlaza_los_registros_existentes(self):
        from importlib import import_module

        from django.apps import apps
        registro = self.charla(self.ficha, self.otro)
        registro.trabajadores.clear()
        import_module('operacion.migrations.0007_registro_trabajadores').enlazar_trabajadores(apps, None)
        self.assertEqual(set(registro.trabajadores.all()), {self.ficha, self.otro})
