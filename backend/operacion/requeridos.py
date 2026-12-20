"""RF_07 CA2 y CA3 (HR-11): documentos requeridos a cada trabajador asignado a una faena.

**Qué se exige.** Decisión de la clienta (20-12-2026): solo los tipos del catálogo marcados `por_trabajador` (examen,
licencia…); los documentos de la empresa (F30, póliza, RIOHS) siguen como requisitos de la empresa. A un trabajador
activo con faena se le exigen:
- los tipos activos `por_trabajador` de la base legal (`base_legal=True`);
- más los tipos activos `por_trabajador` de los requisitos activos de su empresa cuyo mandante coincide con el de la
  faena (sin distinguir mayúsculas ni espacios).

**Cuándo se generan.** Solo se agregan (nunca se quitan por esto): al asignar o cambiar la faena, al reactivar al
trabajador, al cambiar el mandante de la faena, al crear un requisito y al marcar un tipo. Al dejar una faena se
borran los requeridos de esa faena. Si después se desmarca o desactiva el tipo, las listas lo ocultan.

**Cómo se cumplen.** Un requerido toma el documento de su tipo asociado al trabajador (HR-08), en cualquier faena o
sin faena: el mejor por estado (vigente o por vencer, luego pendiente, vencido y rechazado) y, a igualdad, el más
reciente. Su `estado` copia el del documento (HR-09); sin documento queda PENDIENTE (CA3). Se recalcula cada vez que
cambia el estado de un documento (`estados.py`) o sus trabajadores.
"""
from collections import defaultdict

from django.db.models import Q

from usuarios.models import Documento, TipoDocumento

from .models import A_CODIGO_PAUTA, DocumentoRequerido, Requisito, TrabajadorNomina

Estado = Documento.Estado
PRIORIDAD = {Estado.VIGENTE: 0, Estado.POR_VENCER: 0, Estado.PENDIENTE: 1, Estado.VENCIDO: 2, Estado.RECHAZADO: 3}
Asociacion = Documento.trabajadores.through


def normalizar(texto):
    return ' '.join(str(texto or '').split()).lower()


def sincronizar_requeridos(trabajadores):
    """Agrega los requeridos que falten a los trabajadores activos con faena del queryset. Devuelve cuántos creó."""
    trabajadores = list(trabajadores.filter(activo=True, servicio__isnull=False).select_related('servicio'))
    if not trabajadores:
        return 0
    base = set(TipoDocumento.objects.filter(activo=True, por_trabajador=True, base_legal=True).values_list('pk', flat=True))
    por_mandante = defaultdict(set)
    for empresa_id, mandante, tipo_id in Requisito.objects.filter(
            empresa_id__in={t.empresa_id for t in trabajadores}, activo=True, tipo__activo=True,
            tipo__por_trabajador=True).values_list('empresa_id', 'mandante', 'tipo_id'):
        por_mandante[(empresa_id, normalizar(mandante))].add(tipo_id)
    existentes = set(DocumentoRequerido.objects.filter(trabajador__in=trabajadores).values_list(
        'trabajador_id', 'servicio_id', 'tipo_id'))
    nuevos = []
    for t in trabajadores:
        mandante = normalizar(t.servicio.mandante)
        tipos = base | (por_mandante.get((t.empresa_id, mandante), set()) if mandante else set())
        nuevos += [DocumentoRequerido(trabajador=t, servicio_id=t.servicio_id, tipo_id=tipo) for tipo in tipos
                   if (t.pk, t.servicio_id, tipo) not in existentes]
    if nuevos:
        DocumentoRequerido.objects.bulk_create(nuevos, ignore_conflicts=True)
        recalcular_requeridos(DocumentoRequerido.objects.filter(trabajador__in=trabajadores, documento__isnull=True))
    return len(nuevos)


def al_cambiar_faena(trabajador):
    """Al asignar, cambiar o quitar la faena (o reactivar): se borran los de otras faenas y se generan los de la actual."""
    DocumentoRequerido.objects.filter(trabajador=trabajador).exclude(servicio_id=trabajador.servicio_id).delete()
    sincronizar_requeridos(TrabajadorNomina.objects.filter(pk=trabajador.pk))


def recalcular_requeridos(requeridos):
    """Enlaza cada requerido con el documento que mejor lo cumple y copia su estado."""
    requeridos = list(requeridos)
    if not requeridos:
        return
    mejores = {}
    for trabajador_id, documento_id, estado, tipo_id, carga in Asociacion.objects.filter(
            trabajadornomina_id__in={r.trabajador_id for r in requeridos},
            documento__tipo_documento_id__in={r.tipo_id for r in requeridos}).values_list(
            'trabajadornomina_id', 'documento_id', 'documento__estado', 'documento__tipo_documento_id',
            'documento__fecha_carga'):
        orden = (PRIORIDAD.get(estado, 9), -(carga.timestamp() if carga else 0), -documento_id)
        clave = (trabajador_id, tipo_id)
        if clave not in mejores or orden < mejores[clave][0]:
            mejores[clave] = (orden, documento_id, estado)
    for r in requeridos:
        _, documento_id, estado = mejores.get((r.trabajador_id, r.tipo_id), (None, None, Estado.PENDIENTE))
        if (r.documento_id, r.estado) != (documento_id, estado):
            DocumentoRequerido.objects.filter(pk=r.pk).update(documento_id=documento_id, estado=estado)


def actualizar_requeridos_de(documento_ids):
    """Tras cambiar el estado o los trabajadores de esos documentos: recalcula los requeridos que pueden tocar."""
    documento_ids = list(documento_ids)
    if not documento_ids:
        return
    pares = list(Asociacion.objects.filter(documento_id__in=documento_ids).values_list(
        'trabajadornomina_id', 'documento__tipo_documento_id'))
    trabajadores = {t for t, _ in pares}
    tipos = {x for _, x in pares if x}
    filtro = Q(documento_id__in=documento_ids)
    if trabajadores and tipos:
        filtro |= Q(trabajador_id__in=trabajadores, tipo_id__in=tipos)
    recalcular_requeridos(DocumentoRequerido.objects.filter(filtro))


def visibles(qs):
    """Las listas muestran los requeridos de tipos que siguen activos y marcados por trabajador."""
    return qs.filter(tipo__activo=True, tipo__por_trabajador=True).select_related(
        'trabajador', 'servicio', 'tipo', 'documento')


def requerido_json(r):
    d = r.documento
    return {'id': r.id, 'trabajador_id': r.trabajador_id, 'trabajador': r.trabajador.nombre,
            'servicio_id': r.servicio_id, 'servicio': r.servicio.nombre, 'tipo_id': r.tipo_id, 'tipo': r.tipo.nombre,
            'departamento': A_CODIGO_PAUTA.get(r.tipo.departamento), 'estado': r.estado,
            'documento_id': d.pk if d else None, 'documento': d.nombre if d else None,
            'fecha_vencimiento': d.fecha_vencimiento.isoformat() if d and d.fecha_vencimiento else None}
