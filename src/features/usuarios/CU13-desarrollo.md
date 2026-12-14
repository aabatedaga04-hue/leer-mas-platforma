# CU13 — Participar en foros

Rama `feature/cu13-foros`, creada desde `main` (`0f49c27`). Alcance del módulo `src/features/usuarios/`; `App.jsx` solo agrega el acceso y las rutas. No integrar en `main` hasta revisar el PR y completar la aceptación manual.

## Decisiones del titular

- Las cuentas activas pueden leer, crear hilos y responder; las pendientes o desactivadas no pueden hacerlo. Se mantienen las protecciones de CU01 y CU02.
- Cinco categorías fijas: Lecturas, Recomendaciones, Escritura, Consultas y Comunidad.
- Cada persona decide si sigue un hilo. Las respuestas avisan dentro de la aplicación a quienes lo siguen, salvo al autor de la respuesta.
- El MVP valida longitud y contenido no vacío en cliente y servidor. Permite reportar publicaciones; Administración revisa y puede ocultarlas o descartar el reporte. No se atribuye al sistema una detección automática completa de infracciones a términos todavía provisionales.

## Implementación

`database/cu13_foros.sql` añade restricciones a las tablas de foro existentes, seguimiento y reportes con RLS. Quita la escritura directa del cliente sobre hilos y publicaciones. Las RPC `fn_cu13_crear_hilo`, `fn_cu13_responder`, `fn_cu13_reportar_publicacion` y `fn_cu13_resolver_reporte` revalidan cuenta/rol en el servidor y hacen cada acción en una transacción. `fn_cu13_firmas` publica solo el alias personal o nombre institucional destinado a mostrarse; nunca correo, CUIT ni contacto. El foro no altera obras ni perfiles.

`database/cu13_moderacion_hilo.sql` es incremental: oculta título y respuestas cuando Administración oculta el mensaje inicial de un hilo, y rechaza nuevas respuestas en ese caso. Su prueba usa los dos SQL en orden. No se reescribe ni reaplica la primera migración.

El ajuste incremental se aplicó y verificó en `leer-mas-db` como `20261214191058_cu13_moderacion_hilo`. Las políticas de lectura quedaron limitadas a hilos y publicaciones activos.

La interfaz ofrece listado paginado, filtro de categoría, estado vacío, detalle, nueva conversación, respuestas, seguimiento, avisos, reportes y bandeja administrativa. Se mantienen los borradores de texto si falla el envío. Los mensajes muestran texto sin interpretar HTML.

La migración se aplicó a `leer-mas-db` (`oggoveqjdwaqpufnyntd`) como `20261214190717_cu13_foros_comunidad`, desde el SQL versionado de la rama. La comprobación posterior confirmó ambas tablas, las cinco RPC, cero hilos previos alterados y ausencia de INSERT directo sobre `foro` y `publicacion_foro` para `authenticated`. Las cinco RPC requieren sesión; `anon` no tiene EXECUTE. El asesor de seguridad conserva 14 avisos previos de funciones accesibles a `anon`; añadió cinco avisos de funciones `SECURITY DEFINER` accesibles a `authenticated`, esperados por las RPC que verifican cuenta y rol internamente. No se ampliaron permisos anónimos.

## Comprobaciones y pendientes

El recorrido real y sus límites están registrados en `CU13-aceptacion-manual.md`.

- `node --test src/features/usuarios/cu13Database.test.js`: cuatro casos con PostgreSQL local de PGlite sobre el SQL real; creación atómica, permisos, avisos optativos, reportes y moderación.
- `npm test`, `npm run build`, `npm run lint` y `git diff --check` forman la puerta automática. La advertencia previa de lint en `contenido/piezasObra.jsx` pertenece a otro módulo.
- Antes de integrar: comprobar el flujo manual con cuentas activas de distintos roles, la lectura del foro desde móvil y el aviso entre dos cuentas. La cuenta personal de prueba usada para CU02 fue dada de baja y eliminada; no se fabrican resultados manuales.
- La moderación semántica según términos definitivos y mecanismos más amplios contra abuso deben definirse cuando el equipo cierre esos textos. El MVP no envía correos de foros.
