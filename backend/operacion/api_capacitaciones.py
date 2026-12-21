"""RF_09: capacitaciones y reinducciones con evaluación.

HR-37 (CA1): el prevencionista define la capacitación con su contenido, una prueba de selección múltiple y el puntaje
mínimo de aprobación. La respuesta correcta solo la recibe quien puede editarla: ningún otro rol la ve por la API.
"""
from django.db import transaction
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from usuarios.permisos_empresa import GERENTE, PREVENCIONISTA, SUPER_ADMIN, SUPERVISOR

from .api import _auditar, documentos_visibles, empresa_permitida, empresas_visibles, error, nombre_de, puede
from .models import Capacitacion

ROLES_EDITAN = (SUPER_ADMIN, PREVENCIONISTA)
ROLES_CONSULTAN = (*ROLES_EDITAN, GERENTE, SUPERVISOR)
MAX_TITULO = 180
MAX_CONTENIDO = 20000
MAX_PREGUNTAS = 50
MIN_OPCIONES, MAX_OPCIONES = 2, 6
MAX_ENUNCIADO = 500
MAX_OPCION = 300


def capacitacion_json(c, usuario):
    edita = puede(usuario, *ROLES_EDITAN)
    preguntas = [{'enunciado': p['enunciado'], 'opciones': p['opciones'], **({'correcta': p['correcta']} if edita else {})}
                 for p in c.preguntas]
    return {'id': c.id, 'empresa_id': c.empresa_id, 'titulo': c.titulo, 'tipo': c.tipo, 'contenido': c.contenido,
            'material_id': c.material_id, 'material': c.material.nombre if c.material_id else None,
            'preguntas': preguntas, 'puntaje_minimo': c.puntaje_minimo, 'activa': c.activa,
            'creada_por': nombre_de(c.creada_por), 'puede_editar': edita}


def capacitaciones_visibles(usuario):
    if not puede(usuario, *ROLES_CONSULTAN):
        error('Tu rol no puede ver las capacitaciones de la empresa', 403)
    qs = Capacitacion.objects.filter(empresa__in=empresas_visibles(usuario)).select_related('material', 'creada_por')
    # El supervisor solo realiza en terreno las capacitaciones vigentes.
    return qs.filter(activa=True) if puede(usuario, SUPERVISOR) else qs


def _texto(valor):
    return ' '.join(valor.split()) if isinstance(valor, str) else ''


def preguntas_validas(valor):
    """Prueba de selección múltiple: cada pregunta tiene de 2 a 6 opciones distintas y una sola correcta (su índice)."""
    if not isinstance(valor, list) or not valor:
        error('Agrega al menos una pregunta a la prueba')
    if len(valor) > MAX_PREGUNTAS:
        error(f'La prueba admite hasta {MAX_PREGUNTAS} preguntas')
    limpias = []
    for n, p in enumerate(valor, 1):
        if not isinstance(p, dict):
            error(f'Pregunta {n}: formato no válido')
        enunciado = _texto(p.get('enunciado'))
        if not enunciado:
            error(f'Pregunta {n}: escribe el enunciado')
        if len(enunciado) > MAX_ENUNCIADO:
            error(f'Pregunta {n}: el enunciado admite hasta {MAX_ENUNCIADO} caracteres')
        opciones = p.get('opciones')
        if not isinstance(opciones, list) or not MIN_OPCIONES <= len(opciones) <= MAX_OPCIONES:
            error(f'Pregunta {n}: indica de {MIN_OPCIONES} a {MAX_OPCIONES} opciones')
        opciones = [_texto(o) for o in opciones]
        if not all(opciones):
            error(f'Pregunta {n}: hay una opción vacía')
        if any(len(o) > MAX_OPCION for o in opciones):
            error(f'Pregunta {n}: cada opción admite hasta {MAX_OPCION} caracteres')
        if len({o.casefold() for o in opciones}) != len(opciones):
            error(f'Pregunta {n}: hay opciones repetidas')
        correcta = p.get('correcta')
        if isinstance(correcta, bool) or not isinstance(correcta, int) or not 0 <= correcta < len(opciones):
            error(f'Pregunta {n}: marca la respuesta correcta')
        limpias.append({'enunciado': enunciado, 'opciones': opciones, 'correcta': correcta})
    return limpias


def aplicar(c, d, usuario):
    """Valida y asigna los datos enviados. Al crear, todos son obligatorios salvo el material."""
    nueva = c.pk is None
    if nueva or 'titulo' in d:
        c.titulo = _texto(d.get('titulo'))
        if not c.titulo:
            error('Indica el título de la capacitación')
        if len(c.titulo) > MAX_TITULO:
            error(f'El título admite hasta {MAX_TITULO} caracteres')
    if nueva or 'tipo' in d:
        c.tipo = d.get('tipo')
        if c.tipo not in Capacitacion.Tipo.values:
            error('Elige si es una capacitación o una reinducción')
    if nueva or 'contenido' in d:
        c.contenido = d['contenido'].strip() if isinstance(d.get('contenido'), str) else ''
        if not c.contenido:
            error('Escribe el contenido de la capacitación')
        if len(c.contenido) > MAX_CONTENIDO:
            error(f'El contenido admite hasta {MAX_CONTENIDO} caracteres')
    if nueva or 'puntaje_minimo' in d:
        minimo = d.get('puntaje_minimo')
        if isinstance(minimo, bool) or not isinstance(minimo, int) or not 1 <= minimo <= 100:
            error('El puntaje mínimo debe ser un número entero entre 1 y 100')
        c.puntaje_minimo = minimo
    if nueva or 'preguntas' in d:
        c.preguntas = preguntas_validas(d.get('preguntas'))
    if 'material_id' in d:
        material_id = d.get('material_id')
        c.material = None
        if material_id not in (None, '', 0):
            c.material = documentos_visibles(usuario).filter(
                pk=material_id if str(material_id).isascii() and str(material_id).isdigit() else 0,
                carpeta__departamento__empresa=c.empresa).first()
            if c.material is None:
                error('El material debe ser un documento de la empresa')
    if 'activa' in d:
        if not isinstance(d['activa'], bool):
            error('El estado debe ser verdadero o falso')
        c.activa = d['activa']


class CapacitacionesView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        return Response([capacitacion_json(c, request.user) for c in capacitaciones_visibles(request.user)])

    def post(self, request):
        if not puede(request.user, *ROLES_EDITAN):
            error('Tu rol no puede crear capacitaciones', 403)
        d = request.data if isinstance(request.data, dict) else {}
        c = Capacitacion(empresa=empresa_permitida(request.user, d.get('empresa_id')), creada_por=request.user)
        aplicar(c, d, request.user)
        with transaction.atomic():
            c.save()
            _auditar(request, 'CREAR', 'capacitacion', c.id, f'{c.titulo} ({len(c.preguntas)} preguntas, mínimo '
                                                             f'{c.puntaje_minimo} %)', c.empresa)
        return Response(capacitacion_json(c, request.user), status=201)


class CapacitacionDetalleView(APIView):
    permission_classes = (IsAuthenticated,)

    def _buscar(self, request, pk):
        c = capacitaciones_visibles(request.user).filter(pk=pk).first()
        if c is None:
            raise NotFound('Capacitación no encontrada')
        return c

    def get(self, request, pk):
        return Response(capacitacion_json(self._buscar(request, pk), request.user))

    def patch(self, request, pk):
        c = self._buscar(request, pk)
        if not puede(request.user, *ROLES_EDITAN):
            error('Tu rol no puede modificar capacitaciones', 403)
        antes = {campo: getattr(c, campo) for campo in CAMPOS_EDITABLES}
        aplicar(c, request.data if isinstance(request.data, dict) else {}, request.user)
        cambios = [NOMBRE_CAMPO[k] for k in CAMPOS_EDITABLES if getattr(c, k) != antes[k]]
        if cambios:
            accion = 'EDITAR' if c.activa == antes['activa'] else 'ACTIVAR' if c.activa else 'DESACTIVAR'
            with transaction.atomic():
                c.save()
                _auditar(request, accion, 'capacitacion', c.id, f'{c.titulo}: {", ".join(cambios)}', c.empresa)
        return Response(capacitacion_json(c, request.user))


NOMBRE_CAMPO = {'titulo': 'título', 'tipo': 'tipo', 'contenido': 'contenido', 'material_id': 'material',
                'preguntas': 'preguntas', 'puntaje_minimo': 'puntaje mínimo', 'activa': 'estado'}
CAMPOS_EDITABLES = tuple(NOMBRE_CAMPO)
