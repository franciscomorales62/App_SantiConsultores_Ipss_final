"""HR-15: inspección de área (SC-PRP-INS-01) publicada con preguntas provisorias, de prueba."""
from importlib import import_module

from django.apps import apps

from .models import AsignacionServicio, Formato, Notificacion, Registro, Servicio, VersionFormato
from .tests import FIRMA, PNG, Base

migracion = import_module('operacion.migrations.0019_inspeccion_area')
CODIGO = 'SC-PRP-INS-01'


class InspeccionTests(Base):
    def setUp(self):
        super().setUp()
        self.faena = Servicio.objects.filter(empresa=self.empresa).order_by('id').first()
        AsignacionServicio.objects.create(usuario=self.cuentas['Supervisor'], servicio=self.faena)
        self.formato = Formato.objects.get(codigo=CODIGO)
        self.items = self.formato.versiones.get(version=1).campos[2]['items']

    def valores(self, **cambios):
        return {'area': 'Galpón 3, nivel 2', 'motivo': 'Planificada (semanal)',
                'condiciones': {i: 'SI' for i in self.items}, 'firma_inspector': FIRMA, **cambios}

    def enviar(self, valores):
        self.como('Supervisor')
        return self.client.post('/api/registros/', {
            'formato_id': self.formato.pk, 'version': 1, 'empresa_id': self.empresa.pk, 'servicio_id': self.faena.pk,
            'valores': valores, 'automaticos': {'fecha': '2026-12-20', 'hora': '10:00', 'dispositivo': 'test'},
        }, format='json')

    def test_publicada_con_sus_preguntas(self):
        self.assertEqual((self.formato.estado, self.formato.valida, self.formato.frecuencia),
                         ('PUBLICADO', 'Prevencionista', 'SEMANAL'))
        campos = self.formato.versiones.get(version=1).campos
        self.assertEqual([c['id'] for c in campos], ['area', 'motivo', 'condiciones', 'medidas', 'fotos', 'firma_inspector'])
        self.assertEqual(len(self.items), 13)
        self.assertFalse(campos[2].get('criticos'))  # sin ítems críticos: no dispara el aviso "AST NO APTO"
        self.como('Supervisor')
        visibles = {f['codigo']: f['estado'] for f in self.client.get('/api/formatos/').data}
        self.assertEqual(visibles[CODIGO], 'PUBLICADO')

    def test_todo_en_si_queda_apto(self):
        r = self.enviar(self.valores())
        self.assertEqual(r.status_code, 201, r.data)
        registro = Registro.objects.get(pk=r.data['id'])
        self.assertEqual((registro.automaticos['resultado'], registro.documento.carpeta.nombre),
                         ('APTO', 'Inspecciones y check-lists'))

    def test_un_no_exige_observacion_y_foto_y_queda_observado(self):
        condiciones = {**self.valores()['condiciones'], self.items[3]: 'NO'}
        r = self.enviar(self.valores(condiciones=condiciones))
        self.assertEqual(r.status_code, 400)
        self.assertEqual(set(r.data['errores']), {'condiciones__obs', 'condiciones__fotos'})
        r = self.enviar(self.valores(condiciones=condiciones, condiciones__obs='Extintor sin carga vigente',
                                     condiciones__fotos=[PNG], medidas='Recargar el extintor; bodega; viernes'))
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(Registro.objects.get(pk=r.data['id']).automaticos['resultado'], 'OBS')
        self.assertFalse(Notificacion.objects.filter(tipo=Notificacion.Tipo.NO_APTO).exists())

    def test_campos_obligatorios(self):
        r = self.enviar({'condiciones': {}})
        self.assertEqual(r.status_code, 400)
        self.assertTrue({'area', 'motivo', 'condiciones', 'firma_inspector'} <= set(r.data['errores']))

    def test_migracion_solo_publica_si_sigue_sin_configurar(self):
        # Base existente sin configurar (como producción): la migración la publica, y una segunda vez no duplica.
        VersionFormato.objects.filter(formato=self.formato).delete()
        Formato.objects.filter(pk=self.formato.pk).update(estado='SIN_CONFIGURAR', firma='', valida='', evidencia='')
        migracion.publicar(apps, None)
        migracion.publicar(apps, None)
        self.formato.refresh_from_db()
        self.assertEqual((self.formato.estado, self.formato.versiones.count()), ('PUBLICADO', 1))
        # Hacia atrás vuelve a quedar sin configurar.
        migracion.retirar(apps, None)
        self.formato.refresh_from_db()
        self.assertEqual((self.formato.estado, self.formato.versiones.count()), ('SIN_CONFIGURAR', 0))
        # Si alguien ya lo configuró con el constructor, no se toca.
        VersionFormato.objects.create(formato=self.formato, version=1, autor='Admin', campos=[
            {'id': 'a', 'etiqueta': 'A', 'tipo': 'texto', 'obligatorio': True}])
        Formato.objects.filter(pk=self.formato.pk).update(estado='BORRADOR')
        migracion.publicar(apps, None)
        migracion.retirar(apps, None)
        self.formato.refresh_from_db()
        self.assertEqual((self.formato.estado, list(self.formato.versiones.values_list('autor', flat=True))),
                         ('BORRADOR', ['Admin']))
