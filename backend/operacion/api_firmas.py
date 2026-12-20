"""Endpoints de las solicitudes de firma a distancia (RF_10 CA1, CA2 y CA5; HR-18). Lógica en `solicitudes.py`."""
from django.db import transaction
from rest_framework.exceptions import APIException, NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.estructura_documental import descargar_documento
from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, SUPER_ADMIN, SUPERVISOR

from . import solicitudes as sol
from .api import _auditar, documentos_visibles, empresas_visibles, error, puede
from .models import FirmanteSolicitud, SolicitudFirma
from .reglas import error_firma

ROLES_SOLICITAN = (SUPER_ADMIN, GERENTE, SUPERVISOR, PREVENCIONISTA)


class Conflicto(APIException):
    status_code = 409
    default_code = 'conflicto'


def _con_relaciones(qs):
    return qs.select_related('documento', 'creada_por', 'empresa').prefetch_related('firmantes__usuario')


def _ejecutar(funcion, *args, **kwargs):
    try:
        return funcion(*args, **kwargs)
    except sol.ErrorSolicitud as e:
        if e.codigo == 404:
            raise NotFound(e.mensaje) from None
        if e.codigo == 409:
            raise Conflicto(e.mensaje) from None
        error(e.mensaje, e.codigo)


def solicitud_consultable(usuario, pk):
    """La ve quien creó la solicitud, quien firma en ella o quien puede ver el documento."""
    s = _con_relaciones(SolicitudFirma.objects.filter(pk=pk, empresa__in=empresas_visibles(usuario))).first()
    if s is None or not (s.creada_por_id == usuario.pk or s.firmantes.filter(usuario=usuario).exists()
                         or documentos_visibles(usuario).filter(pk=s.documento_id).exists()):
        raise NotFound('Solicitud no encontrada')
    return s


def documento_de_firmante(usuario, pk):
    """HR-18: un firmante descarga el documento que se le pide firmar aunque su rol no lo vea en Documentos."""
    firmante = (FirmanteSolicitud.objects.filter(usuario=usuario, solicitud__documento_id=pk,
                                                 solicitud__empresa__in=empresas_visibles(usuario))
                .select_related('solicitud__documento__carpeta__departamento__empresa').first())
    return firmante.solicitud.documento if firmante else None


class FirmantesPosiblesView(APIView):
    """Cuentas de la empresa del documento que pueden firmar (para armar la solicitud)."""
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        documento = documentos_visibles(request.user).filter(pk=pk).select_related('carpeta__departamento').first()
        if documento is None or not puede(request.user, *ROLES_SOLICITAN):
            raise NotFound('Documento no encontrado')
        return Response([{'id': c.pk, 'nombre': sol.nombre(c), 'rut': sol.rut_de(c) or None}
                         for c in sol.firmantes_posibles(documento.carpeta.departamento.empresa)])


class SolicitudesDocumentoView(APIView):
    permission_classes = (IsAuthenticated,)

    def _documento(self, usuario, pk):
        documento = documentos_visibles(usuario).filter(pk=pk).select_related('carpeta__departamento__empresa').first()
        if documento is None:
            raise NotFound('Documento no encontrado')
        return documento

    def get(self, request, pk):
        documento = self._documento(request.user, pk)
        return Response([sol.solicitud_json(s, request.user)
                         for s in _con_relaciones(SolicitudFirma.objects.filter(documento=documento))])

    def post(self, request, pk):
        if not puede(request.user, *ROLES_SOLICITAN):
            error('Tu rol no puede solicitar firmas', 403)
        documento = self._documento(request.user, pk)
        empresa = documento.carpeta.departamento.empresa
        with transaction.atomic():
            s = _ejecutar(sol.crear, documento, empresa, request.user, request.data.get('firmantes'),
                          request.data.get('mensaje', ''))
            firmantes = ', '.join(f'{f.orden}. {sol.nombre(f.usuario)}' for f in s.firmantes.select_related('usuario'))
            _auditar(request, 'SOLICITAR_FIRMA', 'solicitud_firma', s.id, f'{documento.nombre} · {firmantes}', empresa)
        return Response(sol.solicitud_json(_con_relaciones(SolicitudFirma.objects.filter(pk=s.pk)).get(),
                                           request.user), status=201)


class SolicitudesEnviadasView(APIView):
    """Las solicitudes que creé (seguimiento), filtrables por estado."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        qs = SolicitudFirma.objects.filter(creada_por=request.user, empresa__in=empresas_visibles(request.user))
        estado = request.query_params.get('estado')
        if estado:
            if estado not in SolicitudFirma.Estado.values:
                error('Estado no válido')
            qs = qs.filter(estado=estado)
        return Response([sol.solicitud_json(s, request.user) for s in _con_relaciones(qs)[:200]])


class PorFirmarView(APIView):
    """Bandeja "Por firmar": las solicitudes abiertas en las que es mi turno."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        qs = SolicitudFirma.objects.filter(
            empresa__in=empresas_visibles(request.user), estado__in=SolicitudFirma.ABIERTAS,
            firmantes__usuario=request.user, firmantes__estado=FirmanteSolicitud.Estado.POR_FIRMAR)
        return Response([sol.solicitud_json(s) for s in _con_relaciones(qs.distinct())])


class FirmarSolicitudView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        imagen = request.data.get('firma')
        motivo_firma = error_firma(imagen) if imagen else 'Falta la firma'
        if motivo_firma:
            error(motivo_firma)
        with transaction.atomic():
            firmante = _ejecutar(sol.turno_de, pk, request.user)
            firma = sol.firmar(firmante, imagen, request.META.get('HTTP_USER_AGENT', ''), request.META.get('REMOTE_ADDR'))
            s = firmante.solicitud
            _auditar(request, 'FIRMAR', 'firma', firma.id,
                     f'{s.documento.nombre} · solicitud {s.id:06d} · firmante {firmante.orden} · a distancia', s.empresa)
            if s.registro_id:
                # HR-19: la huella del registro pasa a cubrir la firma posterior.
                anterior, nueva = firma.huellas
                _auditar(request, 'FIRMA_POSTERIOR', 'registro', s.registro_id,
                         f'Folio {s.registro_id:06d} · {firma.etiqueta} · huella {anterior} → {nueva}', s.empresa)
            elif s.estado == SolicitudFirma.Estado.COMPLETADA:
                _auditar(request, 'FIRMAS_COMPLETAS', 'solicitud_firma', s.id,
                         f'{s.documento.nombre} · constancia SHA-256 {s.constancia_sha256}', s.empresa)
        return Response(sol.solicitud_json(solicitud_consultable(request.user, pk), request.user))


class RechazarSolicitudView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        motivo = str(request.data.get('motivo') or '').strip()
        if not motivo:
            error('Indica el motivo del rechazo')
        with transaction.atomic():
            firmante = _ejecutar(sol.turno_de, pk, request.user)
            sol.rechazar(firmante, motivo[:1000])
            s = firmante.solicitud
            _auditar(request, 'RECHAZAR_FIRMA', 'solicitud_firma', s.id, f'{s.documento.nombre} · {motivo}', s.empresa)
        return Response(sol.solicitud_json(solicitud_consultable(request.user, pk), request.user))


class AnularSolicitudView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        motivo = str(request.data.get('motivo') or '').strip()[:1000]
        with transaction.atomic():
            s = solicitud_consultable(request.user, pk)
            s = SolicitudFirma.objects.select_for_update().get(pk=s.pk)
            _ejecutar(sol.anular, s, request.user, motivo)
            _auditar(request, 'ANULAR_FIRMA', 'solicitud_firma', s.id, f'{s.documento.nombre} · {motivo or "sin motivo"}',
                     s.empresa)
        return Response(sol.solicitud_json(solicitud_consultable(request.user, pk), request.user))


class ConstanciaView(APIView):
    """CA5: la constancia se descarga desde el documento (y el firmante desde su solicitud)."""
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        s = solicitud_consultable(request.user, pk)
        if not s.constancia:
            raise NotFound('La solicitud aún no tiene constancia')
        _auditar(request, 'DESCARGAR', 'constancia_firma', s.id, s.documento.nombre, s.empresa)
        return descargar_documento(_ArchivoConstancia(s))


class _ArchivoConstancia:
    """Adaptador para reutilizar `descargar_documento` (mismas cabeceras privadas y sin caché)."""

    def __init__(self, s):
        self.pk, self.archivo = s.pk, s.constancia
        self.nombre_original, self.tipo_mime = f'constancia_firma_{s.id:06d}.pdf', 'application/pdf'
