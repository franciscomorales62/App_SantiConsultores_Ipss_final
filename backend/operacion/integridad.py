"""RF_10 CA5 y CA6, RNF_03 (HR-20): verificación de integridad de documentos, constancias de firma y firmas.

Se recalcula el SHA-256 de lo que está guardado y se compara con la huella registrada al cargarlo. El resultado
es uno de:
- INTEGRO: coincide.
- ALTERADO: no coincide, o el archivo ya no está.
- SIN_HUELLA: no hay huella registrada (no se puede afirmar que esté íntegro).
- SIN_ARCHIVO: el documento no tiene archivo (por ejemplo, un requisito aún sin cargar).
"""
import hashlib

from django.db.models import Q

from .firmas import hash_imagen
from .models import AsistenteCapacitacion, Firma, Registro, SolicitudFirma

INTEGRO, ALTERADO, SIN_HUELLA, SIN_ARCHIVO = 'INTEGRO', 'ALTERADO', 'SIN_HUELLA', 'SIN_ARCHIVO'


def sha256_de(archivo):
    """SHA-256 del archivo guardado, o None si ya no está en el almacenamiento."""
    sha = hashlib.sha256()
    try:
        with archivo.open('rb') as f:
            for trozo in iter(lambda: f.read(65536), b''):
                sha.update(trozo)
    except (FileNotFoundError, OSError, ValueError):
        return None
    return sha.hexdigest()


def comparar(archivo, registrada):
    """(estado, hash actual) de un archivo frente a su huella registrada."""
    if not archivo:
        return SIN_ARCHIVO, None
    actual = sha256_de(archivo)
    if not registrada:
        return SIN_HUELLA, actual
    return (INTEGRO if actual == registrada else ALTERADO), actual


def verificar_constancia(solicitud):
    estado, actual = comparar(solicitud.constancia, solicitud.constancia_sha256)
    return {'solicitud_id': solicitud.id, 'estado': estado, 'hash_registrado': solicitud.constancia_sha256 or None,
            'hash_actual': actual}


def verificar_firmas(firmas):
    """Las firmas que guardan su imagen (a distancia) se comparan con el hash registrado al firmar."""
    alteradas = [f.id for f in firmas if f.imagen and hash_imagen(f.imagen) != f.imagen_sha256]
    return {'revisadas': sum(1 for f in firmas if f.imagen), 'alteradas': alteradas}


def verificar_documento(documento):
    estado, actual = comparar(documento.archivo, documento.hash_sha256)
    resultado = {'id': documento.id, 'estado': estado, 'integro': estado == INTEGRO,
                 'hash_registrado': documento.hash_sha256 or None, 'hash_actual': actual,
                 'registro': None, 'constancias': [], 'firmas': None}
    # El documento de un registro: además de su PDF, la huella de los datos del registro (RNF_03).
    registro = Registro.objects.filter(documento=documento).first()
    if registro is not None:
        from .pdf_registro import verificar
        integro, registrada, recalculada = verificar(registro)
        resultado['registro'] = {'id': registro.id, 'estado': INTEGRO if integro else (ALTERADO if registrada else SIN_HUELLA),
                                 'hash_registrado': registrada or None, 'hash_actual': recalculada}
    for s in SolicitudFirma.objects.filter(documento=documento, registro__isnull=True).exclude(constancia='').order_by('id'):
        resultado['constancias'].append(verificar_constancia(s))
    # HR-39: el PDF de una capacitación muestra también la firma de quien la realizó, común a todos sus asistentes.
    # HR-41: el de una negativa, las del trabajador y del prevencionista.
    realizacion = AsistenteCapacitacion.objects.filter(documento=documento).values('realizacion_id')
    firmas = list(Firma.objects.filter(
        Q(documento=documento) | Q(negativa__documento=documento) | Q(campo_id=Firma.REALIZADOR, realizacion_id__in=realizacion)))
    if firmas:
        resultado['firmas'] = verificar_firmas(firmas)

    partes = [estado] + ([resultado['registro']['estado']] if resultado['registro'] else []) \
        + [c['estado'] for c in resultado['constancias']]
    if ALTERADO in partes or (resultado['firmas'] and resultado['firmas']['alteradas']):
        resultado['estado'] = ALTERADO
    elif registro is not None and resultado['registro']['estado'] == INTEGRO and estado in (SIN_HUELLA, SIN_ARCHIVO):
        # Un registro anterior a HR-13 aún no tiene su PDF guardado: lo que se verifica son sus datos.
        resultado['estado'] = INTEGRO
    resultado['integro'] = resultado['estado'] == INTEGRO
    return resultado
