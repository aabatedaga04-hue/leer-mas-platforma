# CU02 — Resolución administrativa de solicitudes

Desarrollo del 9 de diciembre de 2026, preparado en la rama CU02 para revisión conjunta con el responsable de CU16. La continuación solicitada por el usuario permite completar esta extensión dentro de Usuarios; no reasigna CU16 ni reemplaza su implementación de altas. Las pruebas manuales y la integración a `main` continúan reservadas para el final.

## Funciones preparadas

`/gestion-cuentas` es una ruta protegida para Administración, separada de `/solicitudes-rol`. Ofrece filtros y paginación de 20 pedidos, datos al solicitar/propuestos, motivo, obligaciones actuales y comentario de resolución. Se puede aprobar o rechazar con confirmación explícita. Los errores conservan el comentario y el descarte pide confirmación; los resultados parciales ofrecen reintento. No hay claves administrativas en el navegador.

`database/cu02_resolucion_gestion.sql` agrega dos RPC propias:

- `fn_cu02_listar_gestiones(estado_solicitud_enum,integer)`: lectura autenticada, restringida a administrador activo por la base. Devuelve únicamente pedidos de la nueva cola, no altas.
- `fn_cu02_resolver_gestion(uuid,integer,boolean,text)`: ejecución exclusiva de service_role. Revalida al administrador real y bloquea cuenta/pedido en ese orden. La Edge Function obtiene su ID mediante Auth.getUser, no desde el formulario.

La modificación aprobada actualiza nombre institucional/razón social y CUIT en una transacción con su reserva central y la resolución. CU01 reserva CUIT durante el alta; no existe un trigger que mantenga esa reserva automáticamente al editar. CU02 hace un upsert por ID de usuario que conserva la exclusividad central, libera el CUIT anterior y deja que la clave única impida carreras con otros registros. No se cambia el nombre de fantasía editorial ni se modifica el alta de CU01. Un pedido obsoleto o CUIT ocupado se rechaza sin aplicar parte del cambio.

La baja aprobada vuelve a comprobar préstamos y sanciones después de bloquear la cuenta. Da de baja la cuenta y oculta el perfil, conservando todas las relaciones. Después del commit, `resolver-gestion-cuenta` solicita por la API administrativa de Auth un bloqueo de acceso de 100 años (`ban_duration: '876000h'`), manteniendo las credenciales y el usuario. Es un mecanismo interno de baja, no una sanción de préstamos. Una eventual reactivación administrativa debe revisar y retirar ese bloqueo por la API de Auth; la reactivación no forma parte de CU02.

Auth bloquea ingresos y renovación de sesiones de usuarios bloqueados; esto no elimina anticipadamente JWT emitidos. El estado `baja` se consulta en las operaciones protegidas de base, igual que en la baja personal. No se escribe en tablas internas de Auth ni se borra su usuario. Referencias verificadas: [API administrativa](https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid), [sesiones](https://supabase.com/docs/guides/auth/sessions) y [validación de renovación en Auth](https://github.com/supabase/auth/blob/master/internal/tokens/service.go).

Base y Auth son dos servicios: un fallo de bloqueo posterior al commit no se presenta como rollback. La respuesta informa `acceso_bloqueado:false` y la bandeja explica cómo reintentar. Solo el caso de baja ya aprobada admite esa repetición, sin volver a modificar el pedido, su comentario, el historial o las notificaciones. Las demás resoluciones duplicadas se rechazan. El servidor no permite elegir otro usuario para bloquear desde el cuerpo de la solicitud.

`supabase/functions/resolver-gestion-cuenta/{index.ts,handler.js}` verifica origen, método, tamaño, formato, confirmación, sesión con getUser y estado/rol real antes de crear el cliente de servidor. `verify_jwt=false` conserva la autenticación propia del cuerpo. Los errores son propios en español; los resultados inciertos exigen consultar el estado antes de repetir. No cambia `seguridad-cuenta` ni `registro-institucional`.

## Verificación automática

- 153 pruebas de Usuarios/integración y cinco de Bibliotecas. Los nuevos casos cubren autorización en servidor y SQL, aislamiento, cambios legales de ambos tipos institucionales, nombre comercial conservado, reserva central de CUIT, pedido obsoleto, CUIT ocupado, rechazo sin cambios, doble resolución, obligaciones posteriores y reintento sin notificación duplicada. Se verifica que la RPC de altas de CU16 conserva su huella.
- Chromium aislado, con todas las solicitudes Supabase interceptadas: acceso de lector denegado sin consultar la cola; acceso administrativo; carga/error/reintento; aprobar/rechazar; descarte; error conservando comentario; baja parcial y reintento; filtros y vista móvil sin desborde ni errores React. No se resolvieron pedidos ni se bloquearon cuentas reales.
- `deno check --no-lock` correcto. Lint/build y GitHub se comprueban al publicar la revisión. Permanecen los avisos previos de Contenido y tamaño de bundle.

La configuración de retorno/bandera del cambio de correo sigue pendiente: el complemento no edita Auth/secretos y la CLI instalada no tiene sesión. No se leyó ni solicitó un token personal. SMTP/remitente/idioma y alojamiento siguen pospuestos. La extensión administrativa debe revisarse junto a CU16 antes del merge y probarse manualmente como parte de la versión candidata.
