"""API de la plataforma con la forma exacta del contrato frontend–backend (CONTRATO_API.md v2.0).

Rutas planas (/api/carpetas/, /api/documentos/, /api/formatos/, /api/registros/, ...), códigos de
departamento de la pauta (PRP, RRHH, OPE, ADM) y roles de la pauta (SUPER_ADMIN, ADMIN_CLIENTE, ...).
Reutiliza la validación de archivos y el guardado privado de documentos de la app usuarios (RF_06).
"""
import base64
import binascii
import json
from datetime import date, timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.db.models.deletion import ProtectedError
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.estructura_documental import DocumentoCargaSerializer, descargar_documento, guardar_documento
from usuarios.models import Carpeta, Departamento, Documento, Empresa, TipoDocumento
from usuarios.vinculos_empresa import normalizar_rut
from usuarios.permisos_empresa import (
    GERENTE, PREVENCIONISTA, REVISOR, SUPER_ADMIN, SUPERVISOR, TRABAJADOR,
    empresa_usuario, es_administrador_santi, rol_de,
)

from .models import (
    A_CODIGO_BACKEND, A_CODIGO_PAUTA, AsignacionServicio, CarpetaBase, Formato, HistorialEstadoDocumento, Observacion,
    Notificacion, Registro, Servicio, TrabajadorNomina, VersionFormato,
)
from .estados import actualizar_por_fecha, recalcular
from .requeridos import (
    actualizar_requeridos_de, al_cambiar_faena, normalizar, requerido_json, sincronizar_requeridos, visibles,
)
from .notificaciones import avisar_no_apto, notificacion_json
from .reglas import (
    NO_APTO, PATRON_CODIGO, errores_configuracion, evalua_aptitud, filas_con_firma_pendiente, resultado_registro,
    trabajadores_del_registro, validar_registro,
)

MAX_ARCHIVOS_LOTE = 50

# Rol de la pauta (nombre del grupo) → código que usa el frontend.
CODIGO_ROL = {
    SUPER_ADMIN: 'SUPER_ADMIN', GERENTE: 'ADMIN_CLIENTE', SUPERVISOR: 'SUPERVISOR',
    PREVENCIONISTA: 'PREVENCIONISTA', TRABAJADOR: 'TRABAJADOR', REVISOR: 'REVISOR',
}


def _auditar(*args, **kwargs):
    from .api_ea3 import auditar
    auditar(*args, **kwargs)


def error(mensaje, codigo=400):
    exc = ValidationError if codigo == 400 else PermissionDenied if codigo == 403 else NotFound
    raise exc({'detail': mensaje} if codigo == 400 else mensaje)


def nombre_de(usuario):
    return usuario.get_full_name().strip() or usuario.username


def rol_actual(usuario):
    return rol_de(usuario)


def empresa_permitida(usuario, empresa_id):
    """RNF_02: solo el super administrador accede a otras empresas."""
    try:
        empresa_id = int(empresa_id)
    except (TypeError, ValueError):
        error('Indica la empresa')
    if es_administrador_santi(usuario):
        return get_object_or_404(Empresa, pk=empresa_id)
    propia = empresa_usuario(usuario)
    if propia is None or propia.pk != empresa_id:
        error('No tienes acceso a esa empresa', 403)
    return propia


def empresas_visibles(usuario):
    if es_administrador_santi(usuario):
        return Empresa.objects.all()
    propia = empresa_usuario(usuario)
    return Empresa.objects.filter(pk=propia.pk) if propia else Empresa.objects.none()


def puede(usuario, *roles):
    return rol_actual(usuario) in roles


def negar_trabajador(usuario, mensaje):
    """RF_02: el trabajador ve solo lo suyo; la API no le entrega datos de toda la empresa."""
    if puede(usuario, TRABAJADOR):
        error(mensaje, 403)


# ---------------------------------------------------------------------------
# Servicios y nómina
# ---------------------------------------------------------------------------

def servicio_json(s, editables=None):
    datos = {'id': s.id, 'empresa_id': s.empresa_id, 'nombre': s.nombre, 'mandante': s.mandante, 'lugar': s.lugar,
             'fecha_inicio': s.fecha_inicio.isoformat(),
             'fecha_termino': s.fecha_termino.isoformat() if s.fecha_termino else None, 'activa': s.activa}
    if editables is not None:
        datos['puede_editar'] = editables is True or s.id in editables
    return datos


def trabajador_json(t, editables=None, con_cuenta=None):
    datos = {'id': t.id, 'empresa_id': t.empresa_id, 'servicio_id': t.servicio_id, 'nombre': t.nombre,
             'rut': t.rut, 'cargo': t.cargo, 'activo': t.activo}
    if con_cuenta is not None:
        # HR-19: con cuenta, el trabajador puede firmar después su fila desde su sesión.
        datos['con_cuenta'] = (t.empresa_id, t.rut) in con_cuenta
    if editables is not None:
        datos['puede_editar'] = puede_editar_trabajador(editables, t.servicio_id)
    return datos


# RF_13 CA1 (y decisión de la clienta del 17-12-2026): también el supervisor crea faenas.
ROLES_FAENAS = (SUPER_ADMIN, GERENTE, PREVENCIONISTA, SUPERVISOR)
LARGO_TEXTO_FAENA = 180


def faenas_asignadas(usuario):
    """RF_02 CA4: el supervisor trabaja solo en sus faenas asignadas.

    Devuelve el conjunto de IDs asignados si es supervisor, o None si ve todas las faenas de su empresa.
    """
    if puede(usuario, SUPERVISOR) and not es_administrador_santi(usuario):
        return set(AsignacionServicio.objects.filter(usuario=usuario).values_list('servicio_id', flat=True))
    return None


def faenas_editables(usuario):
    """True si edita todas las faenas de sus empresas; si no, el conjunto de IDs que puede editar."""
    if es_administrador_santi(usuario) or puede(usuario, GERENTE, PREVENCIONISTA):
        return True
    asignadas = faenas_asignadas(usuario)
    return asignadas if asignadas is not None else set()


def datos_faena(d, actual=None):
    """Valida los datos de una faena. Al crear (actual=None) todos son obligatorios; al editar, solo los enviados."""
    limpios = {}
    for campo, nombre in (('nombre', 'el nombre'), ('mandante', 'la empresa mandante'), ('lugar', 'el lugar')):
        if actual is None or campo in d:
            valor = str(d.get(campo) or '').strip()
            if not valor:
                error(f'Indica {nombre} de la faena')
            if len(valor) > LARGO_TEXTO_FAENA:
                error(f'El campo {campo} admite hasta {LARGO_TEXTO_FAENA} caracteres')
            limpios[campo] = valor
    for campo, nombre in (('fecha_inicio', 'la fecha de inicio'), ('fecha_termino', 'la fecha de término')):
        if actual is None or campo in d:
            valor = fecha_o_nada(d.get(campo))
            if valor is None:
                error(f'Indica {nombre} de la faena')
            limpios[campo] = valor
    if 'activa' in d:
        if not isinstance(d['activa'], bool):
            error('El estado de la faena debe ser verdadero o falso')
        limpios['activa'] = d['activa']
    inicio = limpios.get('fecha_inicio', actual.fecha_inicio if actual else None)
    termino = limpios.get('fecha_termino', actual.fecha_termino if actual else None)
    if inicio and termino and termino < inicio:
        error('La fecha de término no puede ser anterior a la de inicio')
    return limpios


class ServiciosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        editables = faenas_editables(request.user)
        qs = Servicio.objects.filter(empresa__in=empresas_visibles(request.user))
        asignadas = faenas_asignadas(request.user)
        if asignadas is not None:
            qs = qs.filter(pk__in=asignadas)
        return Response([servicio_json(s, editables) for s in qs])

    def post(self, request):
        if not puede(request.user, *ROLES_FAENAS) and not es_administrador_santi(request.user):
            error('Tu rol no puede crear faenas', 403)
        empresa = empresa_permitida(request.user, request.data.get('empresa_id'))
        datos = datos_faena(request.data)
        datos.pop('activa', None)  # una faena nueva siempre parte activa
        with transaction.atomic():
            s = Servicio.objects.create(empresa=empresa, creada_por=request.user, **datos)
            if puede(request.user, SUPERVISOR):
                AsignacionServicio.objects.create(usuario=request.user, servicio=s)
        _auditar(request, 'CREAR', 'faena', s.id, f'{s.nombre} ({s.mandante}, {s.lugar})', empresa)
        return Response(servicio_json(s, faenas_editables(request.user)), status=201)


class ServicioDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        s = Servicio.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).first()
        if s is None:
            raise NotFound('Faena no encontrada')
        editables = faenas_editables(request.user)
        if editables is not True and s.id not in editables:
            error('No puedes editar esta faena' if puede(request.user, SUPERVISOR) else 'Tu rol no puede editar faenas', 403)
        datos = datos_faena(request.data, s)
        if not datos:
            error('No hay cambios que guardar')
        cambios = [f'{k}: {getattr(s, k)} → {v}' for k, v in datos.items() if getattr(s, k) != v]
        cambia_mandante = 'mandante' in datos and normalizar(datos['mandante']) != normalizar(s.mandante)
        for k, v in datos.items():
            setattr(s, k, v)
        s.save(update_fields=list(datos))
        if cambia_mandante:
            # HR-11: el nuevo mandante agrega sus requeridos a la nómina de la faena (no quita los anteriores).
            sincronizar_requeridos(s.trabajadores.all())
        accion = 'EDITAR'
        if set(datos) == {'activa'}:
            accion = 'ACTIVAR' if s.activa else 'DESACTIVAR'
        _auditar(request, accion, 'faena', s.id, '; '.join(cambios) or 'sin cambios', s.empresa)
        return Response(servicio_json(s, editables))


# ---------------------------------------------------------------------------
# Supervisores asignados a cada faena (RF_02 CA4, HR-03)
# ---------------------------------------------------------------------------

ROLES_ASIGNAN_SUPERVISORES = (SUPER_ADMIN, GERENTE, PREVENCIONISTA)


def supervisores_de_faena(s):
    """Supervisores activos de la empresa de la faena, más los ya asignados aunque estén desactivados."""
    from django.contrib.auth import get_user_model
    asignados = set(s.asignaciones.values_list('usuario_id', flat=True))
    candidatos = get_user_model().objects.filter(
        Q(groups__name=SUPERVISOR, vinculo_empresa__empresa=s.empresa, is_active=True) | Q(pk__in=asignados),
    ).distinct().order_by('first_name', 'last_name', 'id')
    return [{'id': u.id, 'nombre': nombre_de(u), 'correo': u.email, 'asignado': u.id in asignados} for u in candidatos]


class ServicioSupervisoresView(APIView):
    """GET: supervisores de la empresa y si están asignados a la faena. PUT: fija la lista de asignados."""
    permission_classes = (IsAuthenticated,)

    def faena(self, request, pk):
        s = Servicio.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).first()
        if s is None:
            raise NotFound('Faena no encontrada')
        return s

    def get(self, request, pk):
        s = self.faena(request, pk)
        asignadas = faenas_asignadas(request.user)
        if asignadas is not None:
            # El supervisor ve en solo lectura quiénes comparten sus faenas.
            if s.id not in asignadas:
                error('No tienes asignada esta faena', 403)
        elif not puede(request.user, *ROLES_ASIGNAN_SUPERVISORES) and not es_administrador_santi(request.user):
            error('Tu rol no puede ver los supervisores de la faena', 403)
        return Response(supervisores_de_faena(s))

    def put(self, request, pk):
        s = self.faena(request, pk)
        if not puede(request.user, *ROLES_ASIGNAN_SUPERVISORES) and not es_administrador_santi(request.user):
            error('Tu rol no puede asignar supervisores', 403)
        ids = request.data.get('usuario_ids')
        if not isinstance(ids, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
            error('Indica la lista de supervisores (usuario_ids)')
        validos = {c['id']: c for c in supervisores_de_faena(s)}
        if any(i not in validos for i in ids):
            error('Elige supervisores de la empresa de la faena')
        nuevos, actuales = set(ids), {i for i, c in validos.items() if c['asignado']}
        with transaction.atomic():
            for usuario_id in sorted(nuevos - actuales):
                AsignacionServicio.objects.get_or_create(usuario_id=usuario_id, servicio=s)
            AsignacionServicio.objects.filter(servicio=s, usuario_id__in=actuales - nuevos).delete()
        for accion, grupo in (('ASIGNAR', nuevos - actuales), ('DESASIGNAR', actuales - nuevos)):
            for usuario_id in sorted(grupo):
                c = validos[usuario_id]
                _auditar(request, accion, 'faena', s.id, f'{c["nombre"]} ({c["correo"]}) en {s.nombre}', s.empresa)
        return Response(supervisores_de_faena(s))


# ---------------------------------------------------------------------------
# Nómina de trabajadores (RF_13 CA1, HR-02). Mismos roles que las faenas.
# ---------------------------------------------------------------------------

LARGO_NOMBRE_TRABAJADOR = 180
LARGO_CARGO_TRABAJADOR = 120


def puede_editar_trabajador(editables, servicio_id):
    """El supervisor administra a los trabajadores de sus faenas y a los que aún no tienen faena.

    `editables` es False para los roles que no administran la nómina.
    """
    if editables is False:
        return False
    return editables is True or servicio_id is None or servicio_id in editables


def nomina_de(usuario, empresa):
    """RF_02 CA3 (HR-04): ficha de nómina de la cuenta en esa empresa, por el RUT de su vínculo. None si no tiene."""
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    if empresa is None or vinculo is None or vinculo.empresa_id != empresa.pk or not vinculo.rut:
        return None
    try:
        rut = normalizar_rut(vinculo.rut)
    except ValidationError:
        rut = vinculo.rut
    return TrabajadorNomina.objects.filter(empresa=empresa, rut=rut).first()


def al_asignar_faena(trabajador):
    """HR-11: al asignar, cambiar o quitar la faena, o al reactivar, se ajustan sus documentos requeridos."""
    al_cambiar_faena(trabajador)


def datos_trabajador(d, empresa, editables, actual=None):
    """Valida los datos de un trabajador. Al crear, nombre y RUT son obligatorios; al editar, solo lo enviado."""
    limpios = {}
    if actual is None or 'nombre' in d:
        nombre = str(d.get('nombre') or '').strip()
        if not nombre:
            error('Indica el nombre del trabajador')
        if len(nombre) > LARGO_NOMBRE_TRABAJADOR:
            error(f'El nombre admite hasta {LARGO_NOMBRE_TRABAJADOR} caracteres')
        limpios['nombre'] = nombre
    if actual is None or 'rut' in d:
        try:
            rut = normalizar_rut(str(d.get('rut') or ''))
        except ValidationError as exc:
            error(str(exc.detail[0]) if isinstance(exc.detail, list) else 'Ingresa un RUT válido.')
        otro = TrabajadorNomina.objects.filter(empresa=empresa, rut=rut)
        if actual is not None:
            otro = otro.exclude(pk=actual.pk)
        if otro.exists():
            error('Ya hay un trabajador con ese RUT en la nómina de la empresa')
        limpios['rut'] = rut
    if 'cargo' in d:
        cargo = str(d.get('cargo') or '').strip()
        if len(cargo) > LARGO_CARGO_TRABAJADOR:
            error(f'El cargo admite hasta {LARGO_CARGO_TRABAJADOR} caracteres')
        limpios['cargo'] = cargo
    if 'servicio_id' in d:
        servicio_id = d.get('servicio_id')
        if servicio_id in (None, ''):
            limpios['servicio'] = None
        else:
            servicio = Servicio.objects.filter(pk=servicio_id, empresa=empresa).first() if str(servicio_id).isdigit() else None
            if servicio is None:
                error('La faena no pertenece a la empresa')
            cambia = actual is None or actual.servicio_id != servicio.id
            if cambia and not servicio.activa:
                error('La faena está desactivada: no se le asignan trabajadores')
            limpios['servicio'] = servicio
        if not puede_editar_trabajador(editables, limpios['servicio'] and limpios['servicio'].id):
            error('Solo puedes asignar trabajadores a tus faenas', 403)
    if 'activo' in d:
        if not isinstance(d['activo'], bool):
            error('El estado del trabajador debe ser verdadero o falso')
        limpios['activo'] = d['activo']
    return limpios


class TrabajadoresView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        # La nómina tiene RUT y cargo de todos: el trabajador no la necesita (no llena ni carga documentos).
        if puede(request.user, TRABAJADOR):
            return Response([])
        qs = TrabajadorNomina.objects.filter(empresa__in=empresas_visibles(request.user))
        asignadas = faenas_asignadas(request.user)
        if asignadas is not None:
            # El supervisor ve la nómina de sus faenas y a quienes aún no tienen faena (para sumarlos a las suyas).
            qs = qs.filter(Q(servicio_id__in=asignadas) | Q(servicio__isnull=True))
        if request.query_params.get('servicio'):
            qs = qs.filter(servicio_id=request.query_params['servicio'])
        # Al llenar formatos solo se ofrecen trabajadores activos; la administración pide ?todos=1.
        if request.query_params.get('todos') != '1':
            qs = qs.filter(activo=True)
        editables = faenas_editables(request.user) if puede_administrar_nomina(request.user) else False
        from .solicitudes import ruts_con_cuenta
        trabajadores = list(qs)
        con_cuenta = ruts_con_cuenta({t.empresa_id for t in trabajadores})
        return Response([trabajador_json(t, editables, con_cuenta) for t in trabajadores])

    def post(self, request):
        if not puede_administrar_nomina(request.user):
            error('Tu rol no puede administrar la nómina', 403)
        empresa = empresa_permitida(request.user, request.data.get('empresa_id'))
        editables = faenas_editables(request.user)
        datos = datos_trabajador(request.data, empresa, editables)
        datos.pop('activo', None)  # un trabajador nuevo siempre parte activo
        if editables is not True and datos.get('servicio') is None:
            error('Indica una de tus faenas para el trabajador')
        with transaction.atomic():
            t = TrabajadorNomina.objects.create(empresa=empresa, **datos)
            if t.servicio_id:
                al_asignar_faena(t)
        _auditar(request, 'CREAR', 'trabajador', t.id,
                 f'{t.nombre} ({t.rut})' + (f' en {t.servicio.nombre}' if t.servicio_id else ' sin faena'), empresa)
        return Response(trabajador_json(t, editables), status=201)


def puede_administrar_nomina(usuario):
    return es_administrador_santi(usuario) or puede(usuario, *ROLES_FAENAS)


def filtrar_requeridos(qs, p):
    """RF_07 CA6: `?estado=` con uno o varios estados separados por coma."""
    estados = [e for e in str(p.get('estado') or '').split(',') if e]
    if estados:
        if any(e not in Documento.Estado.values for e in estados):
            error('Estado no válido')
        qs = qs.filter(estado__in=estados)
    return qs


class TrabajadorRequeridosView(APIView):
    """RF_07 CA2, CA3 y CA6 (HR-11): documentos requeridos de un trabajador, con su estado.

    Mismas reglas que la nómina: el supervisor ve a los de sus faenas y a los sin faena; el trabajador, solo su ficha.
    """
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        actualizar_por_fecha()
        t = TrabajadorNomina.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).first()
        asignadas = faenas_asignadas(request.user)
        if t is not None and puede(request.user, TRABAJADOR):
            propia = nomina_de(request.user, t.empresa)
            t = t if propia is not None and propia.pk == t.pk else None
        elif t is not None and asignadas is not None and t.servicio_id is not None and t.servicio_id not in asignadas:
            t = None
        if t is None:
            raise NotFound('Trabajador no encontrado')
        qs = filtrar_requeridos(visibles(t.requeridos.all()), request.query_params)
        return Response([requerido_json(r) for r in qs])


class ServicioRequeridosView(APIView):
    """RF_07 CA2, CA3 y CA6 (HR-11): documentos requeridos de la nómina activa de una faena."""
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        negar_trabajador(request.user, 'Tu rol no puede ver la nómina de la faena')
        actualizar_por_fecha()
        s = Servicio.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).first()
        asignadas = faenas_asignadas(request.user)
        if s is None or (asignadas is not None and s.id not in asignadas):
            raise NotFound('Faena no encontrada')
        qs = filtrar_requeridos(visibles(s.requeridos.filter(trabajador__activo=True, trabajador__servicio=s)),
                                request.query_params)
        return Response([requerido_json(r) for r in qs])


class TrabajadorDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        t = TrabajadorNomina.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).select_related('servicio').first()
        if t is None:
            raise NotFound('Trabajador no encontrado')
        if not puede_administrar_nomina(request.user):
            error('Tu rol no puede administrar la nómina', 403)
        editables = faenas_editables(request.user)
        if not puede_editar_trabajador(editables, t.servicio_id):
            error('Solo puedes editar trabajadores de tus faenas', 403)
        datos = datos_trabajador(request.data, t.empresa, editables, t)
        if not datos:
            error('No hay cambios que guardar')
        anterior = t.servicio
        cambios = [f'{k}: {getattr(t, k)} → {v}' for k, v in datos.items() if k != 'servicio' and getattr(t, k) != v]
        cambia_faena = 'servicio' in datos and datos['servicio'] != anterior
        with transaction.atomic():
            for k, v in datos.items():
                setattr(t, k, v)
            t.save(update_fields=list(datos))
            if cambia_faena or datos.get('activo') is True:
                al_asignar_faena(t)
        if cambia_faena:
            _auditar(request, 'ASIGNAR_FAENA', 'trabajador', t.id,
                     f'{t.nombre}: {anterior.nombre if anterior else "sin faena"} → {t.servicio.nombre if t.servicio else "sin faena"}',
                     t.empresa)
        if set(datos) == {'activo'}:
            _auditar(request, 'ACTIVAR' if t.activo else 'DESACTIVAR', 'trabajador', t.id, f'{t.nombre} ({t.rut})', t.empresa)
        elif cambios:
            _auditar(request, 'EDITAR', 'trabajador', t.id, '; '.join(cambios), t.empresa)
        return Response(trabajador_json(t, editables))


# ---------------------------------------------------------------------------
# Carpetas (RF_05): base de la pauta + propias de cada empresa
# ---------------------------------------------------------------------------

def departamento_de(empresa, codigo_pauta):
    if codigo_pauta not in A_CODIGO_BACKEND:
        error('Departamento no válido')
    return Departamento.objects.get_or_create(empresa=empresa, codigo=A_CODIGO_BACKEND[codigo_pauta])[0]


def carpeta_de_empresa(empresa, codigo_pauta, nombre):
    dep = departamento_de(empresa, codigo_pauta)
    carpeta = dep.carpetas.filter(nombre__iexact=nombre).first()
    return carpeta or Carpeta.objects.create(departamento=dep, nombre=nombre)


def materializar_base(empresa):
    """Cada empresa tiene una copia real de las carpetas base, donde se guardan sus documentos."""
    for base in CarpetaBase.objects.all():
        carpeta_de_empresa(empresa, base.departamento, base.nombre)


def base_de(carpeta):
    codigo = A_CODIGO_PAUTA[carpeta.departamento.codigo]
    return CarpetaBase.objects.filter(departamento=codigo, nombre__iexact=carpeta.nombre).first()


def carpeta_json(c):
    base = base_de(c)
    return {'id': c.id, 'departamento': A_CODIGO_PAUTA[c.departamento.codigo], 'nombre': c.nombre,
            'orden': base.orden if base else 99, 'empresa_id': None if base else c.departamento.empresa_id}


def carpeta_editable(usuario, carpeta_id, empresa_id):
    empresa = empresa_permitida(usuario, empresa_id)
    if not puede(usuario, SUPER_ADMIN, GERENTE):
        error('Tu rol no puede gestionar carpetas', 403)
    carpeta = get_object_or_404(Carpeta, pk=carpeta_id, departamento__empresa=empresa)
    if base_de(carpeta) and not puede(usuario, SUPER_ADMIN):
        error('Esta carpeta es parte de la estructura base; solo Santi Consultores puede modificarla', 403)
    return empresa, carpeta


class CarpetasView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        empresa_id = request.query_params.get('empresa')
        if not empresa_id:
            # Sin empresa: estructura base de la pauta (la usa el constructor de formatos).
            return Response([{'id': b.id, 'departamento': b.departamento, 'nombre': b.nombre, 'orden': b.orden,
                              'empresa_id': None} for b in CarpetaBase.objects.all()])
        empresa = empresa_permitida(request.user, empresa_id)
        materializar_base(empresa)
        carpetas = Carpeta.objects.filter(departamento__empresa=empresa).select_related('departamento')
        return Response(sorted((carpeta_json(c) for c in carpetas), key=lambda c: (c['orden'], c['id'])))

    def post(self, request):
        empresa = empresa_permitida(request.user, request.data.get('empresa_id'))
        if not puede(request.user, SUPER_ADMIN, GERENTE):
            error('Tu rol no puede gestionar carpetas', 403)
        nombre = str(request.data.get('nombre', '')).strip()
        if not nombre:
            error('Escribe el nombre de la carpeta')
        dep = departamento_de(empresa, request.data.get('departamento'))
        if dep.carpetas.filter(nombre__iexact=nombre).exists():
            error('Ya existe una carpeta con ese nombre en el departamento')
        return Response(carpeta_json(Carpeta.objects.create(departamento=dep, nombre=nombre)), status=201)


class CarpetaDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        _, carpeta = carpeta_editable(request.user, pk, request.data.get('empresa_id'))
        nombre = str(request.data.get('nombre', '')).strip()
        if not nombre:
            error('Escribe el nombre de la carpeta')
        if carpeta.departamento.carpetas.filter(nombre__iexact=nombre).exclude(pk=pk).exists():
            error('Ya existe una carpeta con ese nombre en el departamento')
        carpeta.nombre = nombre
        carpeta.save(update_fields=['nombre'])
        return Response(carpeta_json(carpeta))

    def delete(self, request, pk):
        _, carpeta = carpeta_editable(request.user, pk, request.query_params.get('empresa'))
        try:
            carpeta.delete()
        except ProtectedError:
            return Response({'detail': 'La carpeta tiene documentos; solo se puede eliminar vacía'}, status=409)
        return Response(status=204)


# ---------------------------------------------------------------------------
# Documentos (RF_05, RF_06, RF_07) y observaciones del revisor
# ---------------------------------------------------------------------------

def observacion_json(o):
    return {'id': o.id, 'autor': nombre_de(o.autor), 'rol': o.rol, 'texto': o.texto, 'fecha': o.fecha.isoformat(),
            'actualizar_hasta': o.actualizar_hasta.isoformat() if o.actualizar_hasta else None}


def documento_json(d):
    dep = d.carpeta.departamento
    return {
        'id': d.id, 'empresa_id': dep.empresa_id, 'nombre': d.nombre, 'departamento': A_CODIGO_PAUTA[dep.codigo],
        'carpeta': d.carpeta.nombre, 'trabajador': d.trabajador or '—',
        'fecha_carga': timezone.localdate(d.fecha_carga).isoformat() if d.fecha_carga else None,
        'fecha_vencimiento': d.fecha_vencimiento.isoformat() if d.fecha_vencimiento else None,
        'obligatorio': d.obligatorio, 'origen': d.origen, 'tipo': d.tipo, 'tipo_documento_id': d.tipo_documento_id,
        # RF_05 CA4 (HR-08): faena y trabajadores de la nómina asociados.
        'servicio_id': d.servicio_id, 'servicio': d.servicio.nombre if d.servicio_id else None,
        'trabajadores': [{'id': t.id, 'nombre': t.nombre} for t in d.trabajadores.all()],
        'nombre_original': d.nombre_original or None, 'tamano_bytes': d.tamano_bytes,
        # HR-13: el documento de un registro siempre se descarga (su PDF se guarda al enviarlo, o al descargarlo
        # por primera vez si es anterior a HR-13).
        'archivos': [f'/api/documentos/{d.id}/descargar/'] if d.archivo or d.origen == Documento.Origen.FORMATO else [],
        'observaciones': [observacion_json(o) for o in d.observaciones.all()],
        # RF_07 (HR-09): estado calculado en el servidor y validación del documento (si su tipo la requería).
        'estado': d.estado, 'validacion': d.validacion or None, 'motivo_rechazo': d.motivo_rechazo or None,
    }


def documentos_visibles(usuario):
    qs = Documento.objects.filter(carpeta__departamento__empresa__in=empresas_visibles(usuario)).select_related(
        'carpeta__departamento', 'servicio').prefetch_related('observaciones__autor', 'trabajadores')
    # RF_02 CA3: el trabajador ve solo sus propios documentos (pauta, sección 4), según su ficha de nómina:
    # los asociados a su ficha (HR-08) y los de los registros donde participa (charla, AST, EPP…).
    if puede(usuario, TRABAJADOR):
        ficha = nomina_de(usuario, empresa_usuario(usuario))
        if ficha is None:
            return qs.none()
        return qs.filter(Q(trabajadores=ficha) | Q(registro__trabajadores=ficha)).distinct()
    # RF_02 CA4: el supervisor ve los documentos de sus faenas y los de la empresa sin faena (HR-08).
    asignadas = faenas_asignadas(usuario)
    if asignadas is not None:
        qs = qs.filter(Q(servicio__isnull=True) | Q(servicio_id__in=asignadas))
    return qs


def faena_y_trabajadores(usuario, empresa, servicio_id, trabajador_ids):
    """RF_05 CA4 (HR-08): faena y trabajadores de un documento nuevo, validados contra la empresa.

    El supervisor carga siempre en una de sus faenas (igual que sus registros); los demás roles pueden dejar el
    documento sin faena (documento de la empresa). Se aceptan faenas y trabajadores desactivados: el archivo
    documental guarda también lo de faenas cerradas.
    """
    asignadas = faenas_asignadas(usuario)
    servicio = None
    if servicio_id is None or servicio_id == '':
        if asignadas is not None:
            error('Elige una de tus faenas para el documento')
    else:
        if not isinstance(servicio_id, bool) and str(servicio_id).isdigit():
            servicio = Servicio.objects.filter(pk=servicio_id, empresa=empresa).first()
        if servicio is None:
            error('La faena no pertenece a la empresa')
        if asignadas is not None and servicio.id not in asignadas:
            error('No tienes asignada esa faena', 403)
    if isinstance(trabajador_ids, str):
        trabajador_ids = [x for x in trabajador_ids.split(',') if x.strip()]
    if not isinstance(trabajador_ids, (list, tuple)):
        trabajador_ids = [] if trabajador_ids in (None, '') else [trabajador_ids]
    if any(isinstance(x, bool) or not str(x).strip().isdigit() for x in trabajador_ids):
        error('Trabajador no válido')
    ids = {int(str(x).strip()) for x in trabajador_ids}
    trabajadores = list(TrabajadorNomina.objects.filter(empresa=empresa, pk__in=ids))
    if len(trabajadores) != len(ids):
        error('Los trabajadores deben ser de la nómina de la empresa')
    return servicio, trabajadores


def asociar(documento, servicio, trabajadores):
    """Guarda la faena y los trabajadores; el texto `trabajador` muestra sus nombres."""
    documento.servicio = servicio
    campos = ['servicio']
    if trabajadores:
        documento.trabajador = ', '.join(t.nombre for t in trabajadores)[:180]
        campos.append('trabajador')
    documento.save(update_fields=campos)
    documento.trabajadores.set(trabajadores)
    actualizar_requeridos_de([documento.pk])  # HR-11: el documento cumple los requeridos de sus trabajadores


def filtrar_documentos(qs, p):
    """RF_05 CA3 (HR-08): búsqueda por faena (`servicio`, o `sin` para los de la empresa) y trabajador.

    RF_07 CA6 (HR-09): `estado` usa el estado guardado; admite varios separados por coma.
    """
    if p.get('empresa'):
        qs = qs.filter(carpeta__departamento__empresa_id=p['empresa'])
    servicio = p.get('servicio')
    if servicio:
        if servicio == 'sin':
            qs = qs.filter(servicio__isnull=True)
        elif servicio.isdigit():
            qs = qs.filter(servicio_id=servicio)
        else:
            error('Faena no válida')
    trabajador = p.get('trabajador_id')
    if trabajador:
        if not trabajador.isdigit():
            error('Trabajador no válido')
        qs = qs.filter(Q(trabajadores=trabajador) | Q(registro__trabajadores=trabajador)).distinct()
    estados = [e for e in str(p.get('estado') or '').split(',') if e]
    if estados:
        if any(e not in Documento.Estado.values for e in estados):
            error('Estado no válido')
        qs = qs.filter(estado__in=estados)
    return qs


def archivo_desde_data_url(nombre, data_url):
    if not isinstance(data_url, str) or not data_url.startswith('data:') or ',' not in data_url:
        raise ValueError('Archivo sin contenido')
    cabecera, datos = data_url.split(',', 1)
    try:
        contenido = base64.b64decode(datos, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError('Contenido base64 no válido')
    tipo = cabecera[5:].split(';')[0] or 'application/octet-stream'
    return SimpleUploadedFile(nombre, contenido, content_type=tipo)


def motivo_de(errores):
    if isinstance(errores, dict):
        for valor in errores.values():
            return motivo_de(valor)
    if isinstance(errores, list) and errores:
        return motivo_de(errores[0])
    return str(errores)


def guardar_archivo(usuario, carpeta, nombre, tipo, archivo, **extra):
    """Valida el archivo (tipo por contenido, 10 MB) y lo guarda en almacenamiento privado."""
    individual = DocumentoCargaSerializer(data={'nombre': nombre[:180], 'tipo': tipo, 'fecha_documento': date.today(),
                                                'archivo': archivo})
    if not individual.is_valid():
        raise ValueError(motivo_de(individual.errors))
    documento = guardar_documento(datos_validados=individual.validated_data,
                                  metadatos_archivo=individual.metadatos_archivo, carpeta_autorizada=carpeta,
                                  carpetas_autorizadas=carpeta.departamento.carpetas.all(), usuario=usuario)
    for campo, valor in extra.items():
        setattr(documento, campo, valor)
    # RF_07 (HR-09): si el tipo exige aprobación, el documento queda esperando validación.
    tipo = extra.get('tipo_documento')
    if tipo is not None and tipo.requiere_aprobacion:
        documento.validacion = Documento.Validacion.POR_VALIDAR
    documento.save(update_fields=[*extra, 'validacion'])
    recalcular(documento, usuario, 'carga', inicial=True)
    return documento


def tipo_del_catalogo(valor, obligatorio=True, actual=None):
    """RF_07 CA1 (HR-07): tipo activo del catálogo. `actual` se acepta aunque esté desactivado (ya estaba asignado)."""
    if valor in (None, '', 0, '0'):
        if obligatorio:
            error('Elige el tipo de documento del catálogo')
        return None
    try:
        pk = int(valor)
    except (TypeError, ValueError):
        error('Tipo de documento no válido')
    tipo = TipoDocumento.objects.filter(pk=pk).first()
    if tipo is None or (not tipo.activo and pk != actual):
        error('El tipo de documento no existe o está desactivado')
    return tipo


def vencimiento(tipo, fecha_documento, vence):
    """RF_07 (HR-07): sin fecha de vencimiento, el documento vence fecha_documento + vigencia del tipo."""
    if vence is None and tipo is not None and tipo.vigencia_dias:
        return fecha_documento + timedelta(days=tipo.vigencia_dias)
    return vence


def fecha_o_nada(valor):
    if not valor:
        return None
    try:
        return date.fromisoformat(str(valor))
    except ValueError:
        error('Fecha no válida')


class DocumentosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        actualizar_por_fecha()
        qs = filtrar_documentos(documentos_visibles(request.user), request.query_params)
        return Response([documento_json(d) for d in qs])

    def post(self, request):
        """Documento en papel escaneado (captura E)."""
        d = request.data
        empresa = empresa_permitida(request.user, d.get('empresa_id'))
        if not puede(request.user, SUPER_ADMIN, GERENTE, SUPERVISOR, PREVENCIONISTA):
            error('Tu rol no puede cargar documentos', 403)
        nombre = str(d.get('nombre', '')).strip()
        if not nombre:
            error('Indica el nombre del documento')
        if not d.get('carpeta'):
            error('Elige la carpeta de destino')
        archivos = [a for a in d.get('archivos') or [] if isinstance(a, str) and a.startswith('data:')]
        if not archivos:
            error('Adjunta el documento escaneado')
        carpeta = carpeta_de_empresa(empresa, d.get('departamento'), d['carpeta'])
        tipo = tipo_del_catalogo(d.get('tipo_id'), obligatorio=False)
        servicio, trabajadores = faena_y_trabajadores(request.user, empresa, d.get('servicio_id'), d.get('trabajadores'))
        extension = '.pdf' if 'application/pdf' in archivos[0][:40] else '.png' if 'image/png' in archivos[0][:40] else '.jpg'
        try:
            documento = guardar_archivo(
                request.user, carpeta, nombre, tipo.nombre if tipo else 'Escaneo',
                archivo_desde_data_url(nombre + extension, archivos[0]), trabajador=str(d.get('trabajador') or ''),
                fecha_vencimiento=vencimiento(tipo, date.today(), fecha_o_nada(d.get('fecha_vencimiento'))),
                obligatorio=bool(d.get('obligatorio', True)), origen=Documento.Origen.ESCANEO, tipo_documento=tipo)
        except ValueError as e:
            error(str(e))
        asociar(documento, servicio, trabajadores)
        _auditar(request, 'ESCANEAR', 'documento', documento.id, documento.nombre, empresa)
        return Response(documento_json(documento), status=201)


class CargaMasivaView(APIView):
    """RF_06: hasta 50 archivos de 10 MB; guarda los válidos y devuelve los rechazados con su motivo.

    Acepta multipart/form-data (archivos reales, lo que usa el frontend) o JSON con archivos en base64.
    """
    permission_classes = (IsAuthenticated,)
    parser_classes = (MultiPartParser, FormParser, JSONParser)

    def post(self, request):
        d = request.data
        empresa = empresa_permitida(request.user, d.get('empresa_id'))
        if not puede(request.user, SUPER_ADMIN, GERENTE, SUPERVISOR, PREVENCIONISTA):
            error('Tu rol no puede cargar documentos', 403)
        subidos = request.FILES.getlist('archivos')
        archivos = [{'nombre': f.name, 'archivo': f} for f in subidos] or list(d.get('archivos') or [])
        if not archivos:
            error('Selecciona al menos un archivo')
        if len(archivos) > MAX_ARCHIVOS_LOTE:
            error(f'Máximo {MAX_ARCHIVOS_LOTE} archivos por carga')
        carpeta = Carpeta.objects.filter(pk=d.get('carpeta_id'), departamento__empresa=empresa).first()
        if carpeta is None:
            error('Elige la carpeta de destino')
        tipo = tipo_del_catalogo(d.get('tipo_id'))
        vence = vencimiento(tipo, date.today(), fecha_o_nada(d.get('fecha_vencimiento')))
        # HR-08: la faena y los trabajadores se aplican a todo el lote.
        ids = d.getlist('trabajadores') if hasattr(d, 'getlist') else d.get('trabajadores')
        servicio, trabajadores = faena_y_trabajadores(request.user, empresa, d.get('servicio_id'), ids)
        guardados, rechazados = [], []
        for a in archivos:
            nombre = str(a.get('nombre', 'archivo'))
            try:
                archivo = a.get('archivo') or archivo_desde_data_url(nombre, a.get('contenido'))
                doc = guardar_archivo(request.user, carpeta, nombre.rsplit('.', 1)[0], tipo.nombre, archivo,
                                      fecha_vencimiento=vence, origen=Documento.Origen.CARGA, tipo_documento=tipo)
                asociar(doc, servicio, trabajadores)
                guardados.append(documento_json(doc))
            except (ValueError, ValidationError) as e:
                rechazados.append({'archivo': nombre, 'motivo': motivo_de(getattr(e, 'detail', str(e)))})
        if not guardados:
            error(f'Ningún archivo es válido: {rechazados[0]["motivo"]}')
        _auditar(request, 'CARGA_MASIVA', 'documento', '', f'{len(guardados)} guardados, {len(rechazados)} rechazados', empresa)
        return Response({'recibidos': len(archivos), 'guardados': guardados, 'rechazados': rechazados})


class ObservacionesView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        if not puede(request.user, REVISOR, PREVENCIONISTA, GERENTE, SUPER_ADMIN):
            error('Tu rol no puede dejar observaciones', 403)
        documento = documentos_visibles(request.user).filter(pk=pk).first()
        if documento is None:
            raise NotFound('Documento no encontrado')
        texto = str(request.data.get('texto', '')).strip()
        if not texto:
            error('Escribe la observación')
        Observacion.objects.create(documento=documento, autor=request.user, rol=CODIGO_ROL[rol_actual(request.user)],
                                   texto=texto, actualizar_hasta=fecha_o_nada(request.data.get('actualizar_hasta')))
        _auditar(request, 'OBSERVAR', 'documento', documento.id, texto, documento.carpeta.departamento.empresa)
        return Response(documento_json(Documento.objects.get(pk=pk)), status=201)


class DescargaView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        documento = documentos_visibles(request.user).filter(pk=pk).first()
        if documento is None:
            # HR-18: quien debe firmar el documento lo puede descargar aunque su rol no lo vea en Documentos.
            from .api_firmas import documento_de_firmante
            documento = documento_de_firmante(request.user, pk)
        if documento is None:
            # HR-38 y HR-39: el asistente descarga el material de apoyo de su capacitación y el PDF de su prueba.
            from .api_capacitaciones import documento_de_asistente
            documento = documento_de_asistente(request.user, pk)
        if documento is None:
            raise NotFound('Documento no encontrado')
        _auditar(request, 'DESCARGAR', 'documento', documento.id, documento.nombre, documento.carpeta.departamento.empresa)
        registro = Registro.objects.filter(documento=documento).first()
        if registro is not None:
            # HR-13: entrega el PDF guardado del registro (lo guarda si es de antes de HR-13).
            documento = pdf_guardado(registro)
        return descargar_documento(documento)


class DocumentoVerificacionView(APIView):
    """RF_10 CA5 y CA6 (HR-20): recalcula el SHA-256 del archivo (y del registro y las constancias, si tiene) y lo
    compara con la huella registrada al cargarlo."""
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        from .integridad import verificar_documento
        documento = documentos_visibles(request.user).filter(pk=pk).first()
        if documento is None:
            raise NotFound('Documento no encontrado')
        resultado = verificar_documento(documento)
        _auditar(request, 'VERIFICAR', 'documento', documento.id,
                 f'{documento.nombre}: {resultado["estado"]}', documento.carpeta.departamento.empresa)
        return Response(resultado)


def respuesta_pdf(registro):
    from django.http import HttpResponse
    from .pdf_registro import generar_pdf, nombre_archivo
    resp = HttpResponse(generar_pdf(registro), content_type='application/pdf')
    resp['Content-Disposition'] = f'attachment; filename="{nombre_archivo(registro)}"'
    resp['Cache-Control'] = 'no-store'
    resp['X-Content-Type-Options'] = 'nosniff'
    return resp


def registros_visibles(usuario):
    """Registros de sus empresas; el supervisor, solo los de sus faenas asignadas y los que él mismo envió."""
    qs = Registro.objects.filter(empresa__in=empresas_visibles(usuario))
    asignadas = faenas_asignadas(usuario)
    if asignadas is not None:
        qs = qs.filter(Q(servicio_id__in=asignadas) | Q(usuario=usuario))
    return qs


def registro_consultable(usuario, pk):
    if puede(usuario, TRABAJADOR):
        error('Tu rol no puede descargar registros', 403)
    registro = registros_visibles(usuario).filter(pk=pk).select_related(
        'formato', 'empresa', 'servicio', 'usuario', 'validado_por').first()
    if registro is None:
        raise NotFound('Registro no encontrado')
    return registro


class RegistroPdfView(APIView):
    """Respaldo descargable de un registro (fotos, firmas, trazabilidad y huella SHA-256)."""
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        registro = registro_consultable(request.user, pk)
        _auditar(request, 'DESCARGAR_PDF', 'registro', registro.id, registro.formato.codigo, registro.empresa)
        documento = pdf_guardado(registro)
        # HR-13: el mismo PDF guardado que entrega la descarga del documento.
        return descargar_documento(documento) if documento is not None else respuesta_pdf(registro)


class NotificacionesView(APIView):
    """HR-14: avisos de la propia cuenta, los más recientes primero."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        return Response([notificacion_json(n) for n in Notificacion.objects.filter(usuario=request.user)[:100]])


class NotificacionLeidaView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        n = Notificacion.objects.filter(pk=pk, usuario=request.user).first()
        if n is None:
            raise NotFound('Aviso no encontrado')
        if not n.leida:
            n.leida = True
            n.save(update_fields=['leida'])
        return Response(notificacion_json(n))


class RegistroDetalleView(APIView):
    """HR-21 (H-10): todo lo que el validador revisa antes de aprobar o rechazar: valores con los campos de la versión
    del formato, firmas con su constancia (HR-16), firmas pendientes (HR-19) y huella (HR-20). Mismas reglas de
    visibilidad que la lista; el trabajador ve el registro como documento PDF (HR-04)."""
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        from .firmas import firma_json
        registro = registro_consultable(request.user, pk)
        version = VersionFormato.objects.filter(formato_id=registro.formato_id, version=registro.version).first()
        nomina = {t.pk: t for t in registro.trabajadores.all()}
        pendientes = pendientes_de(registro)
        faltan = set(t for _, _, t in pendientes if t) - set(nomina)
        nomina.update({t.pk: t for t in TrabajadorNomina.objects.filter(pk__in=faltan, empresa=registro.empresa_id)})
        firmas = registro.firmas.select_related('firmante_nomina', 'firmante_usuario', 'capturada_por')
        validado = registro.validado_por
        datos = registro_json(registro)
        datos.update({
            'formato': registro.formato.nombre, 'campos': version.campos if version else [],
            'servicio': registro.servicio.nombre if registro.servicio_id else None,
            'enviado_por': nombre_de(registro.usuario), 'creado': timezone.localtime(registro.creado).isoformat(),
            'validado_por': nombre_de(validado) if validado else None,
            'fecha_validacion': timezone.localtime(registro.fecha_validacion).isoformat()
            if registro.fecha_validacion else None,
            'trabajadores': [{'id': t.id, 'nombre': t.nombre, 'rut': t.rut}
                             for t in sorted(nomina.values(), key=lambda t: t.nombre)],
            'firmas': [firma_json(f) for f in firmas],
            'pendientes': [{'campo_id': c, 'fila': i, 'trabajador': nomina[t].nombre if t in nomina else None}
                           for c, i, t in pendientes],
        })
        return Response(datos)


class RegistroVerificacionView(APIView):
    """RNF_03: compara la huella SHA-256 registrada al enviar con la del contenido actual."""
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        from .pdf_registro import verificar
        registro = registro_consultable(request.user, pk)
        integro, registrada, actual = verificar(registro)
        _auditar(request, 'VERIFICAR', 'registro', registro.id, 'íntegro' if integro else 'NO coincide', registro.empresa)
        return Response({'id': registro.id, 'integro': integro, 'hash_registrado': registrada or None,
                         'hash_actual': actual})


# ---------------------------------------------------------------------------
# Formatos con versiones (RF_08)
# ---------------------------------------------------------------------------

CAMPOS_FICHA = ('codigo', 'codigo_ref', 'nombre', 'departamento', 'carpeta_id', 'ola', 'captura', 'frecuencia',
                'hora_limite', 'llena', 'firma', 'valida', 'evidencia')


def formato_json(f):
    return {
        'id': f.id, 'codigo': f.codigo, 'codigo_ref': f.codigo_ref or None, 'nombre': f.nombre,
        'departamento': f.departamento, 'carpeta_id': f.carpeta_id, 'ola': f.ola, 'captura': f.captura,
        'frecuencia': f.frecuencia, 'hora_limite': f.hora_limite, 'llena': f.llena, 'firma': f.firma,
        'valida': f.valida, 'evidencia': f.evidencia, 'estado': f.estado, 'tipo_documento_id': f.tipo_documento_id,
        'versiones': [{'version': v.version, 'fecha': v.fecha.isoformat(), 'autor': v.autor, 'campos': v.campos}
                      for v in f.versiones.all()],
    }


def aplicar_ficha(formato, datos):
    """Solo la ficha técnica: estado y versiones que lleguen se ignoran."""
    for campo in CAMPOS_FICHA:
        if campo in datos:
            setattr(formato, 'carpeta_id' if campo == 'carpeta_id' else campo, datos[campo])
    if 'tipo_documento_id' in datos:
        # RF_07 (HR-07, H-21): un registro aprobado de este formato cumple los requisitos de ese tipo.
        formato.tipo_documento = tipo_del_catalogo(datos['tipo_documento_id'], obligatorio=False,
                                                   actual=formato.tipo_documento_id)
    formato.codigo = str(formato.codigo).strip().upper()
    if not PATRON_CODIGO.match(formato.codigo):
        error('El código debe seguir el patrón SC-[ÁREA]-[TIPO]-[N°], por ejemplo SC-PRP-CHA-01')
    if not str(formato.nombre).strip():
        error('El formato necesita un nombre')
    if Formato.objects.filter(codigo=formato.codigo).exclude(pk=formato.pk).exists():
        error('Ya existe un formato con ese código')
    if not CarpetaBase.objects.filter(pk=formato.carpeta_id).exists():
        error('Elige la carpeta del formato')
    formato.codigo_ref = formato.codigo_ref or ''
    formato.save()
    return formato


def solo_editores(usuario):
    """Los formatos son comunes a todas las empresas: solo Santi Consultores los modifica (RNF_02).

    Si un administrador del cliente pudiera editarlos, pausaría o retiraría formatos que usan otras empresas.
    """
    if not puede(usuario, SUPER_ADMIN):
        error('Solo Santi Consultores modifica los formatos, que son comunes a todas las empresas', 403)


class FormatosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        return Response([formato_json(f) for f in Formato.objects.prefetch_related('versiones')])

    def post(self, request):
        solo_editores(request.user)
        with transaction.atomic():
            formato = aplicar_ficha(Formato(estado=Formato.Estado.SIN_CONFIGURAR), request.data)
        return Response(formato_json(formato), status=201)


class FormatoDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        solo_editores(request.user)
        formato = get_object_or_404(Formato, pk=pk)
        with transaction.atomic():
            aplicar_ficha(formato, request.data)
        return Response(formato_json(formato))


class VersionesView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        solo_editores(request.user)
        campos = request.data.get('campos')
        errores = errores_configuracion(campos)
        if errores:
            error('; '.join(errores))
        with transaction.atomic():
            formato = get_object_or_404(Formato.objects.select_for_update(), pk=pk)
            ultima = formato.versiones.order_by('-version').first()
            VersionFormato.objects.create(formato=formato, version=(ultima.version if ultima else 0) + 1,
                                          autor=str(request.data.get('autor') or nombre_de(request.user)), campos=campos)
            # Si estaba publicado, sigue publicado (la versión nueva rige desde ahora).
            if formato.estado == Formato.Estado.SIN_CONFIGURAR:
                formato.estado = Formato.Estado.BORRADOR
                formato.save(update_fields=['estado'])
        return Response(formato_json(formato), status=201)


class EstadoFormatoView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        solo_editores(request.user)
        formato = get_object_or_404(Formato, pk=pk)
        estado = request.data.get('estado')
        if estado not in Formato.Estado.values:
            error('Estado no válido')
        if estado == Formato.Estado.PUBLICADO and not formato.versiones.exists():
            error('Configura los campos antes de publicar')
        formato.estado = estado
        formato.save(update_fields=['estado'])
        return Response(formato_json(formato))


# ---------------------------------------------------------------------------
# Registros (RF_08, RF_10, RF_12)
# ---------------------------------------------------------------------------

def pendientes_de(registro):
    """HR-19: filas cuyo trabajador aún no firma desde su sesión. Solo consulta si el registro tiene la marca."""
    from .reglas import FIRMA_PENDIENTE
    from .solicitudes import firmas_pendientes
    if FIRMA_PENDIENTE not in json.dumps(registro.valores, default=str):
        return []
    version = VersionFormato.objects.filter(formato_id=registro.formato_id, version=registro.version).first()
    return firmas_pendientes(registro, version.campos if version else [])


def registro_json(r):
    return {'id': r.id, 'formato_id': r.formato_id, 'codigo': r.formato.codigo, 'version': r.version,
            'empresa_id': r.empresa_id, 'servicio_id': r.servicio_id, 'usuario_id': r.usuario_id,
            'valores': r.valores, 'automaticos': r.automaticos, 'estado': r.estado, 'motivo': r.motivo or None,
            'hash_sha256': r.hash_sha256 or None,
            # HR-19: filas que el trabajador firmará desde su sesión y aún no firma.
            'firmas_pendientes': len(pendientes_de(r))}


def faena_del_registro(usuario, empresa, servicio_id):
    """RF_02 CA4: el supervisor registra siempre en una de sus faenas; los demás roles, en cualquier faena de la
    empresa o sin faena. Un ID que no corresponde (incluido 0) es un error, no un registro sin faena."""
    asignadas = faenas_asignadas(usuario)
    if servicio_id is None or servicio_id == '':
        if asignadas is not None:
            error('Elige una de tus faenas para el registro')
        return None
    servicio = Servicio.objects.filter(pk=servicio_id, empresa=empresa).first() \
        if not isinstance(servicio_id, bool) and str(servicio_id).isdigit() else None
    if servicio is None:
        error('La faena no pertenece a la empresa')
    if asignadas is not None and servicio.id not in asignadas:
        error('No tienes asignada esa faena', 403)
    if not servicio.activa:
        error('La faena está desactivada: no recibe registros nuevos')
    return servicio


class RegistrosView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        negar_trabajador(request.user, 'Tu rol no puede ver los registros de la empresa')
        return Response([registro_json(r) for r in registros_visibles(request.user).select_related('formato')])

    def post(self, request):
        d = request.data
        usuario = request.user
        if not puede(usuario, SUPER_ADMIN, GERENTE, SUPERVISOR, PREVENCIONISTA):
            error('Tu rol no puede llenar formatos', 403)
        empresa = empresa_permitida(usuario, d.get('empresa_id'))
        formato = get_object_or_404(Formato, pk=d.get('formato_id'))
        if formato.estado != Formato.Estado.PUBLICADO:
            error('El formato no está publicado')
        version = formato.versiones.filter(version=d.get('version')).first()
        if version is None:
            error('Versión de formato inexistente')
        servicio = faena_del_registro(usuario, empresa, d.get('servicio_id'))
        valores = d.get('valores') if isinstance(d.get('valores'), dict) else {}
        # El backend vuelve a validar: no confía en la validación del navegador.
        errores = validar_registro(version.campos, valores)
        # RNF_02 y RF_02 CA4: los trabajadores del registro deben ser de la nómina de su faena (o de la empresa
        # cuando el registro no es de una faena).
        pares = trabajadores_del_registro(version.campos, valores)
        nomina = TrabajadorNomina.objects.filter(empresa=empresa, activo=True)
        if servicio is not None:
            nomina = nomina.filter(servicio=servicio)
        propios = {str(pk) for pk in nomina.filter(
            pk__in=[int(v) for _, v in pares if str(v).isascii() and str(v).isdigit()]).values_list('pk', flat=True)}
        fuera = 'El trabajador no pertenece a la nómina de la ' + ('faena' if servicio is not None else 'empresa')
        for clave, v in pares:
            if str(v) not in propios and clave not in errores:
                errores[clave] = fuera
        # RF_10 CA2 (HR-19): una fila puede quedar con "firmará desde su sesión" solo si su trabajador tiene cuenta.
        from . import solicitudes as sol
        pendientes = []
        for tabla, fila, col, trabajador_id in filas_con_firma_pendiente(version.campos, valores):
            t = TrabajadorNomina.objects.filter(pk=trabajador_id, empresa=empresa).first() if trabajador_id else None
            cuenta = sol.cuenta_de_trabajador(t) if t else None
            if cuenta is None:
                errores.setdefault(f'{tabla}.{fila}.{col}', 'Este trabajador no tiene cuenta: debe firmar aquí')
            else:
                etiqueta = next((c.get('etiqueta') or tabla for c in version.campos if c.get('id') == tabla), tabla)
                pendientes.append((tabla, fila, etiqueta, cuenta))
        if errores:
            raise ValidationError({'detail': 'El registro tiene campos incompletos', 'errores': errores})
        automaticos = dict(d.get('automaticos') or {})
        ahora = timezone.localtime()
        # Los datos automáticos los fija el servidor (trazabilidad RF_12).
        automaticos.update({'usuario': nombre_de(usuario), 'version_formato': version.version,
                            'fecha_servidor': ahora.isoformat()})
        # RF_08 CA5 (HR-14): el resultado de los campos Sí/No/N.A. lo calcula el servidor; se ignora el del cliente.
        automaticos.pop('resultado', None)
        automaticos.pop('criticos_en_no', None)
        resultado, criticos = resultado_registro(version.campos, valores)
        if resultado is not None:
            automaticos.update({'resultado': resultado, 'criticos_en_no': criticos})
        avisa_no_apto = resultado == NO_APTO and evalua_aptitud(version.campos)
        ids_trabajadores = {int(v) for _, v in pares}
        # HR-13 (H-17): el texto "trabajador" del documento son los trabajadores del registro, no quien lo envió.
        nombres = ', '.join(TrabajadorNomina.objects.filter(pk__in=ids_trabajadores).order_by('nombre')
                            .values_list('nombre', flat=True))
        with transaction.atomic():
            carpeta = carpeta_de_empresa(empresa, formato.departamento, formato.carpeta.nombre)
            tipo = formato.tipo_documento
            documento = Documento.objects.create(
                carpeta=carpeta, nombre=f'{formato.codigo} · {formato.nombre}'[:180],
                tipo=tipo.nombre if tipo else 'Registro', tipo_documento=tipo,
                fecha_vencimiento=vencimiento(tipo, ahora.date(), None),
                fecha_documento=ahora.date(), fecha_carga=ahora, cargado_por=usuario,
                trabajador=nombres if len(nombres) <= 180 else nombres[:179] + '…',
                origen=Documento.Origen.FORMATO, obligatorio=True, servicio=servicio)
            registro = Registro.objects.create(formato=formato, version=version.version, empresa=empresa,
                                               servicio=servicio, usuario=usuario, valores=valores,
                                               automaticos=automaticos, documento=documento)
            # HR-09: el documento de un registro enviado queda PENDIENTE hasta que se valide.
            recalcular(documento, usuario, 'envío de registro', inicial=True)
            # RNF_03: la huella se fija al enviar; después solo se recalcula para comparar.
            from .pdf_registro import huella
            registro.hash_sha256 = huella(registro)
            registro.save(update_fields=['hash_sha256'])
            # RF_08 CA4: el registro queda asociado a los trabajadores involucrados (ya validados contra la nómina).
            registro.trabajadores.set(ids_trabajadores)
            # HR-08: el documento del registro queda con la faena y los trabajadores del registro.
            documento.trabajadores.set(ids_trabajadores)
            actualizar_requeridos_de([documento.pk])
            # HR-16 (RF_10 CA4): constancia de cada firma (metadatos y hash de la imagen); va antes del PDF, que
            # muestra los datos de cada firma.
            from .firmas import nombre_firmante, registrar_firmas
            firmas = registrar_firmas(
                registro, version.campos, capturada_por=usuario, rol_usuario=rol_actual(usuario),
                dispositivo=request.META.get('HTTP_USER_AGENT', ''), ip=request.META.get('REMOTE_ADDR'),
                nomina={t.pk: t for t in TrabajadorNomina.objects.filter(pk__in=ids_trabajadores)})
            # HR-19: cada fila pendiente pide la firma al trabajador, en su bandeja "Por firmar".
            solicitudes = [sol.crear_de_registro(registro, tabla, fila, etiqueta, cuenta, usuario)
                           for tabla, fila, etiqueta, cuenta in pendientes]
            # HR-13 (RF_08 CA4): el PDF del registro queda guardado en su carpeta, con su SHA-256.
            from .pdf_registro import guardar_pdf
            guardar_pdf(registro)
            # HR-14: un AST NO APTO avisa a los prevencionistas de la empresa (app y correo).
            avisados = avisar_no_apto(registro, criticos) if avisa_no_apto else None
        _auditar(request, 'ENVIAR', 'registro', registro.id, formato.codigo, empresa)
        for f in firmas:
            _auditar(request, 'FIRMAR', 'firma', f.id,
                     f'{formato.codigo} folio {registro.id:06d} · {f.etiqueta} · {nombre_firmante(f)} · presencial', empresa)
        for s in solicitudes:
            _auditar(request, 'SOLICITAR_FIRMA', 'solicitud_firma', s.id,
                     f'{formato.codigo} folio {registro.id:06d} · {s.mensaje}', empresa)
        if avisados is not None:
            _auditar(request, 'NO_APTO', 'registro', registro.id,
                     f'{formato.codigo}: {"; ".join(criticos)}. Avisados: {len(avisados)} prevencionista(s).', empresa)
        return Response(registro_json(registro), status=201)


def regenerar_pdf(request, registro):
    """HR-13: el PDF guardado se regenera al validar (su pie muestra la validación). El cambio de huella del
    archivo queda en la bitácora y en el historial del documento (HR-10)."""
    from .pdf_registro import guardar_pdf
    documento = registro.documento
    anterior, nuevo = guardar_pdf(registro)
    if anterior == nuevo:
        return
    documento.refresh_from_db(fields=['estado'])
    HistorialEstadoDocumento.objects.create(documento=documento, estado_anterior=documento.estado,
                                            estado_nuevo=documento.estado, usuario=request.user,
                                            proceso='PDF regenerado con la validación')
    _auditar(request, 'REGENERAR_PDF', 'documento', documento.id,
             f'SHA-256 del PDF: {anterior or "—"} → {nuevo}', registro.empresa)


def pdf_guardado(registro):
    """Documento del registro con su PDF guardado. Los registros enviados antes de HR-13 no tienen archivo:
    se guarda la primera vez que se descarga."""
    from .pdf_registro import guardar_pdf
    documento = registro.documento
    if documento is not None and not documento.archivo:
        with transaction.atomic():
            guardar_pdf(registro)
    return documento


class ValidacionRegistroView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        if not puede(request.user, SUPER_ADMIN, GERENTE, PREVENCIONISTA):
            error('Tu rol no puede validar registros', 403)
        registro = Registro.objects.filter(pk=pk, empresa__in=empresas_visibles(request.user)).first()
        if registro is None:
            raise NotFound('Registro no encontrado')
        estado = request.data.get('estado')
        motivo = str(request.data.get('motivo') or '').strip()
        if estado not in (Registro.Estado.APROBADO, Registro.Estado.RECHAZADO):
            error('Estado no válido')
        if estado == Registro.Estado.RECHAZADO and not motivo:
            error('Indica el motivo del rechazo')
        # Una sola validación por registro: lo aprobado o rechazado no se vuelve a cambiar.
        if registro.estado != Registro.Estado.ENVIADO:
            return Response({'detail': 'El registro ya fue validado'}, status=status.HTTP_409_CONFLICT)
        # HR-19: no se aprueba mientras un trabajador no haya firmado su fila desde su sesión.
        if estado == Registro.Estado.APROBADO and pendientes_de(registro):
            return Response({'detail': 'El registro tiene firmas pendientes de trabajadores'},
                            status=status.HTTP_409_CONFLICT)
        with transaction.atomic():
            if estado == Registro.Estado.RECHAZADO:
                from .solicitudes import anular_de_registro
                anular_de_registro(registro, request.user, f'Registro rechazado: {motivo}')
            registro.estado, registro.motivo = estado, motivo
            registro.validado_por, registro.fecha_validacion = request.user, timezone.now()
            registro.save(update_fields=['estado', 'motivo', 'validado_por', 'fecha_validacion'])
            documento = registro.documento
            if documento is not None:
                # HR-09: aprobado pasa a su estado por fecha; rechazado queda RECHAZADO con el motivo.
                documento.motivo_rechazo = motivo if estado == Registro.Estado.RECHAZADO else ''
                documento.save(update_fields=['motivo_rechazo'])
                recalcular(documento, request.user,
                           'aprobación del registro' if estado == Registro.Estado.APROBADO else 'rechazo del registro')
                regenerar_pdf(request, registro)
        _auditar(request, estado, 'registro', registro.id, motivo, registro.empresa)
        return Response(registro_json(registro))


class ValidacionDocumentoView(APIView):
    """RF_07 (HR-09): aprobar o rechazar un documento cargado cuyo tipo requiere aprobación.

    Lo hacen los mismos roles que validan registros. Los documentos de un registro se validan desde el registro.
    """
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        if not puede(request.user, SUPER_ADMIN, GERENTE, PREVENCIONISTA):
            error('Tu rol no puede validar documentos', 403)
        documento = documentos_visibles(request.user).filter(pk=pk).first()
        if documento is None:
            raise NotFound('Documento no encontrado')
        estado = request.data.get('estado')
        motivo = str(request.data.get('motivo') or '').strip()
        if estado not in (Documento.Validacion.APROBADO, Documento.Validacion.RECHAZADO):
            error('Estado no válido')
        if estado == Documento.Validacion.RECHAZADO and not motivo:
            error('Indica el motivo del rechazo')
        if Registro.objects.filter(documento=documento).exists():
            return Response({'detail': 'Este documento se valida desde su registro'}, status=status.HTTP_409_CONFLICT)
        # Una sola validación: la actualización condicionada evita que dos personas validen a la vez.
        validado = Documento.objects.filter(pk=pk, validacion=Documento.Validacion.POR_VALIDAR).update(
            validacion=estado, motivo_rechazo=motivo if estado == Documento.Validacion.RECHAZADO else '',
            validado_por=request.user, fecha_validacion=timezone.now())
        if not validado:
            return Response({'detail': 'El documento no espera validación'}, status=status.HTTP_409_CONFLICT)
        documento.refresh_from_db()
        recalcular(documento, request.user, 'aprobación' if estado == Documento.Validacion.APROBADO else 'rechazo')
        _auditar(request, estado, 'documento', documento.id, motivo or documento.nombre,
                 documento.carpeta.departamento.empresa)
        return Response(documento_json(documento))


def historial_json(h):
    return {'id': h.id, 'fecha': h.fecha.isoformat(), 'estado_anterior': h.estado_anterior or None,
            'estado_nuevo': h.estado_nuevo, 'usuario': nombre_de(h.usuario) if h.usuario else None,
            'proceso': h.proceso}


class HistorialDocumentoView(APIView):
    """RF_07 CA9 (HR-10): cambios de estado del documento, del más reciente al más antiguo.

    Lo ve quien puede ver el documento (mismas reglas de empresa y de trabajador que la lista).
    """
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        actualizar_por_fecha()
        documento = documentos_visibles(request.user).filter(pk=pk).first()
        if documento is None:
            raise NotFound('Documento no encontrado')
        filas = HistorialEstadoDocumento.objects.filter(documento=documento).select_related('usuario')
        return Response([historial_json(h) for h in filas])
