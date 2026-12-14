# CU02 — Acceso y seguridad, etapa 3

Implementación del 7 de diciembre de 2026, basada en A1/A2 de `CU1-5.pdf` y la validación reforzada de `FD - 01a03.pdf`. Se conserva la decisión posterior del usuario de un perfil único Lector-Escritor: no se implementa el alta/baja de roles personales independientes de la especificación antigua.

Actualización vigente: el cambio de correo ya está configurado y habilitado en leer-mas-db, como se registra en `CU02-etapa-6.md`. Los estados de despliegue/desactivación descritos abajo corresponden al momento inicial de esta etapa; las pruebas manuales continúan pendientes.

## Comportamiento y límites

`Mi perfil` muestra el correo de acceso y la contraseña protegida en Acceso y seguridad. Cada lápiz abre únicamente su operación. Se verifican contraseña nueva/confirmación y requisitos en español; ante un rechazo se conserva el borrador y se vacía la clave actual. Cancelar pide confirmar si hay cambios. La misma confirmación se agregó al perfil público; los diálogos nativos contienen el foco y permiten volver con Escape.

La función `seguridad-cuenta` verifica el Bearer con `Auth.getUser`, consulta el tipo/estado real de `usuario` y exige cuenta activa. Luego autentica la clave actual en una sesión efímera sin almacenamiento, diferente de la sesión del navegador. Comprueba que esa identidad coincida con el JWT. No confía en id/rol/correo enviados por el cliente ni registra credenciales. Las operaciones de credenciales no utilizan service_role. La versión 2 agrega un cliente de servidor limitado a las operaciones de gestión descritas en `CU02-etapa-4.md`.

Para contraseña, la función usa Auth nativo con la nueva clave y `current_password`, y cierra globalmente las sesiones. El usuario vuelve al ingreso con una confirmación mantenida por AuthProvider para no perderla al desmontarse Mi perfil. Si la clave cambia pero falla el cierre, la respuesta y la interfaz lo comunican como resultado parcial. El cierre revoca refresh tokens; un JWT de acceso emitido puede durar hasta su expiración, igual que en CU01. La recuperación por correo de CU01 continúa disponible como alternativa; no se simula un segundo factor SMS sobre teléfonos sin verificar.

Para correo, la operación autentica al titular y solicita el cambio a Auth con un callback fijo del origen autorizado. El correo actual se conserva hasta completar la verificación. Se admite confirmación segura de ambas casillas sin reducir esa configuración. La primera confirmación parcial no se presenta como correo reemplazado; el callback consulta el correo real de Auth y admite únicamente `email_change`. Los errores no reflejan mensajes arbitrarios ni credenciales del enlace, que se retiran de la URL.

La consulta autenticada `capacidades` informa qué operaciones están habilitadas. Por defecto el cambio de correo está desactivado en servidor y la interfaz muestra esa disponibilidad: falta completar su configuración de retorno. No se envían mensajes ni se crean sesiones de verificación al consultar capacidades o intentar una operación deshabilitada.

## Publicación y activación

1. Publicar `supabase/functions/seguridad-cuenta/{index.ts,handler.js}` desde la fuente versionada con el conector o CLI. `verify_jwt=false` es intencional porque el cuerpo autentica cada solicitud con Auth; no elimina la exigencia de Bearer ni la reautenticación. Las operaciones de credenciales usan la clave pública del entorno. La versión 2 requiere además la clave de servidor del entorno Edge exclusivamente para las operaciones de gestión de la etapa 4; nunca se expone al cliente.
2. Mantener los orígenes exactos en APP_ORIGIN; no modificar `registro-institucional` ni sus permisos. El cambio de contraseña no necesita columnas nuevas ni modificaciones globales de Auth.
3. `database/cu02_sincronizar_correo.sql` ya está aplicado, como se registra abajo. El trigger solo sincroniza el email que Auth confirma, sin backfill ni UPDATE directo del cliente. El conflicto de unicidad revierte la misma transacción. No reemplaza los triggers de alta/activación de CU01. No repetir su instalación en este proyecto.
4. Agregar en Auth las dos redirecciones exactas `http://localhost:5173/confirmar-cambio-correo` y `http://127.0.0.1:5173/confirmar-cambio-correo`, conservando las cuatro existentes.
5. Solo después habilitar `CU02_CAMBIO_CORREO_HABILITADO=true` en el entorno de la función y completar el recorrido real con ambas casillas. No desactivar la confirmación segura para facilitar una prueba. La personalización de SMTP/remitente/idioma sigue pospuesta por el usuario.

## Verificación

- 104 pruebas locales aprobadas: ocho del handler, cinco de API/callback y dos nuevas pruebas SQL de sincronización, además de las 89 anteriores. Se usan los mismos casos de contraseña que CU01.
- `deno check --no-lock` del entrypoint correcto; lint con el aviso previo de Contenido y build correcto.
- Chromium aislado con respuestas ficticias: claves distintas no llegan al servidor, contraseña actual incorrecta, correo duplicado conservando borrador, confirmación de descarte, cambio de contraseña/cierre/retorno al ingreso, vistas móviles y acceso a la previsualización de una cuenta pendiente. Sin errores React. No son cambios de credenciales de cuentas reales.
- La previsualización solo queda exenta del desvío institucional en DEV y en `/vista-previa-cu02`. Las rutas reales siguen protegidas y la previsualización no invoca cambios de seguridad.

## Registro remoto

- Fuente `e6c71c5fb99ae1ef35f4ea712fc4f58ab3d7a4e4`. Se creó `seguridad-cuenta`, versión 1, estado ACTIVE, con los dos archivos versionados. Ambos coinciden con la fuente recuperada después de publicar, normalizando finales de línea. No se reemplazó `registro-institucional` (continúa versión 2).
- El despliegue conserva verificación de sesión y clave actual en el cuerpo. Cambio de contraseña habilitado; correo deshabilitado por defecto hasta completar las dos redirecciones y habilitar su bandera. El conector disponible no expone edición de la configuración Auth ni de secretos: no se usó el navegador del usuario ni se solicitó un token personal para evitar esa limitación.
- Siete comprobaciones HTTP reales aprobadas: OPTIONS 200, GET 405, sin sesión 401, origen ajeno 403, Bearer inválido 401, clave débil 400 y cuerpo excesivo 400. CORS y mensajes propios en español correctos. Todas se detuvieron antes de autenticar una clave válida o modificar credenciales; no se enviaron emails ni se crearon cuentas.
- Sincronización confirmada aplicada desde el SQL de la misma fuente mediante migración `20261208020216`, `cu02_sincronizacion_correo_confirmado` (7 de diciembre, 23:02:16, hora argentina). El lote abortaba si ya existían los objetos nuevos o cambiaba la huella de alta de CU01. Trigger activo, ejecución directa del cliente revocada y huellas de CU01/CU16 conservadas. No hubo backfill ni cambios de correo reales.
- Las pruebas locales, de navegador interceptado y de rechazo HTTP no acreditan todavía un cambio real de credenciales de un titular. Ese recorrido permanece pendiente junto a las comprobaciones autenticadas de perfil/Storage. No se opera ni convierte la Biblioteca pendiente del usuario para facilitarlo.

## Siguientes funciones de CU02

Estas funciones están desarrolladas en `CU02-etapa-4.md`: solicitudes institucionales, desactivación personal, recomendaciones editoriales y datos profesionales. Ese documento describe la versión 2 del endpoint, que utiliza una clave de servidor exclusivamente para las RPC de gestión después de verificar sesión y contraseña; las operaciones de credenciales conservan el cliente público descrito aquí. La resolución administrativa corresponde a CU16. El PR de CU02 continúa separado de `main`.
