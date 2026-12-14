# CU02 — Preparación del cierre

Actualización: 14 de diciembre de 2026. Por decisión del usuario, las pruebas manuales se realizan al final, sobre la versión candidata, inmediatamente antes de integrar CU02 a `main`. La ronda personal está en curso y sus resultados se registran en `CU02-aceptacion-manual.md`. No se consideran aprobadas por existir pruebas automáticas.

Decisión posterior del mismo día: el titular pidió integrar/publicar para presentar un prototipo y posponer los recorridos manuales restantes. Para esta entrega prevalece `CU02-prototipo.md`; se conservan a continuación los criterios de cierre completo como tareas posteriores. Las pruebas omitidas siguen pendientes y no se atribuye aprobación a compañeros.

## Integración con el trabajo del equipo

Se incorporó `main` hasta `f624cd791688ea7f00267d6ae13e133d92f490b9` en `feature/cu02-gestion-perfil`, mediante merge `be0b0e8`, después de la actualización anterior `a5ff1a1`. El conflicto de `App.jsx` se resolvió conservando rutas de listas, autores, escritos, ejemplares, préstamos, métricas y solicitudes de rol, además de perfil y cambio de correo de CU02. Se conserva el nuevo menú del compañero para listas y escritos, y el acceso a Mi perfil de CU02. Se mantiene la navegación desplazable en móvil. El acceso a Mi perfil se limita a los tres tipos incluidos en CU02; Administración conserva sus pantallas propias. CI #35 aprobó la candidata actualizada.

Las comparaciones de huellas SQL de los fixtures CU01/CU16 y Bibliotecas normalizan CRLF a LF en las pruebas de Windows. No cambian las funciones SQL, sus huellas esperadas ni los permisos remotos. El comentario de `supabase/config.toml` refleja el uso limitado de la clave de servidor introducido en la etapa 4.

La actualización inicial aprobó 138 pruebas de Usuarios y cinco de Bibliotecas. La versión candidata amplía la evidencia a 156 de Usuarios, cinco de Bibliotecas y tres de concurrencia con PostgreSQL 17 real en CI: 164 aprobadas en total. Los escenarios y el registro están en `CU02-etapa-6.md`. Se verifica que el préstamo por RPC bloquea la baja, la devolución sin mora permite la baja conservando historial y Auth, la sanción por devolución tardía mantiene el bloqueo y una cuenta dada de baja no admite nuevos préstamos por RPC ni inserción directa. Se conservan las pruebas del modelo anterior como control de compatibilidad.

Chromium aislado con Supabase interceptado aprueba nuevamente los flujos de CU02 tras el merge, incluidas las vistas móviles con la navegación ampliada. Las comprobaciones automáticas no cambian credenciales, roles, cuentas, préstamos ni solicitudes del proyecto compartido.

## Configuración de la versión candidata

El 9 de diciembre se agregaron y verificaron estas dos entradas exactas en Auth > URL Configuration > Redirect URLs, conservando las cuatro anteriores:

```text
http://localhost:5173/confirmar-cambio-correo
http://127.0.0.1:5173/confirmar-cambio-correo
```

También se guardó `CU02_CAMBIO_CORREO_HABILITADO=true`. La limitación del conector y la CLI se resolvió mediante el panel con la sesión existente de Franco, sin obtener credenciales ni usar SQL sobre configuración interna. Las seis URLs y el indicador quedaron verificados; véase `CU02-etapa-6.md`. No se modificaron confirmaciones, plazos de OTP, remitente ni plantillas. El cambio está habilitado para la prueba real pendiente. Dominio, hosting y SMTP/idioma permanecen pospuestos.

## Coordinación con CU16

CU16 fue incorporado a `main` por el módulo Bibliotecas del Integrante 3. Su pantalla `/solicitudes-rol` y sus dos RPC procesan altas en `solicitud_rol`; no procesan automáticamente la nueva `solicitud_gestion_cuenta`.

El punto de entrega de CU02 es el pedido pendiente con los datos verificados vigentes, como establecen A4 y A5.4.b. Con la continuación pedida se preparó una extensión propia en Usuarios, `/gestion-cuentas`, y dos RPC con prefijo CU02, sin modificar la pantalla ni las RPC de altas. Su revisión se coordina con el responsable de CU16 antes del merge. El contrato está en `CU02-contrato-CU16.md` y su implementación en `CU02-etapa-5.md`. Los controles actuales están en la etapa 6; el recorrido manual sigue pendiente.

## Pruebas manuales finales — en curso

La aceptación comenzó el 10 de diciembre y se registra en `CU02-aceptacion-manual.md`. El usuario autorizó reutilizar el mismo correo y recrear la cuenta entre actores; esa decisión actualiza la restricción anterior de conservar su Biblioteca pendiente. La limpieza de QA se mantiene separada de la baja funcional de CU02 y no modifica cuentas de compañeros.

Realizarlas sobre la versión que se propone integrar, con cuentas dedicadas de prueba y usando los formularios de la aplicación. La Biblioteca pendiente de QA se eliminó y se recreó como Lector-Escritor por autorización expresa del titular, comprobando antes la ausencia de relaciones de negocio y preservando las cuentas ajenas. La limpieza entre actores no sustituye las pruebas de baja funcional ni su conservación de historial. Las contraseñas y enlaces de correo se introducen directamente por el probador; no se guardan en la documentación o el PR.

Al preparar las pruebas se detectó que no existía una Editorial activa en leer-mas-db. Antes de acreditar esa variante debe recrearse la cuenta de QA y completar su proceso institucional autorizado, reutilizando el correo acordado. No se cambia directamente el tipo de una cuenta para suplir el alta y la revisión institucional. La baja real debe ensayarse únicamente con la cuenta de prueba destinada a ese fin, conservando el historial esperado.

| Recorrido | Resultado esperado |
| --- | --- |
| Cuenta personal: datos y alias | Guardado por campo persiste al recargar; alias ajeno rechazado; error conserva borrador; cancelación descarta únicamente tras confirmar. |
| País, provincia, localidad y teléfono | Selecciones relacionadas válidas y prefijo consistente; errores recuperables en español. |
| Biblioteca y Editorial | Identidad exclusivamente institucional; nombre comercial editorial editable; razón social/nombre verificado y CUIT solo mediante solicitud. |
| Imagen personal/logotipo | JPG/PNG/WebP válido carga y persiste; archivo falso o excedido se rechaza; reemplazo y eliminación visibles al recargar. |
| Perfil profesional y preferencias | Biografía, resumen, distinciones, enlaces y preferencias persisten; límites de 12 géneros y 12 intereses; obras propias enlazadas correctamente. |
| Privacidad e imagen de terceros | Visitante y segunda cuenta ven solo la proyección autorizada; ocultar perfil/contacto/ubicación impide su exposición por la app y Storage. No se incluyen datos privados en la página pública. |
| Recomendaciones editoriales | Selección, orden y eliminación persisten; obra oculta no aparece públicamente; lector/biblioteca no pueden gestionar listas editoriales. |
| Cambio de contraseña | Clave actual incorrecta y confirmación distinta rechazadas; cambio válido funciona; clave anterior falla y sesión preparada antes del cambio deja de renovarse. |
| Cambio de correo | Con la configuración ya completa: correo anterior vigente hasta las confirmaciones; duplicado, enlace inválido, fallo temporal y confirmación parcial tratados correctamente; nuevo correo sincronizado y utilizable al completar. |
| Solicitud de datos institucionales | Se registra un solo pedido pendiente por tipo, notifica al administrador y conserva los datos actuales. El titular puede consultar el estado sin ver solicitudes ajenas. |
| Solicitud de baja institucional | Con obligaciones se rechaza; sin ellas queda pendiente y la cuenta conserva su estado activo. |
| Baja personal de cuenta de prueba | Préstamo abierto o sanción bloquean la baja; sin obligaciones exige identidad y confirmación, oculta perfil, impide ingreso y conserva historial. Segunda sesión preparada previamente deja de renovarse. |
| Administración y autoría compartida | Las rutas de listas, autor, préstamos, ejemplares, métricas y altas CU16 continúan disponibles para sus actores y protegidas frente a roles ajenos. |
| Resolución de solicitudes CU02 | En `/gestion-cuentas`: aprobación/rechazo, revalidación de CUIT u obligaciones, notificación y consulta posterior del estado. Verificar resultado parcial y reintento del bloqueo de Auth. No se marca aprobado solo por haber enviado un pedido. |

Si falla una comprobación se corrige en la rama de CU02, se repiten los controles afectados y se vuelve a probar la versión candidata. Si `main` avanza con cambios relevantes, se actualiza la rama y se valida de nuevo. Solo después de la aceptación manual y la revisión del equipo se integra el PR #8. No se ejecuta un merge automático por haber pasado CI.
