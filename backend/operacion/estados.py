"""RF_07 CA3, CA4, CA6-CA8 y CA10 (HR-09): estado de un documento, calculado en un solo lugar del servidor.

Reglas, en orden:

1. **RECHAZADO**: se rechazó el documento (su tipo requería aprobación) o el registro de formato que lo generó.
   No cuenta como vigente y se excluye del cumplimiento.
2. **PENDIENTE**: espera aprobación (tipo con `requiere_aprobacion` al cargarlo) o viene de un registro `ENVIADO`.
   También lo está mientras tiene una solicitud de firma abierta (HR-18, RF_07 CA8).
   HR-11 agrega los documentos requeridos aún no cargados (en su propia tabla).
3. Por fecha: **VENCIDO** si `fecha_vencimiento < hoy`; **POR_VENCER** si vence dentro de `DIAS_AVISO` días;
   **VIGENTE** en el resto. Un documento **sin** `fecha_vencimiento` nunca vence (CA10).

`Documento.estado` se guarda: se recalcula en cada evento (carga, aprobación, rechazo) con `recalcular`, y el paso del
tiempo lo aplica `actualizar_por_fecha`, que llaman las lecturas y el comando diario `tareas_diarias`.

RF_07 CA9 (HR-10): todo cambio de estado deja una fila en `HistorialEstadoDocumento`, con el usuario y la acción que
lo provocó, o con `proceso='vencimiento automático'` cuando lo provoca el paso del tiempo.
"""
from datetime import date, timedelta

from django.db import transaction
from django.db.models import Q

from usuarios.models import Documento

from .models import HistorialEstadoDocumento, Registro, SolicitudFirma
from .requeridos import actualizar_requeridos_de

Estado = Documento.Estado
DIAS_AVISO = 15
POR_FECHA = (Estado.VIGENTE, Estado.POR_VENCER, Estado.VENCIDO)


def estado_por_fecha(vence, hoy, dias_aviso=DIAS_AVISO):
    if vence is None:
        return Estado.VIGENTE
    if vence < hoy:
        return Estado.VENCIDO
    if vence <= hoy + timedelta(days=dias_aviso):
        return Estado.POR_VENCER
    return Estado.VIGENTE


def estado_documento(doc, hoy=None):
    hoy = hoy or date.today()
    registro = Registro.objects.filter(documento_id=doc.pk).values_list('estado', flat=True).first() if doc.pk else None
    if registro == Registro.Estado.RECHAZADO or doc.validacion == Documento.Validacion.RECHAZADO:
        return Estado.RECHAZADO
    if registro == Registro.Estado.ENVIADO or doc.validacion == Documento.Validacion.POR_VALIDAR:
        return Estado.PENDIENTE
    if doc.pk and SolicitudFirma.objects.filter(documento_id=doc.pk, estado__in=SolicitudFirma.ABIERTAS).exists():
        return Estado.PENDIENTE
    return estado_por_fecha(doc.fecha_vencimiento, hoy)


def recalcular(doc, usuario=None, proceso=HistorialEstadoDocumento.AUTOMATICO, hoy=None, inicial=False):
    """Guarda el estado si cambió y deja la fila del historial (HR-10).

    `usuario` y `proceso` dicen qué lo provocó. Con `inicial=True` (recién cargado) la fila se escribe siempre, sin
    estado anterior, para que el historial parta con el estado de la carga.
    """
    nuevo = estado_documento(doc, hoy)
    with transaction.atomic():
        # Se lee bloqueando la fila: dos validaciones o lecturas simultáneas no duplican el cambio en el historial.
        actual = Documento.objects.select_for_update().values_list('estado', flat=True).get(pk=doc.pk)
        if nuevo != actual:
            Documento.objects.filter(pk=doc.pk).update(estado=nuevo)
        if nuevo != actual or inicial:
            HistorialEstadoDocumento.objects.create(documento_id=doc.pk, estado_anterior='' if inicial else actual,
                                                    estado_nuevo=nuevo, usuario=usuario, proceso=proceso)
            # HR-11: los documentos requeridos que cumple este documento toman su nuevo estado.
            actualizar_requeridos_de([doc.pk])
    doc.estado = nuevo
    return nuevo


def actualizar_por_fecha(hoy=None):
    """Aplica el paso del tiempo a los documentos que no esperan validación ni están rechazados.

    Recorre solo los documentos cuyo estado cambia (normalmente ninguno) y deja cada cambio en el historial con
    `proceso='vencimiento automático'`. La actualización condicionada evita filas duplicadas si dos lecturas
    coinciden. Devuelve cuántos documentos cambiaron.
    """
    hoy = hoy or date.today()
    limite = hoy + timedelta(days=DIAS_AVISO)
    base = Documento.objects.filter(estado__in=POR_FECHA)
    grupos = (
        (base.filter(fecha_vencimiento__lt=hoy).exclude(estado=Estado.VENCIDO), Estado.VENCIDO),
        (base.filter(fecha_vencimiento__gte=hoy, fecha_vencimiento__lte=limite).exclude(estado=Estado.POR_VENCER),
         Estado.POR_VENCER),
        (base.filter(Q(fecha_vencimiento__isnull=True) | Q(fecha_vencimiento__gt=limite)).exclude(
            estado=Estado.VIGENTE), Estado.VIGENTE),
    )
    cambiados = []
    for qs, nuevo in grupos:
        for pk, anterior in list(qs.values_list('pk', 'estado')):
            with transaction.atomic():
                if Documento.objects.filter(pk=pk, estado=anterior).update(estado=nuevo):
                    HistorialEstadoDocumento.objects.create(documento_id=pk, estado_anterior=anterior,
                                                            estado_nuevo=nuevo,
                                                            proceso=HistorialEstadoDocumento.AUTOMATICO)
                    cambiados.append(pk)
    actualizar_requeridos_de(cambiados)  # HR-11
    return len(cambiados)
