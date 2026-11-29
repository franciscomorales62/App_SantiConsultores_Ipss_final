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

## Cómo levantar el proyecto

Requisitos: Docker Desktop. Copiar `.env.example` a `.env` y completar las claves.

```bash
docker compose up -d --build
docker compose exec backend python manage.py migrate
docker compose exec backend python manage.py cargar_demo
```

Abrir http://localhost:5173. Para publicar en un servidor: `docker compose -f compose.produccion.yml up -d --build` (puerto 80, gunicorn, migraciones automáticas).

Sin backend, el frontend también funciona solo con datos de prueba: `cd frontend && npm install && npm run dev`.

## Cuentas de demostración (datos ficticios)

Contraseña: la de `CLAVE_DEMO` en `backend/usuarios/management/commands/cargar_demo.py`.

| Rol (pauta SC-PAU-APP-01) | Correo | RUT empresa |
|---|---|---|
| Super administrador | `admin@santi-demo.test` | (vacío) |
| Administrador del cliente (empresa A) | `gerente@montajes-demo.test` | 76.111.222-8 |
| Supervisor | `supervisor@montajes-demo.test` | 76.111.222-8 |
| Prevencionista | `prevencion@montajes-demo.test` | 76.111.222-8 |
| Trabajador | `trabajador@montajes-demo.test` | 76.111.222-8 |
| Revisor / mandante | `revisor@montajes-demo.test` | 76.111.222-8 |
| Administrador del cliente (empresa B) | `gerente@norte-demo.test` | 77.333.444-7 |

**Usuarios nuevos:** si el administrador no indica contraseña, la cuenta parte con la clave `1234` y en su primer ingreso debe elegir una propia (mínimo 8 caracteres, con letras y números).

## Pruebas

```bash
cd backend && python manage.py test usuarios operacion     # 174 pruebas · cobertura 92 %
cd frontend && npm test                                    # 164 pruebas · casos CP por requerimiento
```

Evidencias en `docs/pruebas/evidencias/`: ejecución y cobertura del backend, y la prueba de integración de punta a punta (`integracion_frontend_backend.txt`, 15 de 15 flujos correctos con el frontend conectado a Django).

## Cambios respecto del avance 2 (29-11-2026)

- **Roles de la pauta de Cintia:** Super administrador, Administrador del cliente, Supervisor, Prevencionista, Trabajador y Revisor. Gerente PYME y Encargado RRHH pasan a Administrador del cliente; Supervisor de faena a Supervisor; se crea Revisor; se eliminan Profesional y Usuario (migración 0011).
- **Clave inicial `1234`** con cambio obligatorio (`/api/auth/cambiar-clave/`).
- **No conformidades con la EA1 corregidas** (antes documentadas como `expectedFailure`): clave con letras y números, 10 MB por archivo, 50 archivos por carga, prevencionista y revisor consultan documentos. También se corrigió el defecto d02 (los roles no existían en una base nueva).
- **App `operacion`:** servicios y nómina, carpetas base de la pauta, documentos con vencimiento y observaciones del revisor (RF_07), formatos configurables con versiones (RF_08), registros revalidados en el servidor con firma y fotos (RF_10, RF_12).
- **Frontend actual** (el que se presentó a la clienta el 23-11) reemplaza al anterior y queda conectado al backend.

## Estructura

```
backend/   config/ (ajustes y rutas) · usuarios/ (cuentas, empresas, estructura documental) · operacion/ (terreno)
frontend/  src/pages · src/components · src/api (mock y adaptador HTTP) · src/utils (reglas puras)
docs/      CONTRATO_API.md · pruebas/
```
