# CU02 — Contrato de solicitudes para CU16

Entrega técnica del 9 de diciembre de 2026 al responsable de Administración/Bibliotecas. La extensión propia de resolución ya está preparada en Usuarios, como se describe en `CU02-etapa-5.md`, para revisión conjunta. No reemplaza las pantallas ni las RPC de altas de CU16.

## Contrato existente

Tabla `public.solicitud_gestion_cuenta`, distinta de `solicitud_rol`. Campos:

| Campo | Uso |
| --- | --- |
| `id_solicitud`, `id_usuario` | Identidad del pedido y de la institución solicitante. |
| `tipo` | `modificacion_institucional` o `desactivacion_institucional`. |
| `datos_actuales` | Copia del nombre institucional/razón social verificado y CUIT al solicitar. Claves `nombre_verificado`, `cuit`. |
| `datos_solicitados` | Mismas dos claves para modificación; objeto vacío para baja. |
| `motivo` | Texto opcional, hasta 1000 caracteres. |
| `estado` | Enum existente: pendiente, aprobada, rechazada. Un pedido pendiente por usuario/tipo. |
| `fecha_solicitud` | Fecha del pedido. |
| `fecha_resolucion`, `id_admin_resuelve` | Ambos nulos mientras está pendiente y obligatorios al resolver. |
| `comentario_resolucion` | Hasta 1000 caracteres; el titular puede leerlo. |

RLS permite SELECT al titular o administrador validado por `fn_es_administrador()`. `authenticated` no tiene INSERT/UPDATE/DELETE ni puede ejecutar las RPC privilegiadas de alta/baja. `service_role` tiene acceso de servidor. La pantalla administrativa necesita una operación propia acotada para resolver; no se deben conceder escrituras directas del navegador para sortear estas restricciones.

`seguridad-cuenta` ya reautentica al titular antes de llamar a `fn_cu02_solicitar_gestion(uuid,text,jsonb,text)`. El ID proviene del JWT verificado. La creación notifica a los administradores activos mediante `notificacion`, tipo `general`, contenido `CU02: nueva solicitud de gestión institucional para revisar.`, `referencia_id` igual al ID de esta nueva cola. El ID no identifica una solicitud de alta; no se debe enviarlo a `fn_resolver_solicitud_rol`.

`fn_cu02_estado_gestion()` devuelve al titular activo sus obligaciones y los últimos 20 pedidos, incluidos estado, datos solicitados y comentario de resolución. Reflejará el resultado administrativo al recargar, sin cambiar su contrato.

## Condiciones del consumidor administrativo

1. Autorizar a un administrador activo consultando el estado real de la cuenta; no confiar en metadatos editables, rol ni ID enviados por el cliente. La cola es privada.
2. Distinguir visualmente altas, cambios de datos y bajas; mostrar los valores actuales y solicitados. Conservar la pantalla/RPC de altas CU16 existente.
3. Al resolver, bloquear primero la cuenta de la institución y luego el pedido, volver a comprobar que continúa pendiente y revalidar el estado de la institución. Este orden coincide con las operaciones de creación de CU02. Impedir dobles resoluciones o cambios de destinatario.
4. Para modificación: comprobar que los datos verificados no cambiaron desde la solicitud; revalidar formato y unicidad central del CUIT al aprobar. Actualizar `biblioteca.nombre/cuit` o `editorial.razon_social/cuit`, conservando el nombre de fantasía y los identificadores/historial. Mantener la reserva `cuit_institucional` en la misma transacción: CU01 la crea al alta, no la actualiza mediante un trigger al editar. Un conflicto revierte toda la resolución.
5. Para baja: comprobar nuevamente préstamos sin cerrar y sanciones vigentes después de adquirir el bloqueo; no basta la comprobación realizada al enviar el pedido. `fn_cu02_obligaciones_internas(uuid)` es un helper interno VOLATILE, sin ejecución del cliente. Con obligaciones nuevas la aprobación no debe dar de baja la cuenta. Ocultar el perfil y conservar relaciones históricas; gestionar el cierre de sesiones por los mecanismos soportados de Auth y comunicar resultados parciales sin borrar `auth.users` ni manipular tablas internas de sesiones por SQL.
6. Guardar el cambio y la resolución (estado, fecha, administrador y comentario) en una operación transaccional. Un rechazo conserva los datos/estado de la institución. Notificar al solicitante tanto aprobación como rechazo. El formulario de CU02 mostrará el comentario al consultar.
7. No reutilizar `fn_cu02_desactivar_personal`: esa RPC solo admite Lector-Escritor y supone reautenticación del titular. Tampoco llamar `fn_resolver_solicitud_rol` con IDs de la nueva cola.

Debe validarse automáticamente el aislamiento por rol, pedido duplicado o ya resuelto, CUIT ocupado, solicitud desactualizada, aparición de obligaciones entre solicitud y resolución, rechazo sin cambios y conservación del historial. El recorrido final de titular y administrador se prueba manualmente al cerrar, como se detalla en `CU02-cierre.md`.
