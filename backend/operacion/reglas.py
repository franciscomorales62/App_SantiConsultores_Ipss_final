"""Reglas de la pauta portadas desde el frontend (src/utils/constructor.ts y validacion.ts).

El servidor vuelve a validar todo: no confía en la validación del navegador.
"""
import re

PATRON_CODIGO = re.compile(r'^SC-(PRP|RRHH|OPE|ADM)-[A-Z]{3}-\d{2}$')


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


def _validar_simple(campo, valor):
    tipo = campo.get('tipo')
    if campo.get('obligatorio') and esta_vacio(campo, valor):
        return 'Responde todos los ítems' if tipo == 'sna' else 'Falta la firma' if tipo == 'firma' else 'Campo obligatorio'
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
            for i, fila in enumerate(filas):
                fila = fila if isinstance(fila, dict) else {}
                for col in campo.get('columnas') or []:
                    e = _validar_simple(col, fila.get(col.get('id')))
                    if e:
                        errores[f'{cid}.{i}.{col.get("id")}'] = e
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
