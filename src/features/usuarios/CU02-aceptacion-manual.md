# CU02 — Registro de aceptación manual

Inicio: 10 de diciembre de 2026. Actualización: 14 de diciembre de 2026. Estado: primera ronda personal en curso.

El usuario autorizó reutilizar su mismo correo de pruebas, eliminando/recreando la cuenta para cambiar de actor. Esta decisión reemplaza la restricción anterior de conservar su Biblioteca pendiente durante todas las pruebas. La limpieza se limita a esa cuenta de QA y sus datos; no modifica usuarios de compañeros. Antes de limpiar cada ronda se registran los resultados y se comprueba si existen obras, préstamos u otras relaciones que requieran conservarse o revisarse.

Orden previsto: Lector-Escritor, Editorial y Biblioteca. La resolución institucional se coordina con el probador de Administración para validar también la separación de actores. La baja funcional y la limpieza administrativa para reiniciar pruebas son operaciones distintas: primero debe comprobarse que la baja conserva el historial, antes de reiniciar la cuenta.

Se incorporan los cambios de `main` hasta `f624cd791688ea7f00267d6ae13e133d92f490b9` antes de comenzar. Se conservan el menú personal y las pantallas de escritos del compañero; Mi perfil sigue disponible desde la navegación de CU02. Las pruebas automáticas y CI se vuelven a ejecutar sobre la candidata actualizada. No se integra CU02 a `main` por comenzar esta aceptación.

| Caso | Prueba | Estado |
| --- | --- | --- |
| MAN-01 | Ingreso de cuenta personal activa y acceso a Mi perfil | Aprobado: cuenta confirmada, activa y acceso real observado |
| MAN-02 | Edición individual, persistencia, cancelación y alias único | Aprobado en recorridos ensayados: guardado y recarga de nombre/alias, cancelación y rechazo de alias ocupado con borrador conservado |
| MAN-03 | País, provincia, localidad y teléfono | Aprobado en recorridos ensayados: búsqueda, selección relacionada, persistencia, prefijo y rechazo de teléfono incompleto |
| MAN-04 | Foto, reemplazo, eliminación y rechazo de archivo inválido | Parcial: carga y reemplazo probados; fallo de eliminación corregido y verificado en cuenta real; reingreso de imagen e inválidos pendientes |
| MAN-05 | Biografía, perfil profesional, preferencias y enlaces | Parcial: presentación y enlaces persistentes; máximo de 12 géneros y 12 intereses comprobado; obras y otras validaciones pendientes |
| MAN-06 | Privacidad y lectura pública desde otra sesión | Parcial: presentación pública y ocultación general correctas; contacto/ubicación ocultos; otras variantes pendientes |
| MAN-07 | Contraseña, recuperación y renovación de sesión anterior | Parcial: cambio e ingreso probados, sesión previa revocada; titular informa completar recuperación; negativos pendientes |
| MAN-08 | Cambio de correo, verificaciones y errores | Pendiente |
| MAN-09 | Perfil editorial, nombre comercial y recomendaciones | Pendiente |
| MAN-10 | Perfil de Biblioteca y datos institucionales | Pendiente |
| MAN-11 | Solicitud de cambio legal, revisión, rechazo/aprobación | Pendiente |
| MAN-12 | Obligaciones, solicitud de baja institucional y resolución | Pendiente |
| MAN-13 | Baja personal, cierre de acceso y conservación de historial | Pendiente |
| MAN-14 | Rutas y menú compartidos, roles ajenos y móvil | Pendiente |

Para MAN-08 se requiere un correo alternativo temporal y volver al correo base antes de la siguiente ronda; las restricciones del proveedor de email se informan como impedimento si aparecen. No se declara aprobado un cambio exitoso solo por probar un rechazo o por mantener el mismo correo.

Las contraseñas y enlaces de verificación los introduce el titular directamente. No se registran en este archivo, capturas publicadas o PR. Las observaciones manuales se contrastan con consultas de solo lectura cuando corresponda; los resultados de Chromium interceptado y las pruebas automáticas previas no se copian como aceptación manual.

## Preparación de la primera ronda

El 10 de diciembre se reinició la Biblioteca pendiente utilizada anteriormente para QA, por autorización expresa del titular. Se comprobó la ausencia de relaciones de negocio mediante las claves foráneas del usuario y sus subtipos. Se retiraron mediante Storage sus dos copias de PDF y, en una transacción limitada a esa cuenta pendiente, su solicitud de rol y metadatos documentales. Después se eliminó la cuenta mediante la operación nativa de Authentication. La comprobación posterior confirmó cero registros de esa cuenta en Auth y usuario, cero PDF de esa ronda y las mismas cuatro cuentas ajenas conservadas. Storage conserva únicamente el marcador de su carpeta vacía. Esta preparación no acredita todavía MAN-01 ni ningún caso funcional de CU02.

La candidata `be0b0e860273d390e00fda09229d14c544ca5245` pasó CI #35 después de incorporar el nuevo main. Siguiente paso: registro personal por el titular con el mismo correo, confirmación del email y acceso real a Mi perfil.

## Ronda personal — 14 de diciembre

El titular completó el registro y la confirmación. Consulta de solo lectura: cuenta `99a6177c-6b5e-468a-8753-eec5b03a0add`, tipo lector_escritor, estado activo y email confirmado. Se observó su sesión real en `/mi-perfil`, sin interceptar Supabase ni sustituir la autenticación.

Mediante el formulario se cambió temporalmente el nombre a «Franco prueba CU02»; persistió después de recargar y la sesión recuperó el acceso. Se restauró «Franco». Después se escribió un borrador, se canceló, se eligió «Seguir editando» (conservó el borrador) y finalmente «Descartar» (volvió al nombre guardado). Apellido y alias permanecieron iguales durante esta prueba. Falta acreditar alias único y tratamiento de errores antes de cerrar MAN-02.

La página ya mostraba una imagen cargada y la conservó visualmente tras recargar. Esto no acredita aún la ronda completa de imagen: faltan reemplazo, eliminación y archivos inválidos. Las demás pruebas continúan pendientes.

El titular informó después el reemplazo de imagen y el guardado de biografía, géneros e intereses. Se recargó Mi perfil y se conservaron biografía «Soy un lector», cuatro géneros y tres intereses. Se abrió la vista pública mediante su enlace y también en el navegador integrado, cuya cabecera mostró «Ingresar / Registrarse» (sin sesión). Ambas vistas presentaron los mismos datos; la imagen terminó de cargar con dimensiones naturales válidas. El cuerpo del perfil visitante no mostró nombre/apellido de la cuenta, correo de acceso, teléfono ni ubicación. No se cambió la configuración de privacidad durante esta comprobación. Falta ensayar la ocultación del perfil y las demás variantes antes de cerrar MAN-06.

El titular guardó después «Mantener perfil privado». La consulta de solo lectura confirmó `perfil_visible=false`, `ubicacion_visible=false` y `contacto_visible=false`. Al recargar la misma URL desde la sesión visitante se mostró «Perfil no disponible» sin imagen, biografía ni preferencias. El titular conservó el acceso a Mi perfil y su configuración indicó «Perfil privado». Esta variante queda acreditada; no se acredita todavía el resto de variantes de privacidad.

Se intentó guardar un alias ya utilizado por otra cuenta personal activa con perfil público. El formulario rechazó el guardado con «Ese alias ya está en uso. Elegí otro.», mantuvo el borrador editable y no modificó la otra cuenta. Luego permitió guardar `franPinCu02`; el valor persistió al recargar y actualizó el menú de usuario. Se restauró `franPin` y se verificó el menú restaurado. El perfil se mantuvo privado durante toda esta prueba. No se provocaron fallos de red para acreditar variantes adicionales.

El titular agregó resumen profesional «Estudiante», distinción «Campeon de lectura» y enlace «D3S» a `https://d3s.ar/`, y volvió a habilitar la visibilidad general. La consulta de solo lectura confirmó los valores y contacto/ubicación todavía ocultos. Después de recargar, Mi perfil conservó los datos y la misma sesión visitante volvió a mostrar la presentación pública con esas secciones. El enlace tiene el destino guardado, abre en otra pestaña y utiliza `rel=noreferrer`; no se navegó el sitio externo. La vuelta a perfil visible queda comprobada. Siguen pendientes los límites, validaciones restantes y obras.

El titular informó que el cambio de contraseña cerró la sesión, la clave anterior fue rechazada y la nueva permitió ingresar. Se observó luego la sesión autenticada en Catálogo. Antes del cambio existía una sesión; la comprobación posterior encontró cero sesiones creadas antes de la referencia `2026-12-14 13:49:31.28267+00` y una sesión posterior. Esto acredita la eliminación de la sesión previa en Auth, sin leer contraseñas ni tokens; no sustituye las variantes negativas y de recuperación todavía pendientes.

En la interfaz real se amplió la selección hasta doce géneros. Un intento de añadir un decimotercero dejó el contador en doce y la opción sin seleccionar. Se guardó y recargó: persistieron doce. Se restauraron los cuatro géneros originales. Se repitió el mismo recorrido con doce intereses, decimotercero rechazado y persistencia tras recarga; se restauraron los tres originales. No se modificaron preferencias de otros usuarios.

Se solicitó recuperación desde el ingreso con sesión cerrada y se observó el aviso genérico del formulario. El titular informó completar la recuperación y el ingreso posterior; se observó su sesión activa en Catálogo en una pestaña nueva. Este resultado se registra como informado por el titular: no se leyeron credenciales ni se observó directamente el envío del formulario de contraseña nueva. La cuenta sigue confirmada y activa. La consulta de auditoría filtrada por su actor no devolvió eventos y no se utiliza como prueba de cambio de clave.

Se eligió Uruguay, luego provincia y localidad Montevideo mediante las opciones de los desplegables. Al guardar y recargar persistió «Montevideo, Montevideo, Uruguay» y el teléfono mostró prefijo +598. Se restauraron Argentina, Santa Fe y Rosario mediante los mismos controles; el prefijo volvió a +54 y se conservó el número original. En edición de teléfono se intentó guardar «123»: apareció «Ingresá un teléfono con código de país y entre 6 y 20 caracteres para el número.». Se descartó el borrador inválido, preservando el teléfono original. La selección y el guardado de ubicación se hicieron por la interfaz, sin reemplazar las APIs de localidades.

Se prepararon dos archivos sintéticos fuera del repositorio: uno con extensión PNG pero contenido de texto, y otro de 5 MiB más un byte. La extensión de Chrome impidió seleccionarlos mediante la automatización por no tener acceso a URLs de archivos. No se cambiaron permisos de la extensión ni llegó a ejecutarse la validación de la aplicación; estas variantes siguen pendientes para selección manual. La imagen existente permanece intacta. Este impedimento del navegador no se registra como fallo ni aprobación de la aplicación.

## Incidencia MAN-04 — quitar imagen

El titular informó «La imagen no es válida» al quitarla y adjuntó captura; confirmó que el reemplazo funciona. Se reprodujo el error con la RPC real de la base local: el cliente envía `p_valor:null`, convertido a NULL SQL, mientras la función solo aceptaba el valor JSON `null`. La prueba anterior usaba `JSON.stringify(null)` y no cubría esa diferencia.

Se agregó la regresión con NULL SQL y null JSON, tipos inválidos, conservación de biografía, aislamiento de otra cuenta e idempotencia/permisos del parche. Falló antes de corregir y pasó después. El ajuste incremental `database/cu02_quitar_imagen_null.sql` se aplicó a leer-mas-db como migración `20261214141104`. Se conservaron propietario, permisos, SECURITY DEFINER y search_path; la huella del resto de funciones públicas se mantuvo igual. Los avisos del asesor quedaron iguales antes/después.

Después se pulsó «Quitar imagen» en la sesión real del titular: apareció «Imagen quitada correctamente». Al recargar no reaparecieron la foto ni el botón de quitar. Consulta de solo lectura: imagen desvinculada y cero objetos en la carpeta de imagen de esa cuenta. El resto del perfil permanece guardado. Falta que el titular vuelva a cargar su foto y probar los archivos inválidos; no se da por aprobado todo MAN-04.
