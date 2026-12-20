"""Reglas de la pauta portadas desde el frontend (src/utils/constructor.ts y validacion.ts).

El servidor vuelve a validar todo: no confía en la validación del navegador.
"""
import base64
import binascii
import io
import re

PATRON_CODIGO = re.compile(r'^SC-(PRP|RRHH|OPE|ADM)-[A-Z]{3}-\d{2}$')

# Firma dibujada en canvas (RF_10, alcance vigente): PNG en data URL con trazo real.
PREFIJO_FIRMA = 'data:image/png;base64,'
MAX_BYTES_FIRMA = 300 * 1024
MAX_LADO_FIRMA = 3000
MIN_PIXELES_TINTA = 30


def errores_configuracion(campos):
    errores = []
    if not isinstance(campos, list) or not campos:
        return ['Agrega al menos un campo']
    ids = set()
    for c in campos:
        if not isinstance(c, dict):
            errores.append('Campo con formato inválido')
            continue
        etiqueta = str(c.get('etiqueta', '')).strip()
        nombre = etiqueta or '(sin nombre)'
        tipo = c.get('tipo')
        if not etiqueta:
            errores.append('Hay un campo sin etiqueta')
        if c.get('id') in ids:
            errores.append(f'El identificador "{c.get("id")}" está repetido')
        ids.add(c.get('id'))
        if tipo in ('lista', 'checklist') and not any(str(o).strip() for o in c.get('opciones') or []):
            errores.append(f'"{nombre}" necesita opciones')
        if tipo == 'sna' and not any(str(o).strip() for o in c.get('items') or []):
            errores.append(f'"{nombre}" necesita al menos un ítem')
        if tipo == 'tabla' and not c.get('columnas'):
            errores.append(f'"{nombre}" necesita columnas')
        if tipo == 'numero' and c.get('min') is not None and c.get('max') is not None and c['min'] > c['max']:
            errores.append(f'"{nombre}": el mínimo es mayor que el máximo')
    return errores


def esta_vacio(campo, valor):
    if valor is None or valor == '':
        return True
    if isinstance(valor, list):
        return len(valor) == 0
    if campo.get('tipo') == 'sna' and isinstance(valor, dict):
        return any(not valor.get(i) for i in campo.get('items') or [])
    return False


def error_firma(valor):
    """None si `valor` es una firma dibujada válida; si no, el motivo.

    Rechaza lo que no sea PNG, imágenes dañadas o desproporcionadas y el lienzo en blanco
    (un canvas sin trazo también produce un PNG, por eso se cuentan los píxeles con tinta).
    """
    if not isinstance(valor, str) or not valor.startswith(PREFIJO_FIRMA):
        return 'La firma debe ser una imagen PNG dibujada en pantalla'
    try:
        crudo = base64.b64decode(valor[len(PREFIJO_FIRMA):], validate=True)
    except (binascii.Error, ValueError):
        return 'La firma está dañada'
    if len(crudo) > MAX_BYTES_FIRMA:
        return 'La imagen de la firma es demasiado grande'
    try:
        from PIL import Image, ImageChops
        imagen = Image.open(io.BytesIO(crudo))
        if imagen.format != 'PNG' or max(imagen.size) > MAX_LADO_FIRMA:
            return 'La firma debe ser una imagen PNG dibujada en pantalla'
        rgba = imagen.convert('RGBA')
    except Exception:  # imagen ilegible
        return 'La firma está dañada'
    # Tinta = píxel visible (alfa) y oscuro: el canvas vacío es transparente o blanco.
    visible = rgba.getchannel('A').point(lambda a: 255 if a > 32 else 0)
    oscuro = rgba.convert('L').point(lambda v: 255 if v < 200 else 0)
    if ImageChops.multiply(visible, oscuro).histogram()[255] < MIN_PIXELES_TINTA:
        return 'La firma está en blanco: dibuja la firma'
    return None


def _validar_simple(campo, valor):
    tipo = campo.get('tipo')
    if campo.get('obligatorio') and esta_vacio(campo, valor):
        return 'Responde todos los ítems' if tipo == 'sna' else 'Falta la firma' if tipo == 'firma' else 'Campo obligatorio'
    if tipo == 'firma' and not esta_vacio(campo, valor):
        return error_firma(valor)
    if tipo == 'numero' and valor not in (None, ''):
        try:
            n = float(valor)
        except (TypeError, ValueError):
            return 'Debe ser un número'
        if campo.get('min') is not None and n < campo['min']:
            return f'Mínimo {campo["min"]}'
        if campo.get('max') is not None and n > campo['max']:
            return f'Máximo {campo["max"]}'
    if tipo in ('foto', 'escaneo') and campo.get('min_fotos') and not esta_vacio(campo, valor):
        if len(valor if isinstance(valor, list) else []) < campo['min_fotos']:
            return f'Se requieren al menos {campo["min_fotos"]} ' + ('documentos' if tipo == 'escaneo' else 'fotos')
    return None


def items_en_no(valor):
    if not isinstance(valor, dict):
        return []
    return [i for i, r in valor.items() if r == 'NO']


# RF_08 CA5 (HR-14): pregunta de aptitud del AST (SC-PRP-AST-01, campo "verificacion"). Decisión de la clienta
# (17-12-2026): las preguntas ya están en el formato; NO APTO se marca para todo el AST, sin cambiar el formato.
PREGUNTA_APTITUD = 'Me encuentro en condiciones para trabajar (sin fatiga, alcohol ni drogas)'
APTO, OBSERVADO, NO_APTO = 'APTO', 'OBS', 'NO_APTO'


def _normal(texto):
    return ' '.join(str(texto).split()).lower()


def resultado_registro(campos, valores):
    """Resultado de los campos Sí/No/N.A. del registro, con la misma regla que el frontend (`resultadoChecklist`).

    Un ítem crítico en NO deja todo el registro NO APTO; un NO no crítico, APTO con observación (OBS). Devuelve
    (resultado, ítems críticos en NO) o (None, []) si el formato no tiene campos Sí/No/N.A.
    """
    valores = valores if isinstance(valores, dict) else {}
    hay_sna, con_no, criticos = False, False, []
    for campo in campos:
        if campo.get('tipo') != 'sna':
            continue
        hay_sna = True
        enno = [i for i in items_en_no(valores.get(campo.get('id'))) if i in (campo.get('items') or [])]
        con_no = con_no or bool(enno)
        criticos += [i for i in enno if i in (campo.get('criticos') or [])]
    if not hay_sna:
        return None, []
    return (NO_APTO if criticos else OBSERVADO if con_no else APTO), criticos


def evalua_aptitud(campos):
    """True si algún campo Sí/No/N.A. incluye la pregunta de aptitud: solo esos formatos (el AST) avisan NO APTO."""
    return any(_normal(PREGUNTA_APTITUD) in {_normal(i) for i in (c.get('items') or [])}
               for c in campos if c.get('tipo') == 'sna')


def es_pregunta_aptitud(item):
    return _normal(item) == _normal(PREGUNTA_APTITUD)


# RF_10 CA2 (HR-19): valor de una celda de firma cuyo trabajador firmará después, desde su propia sesión.
FIRMA_PENDIENTE = 'PENDIENTE_SESION'


def filas_con_firma_pendiente(campos, valores):
    """Lista de (tabla, fila, columna de firma, id del trabajador o None) de las celdas con FIRMA_PENDIENTE."""
    valores = valores if isinstance(valores, dict) else {}
    pendientes = []
    for campo in campos:
        if campo.get('tipo') != 'tabla':
            continue
        columnas = campo.get('columnas') or []
        col_trab = next((c.get('id') for c in columnas if c.get('tipo') == 'trabajador'), None)
        for i, fila in enumerate(valores.get(campo.get('id')) if isinstance(valores.get(campo.get('id')), list) else []):
            fila = fila if isinstance(fila, dict) else {}
            for col in columnas:
                if col.get('tipo') == 'firma' and fila.get(col.get('id')) == FIRMA_PENDIENTE:
                    t = str(fila.get(col_trab) or '') if col_trab else ''
                    pendientes.append((campo.get('id'), i, col.get('id'), int(t) if t.isascii() and t.isdigit() else None))
    return pendientes


def validar_registro(campos, valores):
    """Un error por id de campo (o <tabla>.<fila>.<columna>). Vacío = registro válido."""
    errores = {}
    valores = valores if isinstance(valores, dict) else {}
    for campo in campos:
        cid = campo.get('id')
        valor = valores.get(cid)
        if campo.get('tipo') == 'tabla':
            filas = valor if isinstance(valor, list) else []
            minimo = campo.get('min_filas', 1 if campo.get('obligatorio') else 0) or 0
            if len(filas) < minimo:
                errores[cid] = 'Agrega al menos una fila' if minimo == 1 else f'Agrega al menos {minimo} filas'
            vistos = set()
            columnas = campo.get('columnas') or []
            col_trab = next((c.get('id') for c in columnas if c.get('tipo') == 'trabajador'), None)
            for i, fila in enumerate(filas):
                fila = fila if isinstance(fila, dict) else {}
                # RF_10 CA3 (HR-17): la firma presencial de una fila es del trabajador elegido de la nómina en esa
                # fila; una firma sin trabajador no identifica a nadie y se rechaza.
                if col_trab and fila.get(col_trab) in (None, '') and any(
                        c.get('tipo') == 'firma' and fila.get(c.get('id')) for c in columnas):
                    errores[f'{cid}.{i}.{col_trab}'] = 'Elige al trabajador que firma en esta fila'
                for col in columnas:
                    valor_celda = fila.get(col.get('id'))
                    # HR-19: la firma pendiente solo vale en una fila con trabajador (la cuenta se revisa en la API).
                    if col.get('tipo') == 'firma' and valor_celda == FIRMA_PENDIENTE:
                        e = None if col_trab else 'Esta firma no puede quedar pendiente'
                    else:
                        e = _validar_simple(col, valor_celda)
                    # Cada trabajador firma una sola vez por tabla (lista de asistentes).
                    if not e and col.get('tipo') == 'trabajador' and valor_celda not in (None, ''):
                        if (col.get('id'), str(valor_celda)) in vistos:
                            e = 'Este trabajador ya está en la lista'
                        vistos.add((col.get('id'), str(valor_celda)))
                    if e:
                        errores.setdefault(f'{cid}.{i}.{col.get("id")}', e)
            continue
        e = _validar_simple(campo, valor)
        if e:
            errores[cid] = e
        # Regla de la pauta: si una respuesta es "No", exigir foto y observación.
        if campo.get('tipo') == 'sna' and campo.get('no_exige_evidencia') and items_en_no(valor):
            obs, fotos = valores.get(f'{cid}__obs'), valores.get(f'{cid}__fotos')
            if not obs or not str(obs).strip():
                errores[f'{cid}__obs'] = 'Hay ítems en NO: describe la observación'
            if not isinstance(fotos, list) or not fotos:
                errores[f'{cid}__fotos'] = 'Hay ítems en NO: agrega una foto de evidencia'
    return errores


def trabajadores_del_registro(campos, valores):
    """Pares (clave de error, valor) de cada campo tipo trabajador con valor, incluidas las celdas de tablas."""
    valores = valores if isinstance(valores, dict) else {}
    pares = []
    for campo in campos:
        cid = campo.get('id')
        if campo.get('tipo') == 'tabla':
            filas = valores.get(cid) if isinstance(valores.get(cid), list) else []
            for i, fila in enumerate(filas):
                for col in campo.get('columnas') or []:
                    v = fila.get(col.get('id')) if isinstance(fila, dict) else None
                    if col.get('tipo') == 'trabajador' and v not in (None, ''):
                        pares.append((f'{cid}.{i}.{col.get("id")}', v))
        elif campo.get('tipo') == 'trabajador' and valores.get(cid) not in (None, ''):
            pares.append((cid, valores[cid]))
    return pares
