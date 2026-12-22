"""RF_09: capacitaciones y reinducciones con evaluación.

HR-38 (CA2, CA3): el supervisor registra la realización en su faena con los asistentes; cada uno responde la prueba
una vez desde su propia cuenta y el servidor calcula el puntaje. Bajo el mínimo queda una reinducción pendiente.

HR-39 (CA4): quien la realizó firma al registrarla y el trabajador al enviar su prueba; ahí se guarda su PDF.

HR-37 (CA1): el prevencionista define la capacitación con su contenido, una prueba de selección múltiple y el puntaje
mínimo de aprobación. La respuesta correcta solo la recibe quien puede editarla: ningún otro rol la ve por la API.
"""
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, SUPER_ADMIN, SUPERVISOR, empresa_usuario
from usuarios.recuperacion_clave import cuenta_habilitada

from .api import (
    _auditar, documentos_visibles, empresa_permitida, empresas_visibles, error, faena_del_registro, faenas_asignadas,
    fecha_o_nada, nombre_de, nomina_de, puede,
)
from .api_firmas import Conflicto
from .firmas import hash_imagen, nombre_firmante
from .models import AsistenteCapacitacion, Capacitacion, Firma, Notificacion, RealizacionCapacitacion, TrabajadorNomina
from .notificaciones import prevencionistas_de
from .pdf_capacitacion import crear_documento, guardar_pdf
from .reglas import error_firma
from .solicitudes import cuenta_de_trabajador, ruts_con_cuenta

ROLES_EDITAN = (SUPER_ADMIN, PREVENCIONISTA)
ROLES_CONSULTAN = (*ROLES_EDITAN, GERENTE, SUPERVISOR)
ROLES_REGISTRAN = (SUPERVISOR, PREVENCIONISTA)  # los mismos que llenan formatos en terreno
Resultado = AsistenteCapacitacion.Resultado
MAX_TITULO = 180
MAX_CONTENIDO = 20000
MAX_PREGUNTAS = 50
MIN_OPCIONES, MAX_OPCIONES = 2, 6
MAX_ENUNCIADO = 500
MAX_OPCION = 300


def capacitacion_json(c, usuario):
    edita = puede(usuario, *ROLES_EDITAN)
    preguntas = [{'enunciado': p['enunciado'], 'opciones': p['opciones'], **({'correcta': p['correcta']} if edita else {})}
                 for p in c.preguntas]
    return {'id': c.id, 'empresa_id': c.empresa_id, 'titulo': c.titulo, 'tipo': c.tipo, 'contenido': c.contenido,
            'material_id': c.material_id, 'material': c.material.nombre if c.material_id else None,
            'preguntas': preguntas, 'puntaje_minimo': c.puntaje_minimo, 'activa': c.activa,
            'creada_por': nombre_de(c.creada_por), 'puede_editar': edita}


def capacitaciones_visibles(usuario):
    if not puede(usuario, *ROLES_CONSULTAN):
        error('Tu rol no puede ver las capacitaciones de la empresa', 403)
    qs = Capacitacion.objects.filter(empresa__in=empresas_visibles(usuario)).select_related('material', 'creada_por')
    # El supervisor solo realiza en terreno las capacitaciones vigentes.
    return qs.filter(activa=True) if puede(usuario, SUPERVISOR) else qs


def _texto(valor):
    return ' '.join(valor.split()) if isinstance(valor, str) else ''


def preguntas_validas(valor):
    """Prueba de selección múltiple: cada pregunta tiene de 2 a 6 opciones distintas y una sola correcta (su índice)."""
    if not isinstance(valor, list) or not valor:
        error('Agrega al menos una pregunta a la prueba')
    if len(valor) > MAX_PREGUNTAS:
        error(f'La prueba admite hasta {MAX_PREGUNTAS} preguntas')
    limpias = []
    for n, p in enumerate(valor, 1):
        if not isinstance(p, dict):
            error(f'Pregunta {n}: formato no válido')
        enunciado = _texto(p.get('enunciado'))
        if not enunciado:
            error(f'Pregunta {n}: escribe el enunciado')
        if len(enunciado) > MAX_ENUNCIADO:
            error(f'Pregunta {n}: el enunciado admite hasta {MAX_ENUNCIADO} caracteres')
        opciones = p.get('opciones')
        if not isinstance(opciones, list) or not MIN_OPCIONES <= len(opciones) <= MAX_OPCIONES:
            error(f'Pregunta {n}: indica de {MIN_OPCIONES} a {MAX_OPCIONES} opciones')
        opciones = [_texto(o) for o in opciones]
        if not all(opciones):
            error(f'Pregunta {n}: hay una opción vacía')
        if any(len(o) > MAX_OPCION for o in opciones):
            error(f'Pregunta {n}: cada opción admite hasta {MAX_OPCION} caracteres')
        if len({o.casefold() for o in opciones}) != len(opciones):
            error(f'Pregunta {n}: hay opciones repetidas')
        correcta = p.get('correcta')
        if isinstance(correcta, bool) or not isinstance(correcta, int) or not 0 <= correcta < len(opciones):
            error(f'Pregunta {n}: marca la respuesta correcta')
        limpias.append({'enunciado': enunciado, 'opciones': opciones, 'correcta': correcta})
    return limpias


def aplicar(c, d, usuario):
    """Valida y asigna los datos enviados. Al crear, todos son obligatorios salvo el material."""
    nueva = c.pk is None
    if nueva or 'titulo' in d:
        c.titulo = _texto(d.get('titulo'))
        if not c.titulo:
            error('Indica el título de la capacitación')
        if len(c.titulo) > MAX_TITULO:
            error(f'El título admite hasta {MAX_TITULO} caracteres')
    if nueva or 'tipo' in d:
        c.tipo = d.get('tipo')
        if c.tipo not in Capacitacion.Tipo.values:
            error('Elige si es una capacitación o una reinducción')
    if nueva or 'contenido' in d:
        c.contenido = d['contenido'].strip() if isinstance(d.get('contenido'), str) else ''
        if not c.contenido:
            error('Escribe el contenido de la capacitación')
        if len(c.contenido) > MAX_CONTENIDO:
            error(f'El contenido admite hasta {MAX_CONTENIDO} caracteres')
    if nueva or 'puntaje_minimo' in d:
        minimo = d.get('puntaje_minimo')
        if isinstance(minimo, bool) or not isinstance(minimo, int) or not 1 <= minimo <= 100:
            error('El puntaje mínimo debe ser un número entero entre 1 y 100')
        c.puntaje_minimo = minimo
    if nueva or 'preguntas' in d:
        c.preguntas = preguntas_validas(d.get('preguntas'))
    if 'material_id' in d:
        material_id = d.get('material_id')
        c.material = None
        if material_id not in (None, '', 0):
            c.material = documentos_visibles(usuario).filter(
                pk=material_id if str(material_id).isascii() and str(material_id).isdigit() else 0,
                carpeta__departamento__empresa=c.empresa).first()
            if c.material is None:
                error('El material debe ser un documento de la empresa')
    if 'activa' in d:
        if not isinstance(d['activa'], bool):
            error('El estado debe ser verdadero o falso')
        c.activa = d['activa']


class CapacitacionesView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        return Response([capacitacion_json(c, request.user) for c in capacitaciones_visibles(request.user)])

    def post(self, request):
        if not puede(request.user, *ROLES_EDITAN):
            error('Tu rol no puede crear capacitaciones', 403)
        d = request.data if isinstance(request.data, dict) else {}
        c = Capacitacion(empresa=empresa_permitida(request.user, d.get('empresa_id')), creada_por=request.user)
        aplicar(c, d, request.user)
        with transaction.atomic():
            c.save()
            _auditar(request, 'CREAR', 'capacitacion', c.id, f'{c.titulo} ({len(c.preguntas)} preguntas, mínimo '
                                                             f'{c.puntaje_minimo} %)', c.empresa)
        return Response(capacitacion_json(c, request.user), status=201)


class CapacitacionDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def _buscar(self, request, pk):
        c = capacitaciones_visibles(request.user).filter(pk=pk).first()
        if c is None:
            raise NotFound('Capacitación no encontrada')
        return c

    def get(self, request, pk):
        return Response(capacitacion_json(self._buscar(request, pk), request.user))

    def patch(self, request, pk):
        c = self._buscar(request, pk)
        if not puede(request.user, *ROLES_EDITAN):
            error('Tu rol no puede modificar capacitaciones', 403)
        antes = {campo: getattr(c, campo) for campo in CAMPOS_EDITABLES}
        aplicar(c, request.data if isinstance(request.data, dict) else {}, request.user)
        cambios = [NOMBRE_CAMPO[k] for k in CAMPOS_EDITABLES if getattr(c, k) != antes[k]]
        if cambios:
            accion = 'EDITAR' if c.activa == antes['activa'] else 'ACTIVAR' if c.activa else 'DESACTIVAR'
            with transaction.atomic():
                c.save()
                _auditar(request, accion, 'capacitacion', c.id, f'{c.titulo}: {", ".join(cambios)}', c.empresa)
        return Response(capacitacion_json(c, request.user))


NOMBRE_CAMPO = {'titulo': 'título', 'tipo': 'tipo', 'contenido': 'contenido', 'material_id': 'material',
                'preguntas': 'preguntas', 'puntaje_minimo': 'puntaje mínimo', 'activa': 'estado'}
CAMPOS_EDITABLES = tuple(NOMBRE_CAMPO)


# ---------------------------------------------------------------------------
# HR-38: realización en terreno, prueba de cada trabajador y reinducciones pendientes
# ---------------------------------------------------------------------------

def realizacion_json(r, con_cuenta):
    return {'id': r.id, 'capacitacion_id': r.capacitacion_id, 'titulo': r.titulo, 'tipo': r.tipo,
            'servicio_id': r.servicio_id, 'servicio': r.servicio.nombre, 'fecha': r.fecha.isoformat(), 'hora': r.hora,
            'lugar': r.lugar, 'registrada_por': nombre_de(r.registrada_por), 'puntaje_minimo': r.puntaje_minimo,
            'asistentes': [{'id': a.id, 'trabajador_id': a.trabajador_id, 'trabajador': a.trabajador.nombre,
                            'resultado': a.resultado, 'puntaje': a.puntaje, 'respondida': _momento(a.respondida),
                            'documento_archivo': _descarga(a.documento_id), 'con_cuenta': (a.trabajador.empresa_id, a.trabajador.rut) in con_cuenta}
                           for a in r.asistentes.all()]}


def _descarga(documento_id):
    return f'/api/documentos/{documento_id}/descargar/' if documento_id else None


def firma_valida(imagen):
    motivo = error_firma(imagen) if imagen else 'Falta la firma'
    if motivo:
        error(motivo)
    return imagen


def firmar(request, realizacion, campo_id, etiqueta, imagen, modalidad, **quien):
    """Constancia de una firma dibujada por la propia cuenta (HR-16): imagen, SHA-256, fecha, equipo e IP."""
    return registrar_firma(request, realizacion.titulo, realizacion.capacitacion.empresa, imagen, realizacion=realizacion,
                           campo_id=campo_id, etiqueta=etiqueta, firmante_usuario=request.user, modalidad=modalidad,
                           identificacion=Firma.Identificacion.SESION, **quien)


def registrar_firma(request, titulo, empresa, imagen, **campos):
    """Guarda la constancia de una firma dibujada en esta petición y la anota en la bitácora."""
    f = Firma.objects.create(
        imagen=imagen, imagen_sha256=hash_imagen(imagen), capturada_en=timezone.now(), capturada_por=request.user,
        dispositivo=request.META.get('HTTP_USER_AGENT', '')[:255], ip=request.META.get('REMOTE_ADDR'), **campos)
    _auditar(request, 'FIRMAR', 'firma', f.id, f'{titulo} · {f.etiqueta} · {nombre_firmante(f)}', empresa)
    return f


def _momento(fecha):
    return timezone.localtime(fecha).isoformat() if fecha else None


def realizaciones_visibles(usuario):
    if not puede(usuario, *ROLES_CONSULTAN):
        error('Tu rol no puede ver las capacitaciones de la empresa', 403)
    qs = (RealizacionCapacitacion.objects.filter(capacitacion__empresa__in=empresas_visibles(usuario))
          .select_related('servicio', 'registrada_por').prefetch_related('asistentes__trabajador'))
    asignadas = faenas_asignadas(usuario)  # RF_02 CA4: el supervisor, solo las de sus faenas
    return qs if asignadas is None else qs.filter(servicio_id__in=asignadas)


def reinducciones_pendientes(asistencias):
    """CA3: la última prueba respondida de cada trabajador en cada capacitación, si la reprobó. Se cierra al aprobar una
    realización posterior de la misma capacitación."""
    ultimas = {}
    for a in (asistencias.exclude(resultado=Resultado.PENDIENTE).order_by('respondida', 'id')
              .select_related('trabajador__servicio', 'realizacion__capacitacion')):
        ultimas[(a.trabajador_id, a.realizacion.capacitacion_id)] = a
    return [a for a in ultimas.values() if a.resultado == Resultado.REPROBADO]


def hora_valida(valor):
    partes = valor.split(':') if isinstance(valor, str) and len(valor) == 5 else []
    if len(partes) != 2 or not all(p.isascii() and p.isdigit() for p in partes) or int(partes[0]) > 23 \
            or int(partes[1]) > 59:
        error('Hora no válida (HH:MM)')
    return valor


def asistentes_validos(valor, servicio):
    """Trabajadores activos de la nómina de la faena."""
    if not isinstance(valor, list) or not valor:
        error('Elige al menos un asistente')
    if any(isinstance(x, bool) or not isinstance(x, int) for x in valor):
        error('Trabajador no válido')
    trabajadores = list(TrabajadorNomina.objects.filter(pk__in=set(valor), servicio=servicio, activo=True))
    if len(trabajadores) != len(set(valor)):
        error('Los asistentes deben ser trabajadores activos de la nómina de la faena')
    return trabajadores


def avisar(cuentas, empresa, mensaje):
    Notificacion.objects.bulk_create([
        Notificacion(usuario=c, empresa=empresa, tipo=Notificacion.Tipo.CAPACITACION, mensaje=mensaje)
        for c in {c.pk: c for c in cuentas}.values()])


def administradores_de(empresa):
    return [c for c in get_user_model().objects.filter(groups__name=GERENTE, vinculo_empresa__empresa=empresa,
                                                       is_active=True).select_related('vinculo_empresa__empresa')
            if cuenta_habilitada(c)]


class RealizacionesView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        realizaciones = list(realizaciones_visibles(request.user))
        con_cuenta = ruts_con_cuenta({r.servicio.empresa_id for r in realizaciones})
        return Response([realizacion_json(r, con_cuenta) for r in realizaciones])

    def post(self, request):
        usuario = request.user
        if not puede(usuario, *ROLES_REGISTRAN):
            error('Tu rol no puede registrar capacitaciones en terreno', 403)
        d = request.data if isinstance(request.data, dict) else {}
        pk = d.get('capacitacion_id')
        c = capacitaciones_visibles(usuario).filter(
            pk=pk if isinstance(pk, int) and not isinstance(pk, bool) else 0, activa=True).first()
        if c is None:
            error('Elige una capacitación activa de tu empresa')
        servicio = faena_del_registro(usuario, c.empresa, d.get('servicio_id'))
        if servicio is None:
            error('Elige la faena donde se realizó')
        fecha = fecha_o_nada(d.get('fecha'))
        if fecha is None:
            error('Indica la fecha')
        if fecha > timezone.localdate():
            error('La fecha no puede ser futura')
        hora = hora_valida(d.get('hora'))
        lugar = _texto(d.get('lugar'))
        if not lugar:
            error('Indica el lugar')
        if len(lugar) > 180:
            error('El lugar admite hasta 180 caracteres')
        trabajadores = asistentes_validos(d.get('trabajadores'), servicio)
        firma = firma_valida(d.get('firma'))
        con_cuenta, sin_cuenta = [], []
        for t in trabajadores:
            cuenta = cuenta_de_trabajador(t)
            if cuenta is None:
                sin_cuenta.append(t.nombre)
            else:
                con_cuenta.append(cuenta)
        with transaction.atomic():
            r = RealizacionCapacitacion.objects.create(
                capacitacion=c, servicio=servicio, fecha=fecha, hora=hora, lugar=lugar, registrada_por=usuario,
                titulo=c.titulo, tipo=c.tipo, contenido=c.contenido, material=c.material, preguntas=c.preguntas,
                puntaje_minimo=c.puntaje_minimo)
            AsistenteCapacitacion.objects.bulk_create(
                [AsistenteCapacitacion(realizacion=r, trabajador=t) for t in trabajadores])
            firmar(request, r, Firma.REALIZADOR, 'Quien realizó la capacitación', firma, Firma.Modalidad.PRESENCIAL)
            avisar(con_cuenta, c.empresa, f'Tienes una prueba por responder: "{r.titulo}". Está en Capacitaciones.')
            if sin_cuenta:
                avisar(administradores_de(c.empresa), c.empresa,
                       f'Sin cuenta para responder la prueba de "{r.titulo}" ({servicio.nombre}): '
                       f'{", ".join(sorted(sin_cuenta))}. Crea su cuenta en Usuarios con el mismo RUT de la nómina.')
            _auditar(request, 'REGISTRAR', 'realizacion_capacitacion', r.id,
                     f'{r.titulo} en {servicio.nombre}: {len(trabajadores)} asistentes, {len(sin_cuenta)} sin cuenta',
                     c.empresa)
        return Response(realizacion_json(r, ruts_con_cuenta({c.empresa_id})), status=201)


class ReinduccionesView(APIView):
    """CA3: trabajadores que no alcanzaron el puntaje mínimo y deben repetir la capacitación."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if not puede(request.user, *ROLES_CONSULTAN):
            error('Tu rol no puede ver las capacitaciones de la empresa', 403)
        qs = AsistenteCapacitacion.objects.filter(trabajador__empresa__in=empresas_visibles(request.user),
                                                  trabajador__activo=True)
        asignadas = faenas_asignadas(request.user)
        if asignadas is not None:
            qs = qs.filter(trabajador__servicio_id__in=asignadas)
        por_responder = set(qs.filter(resultado=Resultado.PENDIENTE)
                            .values_list('trabajador_id', 'realizacion__capacitacion_id'))
        pendientes = []
        for a in reinducciones_pendientes(qs):
            t, c = a.trabajador, a.realizacion.capacitacion
            pendientes.append({
                'trabajador_id': t.id, 'trabajador': t.nombre, 'servicio_id': t.servicio_id,
                'servicio': t.servicio.nombre if t.servicio_id else None, 'capacitacion_id': c.id, 'titulo': c.titulo,
                'capacitacion_activa': c.activa, 'puntaje': a.puntaje, 'puntaje_minimo': a.realizacion.puntaje_minimo,
                'respondida': _momento(a.respondida), 'prueba_por_responder': (t.id, c.id) in por_responder})
        return Response(sorted(pendientes, key=lambda p: (p['trabajador'], p['titulo'])))


def asistencias_propias(usuario):
    """RF_02 CA3: solo las de la ficha de nómina de la cuenta."""
    ficha = nomina_de(usuario, empresa_usuario(usuario))
    return AsistenteCapacitacion.objects.filter(trabajador=ficha) if ficha else AsistenteCapacitacion.objects.none()


def documento_de_asistente(usuario, pk):
    """El material de apoyo de una capacitación propia o el PDF de la propia prueba."""
    a = asistencias_propias(usuario).filter(Q(realizacion__material_id=pk) | Q(documento_id=pk)).select_related(
        'documento__carpeta__departamento__empresa', 'realizacion__material__carpeta__departamento__empresa').first()
    if a is None:
        return None
    return a.documento if a.documento_id == pk else a.realizacion.material


def propia_json(a, pendientes):
    r = a.realizacion
    return {'id': a.id, 'titulo': r.titulo, 'tipo': r.tipo, 'contenido': r.contenido, 'servicio': r.servicio.nombre,
            'fecha': r.fecha.isoformat(), 'hora': r.hora, 'lugar': r.lugar, 'puntaje_minimo': r.puntaje_minimo,
            'material': r.material.nombre if r.material_id else None,
            'material_archivo': _descarga(r.material_id) if r.material_id and r.material.archivo else None,
            'documento_archivo': _descarga(a.documento_id),
            # Nunca lleva la respuesta correcta: la misma prueba se repite en la reinducción.
            'preguntas': [{'enunciado': p['enunciado'], 'opciones': p['opciones']} for p in r.preguntas],
            'resultado': a.resultado, 'puntaje': a.puntaje, 'respondida': _momento(a.respondida),
            'reinduccion_pendiente': a.id in pendientes}


class MisCapacitacionesView(APIView):
    """Capacitaciones a las que asistió la propia cuenta, según su ficha de nómina (cualquier rol)."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        propias = asistencias_propias(request.user)
        pendientes = {a.id for a in reinducciones_pendientes(propias)}
        qs = propias.select_related('realizacion__servicio', 'realizacion__material').order_by(
            '-realizacion__fecha', '-realizacion__hora', '-id')
        return Response([propia_json(a, pendientes) for a in qs])


class ResponderPruebaView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        with transaction.atomic():
            a = asistencias_propias(request.user).select_for_update(of=('self',)).filter(pk=pk).select_related(
                'realizacion__servicio', 'realizacion__material', 'realizacion__capacitacion__empresa',
                'realizacion__registrada_por', 'trabajador').first()
            if a is None:
                raise NotFound('Prueba no encontrada')
            if a.resultado != Resultado.PENDIENTE:
                raise Conflicto('Ya respondiste esta prueba')
            r = a.realizacion
            respuestas = request.data.get('respuestas') if isinstance(request.data, dict) else None
            if not isinstance(respuestas, list) or len(respuestas) != len(r.preguntas):
                error('Responde todas las preguntas')
            for n, (p, x) in enumerate(zip(r.preguntas, respuestas), 1):
                if isinstance(x, bool) or not isinstance(x, int) or not 0 <= x < len(p['opciones']):
                    error(f'Responde la pregunta {n}')
            firma = firma_valida(request.data.get('firma'))
            correctas = sum(p['correcta'] == x for p, x in zip(r.preguntas, respuestas))
            # Hacia abajo: así 69,6 % no se muestra como 70 % ni aprueba con un mínimo de 70.
            a.puntaje = correctas * 100 // len(r.preguntas)
            a.resultado = Resultado.APROBADO if a.puntaje >= r.puntaje_minimo else Resultado.REPROBADO
            a.respuestas, a.respondida = respuestas, timezone.now()
            # HR-39: el documento existe antes que la firma (que no se modifica después) y el PDF, al final, las muestra.
            a.documento = crear_documento(a, request.user)
            a.save(update_fields=['respuestas', 'puntaje', 'resultado', 'respondida', 'documento'])
            firmar(request, r, Firma.ASISTENTE, 'Trabajador: asistencia y resultado', firma, Firma.Modalidad.DISTANCIA,
                   firmante_nomina=a.trabajador, documento=a.documento)
            guardar_pdf(a)
            empresa = r.capacitacion.empresa
            if a.resultado == Resultado.REPROBADO:
                avisar([r.registrada_por, *prevencionistas_de(empresa)], empresa,
                       f'{a.trabajador.nombre} obtuvo {a.puntaje} % en "{r.titulo}" (mínimo {r.puntaje_minimo} %). '
                       'Queda pendiente una nueva reinducción.')
            _auditar(request, 'RESPONDER_PRUEBA', 'realizacion_capacitacion', r.id,
                     f'{a.trabajador.nombre}: {a.puntaje} % en {r.titulo}, {a.resultado}', empresa)
        return Response(propia_json(a, {a.id} if a.resultado == Resultado.REPROBADO else set()))
