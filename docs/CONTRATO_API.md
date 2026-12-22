# Contrato de API entre frontend y backend · SantiApp

Versión del contrato: **2.27** (21-12-2026) · **implementado y verificado** en el backend de este repositorio

Este documento es el acuerdo entre el frontend (React + TypeScript) y el backend (Django REST Framework).
Si alguna de las dos partes necesita cambiar algo de lo que aquí se describe, se actualiza este archivo **antes** de programar, se sube la versión del contrato y se avisa al equipo.

Fuentes de verdad:
- **Frontend:** tipos en `frontend/src/types/index.ts`, interfaz `ApiService` en `frontend/src/api/types.ts` y adaptador `frontend/src/api/httpApi.ts` (sus pruebas, `httpApi.test.ts`, verifican rutas, métodos y traducción de campos).
- **Backend:** app `usuarios` (autenticación, empresas, usuarios, estructura documental) y app `operacion` (`backend/operacion/api.py`: carpetas, documentos, formatos, registros, servicios y nómina). Sus pruebas: `manage.py test usuarios operacion`.
- **Verificación de punta a punta:** el frontend se ejecutó con `VITE_USE_MOCK=false` contra Django y PostgreSQL y se recorrieron los flujos de la sección 6.

---

## 1. Reglas generales

| Tema | Regla |
|---|---|
| URL base | `/api` (en desarrollo, Vite redirige `/api` a `http://127.0.0.1:8000`). En producción se configura con `VITE_API_URL`. |
| Formato | JSON en UTF-8. Encabezado `Content-Type: application/json`. |
| Nombres de campo | `snake_case`. Autenticación, empresas y usuarios conservan los nombres de Django (`email`, `first_name`, `is_active`, `razon_social`…); el adaptador del frontend los traduce (sección 5.1–5.2). El resto usa los nombres del frontend. |
| Fechas | Fecha sola: `AAAA-MM-DD`. Fecha y hora: ISO 8601 con zona (`2026-11-15T10:00:00Z`). Hora sola: `HH:MM`. |
| Identificadores | Números enteros (`id`). Los códigos de formato son texto con el patrón `SC-(PRP\|RRHH\|OPE\|ADM)-XXX-NN`. |
| Autenticación | JWT (`djangorestframework-simplejwt`). Todas las rutas, salvo login, renovación, cierre de sesión y recuperación de clave, exigen `Authorization: Bearer <access>`. El token de acceso dura 15 minutos; el frontend lo renueva con `POST /api/auth/refresh/` ante un 401. |
| Errores | Código HTTP adecuado y cuerpo de DRF: `{"detail": "mensaje"}` o errores por campo `{"rut": ["mensaje"]}`. El frontend muestra `detail` o el primer mensaje de campo, por eso deben venir en español. |
| Respuesta vacía | `204 No Content` sin cuerpo. |
| Listas | Arreglo JSON simple, sin paginación en esta versión. |
| CORS | No se usa: frontend y API comparten dominio (Vite en desarrollo y nginx en publicación reenvían `/api` a Django). |

### Códigos HTTP que el frontend espera

| Código | Cuándo |
|---|---|
| 200 / 201 | Operación correcta (201 al crear). |
| 204 | Correcta y sin contenido (recuperar clave). |
| 400 | Datos inválidos: RUT, código de formato, campos obligatorios, motivo de rechazo vacío, etc. |
| 401 | Sin token, token vencido o credenciales incorrectas. |
| 403 | El rol no tiene permiso o el recurso es de otra empresa. |
| 404 | El recurso no existe. |

---

## 2. Reglas que el backend DEBE cumplir (no basta con el frontend)

El frontend ya aplica estas reglas para dar una buena experiencia, pero **se pueden saltar desde el navegador**, así que el backend también las tiene que hacer cumplir:

1. **Aislamiento por empresa (RNF_02).** Todo lo que se lista o modifica se filtra por la empresa del usuario del token. Solo `SUPER_ADMIN` ve todas las empresas. El frontend nunca envía el usuario: el backend lo obtiene del token.
2. **Permisos por rol (RF_02).** La matriz de la sección 4 se valida en cada endpoint.
3. **Revalidación de registros.** Al recibir un registro, el backend vuelve a validar los valores contra la **versión del formato** indicada (obligatorios, rangos, mínimo de fotos y de filas, regla "si es No, exigir foto y observación"). Las reglas están en `src/utils/validacion.ts` y deben replicarse en Python.
4. **Versiones inmutables.** Una versión de formato nunca se modifica ni se borra. Guardar cambios crea la versión N+1. Los registros guardan el número de versión con que se llenaron.
5. **La ficha técnica no toca estado ni versiones.** `PATCH /formatos/{id}/` solo actualiza los campos de la ficha (sección 5.4). El estado cambia solo por `/estado/` y las versiones solo por `/versiones/`.
6. **Datos automáticos.** El backend registra su propia fecha y hora de recepción además de las que envía el dispositivo, para auditoría.
7. **Contraseñas y secretos.** Nunca viajan en la URL ni se devuelven en respuestas.

---

## 3. Valores fijos (enumeraciones)

| Campo | Valores |
|---|---|
| `rol` | `SUPER_ADMIN`, `ADMIN_CLIENTE`, `SUPERVISOR`, `PREVENCIONISTA`, `TRABAJADOR`, `REVISOR`. En Django son grupos: Super administrador, Administrador del cliente, Supervisor, Prevencionista, Trabajador, Revisor (migración 0011). |
| `departamento` | `PRP`, `RRHH`, `OPE`, `ADM` (en `usuarios.Departamento`: `PREVENCION`, `RRHH`, `OPERACIONES`, `ADMINISTRACION`; la app `operacion` traduce). |
| `tipo` de campo | `texto`, `texto_largo`, `numero`, `fecha`, `hora`, `lista`, `sna`, `checklist`, `foto`, `firma`, `adjunto`, `trabajador`, `tabla`, `escaneo` |
| `origen` de documento | `CARGA`, `ESCANEO`, `FORMATO` |
| `captura` | `F` (formulario), `E` (escaneo), `Fo` (foto), `Fi` (firma) |
| `frecuencia` | `DIARIA`, `SEMANAL`, `MENSUAL`, `POR_EVENTO`, `POR_TAREA`, `POR_INGRESO`, `POR_SERVICIO`, `SEGUN_PROGRAMA` |
| `estado` de formato | `SIN_CONFIGURAR`, `BORRADOR`, `PUBLICADO`, `PAUSADO`, `RETIRADO` |
| `estado` de registro | `ENVIADO`, `APROBADO`, `RECHAZADO` |
| `estado` de documento (HR-09) | `PENDIENTE`, `VIGENTE`, `POR_VENCER`, `VENCIDO`, `RECHAZADO` |
| Respuesta Sí/No/N.A. | `SI`, `NO`, `NA` |

---

## 4. Permisos por rol

| Acción | SUPER_ADMIN | ADMIN_CLIENTE | SUPERVISOR | PREVENCIONISTA | TRABAJADOR | REVISOR |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Ver y crear clientes | ✔ | solo la propia (vía `/auth/yo/`) | | | | |
| Ver usuarios | todos | su empresa | | | | |
| Crear, versionar y publicar formatos | ✔ | | | | | |
| Crear y editar faenas (RF_13) | ✔ | su empresa | las suyas (queda asignado al crearla) | su empresa | | |
| Administrar la nómina (RF_13) | ✔ | su empresa | trabajadores de sus faenas o sin faena | su empresa | | |
| Asignar supervisores a faenas (RF_02 CA4) | ✔ | su empresa | ve, sin cambiar, los de sus faenas | su empresa | | |
| Llenar formatos publicados | | | ✔ (solo en sus faenas asignadas) | ✔ | | |
| Aprobar o rechazar registros | ✔ | ✔ | | ✔ | | |
| Ver documentos | todos | su empresa | su empresa | su empresa | solo los suyos | su empresa |
| Subir documentos escaneados | ✔ | ✔ | ✔ | ✔ | | |
| Dejar observaciones en documentos | ✔ | ✔ | | ✔ | | ✔ |
| Ver dashboard | ✔ | ✔ | ✔ | ✔ | | ✔ |
| Crear y editar capacitaciones (RF_09) | ✔ | solo consulta | solo consulta (activas) | su empresa | | |
| Registrar una capacitación realizada (RF_09) | solo consulta | solo consulta | sus faenas | su empresa | responde su prueba | |
| Registrar una negativa a realizar una tarea (RF_15) | solo consulta | solo consulta | sus faenas | solo consulta | solo la propia | |
| Evaluar y resolver una negativa (RF_15) | | | | su empresa | | |

---

## 5. Endpoints

### 5.1 Autenticación (app `usuarios`)

**`POST /api/auth/login/`**

```json
// Solicitud: solo correo y contraseña.
{ "email": "supervisor@montajes-demo.test", "password": "********" }
// 200 si la contraseña calza con una sola cuenta de esa persona
{ "access": "eyJ...", "refresh": "eyJ..." }
// 409 si la persona tiene cuenta en varias empresas con esa contraseña: el frontend muestra la lista
{ "detail": "Elige la empresa a la que quieres ingresar.", "codigo": "elegir_empresa",
  "empresas": [ { "seleccion": "76111222-8", "empresa": "Montajes Atacama Demo SpA", "rut": "76111222-8" },
                { "seleccion": "77333444-7", "empresa": "Servicios Industriales Norte Demo Ltda.", "rut": "77333444-7" } ] }
// Luego se repite el login con "rut_empresa": "<seleccion>" ("SANTI" para la cuenta interna de Santi Consultores).
// 401 { "detail": "Credenciales no válidas." }  ← mismo mensaje para cualquier dato erróneo o cuenta inactiva
// 401 { "detail": "Cuenta bloqueada temporalmente." }  ← tras 5 intentos fallidos, durante 15 minutos
```

**`GET /api/auth/yo/`** → el usuario con la forma del frontend, más su empresa:

```json
{ "id": 5, "nombre": "Sergio Supervisor", "correo": "supervisor@montajes-demo.test", "rol": "SUPERVISOR",
  "empresa_id": 1, "rut": "18444555-7", "activo": true, "debe_cambiar_clave": false,
  "empresa": { "id": 1, "razon_social": "Montajes Atacama Demo SpA", "rut": "76111222-8", "contacto": "...",
               "telefono": "", "activa": true, "fecha_creacion": "..." } }
```

**`POST /api/auth/refresh/`** `{ "refresh" }` → `{ "access", "refresh" }`. Cada refresh sirve **una sola vez**: al renovar, el usado queda en la lista negra (`BLACKLIST_AFTER_ROTATION`) y volver a usarlo da `401`. Las solicitudes que reciben `401` al mismo tiempo comparten una sola renovación en el frontend. La renovación conserva el claim `cuentas`.
**`POST /api/auth/logout/`** `{ "refresh" }` → `204` (RF_01, HR-06). Revoca ese refresh en el servidor y deja `LOGOUT` en la bitácora. No exige el token de acceso, así que la sesión se puede cerrar aunque ya haya vencido. Si el token es inválido o ya estaba revocado, responde `400 { "detail": "La sesión ya estaba cerrada o venció." }`. El token de acceso ya emitido sigue valiendo hasta que vence (15 minutos como máximo). El frontend llama a este endpoint al pulsar Salir y cierra la sesión local aunque la llamada falle.
**`POST /api/auth/cambiar-empresa/`** `{ "seleccion" }` → `{ "access", "refresh" }` de la cuenta de esa empresa, sin pedir la contraseña. Solo se permite hacia las cuentas que se verificaron con la contraseña al iniciar sesión (viajan en el token, claim `cuentas`); si no, `401`.
`/api/auth/yo/` incluye `empresas_disponibles: [{ "seleccion", "empresa", "rut", "actual" }]` para el selector "Cambiar empresa" del menú.
También incluye `servicios` (IDs de las faenas **activas** donde registra: las asignadas al SUPERVISOR; todas las de su empresa al ADMIN_CLIENTE y al PREVENCIONISTA; `[]` para los demás roles) y `servicio_id` (ese ID si hay exactamente una, si no `null`).

**Una persona, una contraseña.** Internamente cada empresa tiene su cuenta (aislamiento RNF_02), pero al cambiar la contraseña se actualizan todas las cuentas de esa persona (mismo correo) que tenían la misma clave.
**`GET /api/auth/sesion/`** → secciones visibles por rol (usado por la versión anterior del frontend).

**Clave inicial.** Un usuario creado sin contraseña queda con la clave `1234` y `debe_cambiar_clave: true`. El frontend lo envía a la pantalla "Elige tu contraseña" antes de cualquier otra.
**`POST /api/auth/cambiar-clave/`** `{ "clave_actual", "clave_nueva" }` → `204`. La nueva debe cumplir RNF_04 (8 caracteres, letras y números, no común) y ser distinta de `1234`.

**Recuperación (RF_01 CA4, HR-05):** tres endpoints públicos, sin token.
- `POST /api/auth/recuperar/` `{ "email", "rut_empresa"? }` → `202 { "detail": "Si los datos coinciden con una cuenta habilitada, recibirás un enlace por correo." }`. La respuesta es siempre la misma, exista o no la cuenta.
  - Sin `rut_empresa`, cada cuenta habilitada de la persona recibe **su propio correo**: la interna de Santi y la de cada empresa cliente activa. El asunto y el cuerpo indican la empresa (`Cuenta: <razón social>`).
  - El enlace es `<SANTIAPP_PUBLIC_URL>/#/restablecer?solicitud=…` y vence en una hora.
  - Si falta `SANTIAPP_PUBLIC_URL` o falla el SMTP, la respuesta no cambia y el error queda en el log del backend.
  - Límite de 5 solicitudes por hora por IP (`429`). Bitácora `SOLICITAR_RESTABLECER` por cuenta.
- `POST /api/auth/verificar-restablecimiento/` `{ "solicitud" }` → `204` si el enlace sirve; `400 { "detail": "El enlace es inválido o venció. Solicita uno nuevo." }` si no.
- `POST /api/auth/restablecer/` `{ "solicitud", "password" }` → `200 { "detail": "Contraseña actualizada." }`. La clave pasa por los validadores de RNF_04 (`400 { "password": [...] }`).
  - El enlace es de un solo uso: cambiar la clave lo invalida.
  - Al restablecer se desbloquea la cuenta (`IntentosAcceso` en cero) y se quita la clave inicial (`ClaveInicial`). Bitácora `RESTABLECER_CLAVE`.
- Frontend: la ruta pública `#/restablecer` verifica el enlace, pide la clave nueva dos veces y vuelve a `#/login` con un aviso.

### 5.2 Clientes, usuarios, servicios y nómina

**Empresas** (solo `SUPER_ADMIN`; un cliente obtiene la suya en `/auth/yo/`):
`GET /api/empresas/`, `POST /api/empresas/` (201), `PATCH /api/empresas/{id}/`.
Cuerpo: `{ "razon_social", "rut", "contacto", "telefono", "activa" }`. El RUT se valida (módulo 11), es único y se guarda sin puntos (`76111222-8`). El frontend traduce `razon_social→nombre`, `contacto→correo`, `activa→activo`.

**Usuarios** (`SUPER_ADMIN`: todos; `ADMIN_CLIENTE`: su empresa):
- `GET /api/usuarios/` → `[{ "id", "username", "first_name", "last_name", "email", "is_active", "roles": ["Supervisor"], "capacidades", "vinculo_empresa": { "empresa_id", "rut", ... } }]`
- `POST /api/usuarios/` `{ "username", "first_name", "last_name", "email", "rol": "Supervisor", "empresa_id", "rut" }` (201). Sin `password` → clave inicial `1234`.
- `PATCH /api/usuarios/{id}/` mismos campos + `is_active` (desactivar = `false`; no se borra).
- Reglas: RUT de la persona válido; RUT y correo únicos dentro de la empresa; el `ADMIN_CLIENTE` solo asigna Supervisor, Prevencionista, Trabajador y Revisor (no escala privilegios); nadie se desactiva a sí mismo.

**`GET /api/servicios/`** → `[{ "id", "empresa_id", "nombre", "mandante", "lugar", "fecha_inicio", "fecha_termino", "activa", "puede_editar" }]` (de su empresa; al SUPERVISOR, solo sus faenas asignadas). `puede_editar` indica si la cuenta en sesión puede modificar esa faena.
- `POST /api/servicios/` `{ "empresa_id", "nombre", "mandante", "lugar", "fecha_inicio", "fecha_termino" }` (201). Todos obligatorios; término ≥ inicio; textos de hasta 180 caracteres. Roles: SUPER_ADMIN, ADMIN_CLIENTE, PREVENCIONISTA y SUPERVISOR. Si la crea un supervisor, queda asignado a ella. Bitácora `CREAR faena`.
- `PATCH /api/servicios/{id}/` cualquiera de los campos anteriores (salvo `empresa_id`) y `activa` (booleano). Una faena no se borra: `activa: false` la desactiva y desde ese momento no recibe registros (`400` al enviar un registro). El supervisor solo edita las faenas que tiene asignadas (`403`). Faena de otra empresa: `404`. Bitácora `EDITAR`, `ACTIVAR` o `DESACTIVAR faena`.
**`GET /api/servicios/{id}/supervisores/`** → `[{ "id", "nombre", "correo", "asignado" }]`: los usuarios SUPERVISOR activos de la empresa de la faena (más los ya asignados aunque estén desactivados) y si están asignados. Lo consultan SUPER_ADMIN, ADMIN_CLIENTE y PREVENCIONISTA; el SUPERVISOR, solo para sus faenas (`403` en otra). Faena de otra empresa: `404`.
- `PUT /api/servicios/{id}/supervisores/` `{ "usuario_ids": [3, 8] }` fija la lista completa de supervisores asignados y responde la lista actualizada. Solo SUPER_ADMIN, ADMIN_CLIENTE y PREVENCIONISTA (`403` para el resto, también para el supervisor). Cada ID debe ser un supervisor de la empresa de la faena (`400` si no). Bitácora `ASIGNAR` o `DESASIGNAR faena` por cada supervisor que entra o sale. El supervisor que crea una faena queda asignado a ella (ver `POST /api/servicios/`).
**`GET /api/trabajadores/?servicio={id}`** → `[{ "id", "empresa_id", "servicio_id", "nombre", "rut", "cargo", "activo", "puede_editar" }]`. Solo trabajadores activos (son los que se ofrecen al llenar formatos); `?todos=1` incluye a los desactivados. `servicio_id` puede ser `null` (trabajador sin faena). El SUPERVISOR recibe los trabajadores de sus faenas y los que no tienen faena. El rol TRABAJADOR recibe `[]`.
- `POST /api/trabajadores/` `{ "empresa_id", "nombre", "rut", "cargo", "servicio_id" }` (201). Nombre y RUT obligatorios; el RUT se valida (dígito verificador) y se guarda normalizado (`12345678-5`); RUT único dentro de la empresa. La faena debe ser de la misma empresa y estar activa. El supervisor debe indicar una de sus faenas (`403` si es otra). Bitácora `CREAR trabajador`.
- `PATCH /api/trabajadores/{id}/` cualquiera de los campos anteriores (salvo `empresa_id`) y `activo` (booleano). Un trabajador no se borra: `activo: false` lo desactiva. Cambiar `servicio_id` registra `ASIGNAR_FAENA` en la bitácora y ajusta sus documentos requeridos (HR-11, abajo); otros cambios, `EDITAR`, `ACTIVAR` o `DESACTIVAR trabajador`. Trabajador de otra empresa: `404`.
- Un registro (`POST /api/registros/`) no acepta trabajadores desactivados.

### 5.3 Carpetas y documentos

**`GET /api/carpetas/?empresa={id}`** → `[{ "id": 1, "departamento": "PRP", "nombre": "Charlas y difusión", "orden": 1, "empresa_id": null }]`
Devuelve las carpetas de esa empresa: las de la estructura base (`empresa_id: null`) y las propias. **Sin `?empresa`** devuelve la estructura base de la pauta (17 carpetas), que usa el constructor de formatos como `carpeta_id`.

**`POST /api/carpetas/`** `{ "empresa_id", "departamento", "nombre" }` (201) · **`PATCH /api/carpetas/{id}/`** `{ "nombre", "empresa_id" }` · **`DELETE /api/carpetas/{id}/?empresa={id}`** (204) · RF_05
Reglas: nombre único por departamento y empresa; renombrar actualiza la carpeta de sus documentos; solo se elimina vacía (`409` si tiene documentos). Las carpetas base solo las modifica `SUPER_ADMIN`; las propias, también el `ADMIN_CLIENTE` de esa empresa.

**`GET /api/documentos/?empresa={id}`** · **`GET /api/documentos/{id}/descargar/`** (archivo privado, exige token; `archivos` del documento trae esta ruta)

```json
[{ "id": 2, "empresa_id": 1, "nombre": "Examen preocupacional", "departamento": "PRP",
   "carpeta": "Capacitación", "trabajador": "Pedro Rojas",
   "fecha_carga": "2026-04-29", "fecha_vencimiento": "2026-11-30", "obligatorio": true,
   "estado": "POR_VENCER", "validacion": null, "motivo_rechazo": null }]
```

`estado`, `validacion` y `motivo_rechazo` los calcula el servidor (HR-09, ver "Estado del documento"). Campos opcionales: `origen`, `tipo` (etiqueta), `tipo_documento_id` (tipo del catálogo, HR-07), `servicio_id` y `servicio` (faena, o `null` si es de la empresa), `trabajadores` (`[{ "id", "nombre" }]` de la nómina, HR-08), `nombre_original`, `tamano_bytes`, `archivos` (arreglo) y `observaciones` (ver abajo).

**`POST /api/documentos/carga-masiva/`** · RF_06 · `multipart/form-data` (campos `empresa_id`, `carpeta_id`, `tipo_id` (obligatorio, del catálogo), `fecha_vencimiento`, `servicio_id` y `trabajadores` (opcionales; en multipart, un campo `trabajadores` por ID) y uno o más `archivos`). También acepta el JSON de abajo con archivos en base64.

```json
// Solicitud
{ "empresa_id": 1, "carpeta_id": 3, "tipo_id": 4, "fecha_vencimiento": null,
  "archivos": [{ "nombre": "f30.pdf", "tipo_mime": "application/pdf", "tamano": 48213, "contenido": "data:application/pdf;base64,..." }] }
// 200
{ "recibidos": 3, "guardados": [/* Documento */], "rechazados": [{ "archivo": "foto.pdf", "motivo": "El contenido no corresponde a un archivo .pdf" }] }
```

Límites: **50 archivos por carga** y **10 MB por archivo**; tipos PDF, JPG, PNG, DOCX y XLSX, validados por extensión **y por firma de contenido** (magic bytes). Los válidos se guardan aunque otros se rechacen. `400` si no llega ningún archivo, son más de 50 o ninguno es válido; `403` rol sin permiso o empresa ajena.

**`POST /api/documentos/`** · subir un documento en papel escaneado (captura E):

```json
{ "empresa_id": 1, "nombre": "Anexo de contrato", "departamento": "RRHH", "carpeta": "Carpeta de ingreso",
  "trabajador": "Carlos Soto", "fecha_vencimiento": "2027-06-30", "obligatorio": true,
  "archivos": ["data:application/pdf;base64,...", "anexo.pdf"] }
```

Acepta además `tipo_id` (opcional, del catálogo). Respuesta `201`: el `Documento` con `origen: "ESCANEO"` y `fecha_carga` de hoy; su `tipo` es el nombre del tipo elegido, o `"Escaneo"` si no se eligió. Errores: `400` sin nombre, sin carpeta o sin archivos; `403` si el rol no puede subir o la empresa no es la suya.

**Faena y trabajadores del documento (RF_05 CA3 y CA4, HR-08)**
- **Carga:** la carga masiva y el escaneo aceptan `servicio_id` (o `null`: documento de la empresa) y `trabajadores` (lista de IDs de la nómina). En la carga masiva se aplican a todo el lote.
  - La faena y los trabajadores deben ser de la empresa del documento (`400 "La faena no pertenece a la empresa"` / `"Los trabajadores deben ser de la nómina de la empresa"`). Se aceptan faenas y trabajadores desactivados: el archivo guarda también lo de faenas cerradas.
  - El SUPERVISOR carga siempre en una de sus faenas: sin faena, `400 "Elige una de tus faenas para el documento"`; otra faena, `403`.
  - Con trabajadores, `trabajador` (texto) muestra sus nombres separados por coma.
  - El documento de un registro de formato toma la faena y los trabajadores del registro.
- **Búsqueda:** `GET /api/documentos/` acepta además `?servicio={id}` (o `?servicio=sin` para los de la empresa), `?trabajador_id={id}` y `?estado=` (HR-09, abajo). Un valor no válido da `400`.
- **Alcance:** el SUPERVISOR ve los documentos de sus faenas y los de la empresa sin faena, en `/api/documentos/`, la descarga y `/api/alertas/`.
- **Migración `0017` (backfill):** enlaza el texto `trabajador` con la nómina de la empresa cuando el nombre coincide (sin distinguir mayúsculas ni espacios) con **un solo** trabajador; con homónimos no se enlaza. Los documentos de registros toman la faena y los trabajadores del registro. El texto se conserva.

**Estado del documento (RF_07 CA3, CA4, CA6-CA8 y CA10, HR-09)**
- Un solo cálculo, en el servidor (`operacion/estados.py`); el estado se **guarda** en el documento y sale en todas las respuestas como `estado`:
  - `RECHAZADO`: se rechazó el documento o el registro de formato que lo generó. No cuenta como vigente. `motivo_rechazo` trae el motivo.
  - `PENDIENTE`: espera validación (su tipo tenía `requiere_aprobacion` al cargarlo) o viene de un registro `ENVIADO`.
  - Por fecha: `VENCIDO` si `fecha_vencimiento` es anterior a hoy; `POR_VENCER` si vence dentro de **15 días**; `VIGENTE` en el resto. Sin `fecha_vencimiento` nunca vence (CA10).
- Se recalcula en cada carga, aprobación o rechazo. El paso del tiempo se aplica al leer documentos, alertas e historial, y cada día con el comando `tareas_diarias` (HR-10).
- `validacion`: `null` (no la requiere), `POR_VALIDAR`, `APROBADO` o `RECHAZADO`. La exigencia queda fijada **al cargar**: activar `requiere_aprobacion` en un tipo no cambia los documentos ya cargados.
- **Búsqueda (CA6):** `?estado=PENDIENTE|VIGENTE|POR_VENCER|VENCIDO|RECHAZADO`, o varios separados por coma (`?estado=VENCIDO,POR_VENCER`).
- **`POST /api/documentos/{id}/validacion/`** `{ "estado": "APROBADO" | "RECHAZADO", "motivo": "texto" }` → `Documento`.
  - Mismos roles que validan registros: SUPER_ADMIN, ADMIN_CLIENTE y PREVENCIONISTA (`403` para el resto). `404` si el documento no es visible para el usuario.
  - `400` estado no válido o rechazo sin motivo. `409 "El documento no espera validación"` si no la requiere o ya se validó; `409 "Este documento se valida desde su registro"` para los documentos de un registro.
  - Bitácora `APROBADO` o `RECHAZADO documento`.
- **Migración `0019` (backfill):** calcula el estado de los documentos existentes (los de registros según el registro, con el motivo del rechazo). Ningún documento ya cargado queda esperando aprobación.

**Documentos requeridos por trabajador (RF_07 CA2, CA3 y CA6, HR-11)**
- A cada trabajador **activo con faena** se le exigen los tipos activos con `por_trabajador`:
  - los de la base legal (`base_legal`);
  - más los de los requisitos activos de su empresa cuyo `mandante` coincide con el de la faena (sin distinguir mayúsculas ni espacios).
- **Cuándo se generan:** solo se agregan, al asignar o cambiar la faena, al reactivar al trabajador, al cambiar el mandante de la faena, al crear un requisito y al crear o editar un tipo con `por_trabajador`. Al cambiar o quitar la faena se borran los de la faena anterior. Si un tipo deja de ser activo o `por_trabajador`, las listas lo ocultan.
- **Cómo se cumplen:** cada requerido toma el documento de su tipo asociado al trabajador (`trabajadores` del documento, HR-08), de cualquier faena o sin faena. Se elige el mejor por estado (`VIGENTE` o `POR_VENCER`, luego `PENDIENTE`, `VENCIDO` y `RECHAZADO`) y, a igualdad, el más reciente. Su `estado` es el del documento. **Sin documento queda `PENDIENTE`** (CA3).
- **`GET /api/trabajadores/{id}/requeridos/`** → `[{ "id", "trabajador_id", "trabajador", "servicio_id", "servicio", "tipo_id", "tipo", "departamento", "estado", "documento_id", "documento", "fecha_vencimiento" }]`.
  - Mismas reglas que la nómina: el SUPERVISOR ve a los de sus faenas y a los sin faena. El TRABAJADOR ve solo su propia ficha. `404` si no es visible.
- **`GET /api/servicios/{id}/requeridos/`** → la misma forma, para la nómina activa de la faena. `403` para el TRABAJADOR; `404` si la faena no es visible (otra empresa, o un supervisor no asignado).
- Ambos aceptan `?estado=` con uno o varios estados separados por coma (CA6); un valor no válido da `400`. `documento`, `documento_id` y `fecha_vencimiento` son `null` si falta el documento.

**Historial de estados del documento (RF_07 CA9, HR-10)**
- **`GET /api/documentos/{id}/historial/`** → `[{ "id", "fecha", "estado_anterior", "estado_nuevo", "usuario", "proceso" }]`, del más reciente al más antiguo.
  - Lo ve quien ve el documento (mismas reglas que `GET /api/documentos/`, incluido el trabajador). `404` si no es visible.
  - `fecha`: ISO 8601 con zona. `estado_anterior` es `null` en la primera fila (el estado al cargar). `usuario` es el nombre de quien provocó el cambio, o `null` si fue un proceso.
  - `proceso`: `carga`, `envío de registro`, `aprobación`, `rechazo`, `aprobación del registro`, `rechazo del registro`, `vencimiento automático` (paso del tiempo, sin usuario) o `estado al activar el historial` (documentos que ya existían al aplicar la migración `operacion 0011`).
- Solo se escribe una fila cuando el estado cambia (y al cargar). El historial es **inmodificable**: el ORM lo bloquea y un trigger de PostgreSQL rechaza `UPDATE` y `DELETE`, como en la bitácora.
- **Tareas diarias:** `python manage.py tareas_diarias [--fecha AAAA-MM-DD]` aplica el vencimiento automático. En producción la ejecuta el servicio `programador` de `compose.produccion.yml` al iniciar y cada día a las 06:00 (America/Santiago).

**Catálogo de tipos de documento (RF_07 CA1, HR-07)**
- **`GET /api/tipos-documento/`** → `[{ "id", "nombre", "departamento", "obligatorio", "vigencia_dias", "base_legal", "por_trabajador", "requiere_aprobacion", "activo" }]`.
  - `por_trabajador` (HR-11): el tipo se exige a cada trabajador asignado a una faena (examen, licencia…). Si es `false`, es un documento de la empresa (F30, póliza…). Al crear, `false` si no se envía.
  - El catálogo es global, común a todas las empresas, y lo lee cualquier usuario autenticado.
  - Solo devuelve los tipos activos. `?todos=1` incluye los desactivados, pero solo para SUPER_ADMIN.
  - `departamento` usa los códigos de la pauta (`PRP`, `RRHH`, `OPE`, `ADM`) o `null`.
- **`POST /api/tipos-documento/`** (201) y **`PATCH /api/tipos-documento/{id}/`**: solo SUPER_ADMIN (`403` para el resto).
  - El nombre es único sin distinguir mayúsculas. `vigencia_dias` va entre 1 y 3650, o `null`.
  - Un tipo no se borra: `activo: false` lo desactiva.
  - Bitácora `CREAR`, `EDITAR`, `ACTIVAR` o `DESACTIVAR tipo_documento`.
- **Uso del tipo en documentos, requisitos y formatos:**
  - Las cargas y los requisitos nuevos aceptan solo tipos activos (`400 "El tipo de documento no existe o está desactivado"`).
  - **Vencimiento por vigencia:** si un documento llega sin `fecha_vencimiento` y su tipo tiene `vigencia_dias`, vence en `fecha_documento + vigencia_dias`. Vale para la carga masiva, el escaneo y el documento de un registro de formato.
  - **Formatos:** la ficha técnica acepta `tipo_documento_id` (o `null`). El documento de un registro de ese formato lleva ese tipo.

**Requisitos por mandante (RF_07):**
- **`GET /api/requisitos/`** → `[{ "id", "empresa_id", "mandante", "nombre", "tipo_documento", "tipo_id", "dias_aviso", "activo", "estado", "documento_id", "fecha_vencimiento" }]`.
  - `tipo_documento` es el nombre del tipo.
  - `estado` sale del documento de la empresa **con ese `tipo_id`** que vence más tarde. El cruce es por la FK y ya no por texto (HR-07).
  - HR-09: cuentan solo los documentos `VIGENTE`, `POR_VENCER` o `VENCIDO` (un registro, solo si está aprobado); el "por vencer" usa los `dias_aviso` del requisito. Si solo hay documentos `PENDIENTE`, el requisito queda `PENDIENTE`; sin ninguno, `FALTA`.
- **`POST /api/requisitos/`** `{ "empresa_id", "mandante", "nombre", "tipo_id", "dias_aviso" }` (201): SUPER_ADMIN o ADMIN_CLIENTE. `dias_aviso` vale 15 si no se envía (HR-09).
  - `tipo_id` es obligatorio y viene del catálogo. El texto libre se rechaza (`400 "Elige el tipo de documento del catálogo"`).
  - Un mandante exige cada tipo una sola vez entre los requisitos activos. Un requisito desactivado (`DELETE /api/requisitos/{id}/`) se puede volver a crear.
- **Migración `0009` (backfill):**
  - crea un tipo por cada texto distinto de los requisitos y documentos existentes, sin distinguir mayúsculas ni espacios;
  - omite `Escaneo` y `Registro`, que eran etiquetas de origen;
  - enlaza los registros existentes con su tipo;
  - si un mandante exigía dos veces el mismo tipo, deja activo el requisito más antiguo.

**`POST /api/documentos/{id}/observaciones/`** · el revisor deja un comentario condicionante (pedido por la clienta el 23-11-2026):

```json
// Solicitud
{ "texto": "Falta firma del trabajador en la hoja 2", "actualizar_hasta": "2026-12-15" }
// 201 → el Documento con su arreglo "observaciones":
{ "id": 1, "autor": "Revisor Mandante", "rol": "REVISOR", "texto": "...",
  "fecha": "2026-11-29T14:00:00Z", "actualizar_hasta": "2026-12-15" }
```

`actualizar_hasta` es opcional. Errores: `400` texto vacío, `403` rol sin permiso, `404` documento inexistente o de otra empresa. El estado lo calcula el servidor (HR-09). Si el usuario es `TRABAJADOR`, solo se devuelven sus documentos (RF_02 CA3, HR-04). Su cuenta se vincula con su **ficha de nómina** por el RUT de su vínculo con la empresa. Ve:
- los documentos asociados a su ficha (`Documento.trabajadores`, HR-08);
- los documentos de los registros donde participa (asistentes, firmantes…), por la relación `Registro.trabajadores`.

El texto `trabajador` ya no da acceso: un homónimo nunca ve documentos ajenos.

Una cuenta sin ficha de nómina recibe `[]`. `GET /api/documentos/{id}/descargar/` sigue el mismo alcance (`404` para el resto), y `/api/registros/` sigue respondiendo `403` al TRABAJADOR.

### 5.4 Formatos (constructor)

Objeto `Formato`:

```json
{
  "id": 1, "codigo": "SC-PRP-CHA-01", "codigo_ref": "REG. CHARLA", "nombre": "Charla diaria de 5 minutos",
  "departamento": "PRP", "carpeta_id": 1, "ola": 1, "captura": ["F", "Fi", "Fo"],
  "frecuencia": "DIARIA", "hora_limite": "09:00",
  "llena": "Supervisor", "firma": "1° cada asistente · 2° supervisor",
  "valida": "Prevencionista", "evidencia": "1 foto grupal",
  "estado": "PUBLICADO",
  "versiones": [
    { "version": 1, "fecha": "2026-11-10T09:00:00Z", "autor": "Santi Consultores", "campos": [ /* Campo[] */ ] }
  ]
}
```

Objeto `Campo` (la configuración de cada versión se guarda tal cual, por ejemplo en un `JSONField` de PostgreSQL, así un formato nuevo no necesita migraciones):

```json
{
  "id": "verificacion", "etiqueta": "Verificación del equipo", "tipo": "sna", "obligatorio": true,
  "ayuda": "Ítem ★ en NO: el equipo queda fuera de servicio.",
  "items": ["Guarda de protección instalada", "Cable sin cortes"],
  "criticos": ["Guarda de protección instalada"],
  "no_exige_evidencia": true
}
```

| Propiedad | Aplica a | Significado |
|---|---|---|
| `opciones` | `lista`, `checklist` | Opciones a elegir |
| `items`, `criticos`, `no_exige_evidencia` | `sna` | Preguntas, preguntas críticas y regla de evidencia si alguna es No |
| `min`, `max` | `numero` | Rango permitido |
| `min_fotos` | `foto`, `escaneo` | Mínimo de fotos o de documentos escaneados |
| `columnas`, `min_filas`, `precargar_nomina` | `tabla` | Columnas (sin tablas anidadas), mínimo de filas y si se carga la nómina |

| Método y ruta | Cuerpo | Respuesta | Errores |
|---|---|---|---|
| `GET /api/formatos/` | — | `Formato[]` con todas sus versiones | — |
| `POST /api/formatos/` | ficha técnica* | `Formato` en `SIN_CONFIGURAR` (201) | 400 código inválido o repetido |
| `PATCH /api/formatos/{id}/` | ficha técnica* | `Formato` | 400, 404 |
| `POST /api/formatos/{id}/versiones/` | `{ "campos": Campo[], "autor": "Admin Santi" }` | `Formato` con la versión N+1. Si estaba `SIN_CONFIGURAR`, pasa a `BORRADOR`; si estaba publicado, **sigue publicado** | 400 configuración inválida |
| `POST /api/formatos/{id}/estado/` | `{ "estado": "PUBLICADO" }` | `Formato` | 400 si se publica sin versiones |

\* Ficha técnica: `codigo`, `codigo_ref` (opcional: código interno del formato original, por ejemplo `CL-HER-05`), `nombre`, `departamento`, `carpeta_id`, `ola`, `captura`, `frecuencia`, `hora_limite`, `llena`, `firma`, `valida`, `evidencia`, `tipo_documento_id` (HR-07). Cualquier otro campo que llegue (por ejemplo `estado` o `versiones`) se **ignora**.

Validaciones de una versión (iguales a `src/utils/constructor.ts`): al menos un campo; cada campo con etiqueta; `id` de campo únicos; `lista` y `checklist` con opciones; `sna` con al menos un ítem; `tabla` con columnas; `min` ≤ `max`.

### 5.5 Registros (formatos llenados)

**`POST /api/registros/`**

```json
{
  "formato_id": 6, "codigo": "SC-OPE-RDA-01", "version": 1,
  "empresa_id": 1, "servicio_id": 1, "usuario_id": 3,
  "valores": {
    "actividades": "Montaje de pilares eje A",
    "avance": 40,
    "incidentes": "No",
    "fotos": ["data:image/jpeg;base64,..."],
    "firma_supervisor": "data:image/png;base64,...",
    "verificacion": { "Guarda de protección instalada": "NO" },
    "verificacion__obs": "Guarda suelta, se retira el equipo",
    "verificacion__fotos": ["data:image/jpeg;base64,..."]
  },
  "automaticos": {
    "fecha": "2026-11-15", "hora": "08:12", "usuario": "Supervisor Andinos",
    "dispositivo": "Móvil · es-CL", "version_formato": 1, "gps": "-33.45694, -70.64827"
  }
}
```

Forma de `valores` por tipo de campo:

| Tipo | Valor |
|---|---|
| `texto`, `texto_largo`, `fecha`, `hora`, `lista` | texto (`""` si está vacío) |
| `numero` | número o `null` |
| `trabajador` | id del trabajador como texto (`"5"`) |
| `checklist` | arreglo de opciones marcadas |
| `sna` | objeto `{ "ítem": "SI" \| "NO" \| "NA" }`; si hay `NO` y la regla está activa, además `<id>__obs` (texto) y `<id>__fotos` (arreglo) |
| `foto` | arreglo de imágenes en base64 (`data:image/...`) |
| `adjunto` | arreglo de nombres de archivo |
| `escaneo` | arreglo: un PDF por escaneo (`data:application/pdf;base64,...`, generado en el navegador con todas las páginas) y/o nombres de PDF ya escaneados |
| `firma` | imagen PNG en base64 o `null` |
| `tabla` | arreglo de filas `{ "<id columna>": valor }` |

Respuesta `201`: el `Registro` con `id` y `estado: "ENVIADO"`. El backend además crea el documento en la carpeta del formato.

**Resultado de aptitud y AST NO APTO (RF_08 CA5, HR-14):**
- El servidor calcula el resultado de los campos Sí/No/N.A. y lo guarda en `automaticos.resultado` (`APTO`, `OBS` o `NO_APTO`) y `automaticos.criticos_en_no` (lista de ítems críticos en No). Ignora lo que envíe el cliente en esas claves. Un formato sin campos Sí/No/N.A. no las lleva; los registros anteriores tampoco.
- Un ítem crítico en No deja todo el registro `NO_APTO`; un No no crítico, `OBS`.
- Solo los formatos cuyo campo Sí/No/N.A. incluye la pregunta de aptitud ("Me encuentro en condiciones para trabajar (sin fatiga, alcohol ni drogas)", hoy el AST `SC-PRP-AST-01`) avisan: un `NO_APTO` crea una notificación `NO_APTO` para cada PREVENCIONISTA activo de la empresa, con la faena, quién lo registró, la hora y los ítems en No, y un correo si hay SMTP. Queda en la bitácora (`NO_APTO`).
- `GET /api/notificaciones/` → las notificaciones de la propia cuenta (hasta 100, las más recientes primero): `{id, tipo, mensaje, registro_id, documento_id, leida, creada}`.
- `POST /api/notificaciones/{id}/leida/` → la marca como leída y la devuelve. Una notificación de otra cuenta da `404`.

**Verificación de integridad (RF_10 CA5 y CA6, RNF_03; HR-20):**
- `GET /api/documentos/{id}/verificar/` (quien ve el documento; si no, `404`) recalcula el SHA-256 del archivo guardado y lo compara con `hash_sha256`, registrado al cargarlo. Bitácora `VERIFICAR`.
- Respuesta: `{id, estado, integro, hash_registrado, hash_actual, registro, constancias, firmas}`. `estado` es uno de:
  - `INTEGRO`: coincide.
  - `ALTERADO`: no coincide o el archivo ya no está (`hash_actual: null`).
  - `SIN_HUELLA`: no hay huella registrada, así que no se puede afirmar que esté íntegro.
  - `SIN_ARCHIVO`: aún no se cargó.
- Si es el documento de un registro, `registro: {id, estado, hash_registrado, hash_actual}` trae la verificación de los datos del registro, la misma de `GET /api/registros/{id}/verificar/`. Si solo falta el PDF guardado de un registro antiguo y los datos coinciden, el resultado es `INTEGRO`.
- `constancias: [{solicitud_id, estado, hash_registrado, hash_actual}]`: cada constancia de firma (HR-18) frente a su `constancia_sha256`.
- `firmas: {revisadas, alteradas}`: las firmas a distancia, con su imagen comparada con `imagen_sha256`.
- Cualquier parte `ALTERADO` deja el documento `ALTERADO`; `integro` es `estado == "INTEGRO"`.

**Firma posterior desde la sesión del trabajador (RF_10 CA2; HR-19):**
- En una tabla con columna `trabajador`, la celda de firma puede llevar `"PENDIENTE_SESION"`: ese trabajador firmará después, desde su cuenta. Solo vale si el trabajador de la fila tiene una cuenta activa de la empresa con su mismo RUT (vínculo de HR-04); si no, `400` con el error en la celda (`"Este trabajador no tiene cuenta: debe firmar aquí"`). Fuera de una tabla con trabajador, `400`.
- `GET /api/trabajadores/` agrega `con_cuenta` (bool) a cada trabajador.
- Al enviar el registro se crea, por cada fila pendiente, una solicitud de firma con un único firmante (la cuenta del trabajador) y aviso `FIRMA`. Va a su bandeja `GET /api/por-firmar/` y se firma con `POST /api/solicitudes-firma/{id}/firmar/`. Estas solicitudes traen `registro_id` y `fila` (en las de documentos son `null`), no generan constancia aparte y no se anulan por separado (`409`): se anulan al rechazar el registro.
- Al firmar: `Firma` `DISTANCIA` / `SESION` asociada a la fila, con la imagen en la firma (los `valores` del registro **no** cambian). La huella del registro pasa a cubrir también el hash de cada firma posterior (sin firmas posteriores es idéntica a la de antes), el PDF guardado se regenera y la bitácora registra `FIRMA_POSTERIOR` con la huella anterior y la nueva. `GET /api/registros/{id}/verificar/` sigue dando `integro: true`.
- `registro.firmas_pendientes`: filas que aún no firman. Con alguna, `POST /api/registros/{id}/validacion/` con `APROBADO` da `409` ("El registro tiene firmas pendientes de trabajadores"); rechazarlo sí se puede. El PDF muestra "Firma pendiente" o la firma posterior con su fecha.

**Solicitudes de firma a distancia (RF_10 CA1, CA2 y CA5; HR-18):**
- Solicitan SUPER_ADMIN, administrador del cliente, supervisor y prevencionista, sobre un documento que ven y que tiene archivo (no los registros de formatos: `409`). Firmantes: cuentas activas de la empresa del documento, de cualquier rol, en orden y sin repetir (si no, `400`). Una sola solicitud abierta por documento (`409`).
- Estados de la solicitud: `PENDIENTE`, `EN_CURSO`, `COMPLETADA`, `RECHAZADA`, `ANULADA`. Del firmante: `ESPERANDO`, `POR_FIRMAR`, `FIRMADO`, `RECHAZADO`. Solo el primer firmante pendiente está `POR_FIRMAR`; firmar fuera de turno da `409` ("Aún no es tu turno de firmar").
- Mientras está abierta, el documento queda `PENDIENTE`. Cada paso deja una fila en el historial de estados y en la bitácora (`SOLICITAR_FIRMA`, `FIRMAR`, `FIRMAS_COMPLETAS`, `RECHAZAR_FIRMA`, `ANULAR_FIRMA`).
- Al firmar se crea una `Firma` `DISTANCIA` con `identificacion = SESION` (la imagen se guarda en la firma). Al firmar el último, se genera la **constancia de firma** en PDF: SHA-256 del archivo original (que no se modifica), cada firma con imagen, nombre, RUT, fecha y hora, y el SHA-256 de la firma. El SHA-256 de la constancia queda en `constancia_sha256`.
- Avisos (`Notificacion` tipo `FIRMA`, y correo si hay SMTP): al firmante cuando le toca y a quien solicitó cuando se completa o se rechaza.
- `GET /api/documentos/{id}/firmantes-posibles/` → `[{id, nombre, rut}]`.
- `GET /api/documentos/{id}/solicitudes-firma/` → solicitudes del documento. `POST` con `{firmantes: [id, …], mensaje?}` → `201` con la solicitud.
- `GET /api/solicitudes-firma/?estado=` → las que creé. `GET /api/por-firmar/` → las abiertas donde es mi turno.
- `POST /api/solicitudes-firma/{id}/firmar/` con `{firma: "data:image/png;base64,…"}` (misma validación que las firmas de los formatos); `POST …/rechazar/` con `{motivo}`; `POST …/anular/` con `{motivo?}` (quien la creó o el administrador). `GET …/constancia/` descarga la constancia.
- Solicitud: `{id, documento_id, documento, empresa_id, estado, mensaje, motivo, documento_sha256, creada_por_id, creada_por, creada, cerrada, firmantes: [{id, orden, usuario_id, nombre, estado, motivo, respondida}], archivo, constancia, constancia_sha256, puede_anular}`. `archivo` descarga el documento también para el firmante, aunque su rol no lo vea en Documentos.

**Firmante presencial (RF_10 CA3, HR-17):** el supervisor elige al trabajador de la nómina de su faena en la fila y verifica su cédula de identidad en persona (eso queda fuera del software: la app no pide ni guarda el número). En una tabla con columna `trabajador`, una fila con firma y sin trabajador da `400` con `errores["<tabla>.<fila>.<columna trabajador>"] = "Elige al trabajador que firma en esta fila"`; un trabajador de otra faena da "El trabajador no pertenece a la nómina de la faena". La `Firma` guarda `identificacion = SELECCION_NOMINA`, el trabajador y quien lo declaró (`capturada_por`); el PDF agrega "Identidad verificada presencialmente por: <nombre>".

**Constancia de firma (RF_10 CA4, HR-16):** la API no cambia. Al recibir un registro, el servidor guarda una `Firma` por cada firma dibujada (campos `firma` y celdas `firma` de las tablas): firmante (trabajador de la nómina o cuenta), modalidad `PRESENCIAL`, identificación `SELECCION_NOMINA`, SHA-256 de la imagen, hora del servidor, quién la capturó, dispositivo (*user agent*) e IP. Es inmodificable. La imagen sigue en `valores`. Cada firma queda en la bitácora (`FIRMAR`) y el PDF muestra bajo cada firma quién firmó, cuándo y la modalidad.

**PDF guardado del registro (RF_08 CA4, HR-13):**
- El documento del registro guarda el PDF como su archivo: `nombre_original` (`<código>_<AAAAMMDD>_folio<NNNNNN>.pdf`), `tamano_bytes`, tipo `application/pdf` y `hash_sha256` del archivo. Tiene la faena (`servicio_id`), los trabajadores, el tipo del formato y queda `PENDIENTE` hasta que se valide.
- `trabajador` (texto) son los nombres de los trabajadores del registro, separados por coma; ya no es quien lo envió.
- `archivos` siempre trae la ruta de descarga del documento: `GET /api/documentos/{id}/descargar/` y `GET /api/registros/{id}/pdf/` entregan **el mismo PDF guardado**. Un registro enviado antes de esta versión guarda su PDF la primera vez que se descarga.
- Al aprobar o rechazar el registro, el PDF se regenera (muestra la validación) y cambia su `hash_sha256`. Queda en la bitácora (`REGENERAR_PDF`, con la huella anterior y la nueva) y en el historial del documento (proceso `"PDF regenerado con la validación"`). La huella del registro (`/verificar/`) no cambia: cubre los datos, no el PDF.
Errores: `400` si el formato no está publicado, si la versión no existe o si faltan datos (`{"detail": "El registro tiene campos incompletos"}`).

**Faena del registro (RF_02 CA4):**
- El SUPERVISOR debe enviar `servicio_id` con una de sus faenas asignadas: sin faena, `400` (`"Elige una de tus faenas para el registro"`); una faena no asignada, `403`.
- Los demás roles pueden enviar `servicio_id: null` (registro sin faena) o una faena de su empresa. Un ID que no corresponde, incluido `0`, da `400` (`"La faena no pertenece a la empresa"`).
- Una faena desactivada no recibe registros (`400`).
- Los trabajadores del registro deben ser de la nómina activa **de esa faena** (si el registro no tiene faena, de la empresa). Si no, el error va en `errores` del campo: `"El trabajador no pertenece a la nómina de la faena"`.
- Al guardarse, el registro queda asociado a esos trabajadores (RF_08 CA4, HR-04). Así cada trabajador ve el documento del registro en su sección Documentos.

> En una versión siguiente del contrato, las fotos y firmas deberían subirse como archivos (`multipart/form-data` o almacenamiento S3) y el registro guardar solo la URL. Mientras tanto se aceptan en base64.

**`GET /api/registros/`** → `Registro[]` de la empresa del usuario, **los más recientes primero**. Al SUPERVISOR, solo los de sus faenas asignadas y los que él mismo envió; con el mismo alcance, `GET /api/registros/{id}/`, `/pdf/` y `/verificar/` dan `404` para los demás. El PDF muestra la faena del registro.

**`GET /api/registros/{id}/`** (HR-21) → detalle para revisar antes de aprobar o rechazar. Mismas reglas de visibilidad que la lista; el TRABAJADOR recibe `403` (`"Tu rol no puede descargar registros"`): él ve el registro como documento PDF. Trae todo lo de `Registro` (incluido `motivo`) más:
- `formato` (nombre), `campos` (los de la **versión** con que se llenó), `servicio` (nombre de la faena o `null`), `enviado_por`, `creado`, `validado_por` y `fecha_validacion` (o `null`).
- `trabajadores`: `[{id, nombre, rut}]` del registro, para mostrar los campos de trabajador.
- `firmas`: constancia de cada firma (HR-16) `{id, campo_id, fila, etiqueta, firmante, modalidad, identificacion, capturada_en, imagen_sha256, descripcion, imagen}`. `campo_id` es el campo de firma o la tabla; `fila`, la fila de la tabla o `null`. `descripcion` es el mismo texto que el PDF muestra bajo la firma. `imagen` solo viene en las firmas posteriores (HR-19); las presenciales están en `valores`.
- `pendientes`: `[{campo_id, fila, trabajador}]`, filas marcadas `PENDIENTE_SESION` que aún no tienen su firma posterior.

**Alcance del SUPERVISOR en el calendario y las alertas (RF_02 CA4):** `GET /api/tareas-programadas/` y `GET /api/calendario/` solo incluyen las tareas de sus faenas asignadas. Un día queda `CUMPLIDA` cuando hay un registro de ese formato **en esa faena** ese día. En `GET /api/alertas/`, los requisitos sin documento (`FALTA`) son solo los de los mandantes de sus faenas, y las alertas de documentos, las de sus faenas y las de la empresa sin faena (HR-08). Las alertas de documentos son los `VENCIDO` y `POR_VENCER` según el estado guardado (15 días, HR-09); lo que espera validación no genera alerta de vencimiento. El ADMIN_CLIENTE y el PREVENCIONISTA siguen viendo toda su empresa.

**`GET /api/cumplimiento/?nivel=empresa|faena|departamento|carpeta&empresa=&servicio=`** (HR-23, RF_11 CA1 y CA2, RF_03 CA3) → `{nivel, grupos: GrupoCumplimiento[]}`. Es la única fuente del porcentaje: el dashboard y la lista de empresas ya no lo calculan en el navegador.
- **Qué se exige:** cada documento requerido a un trabajador **activo** con faena (HR-11), de un tipo activo marcado "por trabajador", y cada requisito activo de la empresa cuyo tipo **no** es por trabajador (F30, póliza, RIOHS). Los requisitos de tipos por trabajador no se cuentan aparte (ya están en los requeridos).
- **Fórmula:** `porcentaje = round(cumplidos ÷ requeridos × 100)`. Cumplen `VIGENTE` y `POR_VENCER`. No cumplen `VENCIDO`, `PENDIENTE` (espera validación o firma), `RECHAZADO` ni la falta de documento. Un requisito de empresa cuyo único documento fue rechazado cuenta como faltante, igual que en `/api/requisitos/`.
- **Sin exigencias:** `sin_requisitos: true`, `porcentaje: null` y `semaforo: null` (antes se mostraba 100 %).
- **Semáforo:** `VERDE` ≥ 90, `AMARILLO` de 70 a 89, `ROJO` < 70.
- `GrupoCumplimiento`: `{clave, nombre, empresa_id, requeridos, cumplidos, vigentes, por_vencer, vencidos, pendientes, faltan, rechazados, porcentaje, semaforo, sin_requisitos}`. `pendientes` incluye `faltan`. Según el nivel trae además:
  - `empresa`: `activa`; un grupo por empresa visible, aunque no tenga exigencias.
  - `faena`: `servicio_id`, `mandante`, `activa`; los requeridos de sus trabajadores más los requisitos de la empresa cuyo mandante es el de la faena (un requisito cuenta en cada faena de ese mandante; los de un mandante sin faena, solo en el nivel empresa).
  - `departamento`: `departamento` (código de la pauta o `null`), el del tipo de documento; siempre los cuatro departamentos de cada empresa.
  - `carpeta`: `carpeta_id` y `departamento`; la carpeta del documento que cumple (o del que dio el estado). Lo que aún no tiene documento va en el grupo `"<Departamento> · Sin documento cargado"` con `carpeta_id: null`.
- **Filtros:** `empresa` (otra empresa o una inexistente: `404` `"Empresa no encontrada"`) y `servicio` (una faena ajena: `404` `"Faena no encontrada"`). Un `nivel` distinto: `400`.
- **Alcance:** SUPER_ADMIN, todas las empresas. ADMIN_CLIENTE, SUPERVISOR, PREVENCIONISTA y REVISOR, toda su empresa (el supervisor también, según el archivo de roles). TRABAJADOR: `403` (`"Tu rol no puede ver el cumplimiento de la empresa"`).
- Antes de contar se aplica el paso del tiempo (HR-09). La cantidad de consultas no depende de la cantidad de requisitos; `GET /api/requisitos/` y `GET /api/alertas/` resuelven el estado de todos los requisitos con una sola consulta de documentos (H-25).

**Tareas de faena (RF_13 CA2, HR-27):**
- `POST /api/tareas-programadas/` lo usan el SUPER_ADMIN, el ADMIN_CLIENTE, el PREVENCIONISTA **y el SUPERVISOR**. El supervisor solo en sus faenas asignadas: otra faena de su empresa da `403` (`"Solo puedes programar tareas en tus faenas"`). TRABAJADOR y REVISOR, `403`.
- Campos nuevos, todos opcionales:
  - `nombre`: texto de hasta 180 caracteres;
  - `cargos`: lista de textos (hasta 20, de 120 caracteres; se quitan vacíos y repetidos sin distinguir mayúsculas). El frontend los sugiere desde la nómina de la faena;
  - `procedimiento_id`: un documento que la cuenta ve, de la empresa de la faena (por ejemplo, el PTS). Si no, `400`;
  - `documentos_requeridos`: lista de IDs de tipos activos del catálogo. Un ID que no existe da `400`.
- La tarea guarda quién la creó (`creada_por`). Esa persona recibe el aviso de vencimiento de HR-12.
- `TareaProgramada` (y cada evento de `GET /api/calendario/`) agrega: `nombre`, `cargos`, `procedimiento_id`, `procedimiento` (nombre o `null`), `documentos_requeridos` (`[{id, nombre}]`), `creada_por_id`, `creada_por` y `puede_eliminar`.
- `DELETE /api/tareas-programadas/{id}/`: el SUPERVISOR solo elimina las que él creó (`403` `"Solo puedes eliminar las tareas que creaste"`); una tarea de una faena que no tiene asignada da `404`. Los demás roles que programan eliminan cualquiera de su empresa.

**Capacitaciones con evaluación (RF_09 CA1, HR-37):**
- `GET /api/capacitaciones/` → `Capacitacion[]`, de la más reciente a la más antigua. `GET /api/capacitaciones/{id}/` → una.
- `Capacitacion`: `id`, `empresa_id`, `titulo`, `tipo` (`CAPACITACION` o `REINDUCCION`), `contenido`, `material_id` y `material` (documento de apoyo y su nombre, o `null`), `preguntas`, `puntaje_minimo` (%), `activa`, `creada_por` y `puede_editar`.
- `preguntas`: `[{ "enunciado", "opciones": ["…"], "correcta": 1 }]`. `correcta` es el índice de la opción correcta y **solo se envía a quien puede editar** (SUPER_ADMIN y PREVENCIONISTA); los demás roles no la reciben.
- `POST /api/capacitaciones/` → `{ empresa_id, titulo, tipo, contenido, puntaje_minimo, preguntas, material_id? }` → `201`. `PATCH /api/capacitaciones/{id}/` cambia los campos enviados, incluido `activa`; `empresa_id` no se modifica.
- Límites (`400` con el detalle, que indica el número de la pregunta): título de 180 caracteres, contenido de 20.000, puntaje entero de 1 a 100, de 1 a 50 preguntas, de 2 a 6 opciones distintas por pregunta y una sola correcta. El material debe ser un documento de la misma empresa.
- Permisos: crean y editan SUPER_ADMIN y PREVENCIONISTA (el resto, `403`); ADMIN_CLIENTE consulta todas las de su empresa y SUPERVISOR solo las activas; TRABAJADOR y REVISOR, `403`. Una capacitación de otra empresa da `404`.
- No se eliminan: se desactivan. Bitácora: `CREAR`, `EDITAR`, `ACTIVAR` y `DESACTIVAR` sobre `capacitacion`.

**Realización en faena, prueba y reinducciones (RF_09 CA2 y CA3, HR-38):**
- `POST /api/realizaciones-capacitacion/` → `{ capacitacion_id, servicio_id, fecha, hora: "HH:MM", lugar, trabajadores: [id], firma }` → `201`. La registran SUPERVISOR (en sus faenas; otra, `403`) y PREVENCIONISTA; el resto, `403`. La capacitación debe estar activa, la fecha no puede ser futura y los asistentes deben ser trabajadores activos de la nómina de esa faena (`400`). Guarda una copia del contenido, las preguntas y el puntaje mínimo: editar después la capacitación no cambia lo ya realizado.
- `GET /api/realizaciones-capacitacion/` → `{ id, capacitacion_id, titulo, tipo, servicio_id, servicio, fecha, hora, lugar, registrada_por, puntaje_minimo, asistentes: [{ id, trabajador_id, trabajador, resultado, puntaje, respondida, documento_archivo, con_cuenta }] }`. `resultado`: `PENDIENTE`, `APROBADO` o `REPROBADO`. Mismos roles que `GET /api/capacitaciones/`; el supervisor, solo las de sus faenas.
- `GET /api/mis-capacitaciones/` → las de la propia cuenta, por el RUT de su ficha de nómina (cualquier rol; lista vacía si no tiene ficha): datos de la realización, `contenido`, `material`, `material_archivo`, `preguntas` **sin la respuesta correcta**, `resultado`, `puntaje`, `respondida`, `documento_archivo` y `reinduccion_pendiente`.
- `POST /api/mis-capacitaciones/{id}/responder/` → `{ respuestas: [índice de la opción, una por pregunta], firma }`. Solo la responde el propio trabajador (`404` para los demás) y una sola vez (`409`). El servidor calcula el puntaje, redondeado hacia abajo, y aprueba con `puntaje >= puntaje_minimo`.
- `GET /api/reinducciones-pendientes/` → trabajadores cuya última prueba de una capacitación está reprobada; se cierra al aprobar una realización posterior de la misma. `prueba_por_responder` indica que ya se registró de nuevo y falta que responda.
- **Asistente sin cuenta** (`con_cuenta: false`): queda registrado con la prueba `PENDIENTE` y la responde cuando se le crea una cuenta con el mismo RUT de la nómina.
- Avisos (tipo `CAPACITACION`): al trabajador, que tiene una prueba por responder; a los administradores del cliente, qué asistentes no tienen cuenta; a quien registró y a los prevencionistas, cada prueba reprobada.
- `GET /api/documentos/{id}/descargar/` también entrega a un asistente el material de apoyo de su capacitación.
- **Firmas (RF_09 CA4, HR-39):** `firma` es la imagen PNG del canvas (data URL), obligatoria y con trazo (`400`). Al registrar firma quien realizó la capacitación; al responder, el trabajador, que confirma su asistencia y resultado. Cada una guarda su constancia (`Firma`), identificada por la sesión.
- **Respaldo:** al responder se crea un PDF por trabajador en la carpeta "Capacitación" de Prevención, asociado a él y a la faena, con su SHA-256. `documento_archivo` es su ruta de descarga, o `null` si aún no responde. El PDF muestra lo respondido, pero no cuál era la opción correcta. No lleva tipo del catálogo: no da por cumplido un documento requerido. `GET /api/documentos/{id}/verificar/` comprueba el archivo y las dos firmas.
- Bitácora: `REGISTRAR` y `RESPONDER_PRUEBA` sobre `realizacion_capacitacion`, y `FIRMAR` por cada firma.

**Negativa a realizar una tarea (RF_15 CA1 y CA2, HR-40):**
- `GET /api/negativas/` → `NegativaTarea[]`, de la más reciente a la más antigua: `{ id, empresa_id, servicio_id, servicio, tarea_id, tarea, trabajador_id, trabajador, riesgo, fecha, hora, estado, registrada_por, creada, evidencias: [{ id, nombre, archivo }] }`. TRABAJADOR ve solo las suyas; SUPERVISOR, las de sus faenas; PREVENCIONISTA y ADMIN_CLIENTE, las de su empresa; SUPER_ADMIN, todas; REVISOR, `403`.
- `estado`: `ABIERTA` o `RESUELTA`. Los campos de la resolución se explican más abajo (HR-41).
- `GET /api/negativas/opciones/` → `{ faenas, trabajadores, tareas }` que la cuenta puede elegir. El trabajador no ve el calendario ni la nómina: recibe solo su ficha, su faena y las tareas vigentes de ella. `403` para quien no registra.
- `POST /api/negativas/` → `{ servicio_id, trabajador_id, tarea_id | null, tarea, riesgo, fecha, hora: "HH:MM", evidencias: [{ nombre, contenido }] }` → `201`, con la negativa y `avisados` (cuántos prevencionistas recibieron el aviso; `0` si la empresa no tiene ninguno activo).
- Registran TRABAJADOR y SUPERVISOR (el resto, `403`). Si registra el trabajador, el servidor usa siempre su ficha y su faena e ignora las que envíe; sin ficha activa o sin faena activa, `400`. El supervisor elige una de sus faenas (otra, `403`) y un trabajador activo de su nómina.
- `tarea_id` es una tarea vigente del calendario de la faena; con `null` se usa el texto `tarea` (180 caracteres). El nombre se conserva aunque la tarea se elimine. `riesgo`: obligatorio, hasta 5.000 caracteres. La fecha no puede ser futura.
- `evidencias` es opcional: hasta 10 archivos, con las reglas de la carga de documentos (tipo por contenido, 10 MB). Se guardan en "Incidentes y hallazgos" de Prevención, asociados al trabajador y a la faena, y no cuentan en el cumplimiento. Si uno no es válido, no se guarda nada (`400`).
- Aviso inmediato (tipo `NEGATIVA`) a cada prevencionista activo de la empresa y, si hay SMTP, por correo. Bitácora: `REGISTRAR` sobre `negativa_tarea`; sin prevencionista activo se anota además `AVISAR`.

**Evaluación, resolución y firmas de la negativa (RF_15 CA3, HR-41):**
- `NegativaTarea` agrega `evaluacion`, `resolucion` (`DETENIDA`, `MODIFICADA`, `REANUDADA` o `null`), `medidas`, `resuelta_por`, `resuelta_en`, `firma_trabajador_pendiente`, `documento_archivo` (ruta del PDF o `null`) y `es_propia` (la negativa es de quien consulta, por su ficha de nómina).
- `POST /api/negativas/{id}/resolucion/` → `{ evaluacion, resolucion, medidas, firma, firma_trabajador | null }` → `NegativaTarea`. Solo PREVENCIONISTA de la empresa (los demás, `403`; otra empresa, `404`) y nunca sobre su propia negativa (`403`). `medidas` es obligatoria con `REANUDADA`. Textos de hasta 5.000 caracteres. Una negativa resuelta no cambia (`409`).
- `firma` es la del prevencionista. `firma_trabajador` se envía si el trabajador firma ahí mismo, en persona. Ambas son PNG del canvas con trazo (`400`).
- `POST /api/negativas/{id}/firmar/` → `{ firma }` → `NegativaTarea`. Es la firma del trabajador cuando quedó pendiente: desde su propia cuenta (modalidad `DISTANCIA`) o en persona ante un PREVENCIONISTA (`PRESENCIAL`). Los demás, `403`; si no está resuelta o ya se firmó, `409`.
- Con las dos firmas se crea el PDF en "Incidentes y hallazgos" de Prevención, asociado al trabajador y a la faena, con su SHA-256. `GET /api/documentos/{id}/verificar/` revisa el archivo y ambas firmas. No cuenta en el cumplimiento.
- Avisos (`NEGATIVA`, solo en la app): la resolución, a quien la registró, a los supervisores de la faena y al trabajador, si tiene cuenta; la firma del trabajador desde su cuenta, a quien resolvió. Bitácora: `RESOLVER` sobre `negativa_tarea` y `FIRMAR` por cada firma.

**`POST /api/registros/{id}/validacion/`** → `{ "estado": "APROBADO" | "RECHAZADO", "motivo": "texto" }` → `Registro`.
`400 { "detail": "Indica el motivo del rechazo" }` si se rechaza sin motivo. Solo roles validadores (sección 4). HR-09: el documento del registro pasa de `PENDIENTE` a su estado por fecha al aprobarse, o a `RECHAZADO` (con el motivo) al rechazarse.

---

## 6. Cómo verificar que se cumple

1. **Frontend:** `cd frontend && npm test` · `src/api/httpApi.test.ts` comprueba rutas, métodos, traducción de campos, renovación de token y errores.
2. **Backend:** `cd backend && python manage.py test usuarios operacion` · `operacion/tests.py` prueba cada endpoint de las secciones 5.2 a 5.5 con las formas de este documento.
3. **De punta a punta (29-11-2026):** frontend con `VITE_USE_MOCK=false` contra Django + PostgreSQL, recorrido en Chrome automatizado (Playwright). Resultado: 18 de 18 flujos correctos (ver `docs/pruebas/evidencias/integracion_frontend_backend.txt`).

## 7. Historial del contrato

| Versión | Fecha | Cambio |
|---|---|---|
| 1.0 | 15-11-2026 | Primera versión: autenticación, clientes, nómina, carpetas, documentos, formatos con versiones y registros con validación. |
| 1.1 | 29-11-2026 | Reunión con la clienta: subida de documentos escaneados, observaciones con fecha "actualizar hasta", campo `escaneo` y `codigo_ref` en formatos. |
| 1.2 | 29-11-2026 | RF_01 login con RUT de empresa y bloqueo 5/15 min; RF_04 crear/editar/desactivar usuarios; RF_05 carpetas por empresa (crear, renombrar, eliminar vacía) y filtros; RF_06 carga masiva con validación por archivo. |
| 2.1 | 29-11-2026 | Ingreso solo con correo y contraseña; si la persona está en varias empresas, `409` con la lista para elegir. `POST /api/auth/cambiar-empresa/` y `empresas_disponibles` en `/auth/yo/`. El RUT de empresa ya no se escribe al iniciar sesión. |
| 2.27 | 21-12-2026 | RF_15 CA3 (HR-41): `POST /api/negativas/{id}/resolucion/` y `/firmar/`; la negativa agrega la evaluación, la resolución, las medidas, la firma pendiente y el PDF (`documento_archivo`). |
| 2.26 | 21-12-2026 | RF_15 CA1 y CA2 (HR-40): `/api/negativas/` y `/api/negativas/opciones/`; aviso `NEGATIVA` a los prevencionistas, en la app y por correo. |
| 2.25 | 21-12-2026 | RF_09 CA4 (HR-39): `firma` obligatoria al registrar la realización y al responder la prueba; PDF de respaldo por trabajador (`documento_archivo`) en la carpeta Capacitación. |
| 2.24 | 21-12-2026 | RF_09 CA2 y CA3 (HR-38): `/api/realizaciones-capacitacion/`, `/api/mis-capacitaciones/` (con `responder/`) y `/api/reinducciones-pendientes/`; aviso `CAPACITACION`; el asistente descarga el material de apoyo. |
| 2.23 | 21-12-2026 | RF_09 CA1 (HR-37): `/api/capacitaciones/` con contenido, prueba de selección múltiple y puntaje mínimo; la respuesta correcta solo la recibe quien puede editar. |
| 2.22 | 20-12-2026 | HR-23 (H-14, H-25): `GET /api/cumplimiento/` con el porcentaje por empresa, faena, departamento o carpeta, calculado en el servidor; `sin_requisitos` en vez de 100 %. Requisitos y alertas sin una consulta por requisito. |
| 2.21 | 20-12-2026 | HR-21 (H-10): `GET /api/registros/{id}/` con valores, campos de su versión, firmas con su constancia, firmas pendientes y validación. La lista de registros va de los más recientes a los más antiguos. |
| 2.20 | 20-12-2026 | RF_10 CA5 y CA6, RNF_03 (HR-20): `GET /api/documentos/{id}/verificar/` con el archivo, los datos del registro, las constancias y las firmas a distancia. |
| 2.19 | 20-12-2026 | RF_10 CA2 (HR-19): firma posterior de una fila desde la sesión del trabajador (`PENDIENTE_SESION`), `con_cuenta` en la nómina, `firmas_pendientes` en el registro, aprobación bloqueada con firmas pendientes y huella que cubre las firmas posteriores. |
| 2.18 | 20-12-2026 | RF_10 CA1, CA2 y CA5 (HR-18): solicitudes de firma a distancia con firmantes en orden, bandeja `/api/por-firmar/`, constancia en PDF y documento `PENDIENTE` mientras la solicitud está abierta. |
| 2.17 | 20-12-2026 | RF_10 CA3 (HR-17): una firma sin trabajador en su fila se rechaza; el PDF indica quién verificó la identidad en persona. |
| 2.16 | 20-12-2026 | RF_10 CA4 (HR-16): constancia `Firma` de cada firma del registro (sin cambios en la API), bitácora `FIRMAR` y metadatos de la firma en el PDF. |
| 2.15 | 20-12-2026 | RF_08 CA5 (HR-14): `automaticos.resultado` y `criticos_en_no` calculados por el servidor; notificaciones `NO_APTO` del AST a los prevencionistas; `GET /api/notificaciones/` y `POST /api/notificaciones/{id}/leida/`. |
| 2.14 | 20-12-2026 | RF_08 CA4 (HR-13): el documento de un registro guarda su PDF con `hash_sha256`; ambas descargas entregan ese archivo; se regenera al validar; `trabajador` son los trabajadores del registro. |
| 2.13 | 20-12-2026 | RF_13 CA2 (HR-27): el SUPERVISOR programa tareas en sus faenas; las tareas guardan `nombre`, `cargos`, `procedimiento_id`, `documentos_requeridos` y quién las creó (`creada_por`); el supervisor elimina solo las suyas (`puede_eliminar`). |
| 2.12 | 20-12-2026 | RF_07 CA2, CA3 y CA6 (HR-11): `por_trabajador` en los tipos de documento; documentos requeridos por trabajador según su faena (base legal y requisitos del mandante), con su estado; `GET /api/trabajadores/{id}/requeridos/` y `GET /api/servicios/{id}/requeridos/` con `?estado=`. |
| 2.11 | 20-12-2026 | RF_07 CA9 (HR-10): `GET /api/documentos/{id}/historial/` con los cambios de estado (fecha, usuario o proceso, estado anterior y nuevo), inmodificable; comando `tareas_diarias` y servicio `programador` en producción. |
| 2.10 | 20-12-2026 | RF_07 (HR-09): `estado` del documento calculado y guardado en el servidor (`PENDIENTE`, `VIGENTE`, `POR_VENCER` a 15 días, `VENCIDO`, `RECHAZADO`); `validacion` y `motivo_rechazo`; `POST /api/documentos/{id}/validacion/` para tipos que requieren aprobación; `?estado=` con varios valores; requisitos `PENDIENTE` y `dias_aviso` 15 por defecto; alertas según el estado. |
| 2.9 | 20-12-2026 | RF_05 CA3 y CA4 (HR-08): documentos con `servicio_id` y `trabajadores` (nómina); búsqueda por `servicio`, `trabajador_id` y `estado`; el trabajador ve sus documentos por la relación, ya no por el nombre; el supervisor ve los de sus faenas y los de la empresa; backfill por nombre único. |
| 2.8 | 20-12-2026 | RF_07 CA1 (HR-07): catálogo global `/api/tipos-documento/` (SUPER_ADMIN escribe); requisitos, cargas y formatos usan `tipo_id`/`tipo_documento_id`; el cruce requisito ↔ documento es por FK y un registro solo cuenta aprobado; vencimiento por vigencia del tipo; backfill desde los textos existentes. |
| 2.7 | 20-12-2026 | RF_01 (HR-06): `POST /api/auth/logout/` revoca el refresh (lista negra de simplejwt, bitácora `LOGOUT`); cada refresh sirve una sola vez al renovar. |
| 2.6 | 20-12-2026 | RF_01 CA4 (HR-05): el enlace de recuperación abre `#/restablecer`; sin RUT se envía un correo por cada cuenta de la persona (también las de empresas cliente), con la razón social; restablecer desbloquea, quita la clave inicial y queda en la bitácora. |
| 2.5 | 20-12-2026 | RF_02 CA3 (HR-04): la cuenta del trabajador se vincula con su ficha de nómina por RUT; ve los registros donde participa (`Registro.trabajadores`, con backfill) y sus documentos cargados por nombre solo si no hay homónimos en la nómina. Una cuenta sin ficha recibe `[]`. |
| 2.4 | 20-12-2026 | RF_02 CA4 (HR-03): el supervisor ve y registra solo en sus faenas asignadas (servicios, nómina, registros, calendario, tareas y alertas); `GET` y `PUT /api/servicios/{id}/supervisores/`; `servicio_id` obligatorio para el supervisor y trabajadores de la nómina de la faena; `servicios` y `servicio_id` en `/auth/yo/`. |
| 2.3 | 19-12-2026 | RF_13 CA1 (HR-02): nómina administrable: `activo`, `servicio_id` opcional, `?todos=1`, `POST /api/trabajadores/` y `PATCH /api/trabajadores/{id}/`. |
| 2.2 | 17-12-2026 | RF_13 CA1: faenas con `lugar` y `activa`, `POST /api/servicios/` y `PATCH /api/servicios/{id}/`; el supervisor crea faenas y queda asignado (`AsignacionServicio`). Formatos editables solo por SUPER_ADMIN. |
| 2.0 | 29-11-2026 | Contrato implementado en el backend (repositorio SantiApp-final) y verificado de punta a punta. Autenticación JWT con `/auth/yo/`, renovación y clave inicial `1234` con cambio obligatorio; nombres de campos de Django en empresas y usuarios (traducidos por el adaptador); roles de la pauta; app `operacion` con carpetas, documentos, formatos, registros, servicios y nómina; carga masiva en multipart. |
