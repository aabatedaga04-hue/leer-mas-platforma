# CU01 — política de contraseña compatible con Supabase

El 5 de diciembre de 2026, tras comprobar la limitación de los presets, el usuario rechazó la propuesta de 15 caracteres y optó por mantener **8 caracteres con número**. Esta decisión reemplaza la anterior regla sin número obligatorio y se somete a revisión del equipo en el PR.

## Regla adoptada

- Mínimo **8 caracteres** contados como puntos Unicode, sin recortar ni normalizar la contraseña.
- Al menos una mayúscula **A-Z**, una minúscula **a-z**, un dígito **0-9** y un símbolo de puntuación ASCII (por ejemplo `!`, `@` o `#`).
- Se pueden incluir tildes y emojis, pero no sustituyen los conjuntos anteriores. Se respeta también el límite de **72 bytes UTF-8** de Auth; la interfaz informa si se supera.

Estos detalles coinciden con el preset nativo y evitan que la web anuncie una contraseña válida que el servidor rechace por longitud Unicode o por una clase diferente de caracteres.

## Aplicación

| Capa | Configuración |
| --- | --- |
| Registro y restablecimiento en la web | Checklist y validaciones de `authApi.js`. |
| Registro institucional | Validación previa al alta en `supabase/functions/registro-institucional/handler.js`. |
| Supabase Auth alojado | Email > Minimum password length: **8**; Password requirements: **Lowercase, uppercase letters, digits and symbols**. |

La web y el handler comparten casos de contrato en `fixtures/contrasenas.js`: verifican clases ausentes, los 32 símbolos ASCII, Unicode y límites de bytes. El despliegue y su comprobación remota se registran en `CU01-integracion.md`.

El preset protege también las llamadas directas a Auth para altas personales y cambios de contraseña. No se agregan contraseñas a metadatos ni logs, no se manipulan hashes en SQL y no se crean credenciales administrativas nuevas. No se modificaron las contraseñas de las cuentas existentes.

La combinación anterior sin dígitos no está admitida por el enum de la API alojada; obtener un token administrativo no agregaba esa opción. La propuesta alternativa de 15 caracteres no fue aplicada.

Fuentes: [API administrativa](https://supabase.com/docs/reference/api/v1-update-auth-service-config), [control de longitud y clases de Auth](https://github.com/supabase/auth/blob/master/internal/api/password.go), [seguridad de contraseñas](https://supabase.com/docs/guides/auth/password-security).
