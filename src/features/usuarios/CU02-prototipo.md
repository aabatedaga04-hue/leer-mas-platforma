# CU02 — Entrega para presentación de prototipo

Decisión del titular del módulo, Franco Pinciroli, del 14 de diciembre de 2026: integrar y publicar la versión disponible para presentar el prototipo, posponiendo las pruebas manuales institucionales y restantes. Esta instrucción actualiza el requisito anterior de completar toda la aceptación manual antes de integrar CU02. No se registran como aprobadas las pruebas omitidas ni se atribuye aprobación a los otros integrantes.

## Evidencia disponible

- Lector-Escritor: ingreso y confirmación, edición por campo y descarte, alias único, ubicación y prefijo, presentación, preferencias y sus límites, enlaces y errores, visibilidad pública/privada, cambio de contraseña y recuperación informada por el titular.
- Baja personal real sin obligaciones: rechazo del acceso posterior, cero sesiones, ocultación y conservación de datos/preferencias antes de limpiar la cuenta descartable de QA.
- Eliminación de imagen corregida, probada en cuenta real y cubierta por regresión. La corrección está aplicada en Supabase.
- Registro institucional: tratamiento del cupo de correo corregido y desplegado en registro-institucional v4. El rechazo de Auth no dejó un alta parcial en la prueba.
- CI #37 aprobado sobre `4d512c3a4faefff698ec32df6086f7207aa4f055`; las validaciones del último cambio editorial/de publicación se registran en el PR antes de integrar.

El detalle está en `CU02-aceptacion-manual.md` y no se reemplaza por la hipótesis de que todas las variantes compartidas funcionarán igual.

## Limitaciones y tareas posteriores

1. Completar aceptación real de Editorial y Biblioteca: identidad institucional, nombre comercial, horarios, recomendaciones, solicitudes de cambio legal y baja, y resolución por Administración.
2. Completar el cambio real de correo y la vuelta a la dirección habitual. El proveedor incluido de Supabase limitó los envíos; la cuenta de QA no llegó a cambiar de correo.
3. Configurar SMTP/remitente propio y plantillas en español para el uso abierto a usuarios. Siguen pospuestos por el titular; el proveedor incluido mantiene sus límites y restricciones de destinatario.
4. Completar variantes manuales de permisos, móvil, obligaciones e historial de préstamos. La cobertura automática existente no se presenta como aceptación manual.
5. Archivos de imagen inválidos: prueba manual diferida expresamente por el titular.
6. Revisión conjunta posterior con el responsable de CU16 sobre la extensión propia `/gestion-cuentas`. Sus pantallas/RPC de altas se conservan.

No se desactivan confirmaciones de correo ni se amplían permisos de base para facilitar la demostración. La vista `/vista-previa-cu02` continúa exclusivamente en desarrollo.

## Integración y publicación

Se conserva el repositorio compartido como fuente principal y se integra mediante el PR #8, sujeto a las reglas efectivas de GitHub. La entrega se identifica como prototipo con los pendientes anteriores. La publicación debe usar únicamente claves públicas en el cliente y autorizar el origen HTTPS exacto en Edge y los retornos de Auth, conservando los orígenes locales utilizados por el equipo. No se versionan archivos `.env.local` ni claves secretas.
