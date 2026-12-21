"""RF_07 requisitos y alertas, RF_12 bitácora de auditoría y RF_13 calendario de faena."""
from datetime import date, timedelta

from django.db import IntegrityError, transaction
from django.db.models import Q
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.models import Documento, TipoDocumento
from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, REVISOR, SUPER_ADMIN, SUPERVISOR, empresa_usuario

from .cumplimiento import NIVELES, calcular, estados_de_requisitos
from .estados import DIAS_AVISO, actualizar_por_fecha
from .api import (
    CODIGO_ROL, documentos_visibles, empresa_permitida, empresas_visibles, error, faenas_asignadas, fecha_o_nada, negar_trabajador, nombre_de,
    puede, rol_actual, tipo_del_catalogo,
)
from .models import (
    A_CODIGO_BACKEND, A_CODIGO_PAUTA, Bitacora, Formato, Observacion, Registro, Requisito, Servicio, TareaProgramada,
    TrabajadorNomina,
)
from .requeridos import sincronizar_requeridos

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

# ---------------------------------------------------------------------------
# RF_07 CA1 (HR-07): catálogo global de tipos de documento
# ---------------------------------------------------------------------------

def tipo_documento_json(t):
    return {'id': t.id, 'nombre': t.nombre, 'departamento': A_CODIGO_PAUTA.get(t.departamento),
            'obligatorio': t.obligatorio, 'vigencia_dias': t.vigencia_dias, 'base_legal': t.base_legal,
            'por_trabajador': t.por_trabajador, 'requiere_aprobacion': t.requiere_aprobacion, 'activo': t.activo}


def booleano(valor):
    return valor is True or str(valor).strip().lower() in ('true', '1', 'on', 'si', 'sí')


def aplicar_tipo_documento(tipo, datos):
    if 'nombre' in datos:
        tipo.nombre = ' '.join(str(datos.get('nombre') or '').split())
    if not tipo.nombre:
        error('Indica el nombre del tipo de documento')
    if len(tipo.nombre) > 100:
        error('El nombre puede tener hasta 100 caracteres')
    if 'departamento' in datos:
        departamento = datos.get('departamento') or ''
        if departamento and departamento not in A_CODIGO_BACKEND:
            error('Departamento no válido')
        tipo.departamento = A_CODIGO_BACKEND.get(departamento, '')
    if 'vigencia_dias' in datos:
        valor = datos.get('vigencia_dias')
        if valor in (None, ''):
            tipo.vigencia_dias = None
        else:
            try:
                tipo.vigencia_dias = int(valor)
            except (TypeError, ValueError):
                tipo.vigencia_dias = 0
            if not 1 <= tipo.vigencia_dias <= 3650:
                error('La vigencia debe estar entre 1 y 3650 días')
    for campo in ('obligatorio', 'base_legal', 'por_trabajador', 'requiere_aprobacion', 'activo'):
        if campo in datos:
            setattr(tipo, campo, booleano(datos[campo]))
    if TipoDocumento.objects.filter(nombre__iexact=tipo.nombre).exclude(pk=tipo.pk).exists():
        error('Ya existe un tipo de documento con ese nombre')
    tipo.save()
    if tipo.activo and tipo.por_trabajador:
        # HR-11: un tipo exigido a cada trabajador agrega sus requeridos (base legal: a todos; si no, por mandante).
        sincronizar_requeridos(TrabajadorNomina.objects.all())
    return tipo


def solo_santi(usuario):
    if not puede(usuario, SUPER_ADMIN):
        error('Solo Santi Consultores administra el catálogo de tipos de documento', 403)


class TiposDocumentoView(APIView):
    """El catálogo es común a todas las empresas: todos lo leen y solo el super administrador lo modifica."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        qs = TipoDocumento.objects.all()
        if not (puede(request.user, SUPER_ADMIN) and request.query_params.get('todos')):
            qs = qs.filter(activo=True)
        return Response([tipo_documento_json(t) for t in qs])

    def post(self, request):
        solo_santi(request.user)
        tipo = aplicar_tipo_documento(TipoDocumento(), request.data)
        auditar(request, 'CREAR', 'tipo_documento', tipo.id, tipo.nombre)
        return Response(tipo_documento_json(tipo), status=201)


class TipoDocumentoDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        solo_santi(request.user)
        tipo = TipoDocumento.objects.filter(pk=pk).first()
        if tipo is None:
            raise NotFound('Tipo de documento no encontrado')
        estaba_activo = tipo.activo
        aplicar_tipo_documento(tipo, request.data)
        accion = 'DESACTIVAR' if estaba_activo and not tipo.activo else 'ACTIVAR' if tipo.activo and not estaba_activo \
            else 'EDITAR'
        auditar(request, accion, 'tipo_documento', tipo.id, tipo.nombre)
        return Response(tipo_documento_json(tipo))


def requisito_json(r, hoy, calculado=None):
    """HR-09: cumplen los documentos con estado por fecha; PENDIENTE y RECHAZADO no cuentan.

    El requisito toma el documento que vence más tarde y aplica sus propios `dias_aviso`. Si solo hay documentos
    esperando validación, el requisito queda PENDIENTE; sin ninguno, FALTA. `calculado` viene de
    `cumplimiento.estados_de_requisitos`, que resuelve una lista entera con una sola consulta (H-25).
    """
    estado, vigente, _ = calculado or estados_de_requisitos([r], hoy)[r.id]
    return {'id': r.id, 'empresa_id': r.empresa_id, 'mandante': r.mandante, 'nombre': r.nombre,
            'tipo_documento': r.tipo.nombre if r.tipo else r.tipo_documento, 'tipo_id': r.tipo_id, 'dias_aviso': r.dias_aviso, 'activo': r.activo, 'estado': estado,
            'documento_id': vigente['id'] if vigente else None,
            'fecha_vencimiento': vigente['fecha_vencimiento'].isoformat() if vigente and vigente['fecha_vencimiento'] else None}


def requisitos_json(requisitos, hoy):
    requisitos = list(requisitos)
    estados = estados_de_requisitos(requisitos, hoy)
    return [requisito_json(r, hoy, estados[r.id]) for r in requisitos]


class RequisitosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        negar_trabajador(request.user, 'Tu rol no puede ver los requisitos de la empresa')
        hoy = date.today()
        qs = Requisito.objects.filter(empresa__in=empresas_visibles(request.user), activo=True).select_related('tipo')
        if request.query_params.get('empresa'):
            qs = qs.filter(empresa_id=request.query_params['empresa'])
        return Response(requisitos_json(qs, hoy))

    def post(self, request):
        if not puede(request.user, SUPER_ADMIN, GERENTE):
            error('Tu rol no puede definir requisitos', 403)
        d = request.data
        empresa = empresa_permitida(request.user, d.get('empresa_id'))
        campos = {k: str(d.get(k, '')).strip() for k in ('mandante', 'nombre')}
        if not all(campos.values()):
            error('Indica mandante y nombre del requisito')
        # HR-07: el tipo se elige del catálogo (ya no es texto libre).
        tipo = tipo_del_catalogo(d.get('tipo_id'))
        campos.update(tipo=tipo, tipo_documento=tipo.nombre)
        try:
            dias = int(d.get('dias_aviso', DIAS_AVISO))
        except (TypeError, ValueError):
            dias = -1
        if not 1 <= dias <= 365:
            error('Los días de aviso deben estar entre 1 y 365')
        try:
            # Punto de guardado: si choca con la restricción única, la transacción sigue utilizable.
            with transaction.atomic():
                r = Requisito.objects.create(empresa=empresa, dias_aviso=dias, **campos)
        except IntegrityError:
            error('Ese mandante ya exige ese tipo de documento')
        sincronizar_requeridos(TrabajadorNomina.objects.filter(empresa=empresa))  # HR-11: por mandante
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
        # RF_02 CA4 (HR-08): al supervisor, los documentos de sus faenas y los de la empresa sin faena.
        documentos = documentos_visibles(request.user)
        # HR-09: el estado guardado manda ("por vencer" a 15 días); antes se aplica el paso del tiempo.
        actualizar_por_fecha(hoy)
        for d in documentos.filter(estado__in=(Documento.Estado.VENCIDO, Documento.Estado.POR_VENCER)):
            estado = d.estado
            alertas.append({'tipo': estado, 'empresa_id': d.carpeta.departamento.empresa_id, 'documento_id': d.id,
                            'titulo': d.nombre, 'fecha': d.fecha_vencimiento.isoformat(),
                            'detalle': 'Documento vencido' if estado == 'VENCIDO' else 'Documento por vencer'})
        requisitos = Requisito.objects.filter(empresa__in=empresas, activo=True)
        asignadas = faenas_asignadas(request.user)
        if asignadas is not None:
            # RF_02 CA4: el supervisor ve los requisitos de los mandantes de sus faenas.
            requisitos = requisitos.filter(
                mandante__in=Servicio.objects.filter(pk__in=asignadas).values_list('mandante', flat=True))
        for j in requisitos_json(requisitos.select_related('tipo'), hoy):
            if j['estado'] == 'FALTA':
                alertas.append({'tipo': 'FALTA', 'empresa_id': j['empresa_id'], 'documento_id': None,
                                'titulo': j['nombre'], 'fecha': None, 'detalle': f'Exigido por {j["mandante"]}; sin documento'})
        for o in Observacion.objects.filter(documento__in=documentos, actualizar_hasta__lt=hoy).select_related(
                'documento__carpeta__departamento'):
            alertas.append({'tipo': 'OBSERVACION', 'empresa_id': o.documento.carpeta.departamento.empresa_id,
                            'documento_id': o.documento_id, 'titulo': o.documento.nombre,
                            'fecha': o.actualizar_hasta.isoformat(), 'detalle': f'Plazo de observación vencido: {o.texto}'})
        orden = {'VENCIDO': 0, 'FALTA': 1, 'OBSERVACION': 2, 'POR_VENCER': 3}
        alertas.sort(key=lambda a: (orden[a['tipo']], a['fecha'] or ''))
        return Response(alertas)


class CumplimientoView(APIView):
    """RF_11 CA1 y CA2, RF_03 CA3 (HR-23): porcentaje de cumplimiento por empresa, faena, departamento o carpeta.

    SUPER_ADMIN ve todas las empresas (vista maestra); los demás roles, toda su empresa (el supervisor también: "ve el
    cumplimiento de su empresa"). El trabajador no tiene dashboard.
    """
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        negar_trabajador(request.user, 'Tu rol no puede ver el cumplimiento de la empresa')
        nivel = request.query_params.get('nivel') or 'empresa'
        if nivel not in NIVELES:
            error('Nivel no válido: empresa, faena, departamento o carpeta')
        empresas = empresas_visibles(request.user)
        empresa = request.query_params.get('empresa')
        if empresa:
            empresas = empresas.filter(pk=empresa) if str(empresa).isdigit() else empresas.none()
            if not empresas.exists():
                raise NotFound('Empresa no encontrada')
        servicio = request.query_params.get('servicio')
        if servicio:
            servicio = Servicio.objects.filter(pk=servicio, empresa__in=empresas).first() \
                if str(servicio).isdigit() else None
            if servicio is None:
                raise NotFound('Faena no encontrada')
            empresas = empresas.filter(pk=servicio.empresa_id)
        else:
            servicio = None
        return Response({'nivel': nivel, 'grupos': calcular(nivel, empresas, servicio)})


# ---------------------------------------------------------------------------
# RF_13: calendario de faena
# ---------------------------------------------------------------------------

ROLES_PROGRAMAN = (SUPER_ADMIN, GERENTE, PREVENCIONISTA, SUPERVISOR)
MAX_CARGOS = 20


def puede_eliminar_tarea(usuario, t):
    """HR-27: el supervisor elimina solo las tareas que creó; los demás roles que programan, cualquiera."""
    if puede(usuario, SUPERVISOR):
        return t.creada_por_id == usuario.id
    return puede(usuario, SUPER_ADMIN, GERENTE, PREVENCIONISTA)


def tarea_json(t, usuario=None):
    p = t.procedimiento
    return {'id': t.id, 'servicio_id': t.servicio_id, 'servicio': t.servicio.nombre, 'formato_id': t.formato_id,
            'codigo': t.formato.codigo, 'formato': t.formato.nombre, 'frecuencia': t.frecuencia,
            'fecha_inicio': t.fecha_inicio.isoformat(), 'fecha_fin': t.fecha_fin.isoformat() if t.fecha_fin else None,
            'hora': t.hora, 'responsable': t.responsable,
            # RF_13 CA2 (HR-27)
            'nombre': t.nombre, 'cargos': list(t.cargos or []),
            'procedimiento_id': p.id if p else None, 'procedimiento': p.nombre if p else None,
            'documentos_requeridos': [{'id': x.id, 'nombre': x.nombre} for x in t.documentos_requeridos.all()],
            'creada_por_id': t.creada_por_id, 'creada_por': nombre_de(t.creada_por) if t.creada_por else None,
            'puede_eliminar': bool(usuario) and puede_eliminar_tarea(usuario, t)}


def tareas_visibles(usuario):
    """Tareas programadas de sus empresas; el supervisor, solo las de sus faenas asignadas (RF_02 CA4)."""
    qs = TareaProgramada.objects.filter(servicio__empresa__in=empresas_visibles(usuario)).select_related(
        'servicio', 'formato', 'creada_por', 'procedimiento').prefetch_related('documentos_requeridos')
    asignadas = faenas_asignadas(usuario)
    return qs if asignadas is None else qs.filter(servicio_id__in=asignadas)


def cargos_de(valor):
    """Lista de cargos (texto libre, sugeridos desde la nómina): sin vacíos ni repetidos."""
    if valor in (None, ''):
        return []
    if not isinstance(valor, list) or not all(isinstance(c, str) for c in valor):
        error('Los cargos deben ser una lista de textos')
    cargos = []
    for c in valor:
        c = ' '.join(c.split())
        if len(c) > 120:
            error('Cada cargo admite hasta 120 caracteres')
        if c and c.lower() not in {x.lower() for x in cargos}:
            cargos.append(c)
    if len(cargos) > MAX_CARGOS:
        error(f'Máximo {MAX_CARGOS} cargos por tarea')
    return cargos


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
        return Response([tarea_json(t, request.user) for t in tareas_visibles(request.user)])

    def post(self, request):
        # HR-27 (decisión de la clienta, 17-12-2026): el supervisor también programa, en sus faenas asignadas.
        if not puede(request.user, *ROLES_PROGRAMAN):
            error('Tu rol no puede programar tareas', 403)
        d = request.data
        servicio = Servicio.objects.filter(pk=d.get('servicio_id'), empresa__in=empresas_visibles(request.user)).first()
        if servicio is None:
            error('Elige un servicio de tu empresa')
        asignadas = faenas_asignadas(request.user)
        if asignadas is not None and servicio.id not in asignadas:
            error('Solo puedes programar tareas en tus faenas', 403)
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
        nombre = ' '.join(str(d.get('nombre') or '').split())
        if len(nombre) > 180:
            error('El nombre de la tarea admite hasta 180 caracteres')
        cargos = cargos_de(d.get('cargos'))
        procedimiento = None
        if d.get('procedimiento_id') not in (None, '', 0):
            # El procedimiento es un documento que la cuenta ve, de la empresa de la faena.
            procedimiento = documentos_visibles(request.user).filter(
                pk=d.get('procedimiento_id') if str(d.get('procedimiento_id')).isdigit() else 0,
                carpeta__departamento__empresa=servicio.empresa).first()
            if procedimiento is None:
                error('El procedimiento debe ser un documento de la empresa de la faena')
        ids = d.get('documentos_requeridos') or []
        if not isinstance(ids, list):
            error('Los documentos requeridos deben ser una lista de tipos')
        tipos = {}
        for i in ids:
            tipo = tipo_del_catalogo(i)
            tipos[tipo.pk] = tipo
        with transaction.atomic():
            t = TareaProgramada.objects.create(servicio=servicio, formato=formato, frecuencia=d['frecuencia'],
                                               fecha_inicio=inicio, fecha_fin=fin, hora=hora, responsable=responsable,
                                               nombre=nombre, cargos=cargos, procedimiento=procedimiento,
                                               creada_por=request.user)
            t.documentos_requeridos.set(tipos.values())
        auditar(request, 'PROGRAMAR', 'tarea', t.id, f'{nombre or formato.codigo} ({formato.codigo}) en {servicio.nombre}',
                servicio.empresa)
        return Response(tarea_json(t, request.user), status=201)


class TareaProgramadaDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def delete(self, request, pk):
        if not puede(request.user, *ROLES_PROGRAMAN):
            error('Tu rol no puede programar tareas', 403)
        t = tareas_visibles(request.user).filter(pk=pk).first()
        if t is None:
            raise NotFound('Tarea no encontrada')
        if not puede_eliminar_tarea(request.user, t):
            error('Solo puedes eliminar las tareas que creaste', 403)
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
                    eventos.append({**tarea_json(t, request.user), 'tarea_id': t.id, 'fecha': dia.isoformat(),
                                    'estado': estado})
            dia += timedelta(days=1)
        return Response(eventos)
