# SantiApp · Frontend (React + TypeScript)

Prototipo académico de la plataforma web de Santi Consultores SpA: gestión documental y supervisión digital.
Proyecto de Taller de Integración Profesional, IPSS (IF406IINF), grupo 5.

Stack: **Vite 8 · React 19 · TypeScript · React Router · Vitest + Testing Library**.

## Alineación con la pauta de Santi Consultores (SC-PAU-APP-01)

El frontend sigue la **pauta de formatos y configuración** entregada por la clienta (Product Owner). Su regla de oro:
*si para agregar o modificar un formato hay que pedirle un cambio al programador, el requisito no se cumple*.
Por eso no hay una pantalla programada por formato: hay un **constructor** y un **renderizador genérico**.

| Etapa de la pauta | Qué hay en el frontend |
|---|---|
| 0. Base | Modelo genérico cliente → servicio → carpeta → formato → versión → campo → registro → evidencia (`src/types`). Codificación SC-[ÁREA]-[TIPO]-[N°], 4 departamentos (PRP, RRHH, OPE, ADM), 6 roles de la pauta, 3 clientes y 20 trabajadores ficticios. |
| 1. Formatos Ola 1 | Los 6 formatos (CHA, AST, CHK, EPP, ASI, RDA) cargados como configuración, con los campos de los formatos base entregados (registro de charla, AST V002, CL-HER-05, R-30 EPP). Inventario completo de las olas 2 y 3 como "sin configurar". |
| 2. Configuración | **Constructor de formatos**: ficha técnica, 13 tipos de campo (texto, número, fecha, hora, lista, Sí/No/N.A., check-list, foto, firma, adjunto, trabajador de la nómina, tabla repetible), obligatorios, evidencia mínima, regla "si es No, exigir foto y observación", ítems críticos, vista previa en vivo, versiones, publicar / pausar / retirar. |
| 3. Ejecución en terreno | **Tareas del día** del supervisor (pendiente, atrasada según hora límite, realizada) y llenado de cualquier formato publicado: firma en pantalla, fotos con la cámara del celular, nómina precargada, datos automáticos (fecha, hora, usuario, dispositivo, versión, GPS si el navegador lo permite). El registro queda en su carpeta. |
| 4. Validación y KPI | **Bandeja de revisión**: aprobar o rechazar con motivo obligatorio. Dashboard con semáforo por cliente. |
| Pendiente | Modo sin conexión (PWA), PDF del registro, alertas por correo, pesos y umbrales del semáforo configurables, carpetas editables, cierre mensual. |

Identidad visual según el **Manual de identidad corporativa 2025** y el sitio **santiconsultores.cl** (pedido de la clienta): tipografía Jost, azul #087AAB, bordes negros de 2 px, sombras sólidas desplazadas, botones tipo píldora y etiquetas inclinadas; logotipo con eslogan "Profesionales a tu medida".

## Requerimientos cubiertos

| RF | Dónde |
|---|---|
| RF_01 Inicio de sesión con correo + RUT de la empresa, bloqueo de 15 min tras 5 intentos, cierre y recuperación de clave | `pages/Login.tsx`, `pages/RecuperarClave.tsx` |
| RF_02 Control de acceso por roles (6 roles de la pauta) | `auth/permissions.ts`, `components/RutaProtegida.tsx` |
| RF_03 Clientes y vista maestra | `pages/Empresas.tsx` |
| RF_04 Usuarios: crear, editar, desactivar y reactivar, con RUT válido y sin escalar privilegios | `pages/Usuarios.tsx`, `auth/permissions.ts` |
| RF_05 Carpetas por empresa (crear, renombrar, eliminar vacía), filtros por texto, departamento, tipo y fechas | `pages/Documentos.tsx`, `utils/documentos.ts` |
| RF_06 Carga masiva (50 archivos, 10 MB, tipo validado por contenido), escaneo de papel y descarga | `pages/Documentos.tsx`, `utils/archivos.ts`, `components/campos/Escaner.tsx` |
| RF_07 Estado y vencimiento | `utils/cumplimiento.ts` |
| RF_08 Formularios digitales de terreno | `pages/ConstructorFormato.tsx`, `components/FormularioFormato.tsx`, `pages/LlenarFormato.tsx` |
| RF_10 Firma en terreno (firma en pantalla) | `components/campos/FirmaPad.tsx` |
| RF_11 Dashboard y tareas pendientes | `pages/Dashboard.tsx`, `pages/Tareas.tsx` |
| RF_12 Auditoría (parcial: versión y datos automáticos por registro, bandeja de revisión) | `pages/Registros.tsx` |
| RNF_02 Aislamiento por empresa | `permissions.ts` + mock (**el backend debe aplicarlo también**) |
| RNF responsividad | `index.css` (computador y celular) |

## Cómo correrlo

Requiere Node.js 20 o superior.

```bash
npm install
npm run dev          # http://localhost:5173 (también accesible desde la red con la IP de la máquina)
```

Por defecto usa **datos de prueba en memoria** (no necesita el backend). Cuentas, todas con la clave `demo1234`:

| Correo | Rol |
|---|---|
| admin@santi.cl | Super administrador (Santi Consultores) |
| admin@andinos.cl | Administrador del cliente |
| supervisor@andinos.cl | Supervisor |
| prevencion@andinos.cl | Prevencionista |
| trabajador@andinos.cl | Trabajador |
| revisor@andinos.cl | Revisor / mandante (solo lectura) |

### Conectar con Django

Crear un archivo `.env.local`:

```
VITE_USE_MOCK=false
VITE_API_URL=/api
```

En desarrollo, Vite redirige `/api` a `http://127.0.0.1:8000` (ver `vite.config.ts`), así que no hace falta configurar CORS.

## Contrato con el backend

El acuerdo completo entre frontend y backend está en **[docs/CONTRATO_API.md](../docs/CONTRATO_API.md)**: reglas generales (JSON, fechas, token, errores), reglas que el backend debe hacer cumplir, valores fijos, permisos por rol, cada endpoint con ejemplos y cómo verificarlo.

Resumen de endpoints (todos con `Authorization: Bearer <token>`, salvo login y recuperación):

| Método | Ruta | Uso |
|---|---|---|
| POST | `/api/auth/login/` · `/api/auth/recuperar/` | Sesión y recuperación de clave |
| GET / POST / PUT | `/api/empresas/` · `/api/empresas/{id}/` | Clientes |
| GET | `/api/servicios/` · `/api/usuarios/` · `/api/trabajadores/?servicio=` | Servicios, usuarios y nómina |
| GET | `/api/carpetas/` · `/api/documentos/?empresa=` | Carpetas y documentos |
| POST | `/api/documentos/` · `/api/documentos/{id}/observaciones/` | Subir escaneo · observación del revisor |
| GET / POST / PATCH | `/api/formatos/` · `/api/formatos/{id}/` | Formatos y ficha técnica |
| POST | `/api/formatos/{id}/versiones/` · `/api/formatos/{id}/estado/` | Nueva versión y publicar / pausar / retirar |
| GET / POST | `/api/registros/` | Registros llenados |
| POST | `/api/registros/{id}/validacion/` | Aprobar o rechazar |

Las cuatro reglas que **no** pueden quedar solo en el frontend: aislamiento por empresa, permisos por rol, revalidar cada registro con su versión de formato y versiones inmutables.
Si se cambia algo del contrato, primero se actualiza `docs/CONTRATO_API.md` y se sube su versión.

## Arquitectura del frontend

```
src/
  api/          contrato ApiService + adaptadores (mock en memoria y HTTP a Django)
  auth/         sesión (AuthContext) y matriz de permisos por rol
  components/   Layout, RutaProtegida, EstadoBadge
  hooks/        useCarga (estado de carga/error de las pantallas)
  pages/        una pantalla por módulo
  utils/        reglas de negocio puras: RUT, cumplimiento, empresas, documentos
  types/        modelos del dominio
```

Decisiones:
- Las pantallas dependen de la interfaz `ApiService`, no de `fetch` (inversión de dependencias, SOLID). Por eso el mismo código funciona con datos de prueba o con Django, y las pruebas inyectan el mock.
- Las reglas de negocio (RUT, estados, semáforo) están en funciones puras en `utils/`, separadas de la interfaz, para probarlas de forma aislada.
- `HashRouter`: la app funciona en cualquier servidor estático sin configurar rutas.
- La sesión se guarda en `sessionStorage` (se borra al cerrar el navegador).

## Pruebas

```bash
npm test             # ejecuta las pruebas
npm run coverage     # pruebas + informe de cobertura (HTML en coverage/index.html)
```

160 pruebas en 15 archivos (cobertura 89,4 % de líneas). Los casos de aceptación por requerimiento están en `test/requerimientos.test.tsx` (CP-01-01 a CP-12-02):
- Unitarias de reglas de negocio: RUT, cumplimiento, permisos, **motor de reglas de los formatos** (`utils/validacion.test.ts`), **constructor** (`utils/constructor.test.ts`) y tareas del día (`utils/formatos.test.ts`).
- Del adaptador mock y del adaptador HTTP (`api/**/*.test.ts`).
- De integración con Testing Library (`pages/*.test.tsx`), incluidos flujos completos de la pauta: el supervisor llena la charla con firma y foto; el check-list con un ítem crítico en NO exige evidencia y da NO APTO; el prevencionista aprueba y rechaza; el administrador crea, publica y versiona un formato y el supervisor lo ve sin cambiar código.

### Evidencia de iteraciones

| Fecha | Iteración | Resultado | Hallazgo y corrección |
|---|---|---|---|
| 15-11 | 1 | 47 de 49 | El error del formulario de empresas estaba dentro del `<label>` y cambiaba el nombre accesible del campo. Se sacó de la etiqueta y se asoció con `aria-describedby`. |
| 15-11 | 2 | 49 de 49 | Cobertura 97 % de líneas. |
| 15-11 | 3 (pauta) | 75 de 84 | Pruebas de flujo nuevas. Hallazgos: (a) al crear un formato se veía un instante "Formato no encontrado" porque la lista no se recargaba al cambiar el id de la URL; se agregó una clave a `useCarga`. (b) **Error real**: guardar una versión nueva devolvía el formato publicado a "Borrador", porque la ficha técnica arrastraba el estado; se filtran solo los datos editables (`datosDeFormato`) en el constructor y en la API, con prueba de regresión. (c) La bandeja de revisión se desmontaba al recargar; ahora mantiene los datos mientras actualiza. |
| 15-11 | 4 | 84 de 84 | Cobertura: 88,9 % de sentencias, 82,8 % de ramas, 90,4 % de líneas (mínimo exigido: 60 %). |
| 29-11 | 5 | 92 de 92 | Cambios de la reunión con la clienta (observaciones y escaneo) y estilo de santiconsultores.cl. Cobertura: 89,5 % de sentencias, 84,5 % de ramas, 90,8 % de líneas. |
| 29-11 | 6 | 99 de 99 | Escáner de documentos (pendiente de la reunión): varias páginas, giro, filtro documento, orden y PDF. Probado también en Chrome real con una foto de papel. Cobertura: 87,3 % de sentencias, 83,8 % de ramas, 88,4 % de líneas (el dibujo en canvas solo se prueba en navegador). |
| 29-11 | 7 | 133 de 133 | 34 casos de aceptación por requerimiento (CP). Un caso de rechazo pasaba por el motivo equivocado (el registro no existía); se reescribió. |
| 29-11 | 8 | 160 de 160 | RF_01 (RUT de empresa y bloqueo), RF_04 (gestión de usuarios), RF_05 (carpetas y filtros) y RF_06 (carga masiva). Hallazgo: la lectura de la firma del archivo cortaba el base64 en un largo inválido y rechazaba JPG reales; se decodifica un bloque múltiplo de 4. Cobertura: 87,8 % de sentencias, 84,4 % de ramas, 89,4 % de líneas. |

## Publicar en línea para el cliente

`npm run build` genera la carpeta `dist/`: son archivos estáticos que funcionan en cualquier hosting (la app usa rutas con `#`, así que no hay que configurar redirecciones).

**Mientras no exista el backend**, se publica en modo demostración (datos de prueba en el navegador, no guarda nada real). **Cuando Django esté en línea**, se compila con:

```
VITE_USE_MOCK=false
VITE_API_URL=https://<dominio-del-backend>/api
```

y Django debe permitir el dominio del frontend en CORS.

### Opción A · Firebase Hosting (recomendada)

Gratis, con HTTPS y un enlace del tipo `https://santiapp-demo.web.app`. El proyecto ya trae `firebase.json`.

```bash
npm install -g firebase-tools
firebase login
firebase projects:create santiapp-demo     # o crear el proyecto en console.firebase.google.com
npm run build
firebase deploy --only hosting --project santiapp-demo
```

Para que Cintia pruebe una versión sin tocar la principal: `firebase hosting:channel:deploy revision-cliente --expires 7d` genera un enlace temporal.

### Opción B · Netlify o Vercel

- **Netlify Drop:** entrar a app.netlify.com/drop y arrastrar la carpeta `dist/`. Entrega un enlace al instante, sin instalar nada.
- **Vercel o Netlify conectados a GitHub:** comando de compilación `npm run build`, carpeta de salida `dist`. Cada `git push` publica una versión nueva y cada pull request tiene su propio enlace de vista previa.

### Opción C · Docker en el servidor del equipo (UbuntuDev)

El proyecto trae `Dockerfile` (compila con Node y sirve con nginx), `nginx.conf` y dos archivos de compose.

**Frontend solo, en modo demo:**

```bash
docker compose up -d --build      # http://<ip-del-servidor>:8080
```

**Plataforma completa** (`compose.produccion.yml`, en la raíz del repositorio): PostgreSQL 17 + Django + nginx. nginx sirve el frontend y redirige `/api/` al contenedor `backend:8000`, así ambos quedan en el mismo dominio y no hace falta CORS. La base y Django no exponen puertos hacia afuera.

```bash
echo "POSTGRES_PASSWORD=<clave-segura>" > .env
docker compose -f compose.produccion.yml up -d --build
```

Para que el cliente lo vea desde internet, el servidor necesita una IP pública o un dominio, idealmente con HTTPS (por ejemplo Caddy o Cloudflare Tunnel delante de nginx).

## Compilar para producción

```bash
npm run build        # genera dist/, que se puede servir con nginx o desde Django
```
