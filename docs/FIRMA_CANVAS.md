# Firma en SantiApp: mecanismo, evidencia y limitaciones (RF_10 CA7)

**Versión:** 1.1 · 21-12-2026
**Alcance:** cómo firma una persona en SantiApp, qué valor tiene esa firma, qué evidencia queda guardada y qué **no** garantiza el sistema.

> Este documento describe el comportamiento del software. **No es una opinión legal.** Si un documento debe cumplir exigencias formales específicas (por ejemplo, un acto que la ley obliga a firmar con firma electrónica avanzada o ante un ministro de fe), hay que confirmarlo con el asesor legal de la empresa.

---

## 1. Decisión de alcance

| Fecha | Decisión | Efecto |
|---|---|---|
| 16-12-2026 | La firma electrónica digital o certificada del documento de requerimientos **ya no aplica**. El mecanismo válido es una firma manuscrita dibujada con el dedo o el mouse en un recuadro de la pantalla (`<canvas>`). | No se integra un proveedor de firma, certificados digitales ni firma electrónica avanzada. Los criterios de RF_10 se cumplen con el canvas. |
| 17-12-2026 (D-04) | En la firma presencial, el supervisor elige al trabajador de su nómina y le pide la cédula de identidad en persona. **Esa verificación es ajena al software.** | El sistema registra a quién eligió el supervisor y que fue ese supervisor quien declaró haber verificado la identidad. |
| 17-12-2026 (D-07) | El trabajador con cuenta puede firmar desde su propia sesión (bandeja "Por firmar"). | Firma a distancia, identificada por la sesión del firmante. |

---

## 2. El mecanismo

### 2.1 Captura en pantalla

`frontend/src/components/campos/FirmaPad.tsx`
- La persona dibuja su firma con el dedo, un lápiz o el mouse (Pointer Events). Cada eje usa su propia escala, así que en el celular el trazo queda bajo el dedo.
- "Aceptar firma" se habilita solo cuando hubo trazo. "Limpiar" borra el recuadro y "Cancelar" lo cierra sin firmar.
- El resultado es una imagen PNG en formato `data:image/png;base64,…`.

### 2.2 Validación en el servidor

`backend/operacion/reglas.py` (`error_firma`). El servidor no confía en el navegador y rechaza:
- lo que no sea un PNG (por ejemplo, un JPEG o un texto como "Juan Pérez");
- una imagen dañada, mayor que 300 KB o con un lado mayor que 3.000 píxeles;
- **el recuadro en blanco**: un canvas sin trazo también produce un PNG, por eso se cuentan los píxeles con tinta. Con menos de 30, la respuesta es "La firma está en blanco: dibuja la firma".

### 2.3 Firma presencial (en un registro)

Ocurre al llenar un formato en terreno, en el dispositivo del supervisor o de quien llena el registro (`backend/operacion/firmas.py`).

| Dónde está la firma | Quién firma, según el sistema |
|---|---|
| Fila de una tabla con columna de trabajador (asistentes de una charla, cuadrilla, candados) | El trabajador elegido en esa fila, de la nómina de la faena. Una fila con firma y sin trabajador se rechaza, y también un trabajador de otra faena o de otra empresa. |
| Campo "firma del supervisor" o "firma del prevencionista" | La cuenta que envía el registro, si tiene ese rol. |
| Campo "firma del trabajador" o "del operador", si el formato tiene un solo campo de trabajador | Ese trabajador. |
| Cualquier otro caso | La firma queda guardada "sin firmante identificado en el sistema", con la etiqueta del campo. |

Antes de que el trabajador firme, el recuadro muestra su nombre y RUT con el aviso "Verifica su cédula de identidad antes de que firme". La identificación queda como **"Elegido de la nómina"**, junto a la cuenta que hizo la verificación. El PDF del registro lo dice así: "Identidad verificada presencialmente por: …".

### 2.4 Firma a distancia

La identidad la da la **sesión autenticada** del firmante: correo y contraseña de su propia cuenta. Hay tres casos.

**a) Solicitud de firma sobre un documento** (`backend/operacion/solicitudes.py`, HR-18)
- Quien puede cargar documentos elige un documento que tenga archivo y uno o más firmantes en orden. Los firmantes son cuentas activas de la misma empresa.
- Cada firmante recibe el aviso cuando le toca y firma en su bandeja "Por firmar". Si no es su turno, la respuesta es `409`.
- Mientras la solicitud está abierta, el documento queda **Pendiente**. Un firmante puede rechazar con motivo, y quien creó la solicitud puede anularla.
- Al completarse se genera una **constancia en PDF** con el SHA-256 del archivo original y cada firma: nombre, RUT, fecha y hora, modalidad, imagen y SHA-256 de la imagen. **El archivo original no se modifica.**

**b) Firma posterior de una fila de registro** (HR-19)
- Si un trabajador con cuenta no está presente, quien llena el registro marca su fila con "No está aquí: firmará desde su sesión". La cuenta se vincula a la ficha de nómina por el RUT.
- El trabajador recibe la solicitud en "Por firmar". El registro **no se puede aprobar** mientras falten firmas, y si se rechaza, la solicitud se anula.
- Los valores originales del registro no cambian. La firma posterior se guarda aparte y la huella del registro pasa a cubrirla.

**c) Capacitación con evaluación** (`backend/operacion/api_capacitaciones.py`, HR-39)
- Cada trabajador firma al enviar su prueba desde su cuenta: confirma su asistencia y sus respuestas. Se genera un PDF por trabajador, con las dos firmas y su SHA-256.
- Quien realizó la capacitación firma al registrarla. También se identifica por su sesión, con modalidad **presencial**, porque registra en el mismo acto.

**d) Negativa a realizar una tarea** (`backend/operacion/api_negativas.py`, HR-41)
- El prevencionista firma al registrar la resolución, identificado por su sesión.
- El trabajador firma en persona ante el prevencionista, que verifica su identidad, o después desde su propia cuenta. El PDF se genera al estar las dos firmas y no se vuelve a generar.

### 2.5 Revisión antes de aprobar

El validador (prevencionista o administrador del cliente) abre el detalle del registro (HR-21). Ahí ve cada firma con su constancia, las firmas pendientes y la huella, y desde ahí aprueba o rechaza con motivo.

---

## 3. Naturaleza jurídica

- Es una **firma electrónica simple** en el sentido de la **Ley 19.799** (Chile), sobre documentos electrónicos, firma electrónica y servicios de certificación de dicha firma. La ley llama firma electrónica a cualquier sonido, símbolo o proceso electrónico que permite identificar, al menos formalmente, al autor de un documento electrónico.
- **No es firma electrónica avanzada:** no usa un certificado emitido por un prestador acreditado, no la firma un proveedor externo y no queda vinculada criptográficamente a la persona.
- Como regla general, la ley da validez a los actos firmados con firma electrónica, salvo los que la ley excluye o somete a otras formalidades. Su **valor como prueba** se aprecia según las reglas generales, a diferencia de la firma avanzada, que la ley trata de forma más favorable. Por eso SantiApp guarda la evidencia de la sección 4: para respaldar quién firmó, cuándo y que el contenido no cambió.
- La constancia en PDF de las solicitudes a distancia lo dice expresamente: "Firma electrónica simple (Ley 19.799) dibujada en pantalla".

---

## 4. Evidencia que se guarda

| Evidencia | Dónde | Qué permite demostrar |
|---|---|---|
| **Constancia de cada firma** (`Firma`) | `operacion_firma` | Quién firmó (ficha de nómina o cuenta), qué campo y qué fila, modalidad (presencial o a distancia), identificación (elegido de la nómina o sesión del firmante), fecha y hora del servidor, quién la capturó, dispositivo (navegador) e IP, y el **SHA-256 de la imagen** de la firma. |
| **Inmodificabilidad de la constancia** | Trigger `firma_sin_cambios` en PostgreSQL y `Firma.save()` / `delete()` | Una constancia no se edita ni se borra, ni siquiera con una consulta directa a la base de datos desde la aplicación. Las cuentas y fichas que referencia tampoco se pueden borrar mientras exista la firma (`PROTECT`). |
| **Huella del registro** (`Registro.hash_sha256`) | Se fija al enviar el registro | SHA-256 del contenido: formato, versión, empresa, faena, quién envió, todos los valores (firmas dibujadas y fotos incluidas) y el hash de cada firma posterior. |
| **PDF del registro** guardado en su carpeta | `Documento` del registro, con su SHA-256 | El respaldo imprimible: muestra cada firma con quién, cuándo, la modalidad y quién verificó la identidad. Se regenera al validar o al recibir una firma posterior, y el cambio queda en la bitácora con la huella anterior y la nueva. |
| **Constancia de solicitud a distancia** (PDF) | `SolicitudFirma.constancia`, con `constancia_sha256` | Qué archivo se firmó (SHA-256 del original), quién lo pidió y cada firma en orden. |
| **Bitácora** (`operacion_bitacora`, inmodificable por trigger) | Acciones `ENVIAR`, `FIRMAR`, `SOLICITAR_FIRMA`, `FIRMA_POSTERIOR`, `FIRMAS_COMPLETAS`, `RECHAZAR_FIRMA`, `ANULAR_FIRMA`, `APROBADO` / `RECHAZADO`, `REGENERAR_PDF`, `VERIFICAR`, `DESCARGAR_PDF` | Quién hizo qué y cuándo, con la IP. |
| **Historial de estados del documento** (inmodificable por trigger) | `operacion_historialestadodocumento` | Cada cambio de estado del documento (pendiente de firma, firmas completadas, aprobado o rechazado). |

**Verificación (RNF_03, HR-20).** El botón "Verificar integridad" de cada documento y de cada registro recalcula los SHA-256 y los compara con los registrados. Así detecta un archivo cambiado o borrado, datos del registro alterados, una constancia alterada o la imagen de una firma a distancia que ya no coincide.

**Registros anteriores a la constancia de firma (HR-16).** Las firmas que ya existían se migraron con identificación "Sin dato (registro anterior)", con la hora del registro y el hash de su imagen. El PDF lo indica.

---

## 5. Limitaciones

1. **No hay verificación biométrica.** El sistema no compara el trazo con una firma de referencia ni analiza su velocidad o su presión. Cualquier dibujo con suficiente tinta se acepta como firma.
2. **En la firma presencial, la identidad depende de la declaración del supervisor.** El sistema registra a quién eligió de la nómina y quién dijo haber verificado la cédula, pero **no guarda** el número de documento ni el número de serie de la cédula exhibida, ni una foto de ella, ni ninguna prueba de que la verificación se hizo. La ficha de nómina guarda el RUT del trabajador, que no prueba que la persona presente sea ese trabajador.
3. **La firma presencial se captura en el dispositivo de quien llena el registro.** El dispositivo y la IP de su constancia son los de ese equipo, no los del trabajador. La fecha y hora es la del servidor **al recibir el registro**, no el instante exacto del trazo.
4. **En la firma a distancia, la identidad es la de la sesión.** Si la persona comparte su contraseña o deja la sesión abierta en un equipo ajeno, otra persona podría firmar por ella. La identificación es tan fuerte como el control de las credenciales.
5. **La huella detecta cambios, pero no los impide a quien administra el servidor.** Alguien con acceso directo a la base de datos y a los archivos podría alterar un contenido y recalcular su huella. No hay sello de tiempo ni registro de un tercero independiente.
6. **No reemplaza a la firma electrónica avanzada.** Los actos que la ley exige firmar con firma avanzada, en presencia de un ministro de fe o con otras solemnidades no se pueden respaldar solo con este mecanismo.
7. **Los avisos por correo dependen de una cuenta SMTP.** Mientras no se configure (decisión pendiente D-01), el aviso de "te toca firmar" llega solo dentro de la aplicación.
8. **Privacidad.** Las imágenes de las firmas se guardan en la base de datos sin un cifrado propio. Su protección depende del control de acceso de la aplicación, de la seguridad del servidor y de HTTPS en el despliegue.

---

## 6. Pruebas que cubren el mecanismo

Los casos están en [`docs/pruebas/casos_de_prueba.md`](pruebas/casos_de_prueba.md), sección **RF_10**. Usan un **mecanismo demostrativo de firma electrónica simple, sin proveedor externo**: imágenes PNG generadas en la prueba en lugar de un trazo real.

| Qué se prueba | Prueba |
|---|---|
| PNG válido; rechazo de lienzo en blanco, JPEG, texto e imagen dañada | `operacion.tests.ReglasTests.test_firma_dibujada_valida_y_rechazos`, `operacion.tests.RegistrosTests.test_firma_en_blanco_no_se_acepta` |
| Constancia con metadatos, inmodificable, en el PDF; migración de las anteriores | `operacion.tests_firmas` |
| Firmante presencial elegido de la nómina y quién verificó | `operacion.tests_firmante` |
| Solicitudes a distancia en orden, constancia, rechazo, anulación y aislamiento | `operacion.tests_solicitudes_firma` |
| Firma posterior desde la sesión del trabajador | `operacion.tests_firma_posterior` |
| Firmas y PDF de una capacitación | `operacion.tests_respaldo_capacitacion` |
| Firmas y PDF de una negativa a realizar una tarea | `operacion.tests_resolucion_negativa` |
| Detección de alteraciones | `operacion.tests_integridad` |
| El validador ve las firmas antes de aprobar | `operacion.tests_registro_detalle` |
| Canvas en el navegador | `frontend/src/components/campos/FirmaPad.test.tsx`, `components/firmante.test.tsx`, `components/firmaPosterior.test.tsx`, `pages/porFirmar.test.tsx`, `pages/registroDetalle.test.tsx` |
