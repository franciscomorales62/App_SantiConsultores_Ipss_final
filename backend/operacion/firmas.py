"""RF_10 CA4 (HR-16): constancia de las firmas dibujadas en el canvas de un registro.

Firma presencial (decisión de la clienta, 17-12-2026): el supervisor elige al trabajador de su nómina y le pide la
cédula de identidad en persona; eso es ajeno al software. Por eso la identificación es `SELECCION_NOMINA`.

Quién firma cada campo:
- Celda de firma en una tabla con columna de trabajador (asistentes, cuadrilla, asistencia, candados): ese trabajador.
- Campo "firma del supervisor" o "firma del prevencionista": la cuenta que envía el registro, si tiene ese rol.
- Campo "firma del trabajador" o "del operador", si el formato tiene un solo campo de trabajador: ese trabajador.
- Si no se puede saber (por ejemplo, la firma del prevencionista en un registro que envió el supervisor), la firma
  queda sin firmante identificado, con la etiqueta del campo; la captura igual queda a nombre de quien envió.
"""
import base64
import binascii
import hashlib

from usuarios.permisos_empresa import PREVENCIONISTA, SUPERVISOR

from .models import Firma
from .reglas import FIRMA_PENDIENTE


def hash_imagen(valor):
    """SHA-256 de la imagen (bytes decodificados del data URL; si no se puede decodificar, del texto)."""
    texto = str(valor)
    if texto.startswith('data:') and ',' in texto:
        try:
            return hashlib.sha256(base64.b64decode(texto.split(',', 1)[1], validate=True)).hexdigest()
        except (binascii.Error, ValueError):
            pass
    return hashlib.sha256(texto.encode()).hexdigest()


def _id_trabajador(valor):
    texto = str(valor or '')
    return int(texto) if texto.isascii() and texto.isdigit() else None


def firmas_en_valores(campos, valores):
    """Lista de (campo_id, fila, etiqueta, imagen, id de trabajador o None, id del campo de firma) con firma."""
    valores = valores if isinstance(valores, dict) else {}
    encontradas = []
    for campo in campos:
        cid, tipo = campo.get('id'), campo.get('tipo')
        if tipo == 'firma' and valores.get(cid):
            encontradas.append((cid, None, campo.get('etiqueta') or cid, valores[cid], None, cid))
        elif tipo == 'tabla':
            columnas = campo.get('columnas') or []
            col_trab = next((c.get('id') for c in columnas if c.get('tipo') == 'trabajador'), None)
            for i, fila in enumerate(valores.get(cid) if isinstance(valores.get(cid), list) else []):
                fila = fila if isinstance(fila, dict) else {}
                for col in columnas:
                    # HR-19: una firma pendiente no es una firma; su constancia se crea cuando el trabajador firma.
                    if col.get('tipo') == 'firma' and fila.get(col.get('id')) and fila.get(col.get('id')) != FIRMA_PENDIENTE:
                        encontradas.append((cid, i, f'{campo.get("etiqueta") or cid} · fila {i + 1}', fila[col['id']],
                                            _id_trabajador(fila.get(col_trab)) if col_trab else None, col.get('id')))
    return encontradas


def firmante_de_campo(campo_id, campos, valores, rol_usuario):
    """(trabajador_id, es_quien_envia) para un campo de firma suelto (fuera de tablas)."""
    nombre = campo_id.lower()
    for palabra, rol in (('supervisor', SUPERVISOR), ('prevencionista', PREVENCIONISTA)):
        if palabra in nombre:
            return None, rol_usuario == rol
    if 'trabajador' in nombre or 'operador' in nombre:
        sueltos = [c.get('id') for c in campos if c.get('tipo') == 'trabajador']
        if len(sueltos) == 1:
            return _id_trabajador((valores or {}).get(sueltos[0])), False
    return None, False


def registrar_firmas(registro, campos, *, capturada_por, rol_usuario, dispositivo='', ip=None, nomina=None):
    """Crea una `Firma` PRESENCIAL por cada firma del registro. `nomina`: {id: TrabajadorNomina} ya validados."""
    nomina = nomina or {}
    creadas = []
    for campo_id, fila, etiqueta, imagen, trabajador_id, _ in firmas_en_valores(campos, registro.valores):
        es_quien_envia = False
        if fila is None:
            trabajador_id, es_quien_envia = firmante_de_campo(campo_id, campos, registro.valores, rol_usuario)
        creadas.append(Firma.objects.create(
            registro=registro, documento=registro.documento, campo_id=campo_id, fila=fila, etiqueta=etiqueta[:180],
            firmante_nomina=nomina.get(trabajador_id), firmante_usuario=capturada_por if es_quien_envia else None,
            modalidad=Firma.Modalidad.PRESENCIAL, identificacion=Firma.Identificacion.SELECCION_NOMINA,
            imagen_sha256=hash_imagen(imagen), capturada_en=registro.creado, capturada_por=capturada_por,
            dispositivo=dispositivo[:255], ip=ip))
    return creadas


def nombre_firmante(f):
    if f.firmante_nomina_id:
        t = f.firmante_nomina
        return f'{t.nombre} (RUT {t.rut})'
    if f.firmante_usuario_id:
        u = f.firmante_usuario
        vinculo = getattr(u, 'vinculo_empresa', None)
        nombre = u.get_full_name().strip() or u.username
        return f'{nombre} (RUT {vinculo.rut})' if vinculo and vinculo.rut else nombre
    return 'firmante no identificado en el sistema'


def descripcion_firma(f):
    """HR-16 (RF_10 CA4): quién firmó, cuándo (hora del servidor) y la modalidad. Es el texto bajo cada firma en el
    PDF y en el detalle del registro (HR-21)."""
    from django.utils import timezone
    cuando = timezone.localtime(f.capturada_en).strftime('%d-%m-%Y %H:%M:%S')
    extra = ' · registro anterior a la constancia de firma' if f.identificacion == Firma.Identificacion.SIN_DATO else ''
    texto = f'Firmó: {nombre_firmante(f)} · {cuando} · {f.get_modalidad_display().lower()}{extra}'
    # RF_10 CA3 (HR-17): quien eligió al trabajador de la nómina declara haber verificado su cédula en persona.
    if f.identificacion == Firma.Identificacion.SELECCION_NOMINA and f.firmante_nomina_id and f.capturada_por_id:
        u = f.capturada_por
        texto += f'. Identidad verificada presencialmente por: {u.get_full_name().strip() or u.username}'
    elif f.identificacion == Firma.Identificacion.SESION:
        texto += ' · identificado por su sesión en SantiApp'
    return texto


def firma_json(f):
    """HR-21: constancia de una firma para el detalle del registro. La imagen solo va en las firmas posteriores
    (HR-19): las presenciales ya están en los valores del registro."""
    from django.utils import timezone
    return {'id': f.id, 'campo_id': f.campo_id, 'fila': f.fila, 'etiqueta': f.etiqueta, 'firmante': nombre_firmante(f),
            'modalidad': f.modalidad, 'identificacion': f.identificacion,
            'capturada_en': timezone.localtime(f.capturada_en).isoformat(), 'imagen_sha256': f.imagen_sha256,
            'descripcion': descripcion_firma(f), 'imagen': f.imagen or None if f.solicitud_id else None}
