# CU02 — Correo habilitado y versión candidata

Actualización del 9 de diciembre de 2026. Se completó la configuración de correo que estaba pendiente. El PR #8 continúa en borrador hasta la aceptación manual y la revisión del equipo; no se integró CU02 a `main`.

La aceptación real comenzó después y su estado actual está en `CU02-aceptacion-manual.md`; los apartados fechados el 9 de diciembre conservan la evidencia de ese momento. La corrección del 14 de diciembre se registra al final.

## Configuración verificada

El conector permite base/funciones pero no configuración Auth ni secretos; la CLI no tenía sesión. Se utilizó el panel de Supabase con la sesión existente de `francoipinciroli` y el proyecto `leer-mas-db`, sin obtener contraseñas, tokens o claves administrativas.

En Auth > URL Configuration se agregaron y verificaron estas dos direcciones exactas:

```text
http://localhost:5173/confirmar-cambio-correo
http://127.0.0.1:5173/confirmar-cambio-correo
```

La lista pasó de cuatro a seis y conserva los retornos anteriores de verificación/recuperación en ambos hosts. Site URL continúa en `http://localhost:5173`. No se agregaron comodines u otros orígenes.

En Edge Function Secrets se guardó `CU02_CAMBIO_CORREO_HABILITADO=true`, el 9 de diciembre a las 10:26:42 de Argentina. Se verificó la fila persistida y su digest SHA256 coincide con el valor booleano textual previsto. No es una credencial ni requiere cambiar las claves del proyecto. Solo `seguridad-cuenta` utiliza este indicador; las demás funciones no cambian su comportamiento. Los secretos de producción están disponibles sin redesplegar las funciones, según la [documentación de Supabase](https://supabase.com/docs/guides/functions/secrets).

El SQL de sincronización de correo confirmado ya estaba aplicado y su trigger sigue activo. No se cambiaron confirmaciones, contraseñas, roles, solicitudes ni correos reales. SMTP/remitente/idioma y alojamiento siguen pospuestos por el usuario.

## Confirmación de correo

La lectura del enlace comprueba tipos en query y fragmento, rechaza tipos contradictorios, hashes duplicados/vacíos y marcadores de error, sin reflejar texto ajeno. Se mantiene exclusivamente `email_change` al verificar. La credencial se retira de la URL y no se consume automáticamente al abrir la pantalla.

Los fallos de conexión/servicio se traducen al español y no se presentan como un vencimiento seguro. Se puede reintentar la confirmación. Si el proveedor ya procesó el enlace y falla la consulta posterior, se informa esa diferencia y el reintento consulta únicamente el correo vigente: no vuelve a consumir el OTP. La primera confirmación parcial de dos casillas no se anuncia como cambio completado. Un ref impide envíos simultáneos desde el botón.

Chromium aislado con todas las solicitudes Supabase interceptadas aprueba diez comprobaciones: apertura sin consumo de OTP, limpieza de URL, confirmación parcial, confirmación completa, vencimiento, tipos contradictorios sin llamada, fallo temporal/reintento, consulta posterior sin reutilizar enlace, vista móvil y ausencia de errores React. Es evidencia automática con datos ficticios; no se enviaron emails ni se cambiaron credenciales reales.

## Concurrencia en PostgreSQL

Se agrega un job independiente a `.github/workflows/cu01.yml` con PostgreSQL 17 efímero, los SQL reales del repositorio y varias conexiones `psql`. Solo admite host loopback y base `cu02_concurrencia`, sin opciones de redirección. No utiliza secretos, credenciales ni datos de leer-mas-db. La contraseña visible en YAML pertenece únicamente al contenedor desechable de CI.

Los tres escenarios comprueban solapamiento real mediante `pg_stat_activity.wait_event_type='Lock'`: préstamo confirmado primero/baja rechazada; baja personal confirmada primero/préstamo rechazado; aprobación de baja institucional/préstamo rechazado. Después verifican los estados y la cantidad de préstamos. Los límites de espera terminan procesos bloqueados y el contenedor se descarta al finalizar.

La suite local de Usuarios aprueba 156 pruebas y omite explícitamente estos tres casos si no existe la conexión efímera; Bibliotecas mantiene cinco pruebas. El job dedicado debe aprobar los tres casos para contar la concurrencia como verificada. No se cuentan las omisiones locales como aprobaciones. La evidencia final de CI se registra antes de proponer el cierre.

Registro de CI: fuente `ca1894380311d9f41a9675ae8aa76c2b372cf596`, [Validar plataforma #32](https://github.com/aabatedaga04-hue/leer-mas-platforma/actions/runs/48314655346), aprobado. Los dos jobs finalizaron correctamente. El job PostgreSQL registra tres pruebas aprobadas, cero fallidas y cero omitidas, en 10,25 segundos; comprueba el estado de espera Lock antes de continuar. Junto a las 156 de Usuarios y cinco de Bibliotecas son 164 comprobaciones automáticas aprobadas. Queda cerrada la limitación anterior de no haber probado solapamiento con conexiones PostgreSQL reales; no sustituye la aceptación manual.

## Aceptación manual pendiente

Los escenarios y el orden siguen en `CU02-cierre.md`. Una consulta de solo lectura encuentra dos cuentas personales activas, una Biblioteca activa, una pendiente y un administrador activo; no existe una Editorial activa para el recorrido real. Se necesita una cuenta editorial de prueba antes de acreditar esa variante. No se convierten cuentas existentes ni se aprueba la Biblioteca pendiente del titular para facilitarlo.

La revisión conjunta con CU16 y las pruebas manuales de los titulares continúan pendientes. La configuración completada no equivale a haber recibido y confirmado correos reales ni a validar Storage con sesiones reales.

## Corrección de quitar imagen — 14 de diciembre

La aceptación detectó un fallo real: la RPC recibía NULL SQL al quitar la imagen, pero solo contemplaba `null` JSON. Se agregó `database/cu02_quitar_imagen_null.sql`, generado inicialmente con la CLI y ubicado en `database/` según la estructura del equipo. Aplicar este parche después de `cu02_gestion_cuenta.sql` y de cualquier script previo que redefina `fn_actualizar_perfil_publico`. No recrea tablas ni cambia políticas, roles o permisos; modifica únicamente la condición de eliminación y admite reaplicación.

Despliegue: migración remota `20261214141104`, nombre `cu02_quitar_imagen_null`. Huella MD5 de la función: `2e372036fbbae56bdbd86f1a527a2877` antes y `e89fdd668de148b2b93085d93cd0749f` después. Se conservaron grants, propietario y configuración; huella agregada de las otras funciones públicas sin cambios: `bbbc8fb8f8ec8ae56a0dfa619efd0b55`. Los asesores no añadieron avisos respecto de su lectura previa.

La regresión falla antes del parche y pasa después con NULL SQL y null JSON, sin afectar la imagen de otro usuario ni la biografía. La reaplicación conserva definición y permisos. Validación local: 157 pruebas de Usuarios aprobadas, tres de concurrencia omitidas por falta de conexión efímera y cinco de Bibliotecas aprobadas; lint y build correctos con los avisos preexistentes. La nueva ejecución de concurrencia en CI se registra cuando termine.

Verificación real: «Quitar imagen» mostró éxito y persistió al recargar; la imagen quedó desvinculada y su carpeta Storage sin objetos. La recarga posterior por el titular y el rechazo de archivos inválidos siguen pendientes en el registro manual.
