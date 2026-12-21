"""RF_11 CA1 y CA2, RF_03 CA3 (HR-23; H-14): porcentaje de cumplimiento calculado en el servidor.

Es la única fuente del porcentaje: el dashboard ya no lo calcula en el navegador.

**Qué se mide (unidades).**
- Cada documento requerido a un trabajador activo con faena (HR-11), de un tipo activo marcado "por trabajador".
- Cada requisito activo de la empresa cuyo tipo **no** es por trabajador (F30, póliza, RIOHS…). Los requisitos de
  tipos por trabajador no se cuentan aparte: ya están en los requeridos de cada trabajador.

**Fórmula (CA1).** `cumplidos ÷ requeridos × 100`, redondeado. Cumplen los estados VIGENTE y POR_VENCER (el documento
sigue vigente). No cumplen VENCIDO, PENDIENTE (espera validación o firma), RECHAZADO ni la falta de documento.
Sin unidades, `sin_requisitos: true` y sin porcentaje: una empresa sin exigencias no está "100 % al día".

**Semáforo (CA2).** Verde ≥ 90 %, amarillo de 70 % a 89 %, rojo < 70 %.

**Niveles.**
- `empresa`: todas las unidades de la empresa.
- `faena`: los requeridos de los trabajadores de la faena, más los requisitos de la empresa cuyo mandante es el de la
  faena (un mismo requisito cuenta en cada faena de ese mandante). Los requisitos de un mandante sin faena solo
  cuentan en el nivel empresa.
- `departamento`: el del tipo de documento ("Sin departamento" si el tipo no lo tiene).
- `carpeta`: la del documento que cumple (o del que se tomó para el estado); si aún no hay documento, el grupo
  "Sin documento cargado" del departamento del tipo.
"""
from collections import defaultdict
from datetime import date

from usuarios.models import Carpeta, Documento

from .estados import POR_FECHA, actualizar_por_fecha, estado_por_fecha
from .models import A_CODIGO_PAUTA, DEPARTAMENTOS, DocumentoRequerido, Requisito, Servicio
from .requeridos import normalizar

Estado = Documento.Estado
CUMPLEN = (Estado.VIGENTE, Estado.POR_VENCER)
FALTA = 'FALTA'
NIVELES = ('empresa', 'faena', 'departamento', 'carpeta')
UMBRAL_VERDE, UMBRAL_AMARILLO = 90, 70
# Nombres de la pauta, los mismos que muestra la pantalla de documentos.
NOMBRE_DEPARTAMENTO = {
    codigo: dict(DEPARTAMENTOS)[A_CODIGO_PAUTA[codigo]] for codigo in A_CODIGO_PAUTA}


def semaforo(porcentaje):
    if porcentaje is None:
        return None
    return 'VERDE' if porcentaje >= UMBRAL_VERDE else 'AMARILLO' if porcentaje >= UMBRAL_AMARILLO else 'ROJO'


def porcentaje_de(cumplidos, requeridos):
    """Redondeo como `Math.round` (0,5 hacia arriba), no el redondeo bancario de Python."""
    return (cumplidos * 200 + requeridos) // (2 * requeridos) if requeridos else None


def estados_de_requisitos(requisitos, hoy):
    """H-25: estado de cada requisito con una sola consulta de documentos, con el criterio de HR-09.

    El requisito toma, entre los documentos de la empresa con su tipo, el que vence más tarde (con estado por fecha) y
    le aplica sus propios `dias_aviso`. Si solo hay documentos esperando validación queda PENDIENTE; sin ninguno, FALTA.
    Devuelve `{id: (estado, documento vigente o None, documento de referencia o None)}`; los documentos son dicts y el
    de referencia (el vigente, o si no el pendiente, o el más reciente) da la carpeta del requisito.
    """
    requisitos = list(requisitos)
    pares = {(r.empresa_id, r.tipo_id) for r in requisitos if r.tipo_id}
    por_par = defaultdict(list)
    if pares:
        # El orden por defecto de Documento (-fecha_documento, id) es el mismo que usaba la consulta por requisito.
        for d in Documento.objects.filter(
                carpeta__departamento__empresa__in={e for e, _ in pares},
                tipo_documento_id__in={t for _, t in pares}).values(
                'id', 'estado', 'fecha_vencimiento', 'carpeta_id', 'carpeta__departamento__empresa_id',
                'tipo_documento_id'):
            por_par[(d['carpeta__departamento__empresa_id'], d['tipo_documento_id'])].append(d)
    resultado = {}
    for r in requisitos:
        docs = por_par.get((r.empresa_id, r.tipo_id), []) if r.tipo_id else []
        vigente = max((d for d in docs if d['estado'] in POR_FECHA), key=lambda d: d['fecha_vencimiento'] or date.max,
                      default=None)
        if vigente is not None:
            resultado[r.id] = (estado_por_fecha(vigente['fecha_vencimiento'], hoy, r.dias_aviso), vigente, vigente)
        else:
            pendiente = next((d for d in docs if d['estado'] == Estado.PENDIENTE), None)
            resultado[r.id] = (Estado.PENDIENTE if pendiente else FALTA, None, pendiente or (docs[0] if docs else None))
    return resultado


class Grupo:
    def __init__(self, clave, nombre, empresa_id, **extra):
        self.clave, self.nombre, self.empresa_id, self.extra = clave, nombre, empresa_id, extra
        self.conteo = defaultdict(int)

    def sumar(self, estado):
        self.conteo[estado] += 1

    def json(self):
        c = self.conteo
        requeridos = sum(c.values())
        cumplidos = c[Estado.VIGENTE] + c[Estado.POR_VENCER]
        porcentaje = porcentaje_de(cumplidos, requeridos)
        return {
            'clave': self.clave, 'nombre': self.nombre, 'empresa_id': self.empresa_id, **self.extra,
            'requeridos': requeridos, 'cumplidos': cumplidos, 'vigentes': c[Estado.VIGENTE],
            'por_vencer': c[Estado.POR_VENCER], 'vencidos': c[Estado.VENCIDO],
            # Esperan validación o firma, o aún no se cargan.
            'pendientes': c[Estado.PENDIENTE] + c[FALTA], 'faltan': c[FALTA], 'rechazados': c[Estado.RECHAZADO],
            'porcentaje': porcentaje, 'semaforo': semaforo(porcentaje), 'sin_requisitos': requeridos == 0,
        }


class Unidad:
    """Un documento exigido: de qué empresa, en qué faenas cuenta, su departamento, su carpeta y su estado."""
    __slots__ = ('empresa_id', 'faenas', 'departamento', 'carpeta', 'estado')

    def __init__(self, empresa_id, faenas, departamento, carpeta, estado):
        # carpeta: (id, nombre, código del departamento de la carpeta) o None si aún no hay documento.
        self.empresa_id, self.faenas, self.departamento = empresa_id, faenas, departamento or ''
        self.carpeta, self.estado = carpeta, estado


def unidades(empresas, servicio=None, hoy=None):
    hoy = hoy or date.today()
    requeridos = DocumentoRequerido.objects.filter(
        servicio__empresa__in=empresas, trabajador__activo=True, tipo__activo=True, tipo__por_trabajador=True)
    requisitos = list(Requisito.objects.filter(empresa__in=empresas, activo=True).exclude(tipo__por_trabajador=True)
                      .select_related('tipo'))
    if servicio is not None:
        requeridos = requeridos.filter(servicio=servicio)
        mandante = normalizar(servicio.mandante)
        requisitos = [r for r in requisitos if mandante and normalizar(r.mandante) == mandante]
    lista = [
        Unidad(r['servicio__empresa_id'], [r['servicio_id']], r['tipo__departamento'],
               (r['documento__carpeta_id'], r['documento__carpeta__nombre'],
                r['documento__carpeta__departamento__codigo']) if r['documento_id'] else None,
               r['estado'] if r['documento_id'] else FALTA)
        for r in requeridos.values('estado', 'servicio_id', 'servicio__empresa_id', 'tipo__departamento', 'documento_id',
                                   'documento__carpeta_id', 'documento__carpeta__nombre',
                                   'documento__carpeta__departamento__codigo')]
    estados = estados_de_requisitos(requisitos, hoy)
    faenas = defaultdict(list)
    for s in Servicio.objects.filter(empresa__in=empresas).values('id', 'empresa_id', 'mandante'):
        faenas[(s['empresa_id'], normalizar(s['mandante']))].append(s['id'])
    carpetas = {c[0]: c for c in Carpeta.objects.filter(
        pk__in={ref['carpeta_id'] for _, _, ref in estados.values() if ref}).values_list(
        'id', 'nombre', 'departamento__codigo')}
    for r in requisitos:
        estado, _, ref = estados[r.id]
        mandante = normalizar(r.mandante)
        en = [servicio.pk] if servicio is not None else faenas.get((r.empresa_id, mandante), []) if mandante else []
        lista.append(Unidad(r.empresa_id, en, r.tipo.departamento if r.tipo else '',
                            carpetas.get(ref['carpeta_id']) if ref else None, estado))
    return lista


def calcular(nivel, empresas, servicio=None, hoy=None):
    """Grupos del nivel pedido, con sus conteos, porcentaje y semáforo."""
    hoy = hoy or date.today()
    actualizar_por_fecha(hoy)  # HR-09: el paso del tiempo antes de contar
    empresas = list(empresas)
    nombres = {e.pk: e.razon_social for e in empresas}
    grupos = {}

    def grupo(clave, nombre, empresa_id, **extra):
        if clave not in grupos:
            grupos[clave] = Grupo(clave, nombre, empresa_id, **extra)
        return grupos[clave]

    # Los grupos que existen aunque no tengan unidades (aparecen como "sin requisitos").
    if nivel == 'empresa':
        for e in empresas:
            grupo(f'empresa-{e.pk}', e.razon_social, e.pk, activa=e.activa)
    elif nivel == 'faena':
        faenas = Servicio.objects.filter(empresa__in=empresas) if servicio is None else [servicio]
        for s in faenas:
            grupo(f'faena-{s.pk}', s.nombre, s.empresa_id, servicio_id=s.pk, mandante=s.mandante or None,
                  activa=s.activa)
    elif nivel == 'departamento':
        for e in empresas:
            for codigo, nombre in NOMBRE_DEPARTAMENTO.items():
                grupo(f'departamento-{e.pk}-{codigo}', nombre, e.pk, departamento=A_CODIGO_PAUTA.get(codigo))

    for u in unidades(empresas, servicio, hoy):
        e = u.empresa_id
        if nivel == 'empresa':
            grupos[f'empresa-{e}'].sumar(u.estado)
        elif nivel == 'faena':
            for s in u.faenas:
                if f'faena-{s}' in grupos:
                    grupos[f'faena-{s}'].sumar(u.estado)
        elif nivel == 'departamento':
            grupo(f'departamento-{e}-{u.departamento}', NOMBRE_DEPARTAMENTO.get(u.departamento, 'Sin departamento'), e,
                  departamento=A_CODIGO_PAUTA.get(u.departamento)).sumar(u.estado)
        elif u.carpeta is None:
            nombre = f'{NOMBRE_DEPARTAMENTO.get(u.departamento, "Sin departamento")} · Sin documento cargado'
            grupo(f'carpeta-{e}-sin-{u.departamento}', nombre, e, carpeta_id=None,
                  departamento=A_CODIGO_PAUTA.get(u.departamento)).sumar(u.estado)
        else:
            cid, nombre, depto = u.carpeta
            grupo(f'carpeta-{e}-{cid}', f'{NOMBRE_DEPARTAMENTO.get(depto, depto)} · {nombre}', e, carpeta_id=cid,
                  departamento=A_CODIGO_PAUTA.get(depto)).sumar(u.estado)
    return sorted((g.json() for g in grupos.values()),
                  key=lambda g: (nombres.get(g['empresa_id'], ''), g['empresa_id'], g['nombre']))
