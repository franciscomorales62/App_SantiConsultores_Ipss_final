"""RF_15: negativa de un trabajador a realizar una tarea por un riesgo para su vida o su salud.

HR-40 (CA1, CA2): la registran el propio trabajador (solo la suya) o el supervisor (en sus faenas), con la tarea, el
riesgo, la fecha, la hora y respaldos opcionales. Se avisa de inmediato a los prevencionistas de la empresa, dentro de
la app y, si hay SMTP, por correo.

HR-41 (CA3): el prevencionista registra la evaluación y la resolución y firma en el mismo acto. El trabajador firma ahí
mismo, en persona, o después: desde su cuenta o ante el prevencionista. Así una resolución no espera a quien no está
presente. Con las dos firmas se guarda el PDF. Una negativa resuelta no cambia.
"""
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.models import Documento
from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, SUPER_ADMIN, SUPERVISOR, TRABAJADOR, empresa_usuario

from .api import (
    _auditar, archivo_desde_data_url, asociar, carpeta_de_empresa, empresas_visibles, error, faena_del_registro,
    faenas_asignadas, fecha_o_nada, guardar_archivo, nombre_de, nomina_de, puede,
)
from .api_capacitaciones import _texto, firma_valida, hora_valida, registrar_firma
from .api_firmas import Conflicto
from .models import AsignacionServicio, Bitacora, Firma, NegativaTarea, Notificacion, Servicio, TareaProgramada, TrabajadorNomina
from .notificaciones import enviar_correos, prevencionistas_de
from .pdf_negativa import CARPETA, crear_documento
from .solicitudes import cuenta_de_trabajador

ROLES_REGISTRAN = (TRABAJADOR, SUPERVISOR)  # CA1
ROLES_VEN = (*ROLES_REGISTRAN, PREVENCIONISTA, GERENTE, SUPER_ADMIN)
MAX_RIESGO, MAX_EVIDENCIAS = 5000, 10
Estado, Resolucion = NegativaTarea.Estado, NegativaTarea.Resolucion


def negativa_json(n, ficha=None):
    """`ficha`: la de nómina de quien consulta, para saber si la negativa es suya (`es_propia`)."""
    return {'id': n.id, 'empresa_id': n.empresa_id, 'servicio_id': n.servicio_id, 'servicio': n.servicio.nombre,
            'tarea_id': n.tarea_programada_id, 'tarea': n.tarea, 'trabajador_id': n.trabajador_id,
            'trabajador': n.trabajador.nombre, 'riesgo': n.riesgo, 'fecha': n.fecha.isoformat(), 'hora': n.hora,
            'estado': n.estado, 'registrada_por': nombre_de(n.registrada_por),
            'creada': timezone.localtime(n.creada).isoformat(),
            'evaluacion': n.evaluacion, 'resolucion': n.resolucion or None, 'medidas': n.medidas,
            'resuelta_por': nombre_de(n.resuelta_por) if n.resuelta_por_id else None,
            'resuelta_en': timezone.localtime(n.resuelta_en).isoformat() if n.resuelta_en else None,
            'firma_trabajador_pendiente': firma_pendiente(n), 'es_propia': ficha is not None and n.trabajador_id == ficha.pk,
            'documento_archivo': f'/api/documentos/{n.documento_id}/descargar/' if n.documento_id else None,
            'evidencias': [{'id': d.id, 'nombre': d.nombre_original or d.nombre,
                            'archivo': f'/api/documentos/{d.id}/descargar/'} for d in n.evidencias.all()]}


def firma_pendiente(n):
    """Resuelta, pero falta la firma del trabajador: el PDF se crea al completarse las dos."""
    return n.estado == Estado.RESUELTA and n.documento_id is None


def ficha_de(usuario):
    return nomina_de(usuario, empresa_usuario(usuario))


def negativas_visibles(usuario):
    if not puede(usuario, *ROLES_VEN):
        error('Tu rol no puede ver las negativas', 403)
    qs = (NegativaTarea.objects.filter(empresa__in=empresas_visibles(usuario))
          .select_related('servicio', 'trabajador', 'registrada_por', 'resuelta_por').prefetch_related('evidencias'))
    if puede(usuario, TRABAJADOR):  # RF_02 CA3: solo las propias
        ficha = ficha_de(usuario)
        return qs.filter(trabajador=ficha) if ficha else qs.none()
    asignadas = faenas_asignadas(usuario)  # RF_02 CA4
    if asignadas is None:
        return qs
    ficha = ficha_de(usuario)  # un supervisor que también está en la nómina ve y firma la suya
    return qs.filter(Q(servicio_id__in=asignadas) | (Q(trabajador=ficha) if ficha else Q(pk__in=[])))


def ficha_del_trabajador(usuario):
    ficha = ficha_de(usuario)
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


def texto_largo(valor, admite, falta=None):
    texto = valor.strip() if isinstance(valor, str) else ''
    if falta and not texto:
        error(falta)
    if len(texto) > MAX_RIESGO:
        error(f'{admite} hasta {MAX_RIESGO} caracteres')
    return texto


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
        visibles, ficha = negativas_visibles(request.user), ficha_de(request.user)
        return Response([negativa_json(n, ficha) for n in visibles])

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
        riesgo = texto_largo(d.get('riesgo'), 'El riesgo admite', 'Describe el riesgo identificado')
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
        return Response({**negativa_json(n, ficha_de(usuario)), 'avisados': len(avisados)}, status=201)


def negativa_para_cambiar(usuario, pk):
    """La negativa bloqueada: dos peticiones a la vez no la resuelven ni la firman dos veces."""
    if not negativas_visibles(usuario).filter(pk=pk).exists():
        raise NotFound('Negativa no encontrada')
    return NegativaTarea.objects.select_for_update().get(pk=pk)


def firmar_trabajador(request, n, imagen, en_persona):
    """Constancia de la firma del trabajador y, con ella, el PDF. En persona, el prevencionista verifica su identidad."""
    F = Firma
    quien = {'modalidad': F.Modalidad.PRESENCIAL, 'identificacion': F.Identificacion.SELECCION_NOMINA} if en_persona else {
        'modalidad': F.Modalidad.DISTANCIA, 'identificacion': F.Identificacion.SESION, 'firmante_usuario': request.user}
    registrar_firma(request, f'Negativa N.º {n.id:06d}', n.empresa, imagen, negativa=n, campo_id=F.TRABAJADOR,
                    etiqueta='Trabajador', firmante_nomina=n.trabajador, **quien)
    n.documento = crear_documento(n, request.user)
    n.save(update_fields=['documento'])


def avisar_en_la_app(cuentas, n, mensaje, excepto):
    Notificacion.objects.bulk_create([
        Notificacion(usuario=c, empresa=n.empresa, tipo=Notificacion.Tipo.NEGATIVA, mensaje=mensaje, documento=n.documento)
        for c in {c.pk: c for c in cuentas if c is not None and c.pk != excepto.pk}.values()])


class ResolverNegativaView(APIView):
    """CA3: solo el prevencionista de la empresa evalúa y resuelve."""
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        usuario = request.user
        if not puede(usuario, PREVENCIONISTA):
            error('Solo el prevencionista resuelve una negativa', 403)
        d = request.data if isinstance(request.data, dict) else {}
        with transaction.atomic():
            n = negativa_para_cambiar(usuario, pk)
            ficha = ficha_de(usuario)
            if ficha is not None and ficha.pk == n.trabajador_id:
                error('No puedes resolver tu propia negativa', 403)
            if n.estado != Estado.ABIERTA:
                raise Conflicto('Esta negativa ya está resuelta')
            n.evaluacion = texto_largo(d.get('evaluacion'), 'La evaluación admite', 'Escribe la evaluación')
            if d.get('resolucion') not in Resolucion.values:
                error('Elige la resolución: detenida, modificada o reanudada con medidas adicionales')
            n.resolucion = d['resolucion']
            n.medidas = texto_largo(d.get('medidas'), 'Las medidas admiten',
                                    'Indica las medidas adicionales para reanudar la tarea'
                                    if n.resolucion == Resolucion.REANUDADA else None)
            firma = firma_valida(d.get('firma'))
            del_trabajador = firma_valida(d['firma_trabajador']) if d.get('firma_trabajador') else None
            n.estado, n.resuelta_por, n.resuelta_en = Estado.RESUELTA, usuario, timezone.now()
            n.save(update_fields=['evaluacion', 'resolucion', 'medidas', 'estado', 'resuelta_por', 'resuelta_en'])
            registrar_firma(request, f'Negativa N.º {n.id:06d}', n.empresa, firma, negativa=n, campo_id=Firma.PREVENCIONISTA,
                            etiqueta='Prevencionista', firmante_usuario=usuario, modalidad=Firma.Modalidad.PRESENCIAL,
                            identificacion=Firma.Identificacion.SESION)
            if del_trabajador:
                firmar_trabajador(request, n, del_trabajador, en_persona=True)
            mensaje = (f'{nombre_de(usuario)} resolvió la negativa de {n.trabajador.nombre} a realizar "{n.tarea}" en '
                       f'{n.servicio.nombre}: {n.get_resolucion_display().lower()}.'
                       + (f' Medidas: {n.medidas}' if n.medidas else ''))
            trabajador = cuenta_de_trabajador(n.trabajador)
            supervisores = [a.usuario for a in AsignacionServicio.objects.filter(
                servicio=n.servicio, usuario__is_active=True).select_related('usuario')]
            avisar_en_la_app([c for c in (n.registrada_por, *supervisores) if trabajador is None or c.pk != trabajador.pk],
                             n, mensaje, usuario)
            avisar_en_la_app([trabajador], n, mensaje + (' Falta tu firma: está en Negativas.' if firma_pendiente(n) else ''),
                             usuario)
            _auditar(request, 'RESOLVER', 'negativa_tarea', n.id,
                     f'{n.trabajador.nombre} · {n.tarea}: {n.get_resolucion_display()}'
                     + (' · falta la firma del trabajador' if firma_pendiente(n) else ''), n.empresa)
        return Response(negativa_json(n, ficha))


class FirmarNegativaView(APIView):
    """Firma del trabajador después de la resolución: desde su propia cuenta, o en persona ante el prevencionista."""
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        with transaction.atomic():
            n = negativa_para_cambiar(request.user, pk)
            ficha = ficha_de(request.user)
            propia = ficha is not None and ficha.pk == n.trabajador_id
            if not propia and not puede(request.user, PREVENCIONISTA):
                error('Firma el trabajador desde su cuenta, o en persona ante el prevencionista', 403)
            if not firma_pendiente(n):
                raise Conflicto('Esta negativa aún no está resuelta' if n.estado == Estado.ABIERTA else 'Esta negativa ya está firmada')
            imagen = firma_valida(request.data.get('firma') if isinstance(request.data, dict) else None)
            firmar_trabajador(request, n, imagen, en_persona=not propia)
            if propia:
                avisar_en_la_app([n.resuelta_por], n, f'{n.trabajador.nombre} firmó la resolución de su negativa a realizar '
                                                      f'"{n.tarea}". El PDF está en Incidentes y hallazgos.', request.user)
        return Response(negativa_json(n, ficha))
