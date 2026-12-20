"""Servicio `programador` de compose.produccion.yml (HR-10): ejecuta `tareas_diarias` sin cron en el VPS.

Al iniciar espera a que la base esté disponible y migrada (el servicio backend aplica las migraciones), ejecuta las
tareas una vez y luego cada día a las 06:00 en la hora de `TIME_ZONE` (America/Santiago, con su horario de verano).
Ejecutar al iniciar cubre el día en que un despliegue reinicia el contenedor después de las 06:00.
"""
import logging
import signal
import sys
import time
from datetime import datetime, time as hora, timedelta

from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import connection, connections
from django.db.migrations.executor import MigrationExecutor
from django.db.utils import OperationalError
from django.utils import timezone

HORA = hora(6, 0)
ESPERA_BASE = 15

log = logging.getLogger(__name__)


def siguiente_ejecucion(ahora):
    """Próximas 06:00 locales después de `ahora` (datetime con zona)."""
    zona = timezone.get_current_timezone()
    ahora = timezone.localtime(ahora, zona)
    fecha = ahora.date() if ahora.time() < HORA else ahora.date() + timedelta(days=1)
    return timezone.make_aware(datetime.combine(fecha, HORA), zona)


def base_lista():
    try:
        ejecutor = MigrationExecutor(connection)
        return not ejecutor.migration_plan(ejecutor.loader.graph.leaf_nodes())
    except OperationalError:
        return False
    finally:
        connections.close_all()


class Command(BaseCommand):
    help = 'Ejecuta tareas_diarias al iniciar y luego cada día a las 06:00 (servicio programador).'

    def handle(self, *args, **opciones):
        # Como proceso 1 del contenedor, sin este manejador `docker stop` esperaría 10 s y lo mataría.
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        while not base_lista():
            self.stdout.write(f'Programador: esperando la base de datos y sus migraciones ({ESPERA_BASE} s).')
            time.sleep(ESPERA_BASE)
        while True:
            self.ejecutar()
            proxima = siguiente_ejecucion(timezone.now())
            self.stdout.write(f'Programador: próxima ejecución {proxima.isoformat()}.')
            time.sleep(max((proxima - timezone.now()).total_seconds(), 1))

    def ejecutar(self):
        try:
            call_command('tareas_diarias', stdout=self.stdout)
        except Exception:  # Un fallo de un día no detiene el programador; queda en el log del contenedor.
            log.exception('Programador: tareas_diarias falló')
            self.stderr.write('Programador: tareas_diarias falló; se reintenta en la próxima ejecución.')
        finally:
            # La conexión quedaría abierta 24 horas; se cierra para no reutilizar una caída.
            connections.close_all()
