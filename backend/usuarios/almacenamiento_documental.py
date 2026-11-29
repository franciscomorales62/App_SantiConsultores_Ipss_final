import hashlib
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from rest_framework.exceptions import ValidationError


# EA1 (RF_06): hasta 10 MB por archivo.
MAX_ARCHIVO_BYTES = 10 * 1024 * 1024

MAX_ENTRADAS_OFFICE = 10000
MAX_EXPANSION_OFFICE = 200 * 1024 * 1024

TIPOS_PERMITIDOS = {
    '.pdf': 'application/pdf',
    '.docx': (
        'application/vnd.openxmlformats-officedocument'
        '.wordprocessingml.document'
    ),
    '.xlsx': (
        'application/vnd.openxmlformats-officedocument'
        '.spreadsheetml.sheet'
    ),
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
}


def error_archivo(mensaje):
    raise ValidationError({'archivo': mensaje})


def validar_office(archivo, extension):
    try:
        archivo.seek(0)

        with ZipFile(archivo) as comprimido:
            entradas = comprimido.infolist()

            if len(entradas) > MAX_ENTRADAS_OFFICE:
                error_archivo(
                    'El documento Office contiene demasiadas entradas.'
                )

            if sum(e.file_size for e in entradas) > MAX_EXPANSION_OFFICE:
                error_archivo(
                    'El documento Office supera el limite interno permitido.'
                )

            if any(e.flag_bits & 1 for e in entradas):
                error_archivo(
                    'No se permiten documentos Office cifrados.'
                )

            nombres = {e.filename for e in entradas}

            if len(nombres) != len(entradas):
                error_archivo(
                    'El documento Office contiene entradas duplicadas.'
                )

            requeridos = {
                '[Content_Types].xml',
                '_rels/.rels',
            }

            if extension == '.docx':
                requeridos.add('word/document.xml')
            elif extension == '.xlsx':
                requeridos.add('xl/workbook.xml')

            if not requeridos.issubset(nombres):
                error_archivo(
                    'El contenido no corresponde al formato Office indicado.'
                )

            if any(
                nombre.lower().endswith('vbaproject.bin')
                for nombre in nombres
            ):
                error_archivo(
                    'No se permiten documentos Office con macros VBA.'
                )

    except (BadZipFile, OSError, ValueError):
        error_archivo(
            'El documento Office no tiene una estructura valida.'
        )

    finally:
        archivo.seek(0)


def validar_contenido(archivo, extension):
    archivo.seek(0)

    try:
        cabecera = archivo.read(16)

        if extension == '.pdf':
            valido = cabecera.startswith(b'%PDF-')

        elif extension in ('.jpg', '.jpeg'):
            valido = cabecera.startswith(b'\xff\xd8\xff')

        elif extension == '.png':
            valido = cabecera.startswith(
                b'\x89PNG\r\n\x1a\n'
            )

        elif extension in ('.docx', '.xlsx'):
            validar_office(archivo, extension)
            valido = True

        else:
            valido = False

        if not valido:
            error_archivo(
                'El contenido del archivo no coincide con su extension.'
            )

    finally:
        archivo.seek(0)


def procesar_archivo(archivo):
    nombre_original = Path(
        archivo.name.replace('\\', '/')
    ).name

    if not nombre_original or len(nombre_original) > 255:
        error_archivo('Nombre de archivo invalido.')

    if any(ord(c) < 32 or ord(c) == 127 for c in nombre_original):
        error_archivo(
            'El nombre contiene caracteres no permitidos.'
        )

    extension = Path(nombre_original).suffix.lower()

    if extension not in TIPOS_PERMITIDOS:
        error_archivo(
            'Formato no permitido. Utiliza PDF, DOCX, XLSX, JPG o PNG.'
        )

    if archivo.size <= 0:
        error_archivo('El archivo esta vacio.')

    if archivo.size > MAX_ARCHIVO_BYTES:
        error_archivo(
            'El archivo supera el limite de 20 MiB.'
        )

    validar_contenido(archivo, extension)

    digest = hashlib.sha256()
    tamano_real = 0

    archivo.seek(0)

    try:
        for bloque in archivo.chunks():
            tamano_real += len(bloque)

            if tamano_real > MAX_ARCHIVO_BYTES:
                error_archivo(
                    'El archivo supera el limite de 20 MiB.'
                )

            digest.update(bloque)

        if tamano_real != archivo.size:
            error_archivo(
                'El tamano real del archivo no coincide con el declarado.'
            )

    finally:
        archivo.seek(0)

    return {
        'nombre_original': nombre_original,
        'tamano_bytes': tamano_real,
        'tipo_mime': TIPOS_PERMITIDOS[extension],
        'hash_sha256': digest.hexdigest(),
    }
