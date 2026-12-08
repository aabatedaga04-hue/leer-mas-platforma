# CU01 — Contrato de integración para el equipo

**Definición actual de contraseña:** mínimo 8, mayúscula, minúscula, número y símbolo, según la revisión del usuario del 5 de diciembre de 2026. Reemplaza el acuerdo anterior sin número que aparece en el historial de auditoría. Ver `CU01-politica-contrasenas.md` para configuración y límites. SMTP, remitente e idioma de los correos siguen expresamente pendientes.

**Estado actual — 7 de diciembre de 2026:** los PR #3 y #4 ya fueron integrados por fuera de esta sesión; `main` incluye CU01 y sus correcciones hasta `9ac2452`. El PR #7 reúne los ajustes posteriores en `feature/cu01-validacion-institucional`: limpieza, 74 pruebas aprobadas y propuesta acotada de permisos. GitHub Actions #21 aprobó el código `87e4db3`. Se entrega para revisión del equipo; esto no acredita los recorridos remotos pendientes ni un despliegue público. Las referencias a borrador y reglas anteriores en las entradas fechadas siguientes son históricas.

**Próxima acción del equipo:** revisar el PR #7 y el SQL `cu01_permisos_solicitudes.sql`, que afecta dos funciones de CU16 y todavía no se aplicó permanentemente. La herramienta HTTP es opcional para completar evidencia: no se exige al usuario ejecutar ahora ese procedimiento técnico. Alta real de Editorial, recuperación con dos sesiones y descarga/aislamiento HTTP siguen pendientes; no se convierten en pruebas aprobadas por esta decisión. La revisión puede comenzar mientras se coordinan esos recorridos. No hay merge automático ni modificación de las funciones de otro módulo.

**Alcance de este cierre:** por confirmación del usuario, dominio propio, alojamiento, SMTP/remitente e idioma se posponen. Se valida el módulo para el repositorio y el Supabase actuales del equipo. Una URL HTTPS del proveedor puede servir para un futuro despliegue sin comprar dominio; por ahora no se ha creado ese alojamiento ni una web pública nueva. Los términos MVP-1 siguen provisorios y deberán aprobarse antes de abrir el registro a usuarios generales.

La implementación de interfaz y estado de sesión pertenece a `src/features/usuarios/`. `src/App.jsx` conserva su función de orquestador: conecta el proveedor de sesión, agrega las rutas de CU01 y muestra la navegación según estado/rol. `src/main.jsx`, `src/supabaseClient.js` y `database/schema_LEER_supabase.sql` permanecen iguales a `main`.

## Excepciones compartidas que requieren revisión

- `database/cu01_autenticacion_registro.sql`: amplía el esquema base, agrega el alta desde Auth, documentos privados y funciones para el registro. Es obligatorio también para un proyecto nuevo, después del esquema base.
- Las cuentas Biblioteca y Editorial representan exclusivamente a la institución. Biblioteca solicita nombre institucional, CUIT y dirección; Editorial solicita nombre de fantasía, razón social y CUIT. Ninguna solicita ni almacena nombre/apellido de una persona como identidad de la cuenta.
- `database/cu01_politicas_transversales.sql`: limita cuentas pendientes en los módulos compartidos. En reseñas agrega restricciones con AND y conserva las reglas de CU07. Un trigger también protege las escrituras de la RPC de catalogación, que ejecuta con privilegios de servidor. Requiere revisión de Contenido y Bibliotecas.
- `database/cu01_cierre_seguridad.sql`: cierra escrituras administrativas desde el navegador, agrega la RPC atómica institucional y valida resoluciones del CU16. Los tres scripts se aplican juntos, en orden, antes de permitir registros.
- `database/cu01_verificar_despliegue.sql`: comprobaciones de solo lectura, ejecutadas también por los tests.
- `supabase/functions/registro-institucional/`: la ubicación la exige el despliegue de Supabase Edge Functions. No usa el archivo `src/supabaseClient.js` ni expone credenciales administrativas al navegador.

`database/cu01_mejoras_registro.sql` solo actualiza una instalación que ya recibió una versión anterior del primer script; no se ejecuta sobre la versión actual.

## Estado de verificación

Preparación local validada el 4 de diciembre de 2026: 46 pruebas de CU01, lint, compilación, comprobación Deno de la Edge Function y auditoría npm sin vulnerabilidades. Las pruebas SQL ejecutan el esquema del equipo y los scripts de catálogo de `main` en PostgreSQL mediante PGlite. Los componentes de Auth/Storage del proveedor son fixtures: estos tests no sustituyen el correo real ni el gateway de Edge Functions.

Acceso a Supabase recuperado y auditado el 4 de diciembre: 3 cuentas activas (lector, biblioteca y administrador), una solicitud, cero documentos y una reserva de CUIT. La base ya contiene una versión previa de CU01, la RPC básica de CU02 y reglas actualizadas de CU07. La RPC institucional atómica nueva aún no estaba aplicada. Se exportaron funciones/políticas/permisos y metadatos antes de actualizar, sin exportar contraseñas ni datos de los perfiles. El PR debe mantenerse como borrador hasta completar la configuración y la matriz de pruebas reales de abajo.

Para esta base se preparó `database/cu01_actualizacion_version_previa.sql`: aplica solo las diferencias necesarias en una transacción, conserva las reglas de CU07 y la función de CU02, y aborta si la huella de la función auditada cambió. Se probó la actualización desde la definición anterior y el rechazo de versiones distintas. No ejecutar los scripts de alta completos sobre esta instalación sin volver a comparar.

### Registro del despliegue remoto — 4 de diciembre de 2026

- Proyecto: `leer-mas-db` (`oggoveqjdwaqpufnyntd`), sesión de `francoipinciroli`.
- Fuente: commit `53122f8a3f42f01c4b4011130fd525d5a2bf6a4b` de `feature/cu01-autenticacion-registro`.
- Base: el operador ejecutó la actualización auditada desde SQL Editor y confirmó el resultado `CU01: comprobaciones estructurales y permisos correctos`. No se volvió a ejecutar el script de actualización.
- Edge Function: `registro-institucional` publicada desde el editor del panel con los archivos `index.ts` y `handler.js`; Supabase confirmó `Successfully deployed edge function`. No se copiaron claves administrativas al código ni al frontend.
- Configuración: con confirmación explícita del usuario, se desactivó `Verify JWT with legacy secret` únicamente en esta función pública de registro, tal como indica `supabase/config.toml`. El panel confirmó `Successfully updated edge function`. Los dos archivos cargados coinciden con los del commit indicado, comparados tras normalizar finales de línea.
- Seis comprobaciones HTTP remotas aprobadas, sin credenciales ni creación de cuentas/documentos: `OPTIONS` local 200; método GET rechazado con 405; formulario sin datos 400; origen ajeno 403; JSON inválido 400 y correo inválido 400. CORS devuelve el origen local permitido y los errores del handler están en español. Se comprobaron `localhost:5173` y `127.0.0.1:5173`.
- Estas comprobaciones validan el gateway y las primeras validaciones del handler; no sustituyen el registro completo con correo real, acceso a datos y carga de los dos PDF.
- Continúan pendientes la configuración de Auth/correos, las pruebas reales de la matriz y la revisión del equipo. El PR permanece en borrador y `main` no se modificó.

### Auditoría de Auth y pruebas iniciales — 5 de diciembre de 2026

- Sesión comprobada de `francoipinciroli` en `leer-mas-db`. Registro por correo y confirmación de email habilitados; acceso anónimo y vinculación manual de identidades deshabilitados.
- Se guardó el mínimo acordado de **8 caracteres** en el proveedor Email; el panel confirmó `Successfully updated settings`. El selector de requisitos no ofrece la combinación acordada sin exigir también un dígito: no se agregó esa exigencia sin una decisión de producto. La validación exacta del servidor sigue pendiente; el frontend y el registro institucional mantienen la regla acordada.
- Hallazgo inicial corregido con confirmación expresa del usuario: se cambió Site URL de `http://localhost:3000` a `http://localhost:5173` y se guardaron las cuatro rutas exactas de verificación y recuperación de abajo. Supabase confirmó el alta de cuatro URLs; tras recargar el panel se comprobaron tanto Site URL como la lista completa. No se autorizaron comodines ni otros dominios.
- SMTP personalizado deshabilitado. El panel indica que se usan las plantillas predeterminadas y exige configurar SMTP para editar asunto/cuerpo. El servicio integrado limita destinatarios al equipo y tiene cuota reducida; no se considera un envío apto para usuarios generales. Se comprobó en Team que el Hotmail autorizado por el usuario no es miembro y su cuenta del equipo usa un Gmail. Se solicitó autorización para enviar pruebas a ese otro destinatario o definir SMTP; todavía no se enviaron correos. No se agregaron miembros ni se ampliaron permisos para evitar esta restricción. No se solicitaron ni versionaron credenciales ni direcciones privadas del probador.
- Pruebas remotas con cliente público, sin crear cuentas: ajustes de Auth correctos; consultas anónimas de `usuario` y `documento_solicitud_rol` devuelven cero filas; `fn_finalizar_registro_institucional` rechaza el rol anónimo con `42501`; consulta de disponibilidad de un alias de prueba correcta.
- Pruebas de interfaz contra Supabase: ingresar un correo ficticio inexistente muestra en español la invitación a registrarse; abrir recuperación sin enlace muestra el estado inválido y permite solicitar uno nuevo. Estos resultados no validan todavía login de una cuenta real, entrega de email, cambio de clave ni permisos entre dos cuentas autenticadas.
- Servidor de esta rama preparado en `http://127.0.0.1:5173/ingresar`. Se reutilizó el `.env.local` ignorado por Git del repositorio original; no se cambiaron ni expusieron claves.

Rutas aplicadas y verificadas:

```text
http://localhost:5173/verificar-correo
http://localhost:5173/restablecer-contrasena
http://127.0.0.1:5173/verificar-correo
http://127.0.0.1:5173/restablecer-contrasena
```

### Primer registro real e incidente de verificación — 5 de diciembre de 2026

- Se comprobó que el Gmail autorizado aún no tenía cuenta de aplicación. El usuario completó personalmente sus datos, contraseña y aceptación de políticas. La interfaz aceptó el alta y el usuario confirmó la recepción del correo predeterminado de Supabase, en inglés.
- Al abrir un enlace, la URL de retorno informó `access_denied` / `otp_expired`. Se inspeccionaron únicamente los códigos de error; no se guardaron tokens ni URLs con credenciales. En Auth, la cuenta figura creada a las 12:22 y **confirmada con último inicio de sesión a las 12:28** (hora argentina). Esto comprueba la confirmación, pero no un recorrido satisfactorio en el catálogo.
- El plazo real es **3600 segundos**. El aumento propuesto a 7200 no se guardó y se descartó del formulario. El incidente ocurrió dentro de la hora; `otp_expired` también puede indicar un enlace inválido o usado. No se identificó quién o qué produjo la primera utilización: un escáner es una posibilidad, no una causa demostrada. No atribuir el incidente a un vencimiento temporal ni cerrarlo únicamente aumentando el plazo.
- Se corrigió `VerificarCorreo`: distingue los errores del enlace de los de carga del perfil, explica el uso único, ofrece ingreso y reenvío sin repetir el registro, mantiene respuesta genérica y aplica espera de 60 segundos entre reenvíos desde esa vista. Solo anuncia correo verificado cuando la sesión de Auth indica confirmación y existe un perfil cargado.
- Se preparó la confirmación mediante `token_hash` y tipo fijo `email`: requiere un clic explícito en la página, retira el hash de la barra antes de llamar a `verifyOtp` y conserva compatibilidad con los correos antiguos. La nueva plantilla de registro utiliza este recorrido para reducir el consumo anticipado por previsualización. Su entrega real queda pendiente de configurar SMTP y publicar la plantilla.
- `correos/` contiene los cuerpos HTML y asuntos en español de registro y recuperación, con identidad de LEER+, además del instructivo de publicación. El usuario confirmó que **todavía no existen remitente ni proveedor SMTP** y pidió dejar su creación pendiente. No se publicaron las plantillas ni se cambió el remitente actual; tampoco se creó un servicio o dominio en nombre del equipo.
- Validación posterior al cambio: **53 pruebas**, lint y build correctos (solo avisos preexistentes). En navegador se revisaron ambas plantillas, la pantalla del enlace fallido y el recorrido de un token ficticio: no se consume al abrir, se rechaza al confirmar y se retira de la URL. No se enviaron correos adicionales ni se modificó la cuenta para estas comprobaciones.
- Pendientes: probar ingreso normal a la cuenta confirmada, cargar su perfil y navegar al catálogo; completar recuperación y demás matriz remota; crear SMTP/remitente y comprobar correos en español; resolver política exacta de contraseña sin número obligatorio; revisión del equipo.

### Coordinación de GitHub después de la integración previa

Al revisar el remoto se constató que el PR #3 ya fue integrado por fuera de esta sesión en `8f10e9e`, incluyendo CU01 hasta `897b576`. Por eso las auditorías posteriores y la corrección de verificación se trasladaron a `feature/cu01-verificacion-correo`, creada desde ese `main` actualizado. No se revirtió ni modificó `main`. Estas correcciones requieren un PR nuevo en borrador y revisión del equipo; la integración previa no equivale a haber completado la matriz remota ni SMTP.

### Ingreso, persistencia y comienzo de recuperación — 5 de diciembre de 2026

- El usuario confirmó que ingresó con su contraseña y llegó al catálogo. Se comprobó en Chrome la ruta `/catalogo`, el rol Lector-Escritor y el control de salida. Al recargar, la cuenta continuó autenticada y el catálogo volvió a mostrarse.
- La salida mediante **Salir** retiró los controles de cuenta y mostró **Ingresar / Registrarse**. No se probó con esto la revocación de una segunda sesión en otro dispositivo ni todas las rutas protegidas.
- Se solicitó recuperación desde la interfaz con el Gmail autorizado. La operación terminó sin error y mostró la respuesta genérica prevista. La recepción, uso del enlace y guardado de una nueva contraseña quedan pendientes de la intervención del usuario; no se pidió ni registró su contraseña.
- Observación para la auditoría de datos: la cabecera mostró el correo en vez del alias. Falta comprobar los datos persistidos del perfil y su presentación; no se atribuye todavía a una causa de interfaz o base.
- Continúan pendientes remitente/SMTP y publicación de las plantillas en español, política exacta de contraseña en Auth y el resto de la matriz remota. El seguimiento de estas correcciones es el PR #4.

### Recuperación informada y bloqueo de publicación del idioma — 5 de diciembre de 2026

- El usuario informó que recibió el correo de recuperación y que el recorrido para cambiar la contraseña funcionó. El contenido real siguió llegando en inglés. No se da por probado todavía el rechazo de la contraseña anterior ni la revocación en una segunda sesión.
- Se volvió a revisar Auth > Emails > Templates y, esta vez, el menú de opciones adicionales. Con el servicio predeterminado del plan actual, el panel exige SMTP para editar asunto/cuerpo; el menú ofrece Pro para personalizar manteniendo el envío de Supabase o un Send Email hook para un flujo propio. No se encontró un selector de idioma ni una edición habilitada que permita publicar ahora los HTML sin resolver ese prerrequisito.
- Las plantillas de `correos/` continúan preparadas y sin publicar. La recuperación funcional no implica que el idioma esté corregido. No se activó Pro, no se creó un proveedor, no se copiaron credenciales y no se modificó el remitente.
- Se pidió aclarar si el equipo quiere adelantar SMTP para resolver el idioma ahora o conservar ambos pendientes, respetando la decisión previa de posponer la creación del servicio.

### Auditoría de datos y cierre de la política de contraseña — 5 de diciembre de 2026

- El usuario volvió a confirmar que SMTP, remitente e idioma permanecen pendientes. Después de revisar la incompatibilidad de la regla anterior, rechazó la propuesta de 15 caracteres y optó por **8 con número**, conservando mayúscula, minúscula y símbolo.
- Consulta de solo lectura de la cuenta autorizada: perfil y subtipo existentes, estado activo, correo verificado, nombre/apellido/alias/teléfono/ubicación presentes; nombre y alias coinciden con los metadatos del alta. La cabecera no estaba usando un fallback: el alias guardado es la misma dirección de correo. No se cambió ese dato ni se exportaron sus valores.
- Se ajustó el autocompletado del alias público a `nickname` y se aclaró su visibilidad para que el usuario pueda evitar publicar su email. No se prohíben aliases con formato de correo ni se cambian las reglas existentes de unicidad.
- Prueba en la base con transacción **READ ONLY**, identidad de la cuenta autorizada y `SET LOCAL ROLE authenticated`, terminada en `ROLLBACK`: perfil y alias propios legibles, cero perfiles ajenos visibles y sin privilegios para cambiar rol/estado/puntos ni ejecutar la RPC administrativa. La consulta documental devolvió cero filas ajenas, pero no reemplaza una prueba con PDF reales de dos cuentas.
- Se implementó y guardó el preset nativo de Auth: mínimo **8**, minúscula, mayúscula, dígito y símbolo. La web y la función institucional cuentan puntos Unicode y respetan el límite de 72 bytes UTF-8 de Auth. Se mantienen tildes/emojis adicionales, sin que sustituyan los conjuntos ASCII del preset. No se modificaron contraseñas existentes ni se agregaron secretos administrativos.
- Handler desplegado desde `82f0e515c5b4e6796835b11eb31a2af9e70a56c9`; SHA-256 del archivo normalizado a LF: `b776cc198e970676c93201d2034791bd1a7defd7b7dd8879eaa1d9d1cfa62b1b`. Se comprobó igualdad del código cargado con el repositorio antes de desplegar. El control de Chrome perdió conexión durante la comprobación visual final; el despliegue se verificó por su comportamiento HTTP, sin repetirlo.
- Auth nativo rechazó cinco solicitudes ficticias (sin número, sin mayúscula, sin minúscula, sin símbolo y de siete caracteres) con 422 / `weak_password`. Una contraseña válida de ocho superó ese control y su alta ficticia fue rechazada después por el tipo de usuario deliberadamente inválido (`P0001`), sin completar un registro.
- La Edge Function desplegada rechazó los mismos cinco casos con 400; una contraseña válida de ocho avanzó hasta la validación de los dos PDF, que no se adjuntaron. Esas pruebas no completaron altas ni cargaron documentos.
- Resultado local: **57 pruebas**, lint, build y comprobación Deno correctos, con los avisos previos de Contenido/bundle. En navegador se observaron los cinco requisitos, incluido el número, y el autocompletado `nickname`. Cambios y evidencia continúan en el PR #4, sin integrar automáticamente a `main`.

### Validación documental y limpieza posterior a la integración — 5 de diciembre de 2026

- Se volvió a consultar GitHub: PR #4 integrado en `9ac2452`, con el código probado en `953163c`. La nueva rama parte de ese `main`; no se modifica la rama de CU02 ni se reutiliza el PR cerrado para agregar cambios.
- Siete solicitudes HTTP al handler desplegado: cero, uno y tres documentos; un archivo vacío; MIME `image/png` aunque el nombre/contenido aparentan PDF; firma falsa con MIME PDF; tamaño de 10 MB + 1 byte. Todas respondieron **400**, con el error esperado en español y CORS para el origen local correspondiente. Se alternaron `localhost:5173` y `127.0.0.1:5173`.
- Las entradas eran ficticias y tenían al menos un error documental deliberado. Por el orden del handler desplegado, todas se detuvieron antes de consultar duplicados, ejecutar `signUp` o cargar archivos. No se realizaron altas completas ni envíos de correo; esta evidencia no sustituye probar dos PDF válidos.
- Se eliminó `enviarDocumentacionInstitucional`, exportación del cliente sin consumidores en el repositorio. Intentaba usar la carga directa y la RPC antigua `fn_completar_solicitud_institucional`, permisos retirados por el cierre de seguridad. El único recorrido vigente continúa siendo adjuntar ambos PDF al formulario y enviarlos a `registro-institucional`; no se cambian pantallas, permisos, SQL ni el handler desplegado.
- Se agregaron seis pruebas locales de aceptación: archivos inválidos sin consultas privadas; duplicados sin altas/borrados; rechazo de Auth sin efectos secundarios; fallo del segundo PDF que limpia solo el primero y la cuenta de esa alta; estado de COMMIT indeterminado que conserva cuenta/PDF y pide revisión; contraseña actualizada con fallo de salida global que no anuncia éxito completo. Resultado: **63 pruebas**, lint y build correctos, con los avisos preexistentes de Contenido y tamaño del bundle.
- Los fallos de servicios se inyectan en las pruebas locales. No se provocaron cortes, limpiezas ni fallos deliberados sobre cuentas reales. Para continuar el alta institucional remota se solicitó una dirección autorizada del equipo que aún no tenga cuenta; no se sustituye la cuenta personal del usuario ni se agregan miembros para sortear la restricción del correo integrado.

### Alta real de Biblioteca y aislamiento mediante conexión directa — 5 de diciembre de 2026

- El usuario autorizó y confirmó la eliminación de su registro personal para reutilizar el mismo correo del equipo. Antes de la baja se comprobaron las referencias: solo existía el subtipo lector, sin obras, reseñas, listas, préstamos, publicaciones, solicitudes ni archivos asociados. Después se verificó la ausencia de Auth/perfil/subtipo y la disponibilidad del correo. No se eliminaron cuentas de compañeros ni se cambiaron sus roles.
- El usuario completó personalmente el alta de Biblioteca, adjuntó dos PDF y confirmó el correo. La conexión directa del complemento Supabase quedó disponible y se comprobó `leer-mas-db` activo. No se necesita controlar el navegador para las comprobaciones siguientes.
- Consulta de solo lectura: un perfil Biblioteca, identidad exclusivamente institucional sin nombre/apellido personales, correo confirmado a las **19:31:37 de Argentina**, una solicitud pendiente sin resolución, dos registros documentales válidos y sus dos objetos coincidentes en el bucket privado. Existe una notificación para un administrador activo. No se descargaron ni abrieron los PDF ni se versionaron sus nombres, contenido, rutas o los datos del titular.
- Pruebas remotas de RLS con identidades existentes, `BEGIN READ ONLY`, `SET LOCAL ROLE` y `ROLLBACK`: solicitante ve su perfil, su solicitud y los dos documentos/objetos; otra cuenta activa ve su propio perfil pero cero documentos/objetos/solicitudes del solicitante; `anon` ve cero; administrador existente ve los dos documentos/objetos y la solicitud pendiente con dos documentos mediante `fn_listar_solicitudes_rol`.
- El rol `authenticated` probado no tiene bypass de RLS. El solicitante continúa inactivo para operaciones de negocio y no es administrador; carece de privilegios directos para cambiar rol/estado/CUIT, insertar metadatos documentales o ejecutar la RPC de finalización reservada al servidor.
- Esta prueba usa las políticas reales sobre filas y objetos existentes en la base alojada. No emite JWT ni cambia cuentas/roles; no equivale a iniciar dos sesiones HTTP, descargar un PDF por Storage o comprobar la navegación del frontend institucional.
- Edge Function remota activa, versión **2**, `verify_jwt=false` según el registro público acordado. El handler recuperado coincide con la fuente ya auditada: 10760 caracteres normalizados a LF y FNV-1a `334853183`. No se volvió a desplegar.
- El asesor de seguridad completó su revisión y reportó avisos por funciones `SECURITY DEFINER` invocables y protección de contraseñas filtradas deshabilitada. La exposición de alias/email es una decisión de producto ya documentada; las RPC de listar/resolver solicitudes inspeccionadas verifican administrador activo antes de operar. Los avisos no se consideran resueltos por esta auditoría: corresponde revisar los grants mínimos con los responsables de CU16/Bibliotecas y la disponibilidad de la protección de contraseñas. Referencias: [funciones públicas](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable), [funciones autenticadas](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) y [contraseñas filtradas](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
- La auditoría directa no modificó datos, configuración, esquema ni permisos. La solicitud se conserva pendiente. Quedan Editorial, sesiones/descarga por API, recuperación con rechazo de clave anterior y otras sesiones, resolución administrativa coordinada y regresión compartida. SMTP/remitente/idioma siguen pendientes por decisión del usuario.

### Comprobación de interfaz y rechazo administrativo — 5 de diciembre de 2026

- El usuario aportó una captura de `/estado-solicitud` que muestra «Pendiente de revisión», explicación de revisión por FLC y controles de salida; es evidencia aportada por el usuario, no una nueva sesión operada por el agente.
- Se ejecutaron intentos controlados contra `fn_listar_solicitudes_rol` y `fn_resolver_solicitud_rol` con la identidad de la Biblioteca. Ambas devolvieron el rechazo de permisos esperado (`42501`). Se usó una transacción READ ONLY terminada en ROLLBACK: la cuenta y solicitud siguen pendientes y se conservan los dos documentos. No se realizó una aprobación real.

### Revisión autónoma de cierre y contrato con CU16 — 6 de diciembre de 2026

- Se inspeccionaron los triggers de resolución antes de las pruebas. Los cambios observados se limitan a estado de solicitud/cuenta y notificaciones de la base; no hay envío externo en esos triggers.
- Prueba de aprobación desde una identidad administrativa existente: la RPC marcó la solicitud aprobada, activó la cuenta, registró fecha/operador, generó una notificación y rechazó resolverla otra vez. Prueba de rechazo: solicitud rechazada, cuenta pendiente, fecha/operador/notificación correctos y segunda resolución bloqueada.
- Ambas pruebas terminaron en ROLLBACK. Comprobación posterior independiente: cuenta y solicitud pendientes, fecha/operador nulos, dos documentos conservados y ninguna notificación de resolución persistida. Como es normal en PostgreSQL, los valores consumidos de secuencias no se revierten y pueden quedar huecos; no se borraron ni reemplazaron documentos.
- La primera lectura de resultados con rol administrador no veía el perfil y la notificación del solicitante por RLS. La comprobación final se repitió con RESET ROLE después de ejecutar la operación administrativa: no se confundió la ausencia de lectura con una resolución fallida.
- Se preparó `database/cu01_permisos_solicitudes.sql`: retira ejecución de PUBLIC/anon de las dos RPC administrativas de solicitudes y conserva authenticated/service_role con los controles internos de administrador. No reemplaza sus implementaciones. Valida la huella exacta de cada función y el permiso autenticado previo, aborta si cambiaron y omite funciones que aún no existen.
- El ajuste se probó localmente y en la base remota dentro de una transacción revertida: anon quedó sin ejecución, authenticated la conservó y después se restauraron los permisos originales. **El ajuste todavía no está aplicado permanentemente**: se entrega para revisión compartida en el PR de CU01 antes de su ejecución versionada.
- `fixtures/cu16-contrato-remoto.sql` reproduce solo las dos definiciones remotas para pruebas locales. No es una migración ni una implementación nueva de CU16. Cinco pruebas adicionales cubren ausencia del módulo, idempotencia/permisos, rechazo de deriva, autorización interna e identidad/aprobación de Editorial.
- Resultado: **68 pruebas locales aprobadas**, lint y build correctos; permanecen únicamente los avisos preexistentes de Contenido/bundle. No se considera probada por esto la entrega SMTP de Editorial ni la renovación de sesiones reales después de recuperar contraseña.
- Se revisaron las RPC compartidas de préstamos/devoluciones: sus definiciones comprueban cuenta activa y propiedad de biblioteca. No se cambiaron esas implementaciones ni las políticas de Contenido/Bibliotecas. Los avisos restantes del asesor se conservan como revisión por módulo; no se revocan permisos necesarios de helpers de RLS a ciegas.
- La revisión de textos legales confirma que se presentan como provisorios y no se sustituyeron por términos inventados. El equipo debe definir responsable de datos, contacto, conservación de PDF/cuentas y aprobar la versión final antes de la apertura pública.
- La escritura mediante el conector GitHub devolvió 403; la evidencia y los archivos se publican por Git con la autenticación ya autorizada de francoipinciroli. No se utiliza el navegador ni se copian claves de Supabase.

### Herramienta local para completar las pruebas con sesiones — 7 de diciembre de 2026

Se agregó `comprobaciones/index.html` dentro de Usuarios, sin rutas de App ni dependencias nuevas. Permite al titular iniciar una sesión de prueba independiente, descargar sus dos PDF por HTTP, comprobar renovación después de la recuperación y probar clave anterior/nueva. Con un segundo probador autorizado permite comprobar el rechazo documental entre cuentas. Ver `comprobaciones/README.md` para el procedimiento y sus límites.

La página no se incorpora a la compilación normal y solo habilita controles en desarrollo local. No modifica la sesión persistente de la app; los resultados no exportan credenciales ni datos identificatorios. No se automatizó el navegador ni se ingresó la contraseña del usuario. Seis pruebas adicionales cubren resultados privados, tamaños, revocación frente a errores de red, clave anterior y aislamiento; **total actual: 74 pruebas**. La existencia de la herramienta no cierra las pruebas remotas hasta recibir resultados reales.

Estado de revisión consultado el 7 de diciembre: PR #7 abierto en borrador y sin revisiones registradas. El instructivo original indica abrir un PR, avisar al grupo para revisarlo y aprobar el merge; no se ha comprobado una regla de GitHub que exija aprobación formal. Esto distingue la coordinación del equipo de una protección técnica del repositorio.

## Contratos de integración

- `App.jsx` conecta la sesión y las rutas; se conserva el catálogo y la ficha del `main` actualizado. No se incluyen vistas, scripts ni datos ficticios de CU02.
- Los datos institucionales no incluyen nombre/apellido de contacto. El alta acepta `lector_escritor`, `biblioteca` y `editorial`; nunca un administrador indicado por el cliente.
- `usuario` es la fuente de rol/estado. Editar metadatos de Auth no cambia autorizaciones.
- Una institución obtiene una sesión restringida después de verificar el correo, exclusivamente para consultar su solicitud. Las operaciones de negocio exigen estado activo en la base.
- CU16 debe resolver `solicitud_rol.estado` mediante una cuenta administrativa activa. Solo puede actualizar estado y datos de resolución. La aprobación exige correo verificado y exactamente dos documentos; el trigger activa la institución y registra la notificación. No puede reabrir una solicitud resuelta modificando el estado.
- Solo la Edge Function carga documentos. `fn_finalizar_registro_institucional(uuid,jsonb)` acepta únicamente `service_role`; guarda solicitud y documentos en una sola transacción. Los usuarios autenticados solo leen sus propios PDF; los administradores activos pueden revisarlos.
- CU02 deberá usar su RPC para editar los campos autorizados. CU14/CU15 deberán otorgar puntos mediante operaciones de servidor. El cliente no recibe UPDATE libre sobre los subtipos.
- La distinción de correo inexistente en el login es una decisión explícita de producto y permite consultar la existencia de una cuenta. Antes de publicar, el equipo debe revisar límites de uso y protección frente a abuso. La recuperación usa una respuesta genérica.
- `signOut({ scope: 'global' })` después de recuperar contraseña revoca los refresh tokens. Un access token ya emitido puede seguir siendo válido hasta su expiración; no se promete revocación instantánea de JWT existentes.
- Los textos legales siguen siendo `MVP-1`, provisorios para la entrega académica. Una publicación real requiere los textos aprobados por la FLC y una nueva versión de aceptación.

Las excepciones de archivos compartidos para este PR son SQL incremental en `database/`, configuración/función de Supabase, README, manifiesto/lock de dependencias y `.github/workflows/cu01.yml`. El workflow usa Node 24, permisos de lectura y ninguna clave real. La actualización del lock corrige avisos de seguridad de dependencias ya utilizadas por el proyecto.

## Modelo incremental de CU01

Se conserva `schema_LEER_supabase.sql` sin cambios. Sobre el DER base se agregan:

- `usuario`: nombre/apellido solo personales, teléfono, país/provincia/localidad y aceptación versionada de políticas.
- `editorial.nombre_fantasia`: separado de razón social, inicializado desde ella para filas preexistentes.
- `cuit_institucional`: reserva única del CUIT normalizado en ambos subtipos institucionales, relación 1:1 con `usuario`.
- `documento_solicitud_rol`: exactamente dos registros por alta institucional completada, asociados a `solicitud_rol` y `usuario`, con ruta privada, nombre original, MIME y tamaño. El límite se valida en el servidor, bucket y transacción.

Estas extensiones deben reflejarse en el DER de la entrega y ser revisadas junto al PR. La persistencia del perfil público de CU02 sigue fuera de este modelo.

## Despliegue controlado

1. Coordinar la ventana con el equipo y revisar los contratos de Contenido/Bibliotecas/CU16. Confirmar que la cuenta y el proyecto sean `francoipinciroli` y `oggoveqjdwaqpufnyntd` (`leer-mas-db`).
2. Exportar esquema/datos actuales o verificar una restauración disponible. Consultar usuarios/perfiles existentes, duplicados de alias/CUIT y scripts de catálogo realmente aplicados. No ejecutar el esquema base de nuevo sobre una base ya creada.
3. Detener registros durante la aplicación: Auth > Sign In / Providers > Allow new users to sign up. Conservar confirmación de correo habilitada. No registrar cuentas entre scripts.
4. Aplicar desde SQL Editor los archivos actuales de esta rama, en este orden: `cu01_autenticacion_registro.sql`, `cu01_politicas_transversales.sql`, `cu01_cierre_seguridad.sql`. Cada archivo tiene su propia transacción: si falla uno, mantener detenido el registro, diagnosticar y corregir antes de seguir. No asumir rollback de archivos anteriores ya confirmados.
5. Ejecutar `cu01_verificar_despliegue.sql`. Debe devolver el mensaje de comprobaciones correctas. Registrar fecha, operador y SHA del commit desplegado en este documento/PR; no registrar contraseñas ni claves.
6. Auth > URL Configuration: Site URL local `http://localhost:5173`; autorizar exactamente `/verificar-correo` y `/restablecer-contrasena` en `http://localhost:5173` y `http://127.0.0.1:5173`, como se registró arriba. Para probar en otro puerto, agregar únicamente sus rutas durante la prueba y retirarlas al terminar. Un despliegue publicado requiere su dominio HTTPS real.
7. Auth > Email: mínimo **8** y preset **Lowercase, uppercase letters, digits and symbols**, según la regla revisada por el usuario. La web y la función institucional deben usar la misma composición; ver `CU01-politica-contrasenas.md`. Mantener confirmación de correo y revisar el servicio de envío: el correo integrado limita destinatarios/cuota; el equipo dejó SMTP y personalización de idioma/remitente pendientes.
8. Desplegar `registro-institucional` desde `supabase/functions/registro-institucional/`. `verify_jwt=false` es intencional para registros sin sesión; el handler valida datos/PDF y CORS, y Auth aplica sus límites. `APP_ORIGIN` debe contener los orígenes reales autorizados. Las claves de servidor se leen de Supabase; nunca van en `.env.local` ni en el frontend. Con CLI, ejecutar primero `npx supabase --help` y consultar la ayuda de `login`, `link`, `secrets` y `functions deploy` de la versión instalada. Para automatización, usar un token acotado al proyecto.
9. Rehabilitar registros para las pruebas controladas, ejecutar la matriz y conservar evidencia sin exponer correos, documentos ni tokens. Si hay un fallo, dejar el PR en borrador.
10. Revisar el diff final y aprobar el PR entre compañeros. Integrar CU01; después actualizar CU02 desde `main` y resolver sus permisos con su propia migración.

El SQL Editor es el mecanismo autorizado por el instructivo original. Los archivos versionados son la fuente del despliegue y se registra su SHA. Si el equipo adopta el historial de Supabase CLI, primero debe obtener una línea base del esquema remoto: no ejecutar `db push` a ciegas ni inventar una migración inicial que recree las tablas compartidas.

## Matriz de aceptación remota

Los estados se refieren al entorno alojado: una prueba local aprobada no cierra por sí sola un recorrido remoto.

| Recorrido | Evidencia disponible | Pendiente para cerrar |
| --- | --- | --- |
| Lector nuevo | Alta real y perfil persistido comprobados; unicidad y bloqueo previo cubiertos en PostgreSQL local. | Observar bloqueo y alias duplicado antes de confirmar con una cuenta descartable. |
| Verificación | Correo real confirmado para lector y Biblioteca; destino institucional pendiente confirmado por captura del usuario. Enlace inválido recuperable revisado. | Publicar/probar las plantillas en español al resolver SMTP (pospuesto). |
| Login/logout | Ingreso al catálogo, persistencia al recargar y salida comprobados. | Rechazo de clave anterior después de recuperar y comprobación de rutas protegidas tras salir. |
| Errores de ingreso | Correo inexistente en español probado en interfaz; traducciones de clave/verificación/red probadas localmente. | Recorridos remotos restantes con cuenta descartable y error de red controlado. |
| Recuperación | Usuario confirmó recepción del correo y cambio de contraseña; enlace inválido revisado. | Verificar ingreso con clave nueva, rechazo de anterior y revocación de refresh tokens en otra sesión. No registrar las claves. |
| Biblioteca y Editorial | **Biblioteca remota:** perfil institucional, correo confirmado, solicitud pendiente, dos PDF/objetos privados y notificación administrativa comprobados. Editorial cubierta localmente. | Alta remota de Editorial y navegación institucional restringida desde una sesión de aplicación. |
| Validación documental | **Aprobada:** siete rechazos HTTP reales, incluidos MIME/firma, vacío y más de 10 MB. | La carga válida y la lectura de esos archivos pertenecen a los recorridos institucional y de aislamiento. |
| Aislamiento | **RLS remota con documentos existentes:** solicitante y administrador ven dos; otra cuenta y anon ven cero. Solicitante no puede cambiar rol/estado/CUIT directamente. | Sesiones HTTP reales y descarga propia/rechazo ajeno mediante Storage; no confundir la prueba SQL con ese recorrido. |
| Resolución CU16 | **Backend remoto aprobado:** listado, aprobación, rechazo, notificación y bloqueo de segunda resolución comprobados con ROLLBACK. | Pantalla administrativa pertenece a CU16; coordinar sus contratos y revisar el ajuste de grants antes de aplicarlo. La solicitud sigue pendiente. |
| Regresión compartida | Catálogo real visible; RPC de catálogo activa/pendiente y restricciones de reseñas probadas localmente. | Validación remota compartida de ficha/reseñas y cuenta pendiente con los responsables de esos módulos. |

### Orden para completar las pruebas que requieren intervención

1. Usar una dirección del equipo autorizada y todavía no registrada, mientras siga vigente el correo integrado. No usar variantes de direcciones ni cambiar la cuenta personal existente. Completar primero Biblioteca y después Editorial cuando haya otro destinatario disponible o SMTP.
2. Registrar identidad exclusivamente institucional y dos PDF ficticios identificados como documentos de prueba; el titular ingresa su contraseña sin compartirla. Abrir el correo, verificar y comprobar que solo se ofrece el estado de la solicitud. Recargar y confirmar el mismo resultado.
3. Con el solicitante y una segunda cuenta, probar lectura propia y rechazo de documentos ajenos por la API autenticada. No basta consultar una tabla sin documentos ni probar únicamente URLs difíciles de adivinar. Coordinar la revisión/aprobación con el responsable de CU16; no otorgar rol administrador a una cuenta para facilitar la prueba.
4. Para recuperación, el titular inicia una segunda sesión, solicita y usa un enlace nuevo, comprueba que la clave anterior falla y que la nueva funciona. Revisar la renovación de la otra sesión; un access token ya emitido puede durar hasta su expiración. No guardar contraseñas, JWT, enlaces con credenciales ni PDF reales como evidencia.
5. Registrar resultado, fecha, SHA y cuentas descartables identificadas de forma interna. Antes de limpiar, delimitar exactamente las cuentas/archivos creados y coordinar la eliminación; no borrar datos preexistentes. Para publicación general siguen faltando SMTP/remitente, textos legales finales y el dominio HTTPS real con sus URLs/CORS.

## Recuperación ante fallos

Mantener o volver a detener registros y restaurar la versión previa de la Edge Function si la nueva no funciona. Evitar eliminar usuarios o PDF para deshacer una migración: coordinar una corrección incremental o restauración desde la copia verificada. El frontend puede volver al commit anterior de la rama mientras se resuelve el despliegue. Las pruebas con datos descartables se limpian solo después de identificar exactamente las cuentas y archivos creados durante esa prueba.

## Evidencia de la preparación

- Base de código: `main` incorporado hasta `ba0474f` y correcciones institucionales trasladadas desde CU02.
- Pruebas locales de CU01: `npm test` (46), `npm run lint`, `npm run build`.
- Prueba SQL: esquema base y catálogo de `main`, alta/transversales/cierre/verificación de CU01 en PGlite. Sin usuarios ni documentos reales.
- Edge Function: handler probado con fallos de carga/RPC/limpieza y respuesta perdida tras COMMIT; `deno check` correcto.
- Verificación de correo: siete pruebas adicionales de callback, tipo fijo, error `otp_expired`, reenvío y respuesta sin sesión; total de esa revisión **53**. Plantillas en español revisadas visualmente y pendientes de publicación con SMTP.
- Política de contraseña revisada: cuatro pruebas adicionales de coherencia entre web/handler y errores nativos; total de esa revisión **57**. Preset nativo y handler desplegado comprobados por HTTP.
- Cierre documental: seis pruebas adicionales de compensación, duplicados, incertidumbre y recuperación; total de esa revisión **63**. Siete rechazos documentales HTTP aprobados sobre el handler alojado. Rama de revisión `feature/cu01-validacion-institucional` desde `main` `9ac2452`.
- Contrato CU16: cinco pruebas adicionales y aprobación/rechazo remotos con ROLLBACK; total de esa revisión **68**. Ajuste mínimo de grants preparado y probado sin aplicarlo permanentemente.
- Comprobaciones HTTP: seis pruebas adicionales de la herramienta local; total actual **74**. La herramienta no sustituye ejecutar los recorridos remotos pendientes.
- Pendientes de cierre: alta remota de Editorial y navegación institucional; sesiones HTTP/descarga de PDF y pantalla administrativa (RLS y resolución remotas de Biblioteca ya comprobadas); recuperación con rechazo de clave anterior y revisión de otras sesiones, regresión compartida y aprobación del equipo. SMTP/remitente/idioma siguen pospuestos por el usuario; el envío actual no habilita destinatarios generales. La regla completa de contraseña y las URLs de retorno ya están configuradas. No hay un merge automático a `main`.
