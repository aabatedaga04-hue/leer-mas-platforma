# CU02 — Registro de aceptación manual

Inicio: 10 de diciembre de 2026. Estado: preparación, sin casos manuales aprobados todavía.

El usuario autorizó reutilizar su mismo correo de pruebas, eliminando/recreando la cuenta para cambiar de actor. Esta decisión reemplaza la restricción anterior de conservar su Biblioteca pendiente durante todas las pruebas. La limpieza se limita a esa cuenta de QA y sus datos; no modifica usuarios de compañeros. Antes de limpiar cada ronda se registran los resultados y se comprueba si existen obras, préstamos u otras relaciones que requieran conservarse o revisarse.

Orden previsto: Lector-Escritor, Editorial y Biblioteca. La resolución institucional se coordina con el probador de Administración para validar también la separación de actores. La baja funcional y la limpieza administrativa para reiniciar pruebas son operaciones distintas: primero debe comprobarse que la baja conserva el historial, antes de reiniciar la cuenta.

Se incorporan los cambios de `main` hasta `f624cd791688ea7f00267d6ae13e133d92f490b9` antes de comenzar. Se conservan el menú personal y las pantallas de escritos del compañero; Mi perfil sigue disponible desde la navegación de CU02. Las pruebas automáticas y CI se vuelven a ejecutar sobre la candidata actualizada. No se integra CU02 a `main` por comenzar esta aceptación.

| Caso | Prueba | Estado |
| --- | --- | --- |
| MAN-01 | Ingreso de cuenta personal activa y acceso a Mi perfil | Pendiente |
| MAN-02 | Edición individual, persistencia, cancelación y alias único | Pendiente |
| MAN-03 | País, provincia, localidad y teléfono | Pendiente |
| MAN-04 | Foto, reemplazo, eliminación y rechazo de archivo inválido | Pendiente |
| MAN-05 | Biografía, perfil profesional, preferencias y enlaces | Pendiente |
| MAN-06 | Privacidad y lectura pública desde otra sesión | Pendiente |
| MAN-07 | Contraseña, recuperación y renovación de sesión anterior | Pendiente |
| MAN-08 | Cambio de correo, verificaciones y errores | Pendiente |
| MAN-09 | Perfil editorial, nombre comercial y recomendaciones | Pendiente |
| MAN-10 | Perfil de Biblioteca y datos institucionales | Pendiente |
| MAN-11 | Solicitud de cambio legal, revisión, rechazo/aprobación | Pendiente |
| MAN-12 | Obligaciones, solicitud de baja institucional y resolución | Pendiente |
| MAN-13 | Baja personal, cierre de acceso y conservación de historial | Pendiente |
| MAN-14 | Rutas y menú compartidos, roles ajenos y móvil | Pendiente |

Para MAN-08 se requiere un correo alternativo temporal y volver al correo base antes de la siguiente ronda; las restricciones del proveedor de email se informan como impedimento si aparecen. No se declara aprobado un cambio exitoso solo por probar un rechazo o por mantener el mismo correo.

Las contraseñas y enlaces de verificación los introduce el titular directamente. No se registran en este archivo, capturas publicadas o PR. Las observaciones manuales se contrastan con consultas de solo lectura cuando corresponda; los resultados de Chromium interceptado y las pruebas automáticas previas no se copian como aceptación manual.
