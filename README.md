# SantiApp

Plataforma de gestión documental y supervisión digital en terreno para **Santi Consultores**.
Proyecto del Taller de Integración (IPSS) · Grupo 5 · Joseph, Francisco y Gonzalo.

| Parte | Tecnología |
|---|---|
| `frontend/` | React 19 + TypeScript (Vite), estilo de santiconsultores.cl |
| `backend/` | Django 5.2 + Django REST Framework + SimpleJWT |
| Base de datos | PostgreSQL 17 |
| Publicación | Docker Compose (nginx sirve el frontend y reenvía `/api` a Django) |

Contrato entre frontend y backend: [`docs/CONTRATO_API.md`](docs/CONTRATO_API.md) (v2.0, implementado y verificado).

Firma en canvas (mecanismo, valor jurídico, evidencia y limitaciones): [`docs/FIRMA_CANVAS.md`](docs/FIRMA_CANVAS.md).

## Cómo levantar el proyecto

Requisitos: Docker Desktop. Copiar `.env.example` a `.env` y completar las claves.

```bash
docker compose up -d --build
docker compose exec backend python manage.py migrate
docker compose exec backend python manage.py cargar_demo
```

Abrir http://localhost:5173. Publicación: Dokploy despliega `compose.produccion.yml` con cada push a `main` (dominio y HTTPS en Dokploy, variables de `.env.example` en su pestaña Environment; ver el encabezado del archivo). En un servidor propio sin Dokploy: `docker compose -f compose.produccion.yml -f compose.produccion.puertos.yml up -d --build` (puerto 80, gunicorn, migraciones automáticas). El servicio `programador` ejecuta `python manage.py tareas_diarias` (vencimiento automático de documentos y avisos por correo de los que vencen en 15 días a quien creó la tarea que los exige; usa el SMTP de `.env`) al iniciar y cada día a las 06:00, hora de Chile, sin cron en el servidor.

Sin backend, el frontend también funciona solo con datos de prueba: `cd frontend && npm install && npm run dev`.

## Cuentas de demostración (datos ficticios)

Contraseña: la de `CLAVE_DEMO` en `backend/usuarios/management/commands/cargar_demo.py`.

Se ingresa solo con correo y contraseña.

| Rol (pauta SC-PAU-APP-01) | Correo |
|---|---|
| Super administrador | `admin@santi-demo.test` |
| Administrador del cliente (empresa A) | `gerente@montajes-demo.test` |
| Supervisor | `supervisor@montajes-demo.test` |
| Prevencionista (**en las dos empresas**: al entrar elige cuál) | `prevencion@montajes-demo.test` |
| Trabajador | `trabajador@montajes-demo.test` |
| Revisor / mandante | `revisor@montajes-demo.test` |
| Administrador del cliente (empresa B) | `gerente@norte-demo.test` |

**Varias empresas:** si una persona tiene cuenta en más de una empresa, al ingresar elige a cuál entrar y después puede cambiar desde el menú sin volver a escribir la contraseña.

**Usuarios nuevos:** si el administrador no indica contraseña, la cuenta parte con la clave `1234` y en su primer ingreso debe elegir una propia (mínimo 8 caracteres, con letras y números).

## Pruebas

```bash
cd backend && python manage.py test usuarios operacion     # 378 pruebas
cd frontend && npm test                                    # 257 pruebas · casos CP por requerimiento
```

Evidencias en `docs/pruebas/evidencias/`: ejecución y cobertura del backend, y la prueba de integración de punta a punta (`integracion_frontend_backend.txt`, 18 de 18 flujos correctos con el frontend conectado a Django).

## Cambios respecto del avance 2 (29-11-2026)

- **Roles de la pauta de Cintia:** Super administrador, Administrador del cliente, Supervisor, Prevencionista, Trabajador y Revisor. Gerente PYME y Encargado RRHH pasan a Administrador del cliente; Supervisor de faena a Supervisor; se crea Revisor; se eliminan Profesional y Usuario (migración 0011).
- **Clave inicial `1234`** con cambio obligatorio (`/api/auth/cambiar-clave/`).
- **Ingreso sin RUT:** correo y contraseña; después de autenticarse confirma la empresa en una pantalla aparte (si tiene varias, elige) y puede cambiarla desde el menú.
- **No conformidades con la EA1 corregidas** (antes documentadas como `expectedFailure`): clave con letras y números, 10 MB por archivo, 50 archivos por carga, prevencionista y revisor consultan documentos. También se corrigió el defecto d02 (los roles no existían en una base nueva).
- **App `operacion`:** servicios y nómina, carpetas base de la pauta, documentos con vencimiento y observaciones del revisor (RF_07), formatos configurables con versiones (RF_08), registros revalidados en el servidor con firma y fotos (RF_10, RF_12).
- **Inspección de área (`SC-PRP-INS-01`, HR-15):** publicada con **preguntas provisorias, de prueba** (área, tipo de inspección, 13 condiciones Sí/No/N.A., medidas correctivas, fotos y firma), mientras la clienta entrega las definitivas. Para reemplazarlas no hay que programar: en Formatos se edita y se guarda una versión nueva (los registros hechos conservan la suya). La migración 0019 la publica en bases existentes solo si seguía sin configurar.
- **Capacitaciones (RF_09):** el prevencionista define el contenido, la prueba de selección múltiple y el puntaje mínimo (HR-37). El supervisor registra la realización en faena con los asistentes, cada trabajador responde la prueba desde su cuenta y, bajo el mínimo, queda una reinducción pendiente (HR-38). Firman quien la realizó y cada trabajador, y queda un PDF por trabajador en la carpeta "Capacitación" (HR-39).
- **Negativa a realizar una tarea (RF_15):** el trabajador registra la propia, o el supervisor la de un trabajador de sus faenas, con la tarea, el riesgo, la fecha, la hora y respaldos opcionales. Se avisa de inmediato a los prevencionistas, en la app y por correo si hay SMTP (HR-40). El prevencionista registra la evaluación y la resolución, firman él y el trabajador (en el momento o después), y el PDF queda en "Incidentes y hallazgos" (HR-41).
- **Frontend actual** (el que se presentó a la clienta el 23-11) reemplaza al anterior y queda conectado al backend.

## Estructura

```
backend/   config/ (ajustes y rutas) · usuarios/ (cuentas, empresas, estructura documental) · operacion/ (terreno)
frontend/  src/pages · src/components · src/api (mock y adaptador HTTP) · src/utils (reglas puras)
docs/      CONTRATO_API.md · FIRMA_CANVAS.md · pruebas/
```
