"""RF_15: negativa de un trabajador a realizar una tarea por un riesgo para su vida o su salud.

HR-40 (CA1, CA2): la registran el propio trabajador (solo la suya) o el supervisor (en sus faenas), con la tarea, el
riesgo, la fecha, la hora y respaldos opcionales. Se avisa de inmediato a los prevencionistas de la empresa, dentro de
la app y, si hay SMTP, por correo. La evaluación, la resolución y las firmas (CA3) son de HR-41.
"""
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.models import Documento
from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, SUPER_ADMIN, SUPERVISOR, TRABAJADOR, empresa_usuario

from .api import (
    _auditar, archivo_desde_data_url, asociar, carpeta_de_empresa, empresas_visibles, error, faena_del_registro,
    faenas_asignadas, fecha_o_nada, guardar_archivo, nombre_de, nomina_de, puede,
)
from .api_capacitaciones import _texto, hora_valida
from .models import Bitacora, NegativaTarea, Notificacion, Servicio, TareaProgramada, TrabajadorNomina
from .notificaciones import enviar_correos, prevencionistas_de

ROLES_REGISTRAN = (TRABAJADOR, SUPERVISOR)  # CA1
ROLES_VEN = (*ROLES_REGISTRAN, PREVENCIONISTA, GERENTE, SUPER_ADMIN)
CARPETA = ('PRP', 'Incidentes y hallazgos')
MAX_RIESGO, MAX_EVIDENCIAS = 5000, 10


def negativa_json(n):
    return {'id': n.id, 'empresa_id': n.empresa_id, 'servicio_id': n.servicio_id, 'servicio': n.servicio.nombre,
            'tarea_id': n.tarea_programada_id, 'tarea': n.tarea, 'trabajador_id': n.trabajador_id,
            'trabajador': n.trabajador.nombre, 'riesgo': n.riesgo, 'fecha': n.fecha.isoformat(), 'hora': n.hora,
            'estado': n.estado, 'registrada_por': nombre_de(n.registrada_por),
            'creada': timezone.localtime(n.creada).isoformat(),
            'evidencias': [{'id': d.id, 'nombre': d.nombre_original or d.nombre,
                            'archivo': f'/api/documentos/{d.id}/descargar/'} for d in n.evidencias.all()]}


def negativas_visibles(usuario):
    if not puede(usuario, *ROLES_VEN):
        error('Tu rol no puede ver las negativas', 403)
    qs = (NegativaTarea.objects.filter(empresa__in=empresas_visibles(usuario))
          .select_related('servicio', 'trabajador', 'registrada_por').prefetch_related('evidencias'))
    if puede(usuario, TRABAJADOR):  # RF_02 CA3: solo las propias
        ficha = nomina_de(usuario, empresa_usuario(usuario))
        return qs.filter(trabajador=ficha) if ficha else qs.none()
    asignadas = faenas_asignadas(usuario)  # RF_02 CA4
    return qs if asignadas is None else qs.filter(servicio_id__in=asignadas)


def ficha_del_trabajador(usuario):
    ficha = nomina_de(usuario, empresa_usuario(usuario))
    if ficha is None or not ficha.activo:
        error('Tu cuenta no está vinculada a un trabajador activo de la nómina: avisa a tu supervisor')
    if ficha.servicio_id is None or not ficha.servicio.activa:
        error('No tienes una faena activa asignada: avisa a tu supervisor')
    return ficha


def tareas_vigentes(faenas):
    """Tareas del calendario que se pueden elegir: las que no terminaron."""
    return (TareaProgramada.objects.filter(servicio__in=faenas).select_related('formato')
            .filter(Q(fecha_fin__isnull=True) | Q(fecha_fin__gte=timezone.localdate())))


def nombre_tarea(t):
    return t.nombre or t.formato.nombre


class OpcionesNegativaView(APIView):
    """Faenas, trabajadores y tareas que la cuenta puede elegir. El trabajador no ve el calendario ni la nómina: solo
    recibe su ficha, su faena y las tareas de ella."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if not puede(request.user, *ROLES_REGISTRAN):
            error('Solo el trabajador o el supervisor registran una negativa', 403)
        if puede(request.user, TRABAJADOR):
            ficha = ficha_del_trabajador(request.user)
            faenas, trabajadores = [ficha.servicio], [ficha]
        else:
            faenas = list(Servicio.objects.filter(empresa__in=empresas_visibles(request.user), activa=True,
                                                  pk__in=faenas_asignadas(request.user)))
            trabajadores = TrabajadorNomina.objects.filter(servicio__in=faenas, activo=True)
        return Response({
            'faenas': [{'id': s.id, 'nombre': s.nombre} for s in faenas],
            'trabajadores': [{'id': t.id, 'nombre': t.nombre, 'servicio_id': t.servicio_id} for t in trabajadores],
            'tareas': [{'id': t.id, 'nombre': nombre_tarea(t), 'servicio_id': t.servicio_id}
                       for t in tareas_vigentes(faenas)]})


def _entero(valor):
    return valor if isinstance(valor, int) and not isinstance(valor, bool) else 0


def guardar_evidencias(usuario, negativa, evidencias):
    """Fotos o archivos (tipo por contenido, 10 MB) en "Incidentes y hallazgos", asociados al trabajador y a la faena.
    Sin tipo del catálogo ni obligatoriedad: no cuentan en el cumplimiento. Si uno falla, no queda ninguno."""
    documentos = []
    try:
        for e in evidencias:
            nombre = _texto(e.get('nombre')) if isinstance(e, dict) else ''
            if not nombre:
                raise ValueError('Archivo de respaldo no válido')
            try:
                d = guardar_archivo(usuario, carpeta_de_empresa(negativa.empresa, *CARPETA),
                                    f'Respaldo de negativa · {nombre.rsplit(".", 1)[0]}', 'Respaldo de negativa',
                                    archivo_desde_data_url(nombre, e.get('contenido')), obligatorio=False,
                                    origen=Documento.Origen.CARGA)
            except ValueError as motivo:
                raise ValueError(f'{nombre}: {motivo}') from None
            documentos.append(d)
            asociar(d, negativa.servicio, [negativa.trabajador])
    except ValueError as motivo:
        for d in documentos:  # la base se revierte sola; los archivos no
            d.archivo.storage.delete(d.archivo.name)
        error(str(motivo))
    negativa.evidencias.set(documentos)


def avisar_negativa(n):
    """CA2: aviso inmediato a cada prevencionista activo de la empresa; el correo sale al confirmarse la transacción."""
    destinos = prevencionistas_de(n.empresa)
    mensaje = (f'{n.trabajador.nombre} se negó a realizar "{n.tarea}" en {n.servicio.nombre} el '
               f'{n.fecha:%d-%m-%Y} a las {n.hora}. Riesgo identificado: {n.riesgo}')
    Notificacion.objects.bulk_create([
        Notificacion(usuario=c, empresa=n.empresa, tipo=Notificacion.Tipo.NEGATIVA, mensaje=mensaje) for c in destinos])
    if not destinos:
        Bitacora.objects.create(empresa=n.empresa, usuario_nombre='Sistema', accion='AVISAR', objeto='negativa_tarea',
                                objeto_id=str(n.pk), detalle='Sin prevencionista activo en la empresa: el aviso de la '
                                                             'negativa no tiene destinatario.')
    transaction.on_commit(lambda: enviar_correos(
        destinos, f'SantiApp · Negativa a realizar una tarea · {n.servicio.nombre}',
        mensaje + '\n\nRevísala en SantiApp (Negativas).', n.empresa))
    return destinos


class NegativasView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        return Response([negativa_json(n) for n in negativas_visibles(request.user)])

    def post(self, request):
        usuario = request.user
        if not puede(usuario, *ROLES_REGISTRAN):
            error('Solo el trabajador o el supervisor registran una negativa', 403)
        d = request.data if isinstance(request.data, dict) else {}
        if puede(usuario, TRABAJADOR):
            # Siempre la propia: se ignoran el trabajador y la faena que envíe el navegador.
            trabajador = ficha_del_trabajador(usuario)
            faena = trabajador.servicio
        else:
            faena = faena_del_registro(usuario, empresa_usuario(usuario), d.get('servicio_id'))
            trabajador = TrabajadorNomina.objects.filter(pk=_entero(d.get('trabajador_id')), servicio=faena, activo=True).first()
            if trabajador is None:
                error('Elige un trabajador activo de la nómina de la faena')
        programada = None
        if d.get('tarea_id') is not None:
            programada = tareas_vigentes([faena]).filter(pk=_entero(d['tarea_id'])).first()
            if programada is None:
                error('La tarea no está en el calendario de la faena')
        tarea = nombre_tarea(programada) if programada else _texto(d.get('tarea'))
        if not tarea:
            error('Indica la tarea')
        if len(tarea) > 180:
            error('La tarea admite hasta 180 caracteres')
        riesgo = d.get('riesgo').strip() if isinstance(d.get('riesgo'), str) else ''
        if not riesgo:
            error('Describe el riesgo identificado')
        if len(riesgo) > MAX_RIESGO:
            error(f'El riesgo admite hasta {MAX_RIESGO} caracteres')
        fecha = fecha_o_nada(d.get('fecha'))
        if fecha is None:
            error('Indica la fecha')
        if fecha > timezone.localdate():
            error('La fecha no puede ser futura')
        hora = hora_valida(d.get('hora'))
        evidencias = d.get('evidencias') or []
        if not isinstance(evidencias, list):
            error('Archivo de respaldo no válido')
        if len(evidencias) > MAX_EVIDENCIAS:
            error(f'Máximo {MAX_EVIDENCIAS} archivos de respaldo')
        with transaction.atomic():
            n = NegativaTarea.objects.create(
                empresa=faena.empresa, servicio=faena, tarea_programada=programada, tarea=tarea, trabajador=trabajador,
                riesgo=riesgo, fecha=fecha, hora=hora, registrada_por=usuario)
            guardar_evidencias(usuario, n, evidencias)
            avisados = avisar_negativa(n)
            _auditar(request, 'REGISTRAR', 'negativa_tarea', n.id,
                     f'{trabajador.nombre} · {tarea} · {faena.nombre}. Respaldos: {len(evidencias)}. '
                     f'Avisados: {len(avisados)} prevencionista(s).', n.empresa)
        return Response({**negativa_json(n), 'avisados': len(avisados)}, status=201)
