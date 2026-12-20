"""RF_07 CA3, CA4, CA6-CA8 y CA10 (HR-09): estado de un documento, calculado en un solo lugar del servidor.

Reglas, en orden:

1. **RECHAZADO**: se rechazó el documento (su tipo requería aprobación) o el registro de formato que lo generó.
   No cuenta como vigente y se excluye del cumplimiento.
2. **PENDIENTE**: espera aprobación (tipo con `requiere_aprobacion` al cargarlo) o viene de un registro `ENVIADO`.
   HR-11 agregará los documentos requeridos aún no cargados y HR-18 los que tienen una solicitud de firma abierta.
3. Por fecha: **VENCIDO** si `fecha_vencimiento < hoy`; **POR_VENCER** si vence dentro de `DIAS_AVISO` días;
   **VIGENTE** en el resto. Un documento **sin** `fecha_vencimiento` nunca vence (CA10).

`Documento.estado` se guarda: se recalcula en cada evento (carga, aprobación, rechazo) con `recalcular`, y el paso del
tiempo lo aplica `actualizar_por_fecha`, que llaman las lecturas y llamará el comando diario de HR-10.
"""
from datetime import date, timedelta

from django.db.models import Q

from usuarios.models import Documento

from .models import Registro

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
    return estado_por_fecha(doc.fecha_vencimiento, hoy)


def recalcular(doc, hoy=None):
    """Guarda el estado si cambió. HR-10 escribirá aquí el historial del cambio."""
    nuevo = estado_documento(doc, hoy)
    if nuevo != doc.estado:
        doc.estado = nuevo
        doc.save(update_fields=['estado'])
    return nuevo


def actualizar_por_fecha(hoy=None):
    """Aplica el paso del tiempo a los documentos que no esperan validación ni están rechazados."""
    hoy = hoy or date.today()
    limite = hoy + timedelta(days=DIAS_AVISO)
    base = Documento.objects.filter(estado__in=POR_FECHA)
    cambios = base.filter(fecha_vencimiento__lt=hoy).exclude(estado=Estado.VENCIDO).update(estado=Estado.VENCIDO)
    cambios += base.filter(fecha_vencimiento__gte=hoy, fecha_vencimiento__lte=limite).exclude(
        estado=Estado.POR_VENCER).update(estado=Estado.POR_VENCER)
    cambios += base.filter(Q(fecha_vencimiento__isnull=True) | Q(fecha_vencimiento__gt=limite)).exclude(
        estado=Estado.VIGENTE).update(estado=Estado.VIGENTE)
    return cambios
