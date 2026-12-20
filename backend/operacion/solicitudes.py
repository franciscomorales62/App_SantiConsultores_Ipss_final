"""RF_10 CA1, CA2 y CA5 (HR-18): solicitudes de firma a distancia, por firmantes en orden.

Flujo:
1. Quien puede cargar documentos (SUPER_ADMIN, administrador del cliente, supervisor, prevencionista) elige un
   documento con archivo y los firmantes, en orden: cuentas activas de la misma empresa, de cualquier rol.
2. Solo el primer firmante pendiente está POR_FIRMAR; recibe un aviso en la app (y un correo si hay SMTP).
3. Al firmar se crea una `Firma` A DISTANCIA identificada por la SESIÓN del firmante y avanza el siguiente.
   Un rechazo cierra la solicitud como RECHAZADA, con el motivo. Quien la creó puede anularla mientras está abierta.
4. Mientras está abierta, el documento queda PENDIENTE (HR-09). Al completarse se guarda la constancia en PDF con
   el SHA-256 del archivo original (que no se modifica) y cada firma.
"""
import hashlib
import io

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.units import cm
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from usuarios.recuperacion_clave import cuenta_habilitada
from usuarios.vinculos_empresa import normalizar_rut

from .estados import recalcular
from .firmas import hash_imagen
from .models import Firma, FirmanteSolicitud, Notificacion, SolicitudFirma
from .notificaciones import enviar_correos
from .pdf_registro import CHICO, GRIS, H, N, SUB, TITULO, _imagen, _txt

Estado = SolicitudFirma.Estado
EstadoFirmante = FirmanteSolicitud.Estado


class ErrorSolicitud(Exception):
    def __init__(self, mensaje, codigo=400):
        super().__init__(mensaje)
        self.mensaje, self.codigo = mensaje, codigo


def nombre(usuario):
    return usuario.get_full_name().strip() or usuario.username


def rut_de(usuario):
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    return vinculo.rut if vinculo and vinculo.rut else ''


def firmantes_posibles(empresa):
    """Cuentas activas y habilitadas de la empresa, de cualquier rol (incluidos los trabajadores con cuenta)."""
    cuentas = (get_user_model().objects.filter(vinculo_empresa__empresa=empresa, is_active=True)
               .select_related('vinculo_empresa__empresa').order_by('first_name', 'last_name', 'username'))
    return [c for c in cuentas if cuenta_habilitada(c)]


def _rut(texto):
    try:
        return normalizar_rut(texto or '')
    except Exception:  # RUT mal escrito: no coincide con ninguno
        return None


def ruts_con_cuenta(empresa_ids):
    """HR-19: {(empresa_id, RUT normalizado)} de las cuentas activas y habilitadas (vínculo por RUT, HR-04)."""
    cuentas = (get_user_model().objects.filter(vinculo_empresa__empresa_id__in=empresa_ids, is_active=True)
               .select_related('vinculo_empresa__empresa'))
    return {(c.vinculo_empresa.empresa_id, _rut(c.vinculo_empresa.rut)) for c in cuentas
            if cuenta_habilitada(c) and _rut(c.vinculo_empresa.rut)}


def cuenta_de_trabajador(trabajador):
    """Cuenta activa de la empresa con el mismo RUT que la ficha de nómina (o None)."""
    rut = _rut(trabajador.rut)
    if not rut:
        return None
    for c in (get_user_model().objects.filter(vinculo_empresa__empresa_id=trabajador.empresa_id, is_active=True)
              .select_related('vinculo_empresa__empresa')):
        if cuenta_habilitada(c) and _rut(c.vinculo_empresa.rut) == rut:
            return c
    return None


def hash_del_archivo(documento):
    if documento.hash_sha256:
        return documento.hash_sha256
    sha = hashlib.sha256()
    with documento.archivo.open('rb') as f:
        for trozo in iter(lambda: f.read(65536), b''):
            sha.update(trozo)
    return sha.hexdigest()


def firmante_json(f):
    return {'id': f.id, 'orden': f.orden, 'usuario_id': f.usuario_id, 'nombre': nombre(f.usuario),
            'estado': f.estado, 'motivo': f.motivo or None,
            'respondida': timezone.localtime(f.respondida).isoformat() if f.respondida else None}


def solicitud_json(s, usuario=None):
    d = s.documento
    return {
        'id': s.id, 'documento_id': d.id, 'documento': d.nombre, 'empresa_id': s.empresa_id, 'estado': s.estado,
        'registro_id': s.registro_id, 'fila': s.fila,
        'mensaje': s.mensaje or None, 'motivo': s.motivo or None, 'documento_sha256': s.documento_sha256,
        'creada_por_id': s.creada_por_id, 'creada_por': nombre(s.creada_por),
        'creada': timezone.localtime(s.creada).isoformat(),
        'cerrada': timezone.localtime(s.cerrada).isoformat() if s.cerrada else None,
        'firmantes': [firmante_json(f) for f in s.firmantes.all()],
        'archivo': f'/api/documentos/{d.id}/descargar/',
        'constancia': f'/api/solicitudes-firma/{s.id}/constancia/' if s.constancia else None,
        'constancia_sha256': s.constancia_sha256 or None,
        'puede_anular': usuario is not None and s.estado in SolicitudFirma.ABIERTAS and puede_anular(usuario, s),
    }


def puede_anular(usuario, solicitud):
    from usuarios.permisos_empresa import GERENTE, SUPER_ADMIN, rol_de
    # HR-19: la firma de una fila de registro no se anula sola: se anula al rechazar el registro.
    if solicitud.registro_id:
        return False
    return solicitud.creada_por_id == usuario.pk or rol_de(usuario) in (SUPER_ADMIN, GERENTE)


def _avisar(destinos, solicitud, mensaje, asunto):
    Notificacion.objects.bulk_create([
        Notificacion(usuario=c, empresa=solicitud.empresa, tipo=Notificacion.Tipo.FIRMA, mensaje=mensaje,
                     documento=solicitud.documento) for c in destinos])
    texto = mensaje + '\n\nIngresa a SantiApp para verlo.'
    transaction.on_commit(lambda: enviar_correos(destinos, asunto, texto, solicitud.empresa))


def avisar_turno(firmante):
    s = firmante.solicitud
    _avisar([firmante.usuario], s,
            f'{nombre(s.creada_por)} te pide firmar "{s.documento.nombre}". Está en tu bandeja Por firmar.',
            f'SantiApp · Documento por firmar · {s.documento.nombre}')


def avisar_creador(solicitud, texto):
    _avisar([solicitud.creada_por], solicitud, texto, f'SantiApp · Solicitud de firma · {solicitud.documento.nombre}')


def crear(documento, empresa, creada_por, ids_firmantes, mensaje=''):
    """Crea la solicitud con los firmantes en el orden recibido. Lanza ErrorSolicitud si no es válida."""
    if not documento.archivo:
        raise ErrorSolicitud('El documento no tiene un archivo para firmar')
    if documento.origen == documento.Origen.FORMATO:
        raise ErrorSolicitud('Los registros de formatos se firman al llenarlos', 409)
    if not isinstance(ids_firmantes, list) or not ids_firmantes:
        raise ErrorSolicitud('Elige al menos un firmante')
    try:
        ids = [int(i) for i in ids_firmantes]
    except (TypeError, ValueError):
        raise ErrorSolicitud('Firmante no válido') from None
    if len(set(ids)) != len(ids):
        raise ErrorSolicitud('Un firmante aparece dos veces')
    posibles = {c.pk: c for c in firmantes_posibles(empresa)}
    if any(i not in posibles for i in ids):
        raise ErrorSolicitud('Los firmantes deben ser cuentas activas de la empresa del documento')
    if SolicitudFirma.objects.filter(documento=documento, estado__in=SolicitudFirma.ABIERTAS).exists():
        raise ErrorSolicitud('El documento ya tiene una solicitud de firma abierta', 409)
    solicitud = SolicitudFirma.objects.create(documento=documento, empresa=empresa, creada_por=creada_por,
                                              mensaje=str(mensaje or '').strip()[:1000],
                                              documento_sha256=hash_del_archivo(documento))
    firmantes = FirmanteSolicitud.objects.bulk_create([
        FirmanteSolicitud(solicitud=solicitud, orden=n, usuario=posibles[i],
                          estado=EstadoFirmante.POR_FIRMAR if n == 1 else EstadoFirmante.ESPERANDO)
        for n, i in enumerate(ids, start=1)])
    recalcular(documento, creada_por, 'solicitud de firma')
    avisar_turno(firmantes[0])
    return solicitud


def crear_de_registro(registro, campo_id, fila, etiqueta, cuenta, creada_por):
    """HR-19: el trabajador de la fila firmará desde su sesión. Un solo firmante; sin constancia (el PDF del
    registro muestra la firma posterior)."""
    documento = registro.documento
    s = SolicitudFirma.objects.create(
        documento=documento, empresa=registro.empresa, creada_por=creada_por, registro=registro, campo_id=campo_id,
        fila=fila, mensaje=f'Tu firma en "{etiqueta}", fila {fila + 1}, del registro folio {registro.id:06d}.',
        documento_sha256=registro.hash_sha256 or '')
    firmante = FirmanteSolicitud.objects.create(solicitud=s, orden=1, usuario=cuenta, estado=EstadoFirmante.POR_FIRMAR)
    avisar_turno(firmante)
    return s


def firmas_pendientes(registro, campos):
    """HR-19: celdas con firma pendiente que aún no tienen su `Firma` posterior: [(tabla, fila, trabajador_id)]."""
    from .reglas import filas_con_firma_pendiente
    firmadas = set(Firma.objects.filter(registro=registro, solicitud__isnull=False).values_list('campo_id', 'fila'))
    return [(c, i, t) for c, i, _, t in filas_con_firma_pendiente(campos, registro.valores) if (c, i) not in firmadas]


def anular_de_registro(registro, usuario, motivo):
    """Al rechazar el registro se anulan sus solicitudes abiertas: ya no hay nada que firmar."""
    SolicitudFirma.objects.filter(registro=registro, estado__in=SolicitudFirma.ABIERTAS).update(
        estado=Estado.ANULADA, motivo=motivo, cerrada=timezone.now())


def turno_de(solicitud_id, usuario):
    """Fila del firmante bloqueada; 404 si no participa, 409 si no es su turno o la solicitud está cerrada."""
    firmante = (FirmanteSolicitud.objects.select_for_update().select_related('solicitud')
                .filter(solicitud_id=solicitud_id, usuario=usuario).first())
    if firmante is None:
        raise ErrorSolicitud('Solicitud no encontrada', 404)
    s = SolicitudFirma.objects.select_for_update().get(pk=solicitud_id)
    firmante.solicitud = s
    if s.estado not in SolicitudFirma.ABIERTAS:
        raise ErrorSolicitud('La solicitud ya está cerrada', 409)
    if firmante.estado != EstadoFirmante.POR_FIRMAR:
        raise ErrorSolicitud('Aún no es tu turno de firmar' if firmante.estado == EstadoFirmante.ESPERANDO
                             else 'Ya respondiste esta solicitud', 409)
    return firmante


def firmar(firmante, imagen, dispositivo='', ip=None):
    s, ahora = firmante.solicitud, timezone.now()
    if s.registro_id:
        return _firmar_fila(firmante, imagen, dispositivo, ip, ahora)
    firma = Firma.objects.create(
        documento=s.documento, solicitud=s, campo_id='solicitud', etiqueta=f'Firmante {firmante.orden}',
        firmante_usuario=firmante.usuario, modalidad=Firma.Modalidad.DISTANCIA,
        identificacion=Firma.Identificacion.SESION, imagen=imagen, imagen_sha256=hash_imagen(imagen),
        capturada_en=ahora, capturada_por=firmante.usuario, dispositivo=dispositivo[:255], ip=ip)
    FirmanteSolicitud.objects.filter(pk=firmante.pk).update(estado=EstadoFirmante.FIRMADO, firma=firma, respondida=ahora)
    siguiente = s.firmantes.filter(estado=EstadoFirmante.ESPERANDO).order_by('orden').first()
    if siguiente is not None:
        FirmanteSolicitud.objects.filter(pk=siguiente.pk).update(estado=EstadoFirmante.POR_FIRMAR)
        SolicitudFirma.objects.filter(pk=s.pk).update(estado=Estado.EN_CURSO)
        avisar_turno(siguiente)
    else:
        SolicitudFirma.objects.filter(pk=s.pk).update(estado=Estado.COMPLETADA, cerrada=ahora)
        s.refresh_from_db()
        guardar_constancia(s)
        recalcular(s.documento, firmante.usuario, 'firmas completadas')
        avisar_creador(s, f'Se completaron las firmas de "{s.documento.nombre}". La constancia está en el documento.')
    s.refresh_from_db()
    return firma


def _firmar_fila(firmante, imagen, dispositivo, ip, ahora):
    """HR-19: firma posterior de una fila. La imagen queda en la `Firma` (los valores del registro no cambian); la
    huella del registro pasa a cubrir también el hash de esta firma, y el PDF se regenera para mostrarla."""
    from .models import Registro, TrabajadorNomina, VersionFormato
    from .pdf_registro import guardar_pdf, huella
    from .reglas import filas_con_firma_pendiente

    s = firmante.solicitud
    registro = Registro.objects.select_for_update().get(pk=s.registro_id)
    version = VersionFormato.objects.filter(formato_id=registro.formato_id, version=registro.version).first()
    trabajador_id = next((t for c, i, _, t in filas_con_firma_pendiente(version.campos if version else [],
                                                                        registro.valores)
                          if (c, i) == (s.campo_id, s.fila)), None)
    trabajador = TrabajadorNomina.objects.filter(pk=trabajador_id, empresa=registro.empresa_id).first() \
        if trabajador_id else None
    tabla = next((c.get('etiqueta') for c in (version.campos if version else []) if c.get('id') == s.campo_id), None)
    etiqueta = f'{tabla or s.campo_id} · fila {s.fila + 1}'
    firma = Firma.objects.create(
        registro=registro, documento=registro.documento, solicitud=s, campo_id=s.campo_id, fila=s.fila,
        etiqueta=etiqueta[:180], firmante_nomina=trabajador, firmante_usuario=firmante.usuario,
        modalidad=Firma.Modalidad.DISTANCIA, identificacion=Firma.Identificacion.SESION, imagen=imagen,
        imagen_sha256=hash_imagen(imagen), capturada_en=ahora, capturada_por=firmante.usuario,
        dispositivo=dispositivo[:255], ip=ip)
    FirmanteSolicitud.objects.filter(pk=firmante.pk).update(estado=EstadoFirmante.FIRMADO, firma=firma, respondida=ahora)
    SolicitudFirma.objects.filter(pk=s.pk).update(estado=Estado.COMPLETADA, cerrada=ahora)
    anterior = registro.hash_sha256
    registro.hash_sha256 = huella(registro)
    registro.save(update_fields=['hash_sha256'])
    guardar_pdf(registro)
    s.refresh_from_db()
    recalcular(s.documento, firmante.usuario, 'firma posterior')
    avisar_creador(s, f'{nombre(firmante.usuario)} firmó desde su sesión el registro folio {registro.id:06d} '
                      f'({etiqueta}).')
    firma.huellas = (anterior, registro.hash_sha256)
    return firma


def rechazar(firmante, motivo):
    s, ahora = firmante.solicitud, timezone.now()
    FirmanteSolicitud.objects.filter(pk=firmante.pk).update(estado=EstadoFirmante.RECHAZADO, motivo=motivo,
                                                            respondida=ahora)
    SolicitudFirma.objects.filter(pk=s.pk).update(estado=Estado.RECHAZADA, motivo=motivo, cerrada=ahora)
    recalcular(s.documento, firmante.usuario, 'firma rechazada')
    avisar_creador(s, f'{nombre(firmante.usuario)} rechazó firmar "{s.documento.nombre}": {motivo}')
    s.refresh_from_db()


def anular(solicitud, usuario, motivo=''):
    if solicitud.estado not in SolicitudFirma.ABIERTAS:
        raise ErrorSolicitud('La solicitud ya está cerrada', 409)
    if solicitud.registro_id:
        raise ErrorSolicitud('La firma de un registro se anula al rechazar el registro', 409)
    if not puede_anular(usuario, solicitud):
        raise ErrorSolicitud('Solo quien creó la solicitud puede anularla', 403)
    SolicitudFirma.objects.filter(pk=solicitud.pk).update(estado=Estado.ANULADA, motivo=motivo, cerrada=timezone.now())
    solicitud.refresh_from_db()
    recalcular(solicitud.documento, usuario, 'solicitud de firma anulada')


# ---------------------------------------------------------------------------
# Constancia de firma (CA5)
# ---------------------------------------------------------------------------

def generar_constancia(s):
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=LETTER, leftMargin=1.8 * cm, rightMargin=1.8 * cm,
                            topMargin=1.6 * cm, bottomMargin=1.6 * cm, title=f'Constancia de firma {s.id:06d}')
    d = s.documento
    partes = [
        Paragraph('Constancia de firma', TITULO),
        Paragraph(_txt(f'{s.empresa.razon_social} · solicitud N° {s.id:06d}'), SUB),
        Spacer(1, 8),
        Paragraph('Documento firmado', H),
        Table([[Paragraph('<b>Nombre</b>', N), Paragraph(_txt(d.nombre), N)],
               [Paragraph('<b>Archivo</b>', N), Paragraph(_txt(d.nombre_original or '—'), N)],
               [Paragraph('<b>SHA-256 del original</b>', N), Paragraph(_txt(s.documento_sha256), CHICO)],
               [Paragraph('<b>Solicitada por</b>', N),
                Paragraph(_txt(f'{nombre(s.creada_por)} · {timezone.localtime(s.creada):%d-%m-%Y %H:%M}'), N)]],
              colWidths=[4.5 * cm, 12.5 * cm],
              style=TableStyle([('BACKGROUND', (0, 0), (0, -1), GRIS), ('VALIGN', (0, 0), (-1, -1), 'TOP')])),
        Paragraph('El archivo original no se modifica: su SHA-256 permite comprobar que es el mismo que se firmó.',
                  CHICO),
        Paragraph('Firmas', H),
    ]
    for f in s.firmantes.select_related('usuario__vinculo_empresa', 'firma'):
        firma = f.firma
        if firma is None:
            continue
        rut = rut_de(f.usuario)
        datos = [Paragraph(_txt(
            f'{f.orden}. {nombre(f.usuario)}{f" (RUT {rut})" if rut else ""}\n'
            f'{timezone.localtime(firma.capturada_en):%d-%m-%Y %H:%M:%S} · a distancia · identificado por su sesión '
            f'en SantiApp'), N), Paragraph(_txt(f'SHA-256 de la firma: {firma.imagen_sha256}'), CHICO)]
        partes.append(KeepTogether([Table([[_imagen(firma.imagen, 5 * cm, 1.8 * cm) or Paragraph('—', N), datos]],
                                          colWidths=[5.5 * cm, 11.5 * cm],
                                          style=TableStyle([('VALIGN', (0, 0), (-1, -1), 'MIDDLE')])),
                                    Spacer(1, 6)]))
    partes += [Spacer(1, 10), Paragraph(_txt(
        f'Firma electrónica simple (Ley 19.799) dibujada en pantalla. Emitida por SantiApp el '
        f'{timezone.localtime(s.cerrada or timezone.now()):%d-%m-%Y %H:%M}. El SHA-256 de esta constancia queda '
        f'registrado en SantiApp junto a la solicitud.'), CHICO)]
    doc.build(partes)
    return buffer.getvalue()


def guardar_constancia(s):
    contenido = generar_constancia(s)
    s.constancia.save(f'constancia_firma_{s.id:06d}.pdf', ContentFile(contenido), save=False)
    s.constancia_sha256 = hashlib.sha256(contenido).hexdigest()
    s.save(update_fields=['constancia', 'constancia_sha256'])
