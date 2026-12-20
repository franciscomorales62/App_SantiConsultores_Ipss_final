"""RF_07 requisitos y alertas, RF_12 bitácora de auditoría y RF_13 calendario de faena."""
from datetime import date, timedelta

from django.db import IntegrityError
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.models import Documento
from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, REVISOR, SUPER_ADMIN, SUPERVISOR, empresa_usuario

from .api import (
    CODIGO_ROL, empresa_permitida, empresas_visibles, error, faenas_asignadas, fecha_o_nada, negar_trabajador, nombre_de,
    puede, rol_actual,
)
from .models import Bitacora, Formato, Observacion, Registro, Requisito, Servicio, TareaProgramada

MAX_DIAS_CALENDARIO = 62


# ---------------------------------------------------------------------------
# RF_12: bitácora
# ---------------------------------------------------------------------------

def auditar(request, accion, objeto, objeto_id='', detalle='', empresa=None):
    """Agrega una entrada a la bitácora. Nunca interrumpe la operación principal."""
    usuario = request.user if request.user.is_authenticated else None
    if empresa is None and usuario is not None:
        empresa = empresa_usuario(usuario)
    try:
        Bitacora.objects.create(
            empresa=empresa, usuario=usuario, usuario_nombre=nombre_de(usuario) if usuario else 'anónimo',
            rol=CODIGO_ROL.get(rol_actual(usuario), '') if usuario else '', accion=accion, objeto=objeto,
            objeto_id=str(objeto_id), detalle=str(detalle)[:2000], ip=request.META.get('REMOTE_ADDR'))
    except Exception:  # pragma: no cover - la auditoría no debe romper la operación
        pass


def bitacora_json(b):
    return {'id': b.id, 'fecha': b.fecha.isoformat(), 'empresa_id': b.empresa_id, 'usuario': b.usuario_nombre,
            'rol': b.rol, 'accion': b.accion, 'objeto': b.objeto, 'objeto_id': b.objeto_id, 'detalle': b.detalle}


class BitacoraView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if not puede(request.user, SUPER_ADMIN, GERENTE, REVISOR):
            error('Tu rol no puede consultar la bitácora', 403)
        qs = Bitacora.objects.all() if puede(request.user, SUPER_ADMIN) else \
            Bitacora.objects.filter(empresa__in=empresas_visibles(request.user))
        p = request.query_params
        if p.get('empresa'):
            qs = qs.filter(empresa_id=p['empresa'])
        if p.get('accion'):
            qs = qs.filter(accion=p['accion'])
        return Response([bitacora_json(b) for b in qs[:500]])


# ---------------------------------------------------------------------------
# RF_07: requisitos por mandante y alertas de vencimiento
# ---------------------------------------------------------------------------

def estado_documento(d, hoy, dias_aviso=30):
    if d.fecha_vencimiento is None:
        return 'VIGENTE'
    if d.fecha_vencimiento < hoy:
        return 'VENCIDO'
    if d.fecha_vencimiento <= hoy + timedelta(days=dias_aviso):
        return 'POR_VENCER'
    return 'VIGENTE'


def requisito_json(r, hoy):
    docs = Documento.objects.filter(carpeta__departamento__empresa=r.empresa, tipo__iexact=r.tipo_documento)
    vigente = max(docs, key=lambda d: d.fecha_vencimiento or date.max, default=None)
    estado = 'FALTA' if vigente is None else estado_documento(vigente, hoy, r.dias_aviso)
    return {'id': r.id, 'empresa_id': r.empresa_id, 'mandante': r.mandante, 'nombre': r.nombre,
            'tipo_documento': r.tipo_documento, 'dias_aviso': r.dias_aviso, 'activo': r.activo, 'estado': estado,
            'documento_id': vigente.id if vigente else None,
            'fecha_vencimiento': vigente.fecha_vencimiento.isoformat() if vigente and vigente.fecha_vencimiento else None}


class RequisitosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        negar_trabajador(request.user, 'Tu rol no puede ver los requisitos de la empresa')
        hoy = date.today()
        qs = Requisito.objects.filter(empresa__in=empresas_visibles(request.user), activo=True)
        if request.query_params.get('empresa'):
            qs = qs.filter(empresa_id=request.query_params['empresa'])
        return Response([requisito_json(r, hoy) for r in qs])

    def post(self, request):
        if not puede(request.user, SUPER_ADMIN, GERENTE):
            error('Tu rol no puede definir requisitos', 403)
        d = request.data
        empresa = empresa_permitida(request.user, d.get('empresa_id'))
        campos = {k: str(d.get(k, '')).strip() for k in ('mandante', 'nombre', 'tipo_documento')}
        if not all(campos.values()):
            error('Indica mandante, nombre y tipo de documento')
        try:
            dias = int(d.get('dias_aviso', 30))
        except (TypeError, ValueError):
            dias = -1
        if not 1 <= dias <= 365:
            error('Los días de aviso deben estar entre 1 y 365')
        try:
            r = Requisito.objects.create(empresa=empresa, dias_aviso=dias, **campos)
        except IntegrityError:
            error('Ese mandante ya exige ese tipo de documento')
        auditar(request, 'CREAR', 'requisito', r.id, f'{r.mandante}: {r.nombre}', empresa)
        return Response(requisito_json(r, date.today()), status=201)


class RequisitoDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def delete(self, request, pk):
        if not puede(request.user, SUPER_ADMIN, GERENTE):
            error('Tu rol no puede definir requisitos', 403)
        r = Requisito.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).first()
        if r is None:
            raise NotFound('Requisito no encontrado')
        r.activo = False
        r.save(update_fields=['activo'])
        auditar(request, 'DESACTIVAR', 'requisito', r.id, r.nombre, r.empresa)
        return Response(status=204)


class AlertasView(APIView):
    """Documentos vencidos o por vencer, requisitos sin documento y observaciones con plazo vencido."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        negar_trabajador(request.user, 'Tu rol no puede ver las alertas de la empresa')
        hoy = date.today()
        empresas = empresas_visibles(request.user)
        alertas = []
        for d in Documento.objects.filter(carpeta__departamento__empresa__in=empresas, fecha_vencimiento__isnull=False,
                                          fecha_vencimiento__lte=hoy + timedelta(days=30)):
            estado = estado_documento(d, hoy)
            alertas.append({'tipo': estado, 'empresa_id': d.carpeta.departamento.empresa_id, 'documento_id': d.id,
                            'titulo': d.nombre, 'fecha': d.fecha_vencimiento.isoformat(),
                            'detalle': 'Documento vencido' if estado == 'VENCIDO' else 'Documento por vencer'})
        requisitos = Requisito.objects.filter(empresa__in=empresas, activo=True)
        asignadas = faenas_asignadas(request.user)
        if asignadas is not None:
            # RF_02 CA4: el supervisor ve los requisitos de los mandantes de sus faenas. Los documentos aún no
            # están ligados a una faena (HR-08), así que sus alertas siguen siendo de la empresa.
            requisitos = requisitos.filter(
                mandante__in=Servicio.objects.filter(pk__in=asignadas).values_list('mandante', flat=True))
        for r in requisitos:
            j = requisito_json(r, hoy)
            if j['estado'] == 'FALTA':
                alertas.append({'tipo': 'FALTA', 'empresa_id': r.empresa_id, 'documento_id': None,
                                'titulo': r.nombre, 'fecha': None, 'detalle': f'Exigido por {r.mandante}; sin documento'})
        for o in Observacion.objects.filter(documento__carpeta__departamento__empresa__in=empresas,
                                            actualizar_hasta__lt=hoy):
            alertas.append({'tipo': 'OBSERVACION', 'empresa_id': o.documento.carpeta.departamento.empresa_id,
                            'documento_id': o.documento_id, 'titulo': o.documento.nombre,
                            'fecha': o.actualizar_hasta.isoformat(), 'detalle': f'Plazo de observación vencido: {o.texto}'})
        orden = {'VENCIDO': 0, 'FALTA': 1, 'OBSERVACION': 2, 'POR_VENCER': 3}
        alertas.sort(key=lambda a: (orden[a['tipo']], a['fecha'] or ''))
        return Response(alertas)


# ---------------------------------------------------------------------------
# RF_13: calendario de faena
# ---------------------------------------------------------------------------

def tarea_json(t):
    return {'id': t.id, 'servicio_id': t.servicio_id, 'servicio': t.servicio.nombre, 'formato_id': t.formato_id,
            'codigo': t.formato.codigo, 'formato': t.formato.nombre, 'frecuencia': t.frecuencia,
            'fecha_inicio': t.fecha_inicio.isoformat(), 'fecha_fin': t.fecha_fin.isoformat() if t.fecha_fin else None,
            'hora': t.hora, 'responsable': t.responsable}


def tareas_visibles(usuario):
    """Tareas programadas de sus empresas; el supervisor, solo las de sus faenas asignadas (RF_02 CA4)."""
    qs = TareaProgramada.objects.filter(servicio__empresa__in=empresas_visibles(usuario)).select_related('servicio', 'formato')
    asignadas = faenas_asignadas(usuario)
    return qs if asignadas is None else qs.filter(servicio_id__in=asignadas)


def ocurre(t, dia):
    if dia < t.fecha_inicio or (t.fecha_fin and dia > t.fecha_fin):
        return False
    if t.frecuencia == TareaProgramada.Frecuencia.UNICA:
        return dia == t.fecha_inicio
    if t.frecuencia == TareaProgramada.Frecuencia.SEMANAL:
        return dia.weekday() == t.fecha_inicio.weekday()
    return True


class TareasProgramadasView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        negar_trabajador(request.user, 'Tu rol no puede ver el calendario de faena')
        return Response([tarea_json(t) for t in tareas_visibles(request.user)])

    def post(self, request):
        if not puede(request.user, SUPER_ADMIN, GERENTE, PREVENCIONISTA):
            error('Tu rol no puede programar tareas', 403)
        d = request.data
        servicio = Servicio.objects.filter(pk=d.get('servicio_id'), empresa__in=empresas_visibles(request.user)).first()
        if servicio is None:
            error('Elige un servicio de tu empresa')
        formato = Formato.objects.filter(pk=d.get('formato_id'), estado=Formato.Estado.PUBLICADO).first()
        if formato is None:
            error('Elige un formato publicado')
        if d.get('frecuencia') not in TareaProgramada.Frecuencia.values:
            error('Frecuencia no válida')
        inicio, fin = fecha_o_nada(d.get('fecha_inicio')), fecha_o_nada(d.get('fecha_fin'))
        if inicio is None:
            error('Indica la fecha de inicio')
        if fin and fin < inicio:
            error('La fecha de término es anterior al inicio')
        hora = str(d.get('hora') or '09:00')
        if len(hora) != 5 or hora[2] != ':' or not (hora[:2] + hora[3:]).isdigit() or int(hora[:2]) > 23 or int(hora[3:]) > 59:
            error('Hora no válida (HH:MM)')
        responsable = d.get('responsable') or 'SUPERVISOR'
        if responsable not in ('SUPERVISOR', 'PREVENCIONISTA'):
            error('Responsable no válido')
        t = TareaProgramada.objects.create(servicio=servicio, formato=formato, frecuencia=d['frecuencia'],
                                           fecha_inicio=inicio, fecha_fin=fin, hora=hora, responsable=responsable)
        auditar(request, 'PROGRAMAR', 'tarea', t.id, f'{formato.codigo} en {servicio.nombre}', servicio.empresa)
        return Response(tarea_json(t), status=201)


class TareaProgramadaDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def delete(self, request, pk):
        if not puede(request.user, SUPER_ADMIN, GERENTE, PREVENCIONISTA):
            error('Tu rol no puede programar tareas', 403)
        t = TareaProgramada.objects.filter(pk=pk, servicio__empresa__in=empresas_visibles(request.user)).first()
        if t is None:
            raise NotFound('Tarea no encontrada')
        auditar(request, 'ELIMINAR', 'tarea', t.id, t.formato.codigo, t.servicio.empresa)
        t.delete()
        return Response(status=204)


class CalendarioView(APIView):
    """Expande las tareas programadas entre dos fechas y marca las ya cumplidas con un registro."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        negar_trabajador(request.user, 'Tu rol no puede ver el calendario de faena')
        hoy = date.today()
        desde = fecha_o_nada(request.query_params.get('desde')) or hoy - timedelta(days=hoy.weekday())
        hasta = fecha_o_nada(request.query_params.get('hasta')) or desde + timedelta(days=6)
        if hasta < desde or (hasta - desde).days > MAX_DIAS_CALENDARIO:
            error(f'Rango no válido (máximo {MAX_DIAS_CALENDARIO} días)')
        tareas = list(tareas_visibles(request.user))
        hechos = set(Registro.objects.filter(empresa__in=empresas_visibles(request.user), creado__date__gte=desde,
                                             creado__date__lte=hasta)
                     .values_list('formato_id', 'servicio_id', 'creado__date'))
        eventos = []
        dia = desde
        while dia <= hasta:
            for t in tareas:
                if ocurre(t, dia):
                    cumplida = (t.formato_id, t.servicio_id, dia) in hechos
                    estado = 'CUMPLIDA' if cumplida else 'ATRASADA' if dia < hoy else 'PENDIENTE'
                    eventos.append({**tarea_json(t), 'tarea_id': t.id, 'fecha': dia.isoformat(), 'estado': estado})
            dia += timedelta(days=1)
        return Response(eventos)
