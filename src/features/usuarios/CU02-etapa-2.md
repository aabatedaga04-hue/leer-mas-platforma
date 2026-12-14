# CU02 — Gestión de perfil, etapa 2

## Alcance implementado

Estado del 7 de diciembre de 2026: `/mi-perfil` incorpora lectura y guardado mediante RPC y Storage. **El modelo de esta etapa ya está aplicado en `leer-mas-db`**, según el registro de abajo. `/vista-previa-cu02` conserva los ejemplos ficticios sin escrituras remotas y puede abrirse en desarrollo aunque la cuenta tenga una solicitud pendiente. No omite la protección de `/mi-perfil` ni existe en producción.

- fotografía para la cuenta personal y logotipo para Biblioteca o Editorial;
- biografía breve o descripción institucional;
- géneros, áreas temáticas y formatos para Lector-Escritor y Editorial, incluyendo literatura, material académico, papers científicos, tesis, divulgación y textos técnicos;
- intereses de lectura ampliados para el perfil único `lector_escritor`;
- hasta doce géneros/áreas/formatos y doce intereses por perfil;
- enlaces externos para cuentas personales, Bibliotecas y Editoriales;
- datos de contacto público separados de las credenciales y ocultos por defecto;
- acceso desplegable al listado de obras publicadas del Lector-Escritor, cuya gestión corresponde al CU12;
- horarios de atención para Biblioteca;
- visibilidad general del perfil y visibilidad de ciudad/país;
- edición individual por campo, con los mismos patrones de la etapa 1;
- validación de imágenes JPG, PNG o WebP de hasta 5 MB;
- límites de longitud y de doce selecciones por grupo;
- variantes revisables para Lector-Escritor, Biblioteca y Editorial.

En el recorrido real, la aplicación decodifica y vuelve a codificar la imagen para quitar EXIF (incluida ubicación GPS), rechaza más de 25 megapíxeles y reduce a un máximo de 2048 píxeles por lado. Storage limita MIME/peso y no admite SVG; no se afirma que el servidor vuelva a decodificar archivos de clientes externos. La previsualización ficticia continúa usando una URL de datos.

El guardado real modifica un solo campo; un error conserva el borrador. La confirmación se muestra después de la respuesta del servidor. Si el cambio se guarda pero falla la recarga, se pide comprobarlo antes de repetir la operación. No se editan simultáneamente la sección privada y la pública. Las obras se consultan desde `escrito`/`obra`, excluyendo borradores y obras ocultas o ajenas, y enlazan a su ficha sin modificar CU12.

La ruta `/perfil/:idUsuario` recibe únicamente campos públicos autorizados. Nunca muestra correo de acceso, teléfono privado, domicilio, CUIT ni razón social. Un perfil privado/inexistente o cuenta inactiva no devuelve datos a terceros; el propietario puede consultar su presentación. Al volver privado un perfil, ubicación y contacto se ocultan y no se reactivan automáticamente al volver a publicarlo.

## Decisión vigente de producto

`lector_escritor` es un único tipo de cuenta personal. No se presenta una elección excluyente entre Lector y Autor: la misma cuenta puede leer, reseñar y publicar. Por eso intereses lectores y presentación como escritor conviven en un solo perfil.

El perfil personal es público por defecto. La ubicación y los medios de contacto permanecen ocultos hasta que el Usuario los habilita de forma explícita. El correo y teléfono públicos se almacenarán separados de las credenciales de acceso.

Esta decisión reemplaza, para la implementación, los fragmentos antiguos del CU02 que describen Lector y Autor como roles que se agregan o desactivan por separado. Antes de la entrega final se debe reflejar la unificación en la especificación funcional y en el DER.

## Modelo incremental para el DER

Los archivos `database/cu02_perfil_publico.sql` y `database/cu02_catalogo_preferencias.sql` contienen el modelo aplicado, separado de `usuario` y del género del catálogo de obras:

- `perfil_publico`: relación 1 a 1 con `usuario`, con biografía/descripción, ruta de imagen y banderas de visibilidad;
- `catalogo_preferencia_perfil`: clave compuesta `tipo/nombre` para géneros e intereses;
- `preferencia_perfil`: clave `id_usuario/tipo/nombre`, con claves foráneas al perfil y catálogo;
- horario institucional en el perfil de Biblioteca;
- bucket de Storage con políticas que impidan escribir archivos de otras cuentas.

Las selecciones se validan en servidor y se serializan bloqueando la fila del titular. El perfil tiene hasta cinco enlaces de presentación en JSONB, con nombre/URL validados. Se conserva y sincroniza la elección existente de `lector_escritor.perfil_publico` para respetar el contrato de CU04. Este diagrama y las claves descritas son la extensión versionada del DER para que el equipo mantenga sincronizada la documentación de la entrega.

```mermaid
erDiagram
    usuario ||--o| perfil_publico : presenta
    perfil_publico ||--o{ preferencia_perfil : selecciona
    catalogo_preferencia_perfil ||--o{ preferencia_perfil : valida
```

Las tablas privadas tienen RLS y no admiten escrituras directas del cliente. Solo el titular activo puede leerlas; los visitantes usan una RPC con una lista explícita de campos y contacto/ubicación redactados. Los catálogos son de lectura pública. La autorización consulta el estado real de `usuario`, nunca metadatos editables de Auth.

El bucket `imagenes-perfil` es privado. Solo el titular activo puede cargar/borrar en `<uuid_usuario>/<uuid_archivo>.<extension>`, sin sobrescritura; terceros solo pueden leer la imagen actual de un perfil público activo. La app descarga mediante la API autorizada y usa URLs de objeto que se liberan al cambiar de imagen o salir, sin enlaces firmados compartibles. Lo ya descargado por un visitante no puede retirarse de su dispositivo.

Primero se confirma la ruta nueva y después se borra la anterior. Si la respuesta de confirmación es incierta se conserva la imagen: puede haber quedado vinculada en el servidor. Un fallo de limpieza posterior no deshace el guardado y puede dejar un objeto anterior/huérfano privado; una limpieza futura debe comprobar rutas no referenciadas antes de borrarlas.

## Validación antes de integrar

1. Revisar visualmente las tres variantes en `/vista-previa-cu02`.
2. Mantener Biblioteca y Editorial como cuentas exclusivamente institucionales, sin nombre/apellido de una persona como identidad de la cuenta.
3. Aprobar formatos, peso máximo y criterio de visibilidad de imágenes.
4. Actualizar DER y documentación funcional.
5. Para instalaciones nuevas con CU01/CU04, aplicar los archivos versionados sin recrear el esquema base: `cu02_perfil_basico.sql`, `cu02_perfil_publico.sql`, `cu02_catalogo_preferencias.sql`. En el proyecto actual ya están disponibles: no repetir el despliegue ni reemplazar la RPC básica sin comparar su definición. No volver a ejecutar los scripts de CU01 sobre esta instalación.

## Registro del despliegue remoto

El instructivo original permite a cada integrante diseñar y crear las tablas de su módulo directamente en la base común. La espera adicional de revisión previa para estas tablas propias era una precaución de esta rama, no una exigencia del instructivo. Con la continuación autónoma pedida por el usuario se aplicaron los archivos probados de `215db4e`, manteniendo la revisión del PR para integrar código en `main`.

- Proyecto `oggoveqjdwaqpufnyntd`, activo. Migración registrada por el conector: `20261208013344`, nombre `cu02_perfil_publico_preferencias` (7 de diciembre, 22:33:44, hora argentina).
- Se comprobó previamente la ausencia de las tres tablas, las cuatro funciones nuevas y el bucket. El lote volvió a verificar esas condiciones y las huellas de las dependencias existentes antes de crear objetos, para detenerse ante cambios concurrentes.
- Fuente: `cu02_perfil_publico.sql` y `cu02_catalogo_preferencias.sql`, sin sus envolturas de transacción anidadas. El conector aplicó DDL transaccional y registró el lote; no se ejecutó `db push` ni se recreó el esquema.
- RLS habilitada en las tres tablas; 32 géneros y 20 intereses; bucket privado de 5 MB con JPG/PNG/WebP. `authenticated` sin UPDATE directo del perfil y `anon` sin ejecución de la RPC de escritura. Privacidad anterior conservada.
- Prueba remota de solo lectura con contexto de un lector activo: una fila propia, cero ajenas, RPC propia operativa y sin credenciales en la proyección pública. Prueba anónima: catálogo público, tabla privada inaccesible, perfil/imagen inexistentes sin datos.
- HTTP real con cliente público: 52 opciones, tabla privada y edición anónima rechazadas con `42501`, perfil ficticio inexistente devuelve null. No se crearon cuentas ni se modificaron biografías o imágenes reales.
- Las definiciones de CU01 (alta), RPC básica de CU02 y resolución CU16 conservaron sus huellas previas; no se reemplazaron funciones de los compañeros.
- El asesor completa la revisión de seguridad. Señala los dos puntos de lectura pública intencional y cuatro RPC autenticadas de CU02 por ser SECURITY DEFINER; sus accesos están acotados y probados. No hay tablas de CU02 sin RLS. Referencias: [0028](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable), [0029](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable). Los avisos previos de otros módulos/protección de claves filtradas permanecen sin cambios.

## Evidencia y alcance pendiente

- 89 pruebas de Usuarios aprobadas, incluyendo doce de PostgreSQL CU02 y seis del servicio. La normalización LF de un fixture mantiene la huella auditada cuando Git para Windows escribe CRLF; no se debilitó el control remoto de huellas.
- Lint y build correctos, con los avisos previos de Contenido y tamaño de bundle. Sin dependencias nuevas en la aplicación.
- Chromium aislado: guardado por campo, error conservando borrador, recarga, rechazo de imagen falsa, carga/lectura/baja de imagen, perfil público y vistas institucionales/móviles sin desborde ni errores React. Las respuestas Auth/RPC/Storage se interceptaron con datos ficticios: **no son pruebas remotas**. Se inspeccionaron las capturas y corrigió el bloque de imagen móvil.
- El registro remoto anterior reemplaza la inspección inicial que aún no encontraba las tablas. Siguen pendientes recorridos HTTP autenticados de los tres tipos y Storage con sus titulares; las pruebas SQL no sustituyen ese recorrido.
- Seguridad y cambio de correo se describen en `CU02-etapa-3.md`. Recomendaciones editoriales, resumen profesional/premios/distinciones, solicitudes institucionales y desactivación están desarrollados en `CU02-etapa-4.md`, que también registra sus límites y la coordinación pendiente con CU16. Dominio/SMTP siguen pospuestos por el usuario. No se declara CU02 completo.
