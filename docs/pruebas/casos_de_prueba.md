# SantiApp — Estrategia y casos de prueba (Avance 2)

**Alcance del avance:** RF_01 a RF_06 y los requerimientos no funcionales asociados (RNF_02 y RNF_04).
**Fecha de ejecución:** 29-11-2026
**Datos utilizados:** exclusivamente ficticios.

---

## 1. Resumen de resultados

| Indicador | Resultado |
|---|---|
| Pruebas automatizadas ejecutadas | **153** |
| Pruebas conformes (pasan) | **147** |
| No conformidades documentadas (`expected failure`) | **6** (ver sección 6) |
| Errores inesperados | **0** |
| Cobertura de código del backend | **91 %** (meta de la rúbrica: ≥ 60 %; meta EA1: ≥ 70 %) |
| Casos de acceso cruzado entre empresas (RNF_02) | **27 casos, 0 accesos exitosos** (meta EA1: ≥ 20 casos) |

Evidencias en la carpeta `docs/pruebas/evidencias/`:
- `ejecucion_pruebas.txt`: salida completa de la ejecución, con el resultado de cada prueba.
- `reporte_cobertura.txt`: reporte de cobertura por archivo.
- `cobertura_html/index.html`: reporte navegable de cobertura (líneas cubiertas y no cubiertas).

---

## 2. Estrategia de pruebas

| Aspecto | Decisión |
|---|---|
| Tipo de pruebas | Pruebas unitarias y de integración de la API REST (vista + serializador + modelo + base de datos). |
| Herramientas | `django.test` / `rest_framework.test.APITestCase`, `unittest.mock` y `coverage` 7.17.5. |
| Entorno | Contenedores Docker: Python 3.12, Django 5.2, Django REST Framework 3.16 y PostgreSQL 17. |
| Aislamiento | Cada prueba usa una base de datos temporal (`test_santiapp`) que se crea y destruye en cada ejecución, y una carpeta temporal para los archivos. No toca los datos de desarrollo. |
| Autenticación | Se usan tokens JWT reales (login) o autenticación forzada, según lo que se valide. |
| Fallos simulados | Con `unittest.mock` se simulan relojes (bloqueo de 15 min, enlaces que vencen), errores de almacenamiento y de base de datos. |
| No conformidades | Los criterios de la EA1 que el código aún no cumple se registran como pruebas `@expectedFailure`. No se ocultan: quedan visibles en cada ejecución como pendientes. |
| Pruebas del frontend | No se implementaron en este avance. La lógica de negocio y las reglas de seguridad residen en el backend. La interfaz se verificó manualmente en el navegador. |

### Cómo ejecutar las pruebas

```bash
docker compose exec backend sh -c "coverage run --source=usuarios,config manage.py test usuarios -v 2 && coverage report --omit='*/migrations/*,*/test*'"
```

---

## 3. Cobertura por módulo

| Archivo | Responsabilidad | Cobertura |
|---|---|---|
| `acceso_correo.py` | Inicio de sesión y bloqueo por intentos (RF_01) | 96 % |
| `recuperacion_clave.py` | Restablecimiento de contraseña por correo (RF_01) | 88 % |
| `sesion.py` | Pantalla de inicio y menú según el rol (RF_01, RF_02) | 96 % |
| `permisos_empresa.py` | Reglas de roles y alcance por empresa (RF_02) | 89 % |
| `empresas.py` | Gestión de empresas cliente (RF_03) | 84 % |
| `views.py` / `serializers.py` | Gestión de usuarios (RF_04) | 98 % / 94 % |
| `vinculos_empresa.py` | Vínculo usuario-empresa, RUT y correo únicos (RF_04) | 87 % |
| `estructura_documental.py` | Departamentos, carpetas, búsqueda, carga y descarga (RF_05, RF_06) | 96 % |
| `almacenamiento_documental.py` | Validación de archivos y SHA-256 (RF_06) | 58 % |
| `models.py` | Modelo de datos | 98 % |
| `management/commands/cargar_demo.py` | Datos de demostración | 100 % |
| **Total** | | **91 %** |

`almacenamiento_documental.py` tiene la cobertura más baja. Las ramas sin cubrir corresponden a validaciones de archivos Office (DOCX/XLSX): cifrados, con macros o con estructura interna inválida. Se recomienda agregar esos casos en el próximo avance.

---

## 4. Casos de prueba por requerimiento funcional

Columnas:
- **Entrada:** datos de la prueba.
- **Acción:** operación ejecutada.
- **Resultado esperado:** lo que exige el criterio de aceptación.
- **Obtenido:** resultado de la ejecución del 29-11-2026.

Todas las pruebas están en `backend/usuarios/`.

### RF_01 — Autenticación de usuarios

| ID | Criterio EA1 | Entrada | Acción | Resultado esperado | Obtenido | Prueba automatizada |
|---|---|---|---|---|---|---|
| CP-01-01 | 1 | Cuenta interna con correo y contraseña válidos | POST `/api/auth/login/` | 200 y tokens JWT (acceso y refresco) | ✅ Conforme | `test_acceso_correo_rf01.test_acceso_interno_por_correo` |
| CP-01-02 | 1 | El mismo correo registrado en dos empresas | Login con correo + RUT de cada empresa | Cada RUT identifica la cuenta correcta | ✅ Conforme | `test_acceso_correo_rf01.test_mismo_correo_identifica_cuentas_por_rut_de_empresa` |
| CP-01-03 | 2 | Contraseña incorrecta, correo inexistente y RUT equivocado | Login | 401 con el mismo mensaje en todos los casos ("Credenciales no válidas."), sin indicar qué dato falló | ✅ Conforme | `test_acceso_correo_rf01.test_rechazos_devuelven_el_mismo_mensaje` |
| CP-01-04 | 1 | Cuenta de una empresa desactivada | Login por correo y por usuario | Acceso rechazado por ambas vías | ✅ Conforme | `test_acceso_correo_rf01.test_desactivacion_de_empresa_impide_acceso_por_ambas_vias` |
| CP-01-05 | 3 | 5 contraseñas incorrectas consecutivas (reloj simulado) | Login a los 0 min, 14:59 min y 15:00 min | Bloqueo en el 5.º intento; a los 14:59 se rechaza incluso con la clave correcta; a los 15:00 el acceso se libera y el contador vuelve a 0 | ✅ Conforme | `test_bloqueo_rf01.test_bloquea_al_quinto_intento_y_expira_en_quince_minutos` |
| CP-01-06 | 3 | 4 intentos fallidos y luego la clave correcta | Login | El acceso correcto reinicia el contador de intentos | ✅ Conforme | `test_bloqueo_rf01.test_acceso_correcto_reinicia_intentos_consecutivos` |
| CP-01-07 | 3 | Mismo correo en las empresas A y B; 5 fallos en A | Login en B con la clave correcta | El bloqueo de A no afecta a la cuenta de B | ✅ Conforme | `test_bloqueo_rf01.test_el_bloqueo_no_afecta_el_mismo_correo_en_otra_empresa` |
| CP-01-08 | 3 | Correo que no existe | Login fallido | No se crea un contador de intentos (no revela cuentas) | ✅ Conforme | `test_bloqueo_rf01.test_identidad_inexistente_no_genera_contador` |
| CP-01-09 | 4 | Cuenta con correo registrado | Solicitar recuperación, abrir enlace y cambiar clave | Correo con enlace; la clave cambia; el enlace solo sirve una vez | ✅ Conforme | `test_recuperacion_rf01.test_envio_cambio_y_uso_unico` |
| CP-01-10 | 4 | Enlace de recuperación (reloj simulado +1 h) | Usar el enlace después de 1 hora | 400: el enlace venció y la clave no cambia | ✅ Conforme | `test_recuperacion_rf01.test_enlace_vence_en_una_hora` |
| CP-01-11 | 4 | Correo existente, correo inexistente y 6 solicitudes seguidas | POST `/api/auth/recuperar/` | Misma respuesta (202) exista o no la cuenta; la 6.ª solicitud se limita (429) | ✅ Conforme | `test_recuperacion_rf01.test_respuesta_uniforme_y_limite_de_solicitudes` |
| CP-01-12 | 4 | Correo compartido por dos empresas | Recuperar indicando el RUT de la empresa B | Solo cambia la clave de la cuenta de B | ✅ Conforme | `test_recuperacion_rf01.test_recuperacion_elige_empresa_con_correo_compartido` |
| CP-01-13 | 4 | Cuenta desactivada | Solicitar recuperación | No se envía enlace | ✅ Conforme | `test_recuperacion_rf01.test_una_cuenta_inactiva_no_recibe_enlace` |
| CP-01-14 | 1 | Cuenta Administrador | GET `/api/auth/sesion/` con JWT | Inicio administrativo con las secciones Inicio, Usuarios, Profesionales, Empresas y Documentos | ✅ Conforme | `test_inicio_por_rol_rf01.test_administrador_recibe_inicio_administrativo` |
| CP-01-15 | 1 | Cuenta Gerente PYME | GET `/api/auth/sesion/` | Inicio en "Usuarios", con las secciones de su rol | ✅ Conforme | `test_inicio_por_rol_rf01.test_gerente_abre_usuarios` |
| CP-01-16 | 1 | Cuentas RRHH, Prevencionista, Supervisor y Trabajador | GET `/api/auth/sesion/` | Inicio sin gestión de usuarios | ✅ Conforme | `test_inicio_por_rol_rf01.test_otros_roles_reciben_inicio_sin_gestion_de_usuarios` |
| CP-01-17 | 1 | Sin token; token de una empresa que luego se desactiva | GET `/api/auth/sesion/` | 401 sin token; 403 si la empresa fue desactivada | ✅ Conforme | `test_inicio_por_rol_rf01.test_sesion_requiere_jwt_y_empresa_activa` |
| CP-01-18 | RNF_04 | Login válido | Revisar la vigencia de los tokens | Acceso: 15 min; refresco: 30 min | ✅ Conforme | `test_sesion_rnf04.test_login_entrega_tokens_con_la_duracion_definida` (y `test_duracion_configurada_de_los_tokens`) |
| CP-01-19 | RNF_04 | Token de refresco válido | POST `/api/auth/refresh/` | Nuevo token de acceso y nuevo token de refresco (rotación) | ✅ Conforme | `test_sesion_rnf04.test_renovacion_entrega_nuevo_acceso_y_nuevo_refresco` |
| CP-01-20 | RNF_04 | Token de refresco inválido | POST `/api/auth/refresh/` | 401 | ✅ Conforme | `test_sesion_rnf04.test_token_de_refresco_invalido_es_rechazado` |
| CP-01-21 | RNF_04 | Clave de 6 caracteres | Crear usuario | 400, usuario no creado | ✅ Conforme | `test_conformidad_ea1.test_p01_rechaza_clave_de_menos_de_8_caracteres` |
| CP-01-22 | RNF_04 | Clave solo numérica | Crear usuario | 400 | ✅ Conforme | `test_conformidad_ea1.test_p02_rechaza_clave_solo_numerica` |
| CP-01-23 | RNF_04 | Clave común (`password`) | Crear usuario | 400 | ✅ Conforme | `test_conformidad_ea1.test_p03_rechaza_clave_comun` |
| CP-01-24 | RNF_04 | Clave con letras y números | Crear usuario | 201 | ✅ Conforme | `test_conformidad_ea1.test_p04_acepta_clave_con_letras_y_numeros` |
| CP-01-25 | RNF_04 | Clave solo con letras (`montajesdelnorte`) | Crear usuario | 400 (la EA1 exige letras **y** números) | ❌ **No conforme**: se acepta (201). Ver NC-01 | `test_conformidad_ea1.test_p05_no_conformidad_rechaza_clave_solo_con_letras` |

### RF_02 — Control de acceso por roles

| ID | Criterio EA1 | Entrada | Acción | Resultado esperado | Obtenido | Prueba automatizada |
|---|---|---|---|---|---|---|
| CP-02-01 | 2 | Sin token JWT | GET a sesión, usuarios, empresas y perfil profesional | 401 en todas las rutas | ✅ Conforme | `test_matriz_rf02.test_acceso_directo_sin_jwt` |
| CP-02-02 | 1 | Administrador | Consultar módulos | Ve y accede a todos los módulos | ✅ Conforme | `test_matriz_rf02.test_administrador_ve_y_consulta_los_modulos_disponibles` |
| CP-02-03 | 1, 2 | Gerente PYME | Consultar usuarios, empresas y perfiles | Accede a los usuarios de su empresa; 403 en empresas y perfiles | ✅ Conforme | `test_matriz_rf02.test_gerente_solo_ve_y_administra_usuarios_de_su_empresa` |
| CP-02-04 | 2 | RRHH, Prevencionista, Supervisor y Trabajador | Escribir la URL de módulos de administración | 403 ("acceso denegado") sin datos | ✅ Conforme | `test_matriz_rf02.test_cuatro_roles_operativos_no_pueden_administrar_modulos` |
| CP-02-05 | 2 | Gerente PYME | Intentar asignar el rol Gerente o crear fuera de su empresa | 400; no puede escalar privilegios | ✅ Conforme | `test_gerente_pyme.test_no_puede_escalar_rol_ni_crear_fuera_de_su_empresa` |
| CP-02-06 | 2 | Administrador (no superusuario) | Asignar el rol Administrador al crear o editar | 400; solo el superusuario puede hacerlo | ✅ Conforme | `test_paso_2234.test_admin_no_puede_asignar_administrador_en_creacion_ni_edicion` |
| CP-02-07 | 2 | Superusuario | Asignar el rol Administrador | 201 / 200 | ✅ Conforme | `test_paso_2234.test_superusuario_puede_asignar_administrador_en_ambas_operaciones` |
| CP-02-08 | 2 | Cuenta con rol "Usuario" | Administrar cuentas | 403 | ✅ Conforme | `test_paso_2234.test_usuario_normal_no_puede_administrar_cuentas` |
| CP-02-09 | 2 | Gerente PYME de la empresa | Consultar documentos de su empresa | 200 (matriz: "Sí") | ✅ Conforme | `test_conformidad_ea1.test_m01_gerente_consulta_documentos_de_su_empresa` |
| CP-02-10 | 2 | Trabajador | Consultar documentos de la empresa | 403 (matriz: solo documentos propios) | ✅ Conforme | `test_conformidad_ea1.test_m02_trabajador_no_gestiona_documentos_de_la_empresa` |
| CP-02-11 | 2 | Supervisor de faena | Consultar documentos de la empresa | 403 (matriz: "Limitado") | ✅ Conforme | `test_conformidad_ea1.test_m03_supervisor_no_gestiona_documentos_de_la_empresa` |
| CP-02-12 | 1 | Encargado RRHH | Consultar documentos de su empresa | 200 (matriz: "Sí") | ❌ **No conforme**: 403. Ver NC-02 | `test_conformidad_ea1.test_m04_no_conformidad_rrhh_consulta_documentos_de_su_empresa` |
| CP-02-13 | 1 | Prevencionista | Consultar documentos de su empresa | 200 (matriz: "Sí") | ❌ **No conforme**: 403. Ver NC-02 | `test_conformidad_ea1.test_m05_no_conformidad_prevencionista_consulta_documentos_de_su_empresa` |
| CP-02-14 | — | Cuentas protegidas (superusuario, staff) | Editar o desactivar | Rechazado | ✅ Conforme | `test_paso_2234.test_cuentas_protegidas` |
| CP-02-15 | — | Ficha de un profesional | Consultar, editar y validar longitudes | Solo el Administrador; validaciones aplicadas | ✅ Conforme | `test_perfil_profesional.*` (4 pruebas) |

Los criterios 3 y 4 del RF_02 (el Trabajador solo ve sus documentos y el Supervisor solo sus faenas) dependen de módulos de avances posteriores: documentos asociados a trabajadores y faenas (RF_13).

### RF_03 — Gestión multiempresa

| ID | Criterio EA1 | Entrada | Acción | Resultado esperado | Obtenido | Prueba automatizada |
|---|---|---|---|---|---|---|
| CP-03-01 | 1 | Razón social, RUT válido y contacto | Crear, editar, desactivar y reactivar | 201 / 200; no se permite eliminar (405) | ✅ Conforme | `test_empresas_rf03.test_crear_editar_desactivar_y_reactivar` |
| CP-03-02 | 1 | RUT con dígito verificador erróneo; RUT duplicado con otro formato | Crear empresa | 400 en ambos casos | ✅ Conforme | `test_empresas_rf03.test_rechazar_rut_invalido_y_duplicado` |
| CP-03-03 | 2 | Usuario no administrador | Listar, ver, crear o modificar empresas | 403; la empresa no cambia | ✅ Conforme | `test_empresas_rf03.test_restringir_consulta_y_modificacion` |
| CP-03-04 | 2 | Usuario de la empresa A | Acceder a datos de la empresa B | Rechazado | ✅ Conforme | 27 casos de RNF_02 (sección 5) |
| CP-03-05 | 2 | Administrador crea una empresa | Consultar sus departamentos | La empresa nace con los 4 departamentos | ✅ Conforme | `test_estructura_documental_rf05.test_nueva_empresa_tiene_cuatro_departamentos` |
| CP-03-06 | 3 | Empresa con requisitos y sin documentos | `GET /api/cumplimiento/` | 0 % y rojo (ya no 100 % verde) | ✅ Conforme | `tests_cumplimiento.test_requisitos_sin_documentos_dan_cero_rojo` |
| CP-03-07 | 3 | Empresa sin exigencias | `GET /api/cumplimiento/` | `sin_requisitos: true`, sin porcentaje | ✅ Conforme | `tests_cumplimiento.test_sin_requisitos_no_es_cien_por_ciento` |
| CP-03-08 | 3 | Requeridos vigentes, por vencer, vencidos, pendientes, rechazados y faltantes | `GET /api/cumplimiento/` | Solo vigentes y por vencer suman | ✅ Conforme | `tests_cumplimiento.test_rechazados_pendientes_y_vencidos_no_suman` |
| CP-03-09 | 3 | 90 %, 89 %, 70 % y 69 % | Calcular el semáforo | Verde, amarillo, amarillo y rojo | ✅ Conforme | `tests_cumplimiento.test_umbrales_del_semaforo` |
| CP-03-10 | 3 | Cuenta de la empresa A; SUPER_ADMIN | Pedir el cumplimiento de B | A recibe 404; el SUPER_ADMIN ve todas | ✅ Conforme | `tests_cumplimiento.test_aislamiento_y_roles` |

El criterio 3 del RF_03 (porcentaje de cumplimiento en la vista maestra) se calcula en el servidor desde HR-23: `GET /api/cumplimiento/` alimenta el dashboard y la columna "Cumplimiento" de la lista de empresas (`pages/cumplimiento.test.tsx`).

### RF_04 — Gestión de usuarios por empresa

| ID | Criterio EA1 | Entrada | Acción | Resultado esperado | Obtenido | Prueba automatizada |
|---|---|---|---|---|---|---|
| CP-04-01 | 1, 2 | RUT de persona ya registrado en la misma empresa (con otro formato) | Crear usuario | 400; el mismo RUT sí se permite en otra empresa | ✅ Conforme | `test_usuarios_rf04.test_rut_unico_por_empresa` |
| CP-04-02 | 2 | Correo repetido con distinta capitalización | Crear usuario en la misma empresa y en otra | 400 en la misma empresa; 201 en otra | ✅ Conforme | `test_cierre_rf04.test_correo_ignora_mayusculas_dentro_de_empresa_y_es_independiente_entre_empresas` |
| CP-04-03 | 2 | Editar el correo a uno ya usado | PATCH usuario | 400; con un correo nuevo, 200 | ✅ Conforme | `test_cierre_rf04.test_editar_correo_actualiza_indice_por_empresa` |
| CP-04-04 | 1 | Cuenta de cliente sin nombre o sin correo | Crear usuario | 400 indicando el campo | ✅ Conforme | `test_cierre_rf04.test_exige_nombre_y_correo_para_cuentas_cliente` |
| CP-04-05 | 3 | Usuario activo | Desactivar, intentar login y reactivar | Con la cuenta desactivada no inicia sesión y su vínculo se conserva; al reactivar vuelve a entrar | ✅ Conforme | `test_cierre_rf04.test_desactivacion_bloquea_login_y_conserva_vinculo` |
| CP-04-06 | 1 | Cuenta existente sin empresa | Vincular a una empresa y editar el RUT | Exige RUT; vincula y actualiza | ✅ Conforme | `test_usuarios_rf04.test_vincular_cuenta_existente_y_editar_rut` |
| CP-04-07 | 1 | Empresa inactiva; cuenta protegida | Crear o vincular | 400 | ✅ Conforme | `test_usuarios_rf04.test_rechaza_empresa_inactiva_y_vinculo_de_cuenta_protegida` |
| CP-04-08 | 1 | Gerente PYME | Listar y consultar el contexto | Solo ve los usuarios de su empresa | ✅ Conforme | `test_gerente_pyme.test_contexto_y_listado_limitados_a_su_empresa` |
| CP-04-09 | 1, 3 | Gerente PYME | Crear, editar y desactivar un usuario de su empresa | 201 / 200 | ✅ Conforme | `test_gerente_pyme.test_crear_editar_y_desactivar_usuario_local` |
| CP-04-10 | 1 | Administrador | Editar datos, rol y estado de una cuenta | Cambios aplicados | ✅ Conforme | `test_paso_2234.test_edicion_y_cambio_de_estado_de_cuenta_normal` |
| CP-04-11 | 1 | Rol interno "Profesional" con el grupo ya creado | Crear usuario | 201 | ✅ Conforme | `test_conformidad_ea1.test_d01_crea_usuario_profesional_si_el_rol_ya_existe` |
| CP-04-12 | 1 | Base de datos recién instalada (solo migraciones) | Crear usuario "Profesional" | 201 | ❌ **Defecto**: error 500. Ver NC-03 | `test_conformidad_ea1.test_d02_no_conformidad_crea_profesional_en_base_de_datos_nueva` |

### RF_05 — Estructura documental por departamento y carpeta

| ID | Criterio EA1 | Entrada | Acción | Resultado esperado | Obtenido | Prueba automatizada |
|---|---|---|---|---|---|---|
| CP-05-01 | 1 | Empresa nueva | Listar departamentos | RRHH, Prevención, Operaciones y Administración General | ✅ Conforme | `test_estructura_documental_rf05.test_nueva_empresa_tiene_cuatro_departamentos` |
| CP-05-02 | 2 | Carpeta "Contratos" y luego "CONTRATOS" | Crear y renombrar | 201; el duplicado (sin distinguir mayúsculas) da 400; renombrar da 200 | ✅ Conforme | `test_estructura_documental_rf05.test_crear_renombrar_y_rechazar_duplicados` |
| CP-05-03 | 2 | Carpeta con documento y carpeta vacía | Eliminar | 409 si tiene documentos; 204 si está vacía | ✅ Conforme | `test_documentos_rf05.test_solo_se_pueden_eliminar_carpetas_vacias` |
| CP-05-04 | 2 | Carpeta con documentos | Eliminar | 409; los documentos se conservan | ✅ Conforme | `test_documentos_masivos_rf06.test_17_no_elimina_carpeta_con_documentos` |
| CP-05-05 | 3 | 4 documentos con distinto nombre, tipo y fecha | Buscar `nombre=CONTRATO`, `tipo=laboral`, `desde=hasta=05-11` | Solo el documento que cumple todos los filtros; un rango invertido da 400 | ✅ Conforme | `test_documentos_rf05.test_busqueda_por_nombre_tipo_y_rango_inclusivo` |
| CP-05-06 | 2 | Trabajador | Listar departamentos o crear carpeta | 403 | ✅ Conforme | `test_estructura_documental_rf05.test_trabajador_no_administra_carpetas` |
| CP-05-07 | — | Gerente de A con identificadores de B mezclados en la URL | GET / PATCH / DELETE | 404; la carpeta no cambia | ✅ Conforme | `test_estructura_documental_rf05.test_gerente_no_accede_a_otra_empresa_ni_mezclando_identificadores`, `test_documentos_rf05.test_gerente_no_busca_ni_elimina_carpetas_ajenas` |

Pendiente: los criterios 3 y 4 del RF_05 incluyen buscar y asociar por **trabajador** y **faena**. Las faenas corresponden al RF_13, planificado para el siguiente avance.

### RF_06 — Carga individual y masiva de documentos

| ID | Criterio EA1 | Entrada | Acción | Resultado esperado | Obtenido | Prueba automatizada |
|---|---|---|---|---|---|---|
| CP-06-01 | 1 | PDF válido; Administrador y Gerente | Carga individual | 201; archivo guardado con nombre UUID, permisos privados (0600), en la ruta empresa/departamento/carpeta, con su hash SHA-256 | ✅ Conforme | `test_documentos_rf06.test_01`, `test_02` |
| CP-06-02 | 1 | Imagen JPG / PNG | Carga individual | 201 | ✅ Conforme | `test_conformidad_ea1.test_l01_acepta_imagen_jpg`, `test_l02_acepta_imagen_png` |
| CP-06-03 | 3 | Archivo `.exe` | Carga | 400 con mensaje; no se guarda nada | ✅ Conforme | `test_documentos_rf06.test_07_rechaza_extension_no_permitida` |
| CP-06-04 | 3 | `falso.pdf` cuyo contenido no es PDF | Carga | 400 ("el contenido no coincide con su extensión") | ✅ Conforme | `test_documentos_rf06.test_11_rechaza_contenido_incorrecto` |
| CP-06-05 | 1, 3 | PDF de 9 MB | Carga | 201 | ✅ Conforme | `test_conformidad_ea1.test_l03_acepta_pdf_de_menos_de_10_mb` |
| CP-06-06 | 1, 3 | Archivo mayor que el límite del código (20 MiB) | Carga | 400 | ✅ Conforme | `test_documentos_rf06.test_08_rechaza_archivo_demasiado_grande` |
| CP-06-07 | 1, 3 | PDF de 15 MB | Carga | 400 (la EA1 fija 10 MB) | ❌ **No conforme**: se acepta. Ver NC-04 | `test_conformidad_ea1.test_l04_no_conformidad_rechaza_archivo_de_mas_de_10_mb` |
| CP-06-08 | — | Solicitud sin archivo o sin metadatos | Carga | 400 | ✅ Conforme | `test_documentos_rf06.test_09`, `test_10` |
| CP-06-09 | — | Campos internos manipulados (hash, tamaño, autor) | Carga | Se ignoran; el sistema calcula sus propios valores | ✅ Conforme | `test_documentos_rf06.test_12_metadatos_internos_no_manipulables` |
| CP-06-10 | — | Falla simulada de la base de datos durante la carga | Carga | No quedan archivos huérfanos en disco | ✅ Conforme | `test_documentos_rf06.test_13_limpia_archivo_si_falla_base_de_datos` |
| CP-06-11 | — | Dos archivos con el mismo nombre | Carga | Se guardan con nombres internos distintos (UUID) | ✅ Conforme | `test_documentos_rf06.test_14_nombres_iguales_generan_uuid_diferentes` |
| CP-06-12 | 2 | Lote de 3 PDF válidos | Carga masiva | 201 y resumen con total recibidos / guardados / rechazados | ✅ Conforme | `test_documentos_masivos_rf06.test_01`, `test_02` |
| CP-06-13 | 2 | Lote mixto: válidos + `.exe` + PDF falso | Carga masiva | 200; guarda los válidos y lista los rechazados con su motivo | ✅ Conforme | `test_documentos_masivos_rf06.test_07_carga_parcial` |
| CP-06-14 | 2 | Lote solo con archivos inválidos | Carga masiva | 400; resumen 0 guardados | ✅ Conforme | `test_documentos_masivos_rf06.test_08_todos_los_archivos_invalidos` |
| CP-06-15 | 2 | Lote vacío; lote de 21 archivos; lote que supera 100 MiB | Carga masiva | 400; no se guarda nada | ✅ Conforme | `test_documentos_masivos_rf06.test_09`, `test_10`, `test_11` |
| CP-06-16 | 2 | Lote de 50 archivos | Carga masiva | 201 (la EA1 admite hasta 50) | ❌ **No conforme**: 400 (límite de 20). Ver NC-04 | `test_conformidad_ea1.test_l05_no_conformidad_carga_masiva_admite_50_archivos` |
| CP-06-17 | — | Falla simulada al guardar el 2.º documento de un lote | Carga masiva | 500; el 1.º documento queda guardado y el archivo del 2.º se elimina (no quedan archivos huérfanos) | ✅ Conforme | `test_documentos_masivos_rf06.test_18_fallo_persistencia_segundo_documento` |
| CP-06-18 | — | Documento cargado | Descargar | 200; contenido idéntico (SHA-256), nombre original, tipo MIME correcto y cabeceras `no-store` / `nosniff` | ✅ Conforme | `test_documentos_descarga_rf06.test_01`, `test_02`, `test_10` a `test_14` |
| CP-06-19 | — | Documento inexistente, sin archivo o con el archivo físico borrado | Descargar | 404 | ✅ Conforme | `test_documentos_descarga_rf06.test_07`, `test_08`, `test_09` |
| CP-06-20 | — | Falla simulada del almacenamiento | Descargar | 500 controlado y registro en el log | ✅ Conforme | `test_documentos_descarga_rf06.test_15_error_almacenamiento` |
| CP-06-21 | — | Trabajador; usuario sin sesión | Cargar o descargar | 403 / 401 | ✅ Conforme | `test_documentos_rf06.test_05`, `test_06`; `test_documentos_masivos_rf06.test_05`, `test_06`; `test_documentos_descarga_rf06.test_05`, `test_06` |

### RF_08 — Inspección de área (HR-15, preguntas provisorias de prueba)

| ID | Criterio | Entrada | Acción | Resultado esperado | Obtenido | Prueba automatizada |
|---|---|---|---|---|---|---|
| CP-08-01 | Formato publicado | `SC-PRP-INS-01` | Consultar los formatos | Publicado, semanal, valida el prevencionista, 13 condiciones y sin ítems críticos | ✅ Conforme | `tests_inspeccion.test_publicada_con_sus_preguntas` |
| CP-08-02 | Registro sin hallazgos | Todas las condiciones en SÍ | Enviar el registro | 201, resultado `APTO`, documento en "Inspecciones y check-lists" | ✅ Conforme | `tests_inspeccion.test_todo_en_si_queda_apto` |
| CP-08-03 | Hallazgo | Una condición en NO | Enviar sin y con observación y foto | Sin evidencia, 400; con evidencia, 201 y resultado `OBS`, sin aviso NO APTO | ✅ Conforme | `tests_inspeccion.test_un_no_exige_observacion_y_foto_y_queda_observado` |
| CP-08-04 | Base existente | Formato sin configurar (como producción) | Aplicar y revertir la migración 0019 | Se publica una sola vez; si ya estaba configurado, no se toca | ✅ Conforme | `tests_inspeccion.test_migracion_solo_publica_si_sigue_sin_configurar` |
| CP-08-05 | Tareas del supervisor | Supervisor de la faena | Abrir la inspección desde sus tareas | Muestra el formato con sus 13 condiciones | ✅ Conforme | `pages/inspeccion.test.tsx` |

### RF_09 — Capacitaciones con evaluación (HR-37 a HR-39)

| ID | Caso | Precondición | Pasos | Resultado esperado | Estado | Evidencia |
|---|---|---|---|---|---|---|
| CP-09-01 | Crear una capacitación | Prevencionista | Título, contenido, preguntas con su respuesta correcta y puntaje mínimo | 201, queda en su empresa y en la bitácora | ✅ Conforme | `tests_capacitaciones.test_el_prevencionista_crea_la_capacitacion_con_su_prueba` |
| CP-09-02 | Respuesta correcta oculta | Capacitación creada | Consultarla como supervisor y administrador del cliente | La ven sin la respuesta correcta y no la modifican (403); trabajador y revisor, 403 | ✅ Conforme | `tests_capacitaciones.test_permisos_por_rol_y_respuesta_correcta_oculta` |
| CP-09-03 | Aislamiento entre empresas | Prevencionista de otra empresa | Listar, abrir, editar y crear en la empresa ajena | Lista vacía, 404, 404 y 403; el material ajeno se rechaza | ✅ Conforme | `tests_capacitaciones.test_aislamiento_entre_empresas` |
| CP-09-04 | Prueba no válida | Prevencionista | Sin preguntas, opciones vacías o repetidas, sin respuesta correcta, puntaje fuera de 1 a 100 | 400 con el número de la pregunta; no se guarda | ✅ Conforme | `tests_capacitaciones.test_validacion_de_los_datos_y_de_la_prueba` |
| CP-09-05 | Editar y desactivar | Capacitación creada | Cambiar el puntaje y desactivar | Queda en la bitácora; el supervisor deja de verla | ✅ Conforme | `tests_capacitaciones.test_editar_y_desactivar` |
| CP-09-06 | Pantalla | Prevencionista y supervisor | Crear, editar y desactivar; consultar | Flujo completo desde la app | ✅ Conforme | `pages/capacitaciones.test.tsx` |
| CP-09-07 | Registrar la realización | Supervisor con faena asignada | Fecha, hora, lugar y asistentes | 201; aviso al trabajador con cuenta y al administrador por quien no tiene | ✅ Conforme | `tests_realizacion_capacitacion.test_el_supervisor_registra_la_realizacion_y_se_avisa` |
| CP-09-08 | Responder la prueba | Trabajador asistente | Responder desde su cuenta y volver a responder | El servidor calcula el puntaje; la segunda vez, 409; nunca recibe la respuesta correcta | ✅ Conforme | `tests_realizacion_capacitacion.test_la_prueba_se_responde_una_vez_y_el_servidor_calcula` |
| CP-09-09 | Borde del puntaje mínimo | 2 de 3 correctas (66 %) | Mínimo 66 y mínimo 67 | Aprueba con 66 y reprueba con 67 | ✅ Conforme | `tests_realizacion_capacitacion.test_borde_exacto_del_minimo` |
| CP-09-10 | Reinducción pendiente | Trabajador reprobado | Registrar de nuevo, reprobar y luego aprobar | Pendiente hasta que aprueba | ✅ Conforme | `tests_realizacion_capacitacion.test_reprobar_deja_reinduccion_pendiente_hasta_aprobar` |
| CP-09-11 | Prueba de ese día | Capacitación realizada | Editarla y desactivarla antes de que responda | Responde la prueba original | ✅ Conforme | `tests_realizacion_capacitacion.test_la_realizacion_conserva_la_prueba_de_ese_dia` |
| CP-09-12 | Asistente sin cuenta | Trabajador de la nómina sin cuenta | Registrarlo y crear después su cuenta | Queda pendiente y luego puede responder | ✅ Conforme | `tests_realizacion_capacitacion.test_un_asistente_sin_cuenta_responde_cuando_se_la_crean` |
| CP-09-13 | Permisos y aislamiento | Otros roles, otra faena y otra empresa | Registrar, consultar y responder por otro | 403, 404 o lista vacía | ✅ Conforme | `tests_realizacion_capacitacion.test_permisos_faenas_y_aislamiento`, `test_nadie_responde_ni_ve_la_prueba_de_otro` |
| CP-09-14 | Pantallas | Supervisor y trabajador | Registrar, responder y registrar la reinducción | Flujo completo desde la app | ✅ Conforme | `pages/realizacionCapacitacion.test.tsx` |
| CP-09-15 | Firma obligatoria | Supervisor y trabajador | Registrar o responder sin firma o con el lienzo en blanco | 400; no se guarda nada | ✅ Conforme | `tests_respaldo_capacitacion.test_la_firma_es_obligatoria_y_con_trazo` |
| CP-09-16 | PDF por trabajador | Prueba respondida y firmada | Revisar la carpeta Capacitación | PDF asociado al trabajador y a la faena, con SHA-256; quien no respondió no tiene | ✅ Conforme | `tests_respaldo_capacitacion.test_guarda_un_pdf_por_trabajador_en_su_carpeta` |
| CP-09-17 | Constancia de las firmas | Prueba respondida | Revisar las firmas guardadas | Quién firmó, modalidad, hash de la imagen y bitácora | ✅ Conforme | `tests_respaldo_capacitacion.test_constancia_de_las_dos_firmas` |
| CP-09-18 | Integridad del respaldo | PDF guardado | Verificar, alterar el archivo y verificar | Íntegro y luego alterado | ✅ Conforme | `tests_respaldo_capacitacion.test_integridad_verificable` |
| CP-09-19 | Acceso al PDF | Otro trabajador y otra empresa | Descargar el PDF ajeno | 404; el propio trabajador y el prevencionista lo descargan | ✅ Conforme | `tests_respaldo_capacitacion.test_visible_solo_para_quien_corresponde` |

### RF_10 — Firma en canvas

> **Agregado el 20-12-2026 (HR-22).** Esta sección está fuera del alcance del Avance 2. Los casos usan un **mecanismo demostrativo de firma electrónica simple, sin proveedor externo**: una firma manuscrita dibujada en un `<canvas>` y guardada como PNG, sin certificado ni firma electrónica avanzada. En las pruebas, la firma es un PNG generado por el propio código de prueba. El mecanismo, su valor jurídico y sus limitaciones se explican en [`docs/FIRMA_CANVAS.md`](../FIRMA_CANVAS.md).
>
> Las pruebas del backend están en `backend/operacion/`. Resultado de la ejecución del 20-12-2026: suite completa del backend, 324 pruebas OK; frontend, 237 pruebas OK.

| ID | Criterio RF_10 | Entrada | Acción | Resultado esperado | Obtenido | Prueba automatizada |
|---|---|---|---|---|---|---|
| CP-10-01 | Captura | PNG con trazo; lienzo transparente o blanco; JPEG; texto; PNG dañado | Validar la firma | Se acepta solo el PNG con trazo; los demás se rechazan con su motivo ("en blanco", "PNG", "dañada") | ✅ Conforme | `tests.ReglasTests.test_firma_dibujada_valida_y_rechazos`, `tests.RegistrosTests.test_firma_en_blanco_no_se_acepta` |
| CP-10-02 | Captura | Canvas sin trazo; canvas angosto (celular) | Dibujar y aceptar | "Aceptar firma" deshabilitado sin trazo; el trazo cae bajo el dedo | ✅ Conforme | `frontend/src/components/campos/FirmaPad.test.tsx` |
| CP-10-03 | 3 | Fila con firma y sin trabajador; trabajador de otra faena | Enviar registro | 400; no se guarda | ✅ Conforme | `tests_firmante.test_una_fila_con_firma_y_sin_trabajador_se_rechaza`, `test_un_trabajador_de_otra_faena_se_rechaza` |
| CP-10-04 | 3 | Trabajador elegido de la nómina | Enviar registro | La firma queda "Elegido de la nómina" con quién verificó la identidad, y el PDF lo muestra | ✅ Conforme | `tests_firmante.test_la_firma_guarda_la_identificacion_y_quien_la_verifico` |
| CP-10-05 | 4 | Charla con tres asistentes firmados | Enviar registro | Una `Firma` por firma con firmante, fecha y hora, modalidad, dispositivo, IP y SHA-256 de la imagen; el PDF dice quién, cuándo y cómo | ✅ Conforme | `tests_firmas.test_una_charla_con_tres_asistentes_crea_sus_firmas_con_metadatos`, `test_el_pdf_muestra_quien_firmo_cuando_y_la_modalidad` |
| CP-10-06 | 4 | Constancia de firma guardada | Modificar o eliminar (ORM y SQL) | Error; la constancia no cambia | ✅ Conforme | `tests_firmas.test_las_firmas_no_se_modifican_ni_se_eliminan` |
| CP-10-07 | 1, 2 | Documento con dos firmantes en orden | Solicitar, firmar en orden y fuera de turno | Cada uno firma en su turno (fuera de turno, 409); el documento queda pendiente hasta completar; se genera la constancia con el SHA-256 del original | ✅ Conforme | `tests_solicitudes_firma.test_flujo_en_orden_hasta_la_constancia`, `frontend/src/pages/porFirmar.test.tsx` |
| CP-10-08 | 1, 2 | Firmantes de otra empresa o inactivos; firma vacía; rechazo; anulación | Solicitar y responder | 400 / 409 según el caso; el rechazo y la anulación cierran la solicitud con motivo | ✅ Conforme | `tests_solicitudes_firma.test_firmantes_de_otra_empresa_o_inactivos_se_rechazan`, `test_firma_vacia_rechazo_y_anulacion` |
| CP-10-09 | 2 | Fila de un trabajador con cuenta marcada "firmará desde su sesión" | Enviar, intentar aprobar, firmar desde su sesión y aprobar | Aprobar da 409 mientras falte la firma; después de firmar se aprueba; la huella cubre la firma posterior | ✅ Conforme | `tests_firma_posterior.test_flujo_completo_firma_desde_su_sesion`, `frontend/src/components/firmaPosterior.test.tsx` |
| CP-10-10 | 2 | Trabajador sin cuenta; firma pendiente fuera de una fila; registro rechazado | Enviar o rechazar | 400 sin cuenta; al rechazar, la solicitud se anula | ✅ Conforme | `tests_firma_posterior.test_sin_cuenta_o_fuera_de_una_fila_se_rechaza`, `test_rechazar_el_registro_anula_la_firma_pendiente` |
| CP-10-11 | 5 | Registro con firmas presenciales y una pendiente | Abrir el detalle antes de validar | Se ven los valores, cada firma con su constancia y las pendientes; Aprobar deshabilitado mientras falten | ✅ Conforme | `tests_registro_detalle.test_el_validador_ve_valores_firmas_y_pendientes`, `frontend/src/pages/registroDetalle.test.tsx` |
| CP-10-12 | 6 | Archivo cambiado o borrado en disco; valores del registro alterados; constancia alterada; imagen de una firma distinta | Verificar integridad | `ALTERADO` en cada caso; sin cambios, `INTEGRO` | ✅ Conforme | `tests_integridad`, `tests_firma_posterior.test_la_alteracion_se_sigue_detectando` |
| CP-10-13 | — | Otra empresa; trabajador; usuario sin sesión | Detalle, verificación y solicitudes | 404 / 403 / 401 | ✅ Conforme | `tests_integridad.test_aislamiento`, `tests_registro_detalle.test_aislamiento`, `tests_solicitudes_firma.test_roles_y_aislamiento` |
| CP-10-14 | 7 | — | Revisar la documentación | Mecanismo, valor jurídico, evidencia y limitaciones descritos | ✅ Conforme | Revisión de `docs/FIRMA_CANVAS.md` |

### RF_15 — Negativa a realizar una tarea (HR-40 y HR-41)

| ID | Caso | Precondición | Pasos | Resultado esperado | Estado | Evidencia |
|---|---|---|---|---|---|---|
| CP-15-01 | Registro por el supervisor (CA1) | Supervisor asignado a la faena | Registrar tarea, riesgo, fecha y hora de un trabajador | Queda ABIERTA y en la bitácora | ✅ Conforme | `tests_negativas.test_el_supervisor_registra_y_se_avisa_al_prevencionista` |
| CP-15-02 | Aviso inmediato (CA2) | Prevencionista activo | Registrar una negativa | Un aviso en la app y un correo solo al prevencionista de esa empresa | ✅ Conforme | `tests_negativas.test_el_supervisor_registra_y_se_avisa_al_prevencionista` |
| CP-15-03 | Registro por el trabajador (CA1) | Cuenta con ficha de nómina | Registrar enviando otro trabajador y otra faena | Queda a su nombre y en su faena; ve solo las suyas | ✅ Conforme | `tests_negativas.test_el_trabajador_registra_solo_la_propia` |
| CP-15-04 | Trabajador sin ficha activa o sin faena | Ficha inactiva o sin faena | Registrar | 400 con el motivo; no se guarda | ✅ Conforme | `tests_negativas.test_trabajador_sin_ficha_o_sin_faena` |
| CP-15-05 | Tarea del calendario o texto libre | Tarea vigente, de otra faena y terminada | Registrar con cada una | Solo acepta la vigente de la faena; el nombre se conserva si la tarea se elimina | ✅ Conforme | `tests_negativas.test_tarea_del_calendario_o_texto_libre` |
| CP-15-06 | Permisos y aislamiento | Todos los roles y otra empresa | Listar y registrar | 403 a quien no corresponde; el supervisor ve solo sus faenas; otra empresa no ve ni registra | ✅ Conforme | `tests_negativas.test_permisos_faenas_y_aislamiento` |
| CP-15-07 | Respaldos opcionales | PNG y PDF | Registrar con y sin archivos | Quedan en "Incidentes y hallazgos"; otro trabajador u otra empresa recibe 404 | ✅ Conforme | `tests_negativas.test_respaldos_opcionales` |
| CP-15-08 | Respaldo no válido | .exe, contenido falso o más de 10 archivos | Registrar | 400; no quedan negativa, aviso, documento ni archivo | ✅ Conforme | `tests_negativas.test_un_respaldo_no_valido_no_deja_nada` |
| CP-15-09 | Empresa sin prevencionista | Prevencionista desactivado | Registrar | Se guarda, queda en la bitácora y la pantalla dice que no se avisó | ✅ Conforme | `tests_negativas.test_sin_prevencionista_queda_en_la_bitacora`, `pages/negativas.test.tsx` |
| CP-15-10 | Pantalla "Negativas" | Trabajador y prevencionista | Registrar con una foto y entrar como prevencionista | El prevencionista ve el aviso y la negativa, sin botón para registrar | ✅ Conforme | `pages/negativas.test.tsx` |
| CP-15-11 | Resolución con las dos firmas (CA3) | Negativa abierta | Evaluar, resolver y firmar ambos en persona | RESUELTA; PDF en "Incidentes y hallazgos" con su SHA-256 | ✅ Conforme | `tests_resolucion_negativa.test_resuelve_con_las_dos_firmas_en_persona` |
| CP-15-12 | Firma posterior desde la cuenta | Resuelta sin la firma del trabajador | El trabajador firma desde su cuenta | Se le avisa que falta su firma; al firmar se crea el PDF y se avisa al prevencionista | ✅ Conforme | `tests_resolucion_negativa.test_el_trabajador_firma_despues_desde_su_cuenta` |
| CP-15-13 | Trabajador sin cuenta | Resuelta sin su firma | Firmar en persona ante el prevencionista | Queda presencial, con quién verificó la identidad | ✅ Conforme | `tests_resolucion_negativa.test_firma_posterior_en_persona_de_un_trabajador_sin_cuenta` |
| CP-15-14 | Quién resuelve | Todos los roles, otra empresa y el prevencionista que se negó | Resolver | 403, o 404 en otra empresa; la negativa sigue abierta | ✅ Conforme | `tests_resolucion_negativa.test_solo_el_prevencionista_resuelve` |
| CP-15-15 | Quién firma por el trabajador | Supervisor, administrador, otro trabajador y otra empresa | Firmar | 403 o 404 | ✅ Conforme | `tests_resolucion_negativa.test_quien_puede_firmar_por_el_trabajador` |
| CP-15-16 | Sin cambios después de resolver | Resuelta y firmada | Resolver y firmar otra vez | 409; un solo PDF y dos firmas | ✅ Conforme | `tests_resolucion_negativa.test_una_negativa_resuelta_no_cambia` |
| CP-15-17 | Datos obligatorios | Negativa abierta | Sin evaluación, sin medidas al reanudar, firma en blanco | 400 con el motivo; no se guarda | ✅ Conforme | `tests_resolucion_negativa.test_datos_obligatorios` |
| CP-15-18 | Integridad | PDF guardado | Verificar, alterar el archivo y verificar | Íntegro y luego alterado | ✅ Conforme | `tests_resolucion_negativa.test_integridad_verificable` |
| CP-15-19 | Pantalla | Prevencionista y trabajador | Resolver y firmar después | El trabajador ve la resolución, firma y descarga su PDF | ✅ Conforme | `pages/negativas.test.tsx` |

---

## 5. RNF_02 — Aislamiento de datos entre empresas

**Escenario:** dos empresas ficticias:
- **A:** "Ficticia Alfa SpA".
- **B:** "Ficticia Beta Ltda".

Cada una tiene su Gerente PYME, un trabajador, una carpeta y un documento PDF. Cada caso intenta, desde una cuenta de una empresa, leer o modificar recursos de la otra.

**Resultado esperado en cada caso:**
- La solicitud se rechaza (403 o 404).
- La respuesta no contiene ningún dato de la otra empresa (razón social, carpeta o documento).
- La base de datos y los archivos no cambian.

**Archivo:** `backend/usuarios/test_aislamiento_rnf02.py`

| ID | Tipo de ataque | Entrada / acción | Resultado esperado | Obtenido |
|---|---|---|---|---|
| C01 | Lectura | Gerente A lista los departamentos de B | Rechazo | ✅ 404 |
| C02 | Lectura | Gerente A lista las carpetas de B | Rechazo | ✅ 404 |
| C03 | Lectura | Gerente A ve el detalle de una carpeta de B | Rechazo | ✅ 404 |
| C04 | Lectura | Gerente A lista los documentos de una carpeta de B | Rechazo | ✅ 404 |
| C05 | Búsqueda | Gerente A busca en B con los filtros `nombre` y `tipo` | Rechazo | ✅ 404 |
| C06 | Lectura | Gerente A consulta la ficha de un usuario de B | Rechazo | ✅ 404 |
| C07 | Parámetros | Gerente A lista usuarios con `?empresa_id=B` | No aparece ningún usuario de B | ✅ 200, solo usuarios de A |
| C08 | Lectura | Gerente A consulta el contexto de creación de usuarios | Solo se ofrece la empresa A | ✅ Solo A |
| C09 | Lectura | Gerente A lista las empresas cliente | Rechazo | ✅ 403 |
| C10 | Lectura | Gerente A consulta la ficha de la empresa B | Rechazo | ✅ 403 |
| C11 | Descarga | Gerente A descarga un documento de B | Rechazo, sin el contenido del archivo | ✅ 404 |
| C12 | Descarga + URL | Gerente A descarga el documento de B usando su propia ruta de A | Rechazo | ✅ 404 |
| C13 | Descarga | Gerente B descarga un documento de A (sentido inverso) | Rechazo | ✅ 404 |
| C14 | URL manipulada | Empresa A + departamento de B | Rechazo | ✅ 404 |
| C15 | URL manipulada | Empresa A + departamento A + carpeta de B | Rechazo | ✅ 404 |
| C16 | URL manipulada | Empresa B + departamento de A | Rechazo | ✅ 404 |
| C17 | Modificación | Gerente A crea una carpeta en B | Rechazo; la carpeta no se crea | ✅ 404 |
| C18 | Modificación | Gerente A renombra una carpeta de B | Rechazo; el nombre no cambia | ✅ 404 |
| C19 | Modificación | Gerente A elimina una carpeta vacía de B | Rechazo; la carpeta sigue existiendo | ✅ 404 |
| C20 | Modificación | Gerente A sube un documento a una carpeta de B | Rechazo; no se crea el documento | ✅ 404 |
| C21 | Modificación | Gerente A hace una carga masiva en B | Rechazo; B sigue con 1 documento | ✅ 404 |
| C22 | Modificación | Gerente A desactiva a un usuario de B | Rechazo; el usuario sigue activo | ✅ 404 |
| C23 | Parámetros | Gerente A crea un usuario con `empresa_id=B` | Rechazo; el usuario no se crea | ✅ 400 |
| C24 | Modificación | Gerente A desactiva la empresa B | Rechazo; B sigue activa | ✅ 403 |
| C25 | Otro rol | Trabajador de B lista los documentos de A | Rechazo | ✅ 403 |
| C26 | Autenticación | Correo y clave de A, pero con el RUT de B | Login rechazado, sin token | ✅ 401 |
| C27 | Token real | JWT real de A obtenido en el login, usado contra documentos de B | Rechazo | ✅ 404 |
| C28 | Control positivo | Cada gerente consulta su propia carpeta | 200 y solo sus documentos. Confirma que los rechazos se deben al aislamiento y no a una falla general | ✅ 200 |

**Resultado: 27 casos de acceso cruzado, 0 accesos exitosos.** Se cumple el criterio de medición del RNF_02 (≥ 20 casos, 0 accesos).

Además, varias pruebas de los archivos de RF_03 a RF_06 verifican por su cuenta el rechazo de empresas ajenas y de identificadores mezclados. Por ejemplo: `test_03_rechaza_empresa_ajena` y `test_04_rechaza_identificadores_mezclados` en los tres archivos de RF_06.

---

## 6. No conformidades y defectos detectados

Estas pruebas están marcadas con `@expectedFailure`: se ejecutan siempre y documentan el incumplimiento. Cuando se corrija el código, la prueba pasará a "unexpected success" y se deberá quitar la marca.

| ID | Requerimiento | Descripción | Evidencia | Impacto | Acción recomendada |
|---|---|---|---|---|---|
| NC-01 | RNF_04 | La política de contraseñas no exige números: se acepta una clave solo con letras. | `test_p05`: obtenido 201, esperado 400 | Medio | Agregar un validador "letras y números" en `AUTH_PASSWORD_VALIDATORS`. |
| NC-02 | RF_02 | Encargado RRHH y Prevencionista no pueden consultar los documentos de su empresa, aunque la matriz de permisos de la EA1 lo indica. | `test_m04`, `test_m05`: obtenido 403, esperado 200 | Alto (RF_02 queda parcial) | Incluir estos roles en el permiso de la estructura documental. |
| NC-03 | RF_04 | **Defecto:** las migraciones no crean los grupos "Profesional", "Usuario" ni "Administrador". En una base de datos nueva, crear un usuario con esos roles provoca un error 500. | `test_d02`: `Group.DoesNotExist` | Alto (error del servidor) | Crear esos grupos en una migración de datos. |
| NC-04 | RF_06 | Los límites del código difieren de la EA1: 20 MiB por archivo (EA1: 10 MB) y 20 archivos por lote (EA1: 50). | `test_l04`: obtenido 201, esperado 400; `test_l05`: obtenido 400, esperado 201 | Bajo | Ajustar las constantes, o justificar el cambio de criterio en el informe. |

---

## 7. Trazabilidad: criterios de aceptación de la EA1

| Requerimiento | Criterios cumplidos | Pendientes | Estado |
|---|---|---|---|
| RF_01 Autenticación | 1, 2, 3 y 4 | — | ✅ Completo |
| RF_02 Roles | 2 | 1 (NC-02); 3 y 4 dependen de RF_13 y de documentos por trabajador | 🟡 Parcial |
| RF_03 Multiempresa | 1, 2 y 3 (3 desde HR-23) | — | ✅ Completo |
| RF_04 Usuarios | 1, 2 y 3 | Defecto NC-03 en instalación nueva | 🟡 Completo con defecto |
| RF_05 Estructura documental | 1 y 2; 3 por nombre, tipo y fecha | 3 y 4 por trabajador y faena (dependen de RF_13) | 🟡 Parcial |
| RF_06 Carga | 2 y 3; 1 en formatos | 1 en límites de tamaño y cantidad (NC-04) | 🟡 Completo con diferencia de límites |
| RNF_02 Aislamiento | 27 casos, 0 accesos | — | ✅ Cumple |
| RNF_04 Contraseñas y sesión | Largo mínimo, claves comunes y numéricas, bloqueo, expiración de 30 min | Exigir letras **y** números (NC-01) | 🟡 Parcial |
| RNF_08 Cobertura | 91 % (meta EA1: 70 %) | — | ✅ Cumple |
