# SantiApp

Prototipo académico de aplicación web.

## Tecnologías
- React + TypeScript
- Django REST Framework
- PostgreSQL
- Docker Compose

## Entorno
Servidor Ubuntu doméstico.
Desarrollo remoto mediante VS Code y SSH.

## Cómo levantar el proyecto en local

Requisitos: Docker Desktop y el archivo `.env` en la raíz del proyecto
(`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DJANGO_SECRET_KEY`).

```bash
docker compose up -d --build
docker compose exec backend python manage.py migrate
docker compose exec backend python manage.py cargar_demo
```

Abrir http://localhost:5173

Ejecutar las pruebas con cobertura:

```bash
docker compose exec backend sh -c "coverage run --source=usuarios,config manage.py test usuarios && coverage report --omit='*/migrations/*,*/test*'"
```

## Cuentas de demostración (datos ficticios)

El comando `cargar_demo` crea dos empresas ficticias, sus carpetas y una cuenta
por rol. Todas usan la contraseña definida en `CLAVE_DEMO`, dentro de
`backend/usuarios/management/commands/cargar_demo.py`.

| Rol | Inicio de sesión | RUT empresa |
|---|---|---|
| Administrador Santi Consultores | usuario `admin_santi` | (vacío) |
| Gerente PYME (empresa A) | `gerente@montajes-demo.test` | 76.111.222-8 |
| Encargado RRHH (empresa A) | `rrhh@montajes-demo.test` | 76.111.222-8 |
| Prevencionista (empresa A) | `prevencion@montajes-demo.test` | 76.111.222-8 |
| Supervisor de faena (empresa A) | `supervisor@montajes-demo.test` | 76.111.222-8 |
| Trabajador (empresa A) | `trabajador@montajes-demo.test` | 76.111.222-8 |
| Gerente PYME (empresa B) | `gerente@norte-demo.test` | 77.333.444-7 |

## Sesión (RNF_04)

- El token de acceso dura 15 minutos y el navegador lo renueva automáticamente.
- La sesión se cierra tras 30 minutos sin actividad.
