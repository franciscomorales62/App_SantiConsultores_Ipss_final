"""Tareas diarias del sistema (HR-10). En producción las ejecuta el servicio `programador` a las 06:00.

1. Vencimiento automático de documentos (RF_07 CA9), que deja cada cambio de estado en el historial.
2. Avisos por correo de los documentos por vencer a quien creó la tarea que los exige (RF_07 CA5, HR-12).
HR-28 agrega aquí su tarea.

Debe poder repetirse sin efectos duplicados: el programador la ejecuta al iniciar y luego cada día.
"""
from datetime import date

from django.core.management.base import BaseCommand, CommandError

from operacion.avisos import enviar_avisos
from operacion.estados import actualizar_por_fecha


class Command(BaseCommand):
    help = 'Ejecuta las tareas diarias: vencimiento automático de documentos y avisos de vencimiento por correo.'

    def add_arguments(self, parser):
        parser.add_argument('--fecha', help='Fecha a usar como "hoy" (AAAA-MM-DD). Solo para pruebas.')

    def handle(self, *args, **opciones):
        try:
            hoy = date.fromisoformat(opciones['fecha']) if opciones.get('fecha') else date.today()
        except ValueError:
            raise CommandError('Fecha no válida; usa AAAA-MM-DD')
        cambios = actualizar_por_fecha(hoy)
        correos = enviar_avisos(hoy)
        self.stdout.write(f'Tareas diarias {hoy.isoformat()}: {cambios} documento(s) cambiaron de estado; '
                          f'{correos} correo(s) de aviso de vencimiento enviados.')
