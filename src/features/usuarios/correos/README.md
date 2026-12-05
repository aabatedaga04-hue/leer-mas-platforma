# Correos de CU01 — preparados, pendientes de publicar

El equipo todavía no tiene remitente ni SMTP propio. Estas plantillas están versionadas para revisión; **no están aplicadas a Supabase**. El servicio integrado sigue usando su remitente y sus plantillas predeterminados. No indicar al usuario que recibe mensajes de LEER+ en español hasta comprobar una entrega real.

Verificación del panel el 5 de diciembre de 2026: en el plan actual, Auth > Emails muestra que se utiliza el contenido predeterminado. El menú **More email template editing options** ofrece dos alternativas: **Upgrade to Pro** para personalizar usando el servicio de Supabase, o **Configure Send Email hook** para un flujo propio. La opción principal es configurar SMTP. No se encontró un selector de idioma para las plantillas predeterminadas ni edición habilitada con el servicio actual. No se contrató un plan ni se modificó el remitente. La publicación del español requiere resolver este prerrequisito; editar los HTML en Git por sí solo no cambia los mensajes enviados.

## Configuración pendiente del equipo

1. Definir una dirección de envío controlada por LEER+ y un proveedor SMTP. Usar nombre visible **LEER+**. No inventar una dirección ni cambiar solo el nombre del remitente de Supabase.
2. Validar el remitente/dominio con el proveedor y configurar SPF/DKIM/DMARC según sus instrucciones. Cargar host, puerto, usuario y secreto únicamente en Supabase Auth > Emails > SMTP Settings. No guardarlos en Git ni en el frontend.
3. Desactivar el seguimiento de enlaces del proveedor para conservar intactos los enlaces de autenticación.
4. En Auth > Emails > Templates, publicar los cuerpos HTML de esta carpeta y estos asuntos:

| Plantilla de Supabase | Asunto | Archivo |
| --- | --- | --- |
| Confirm sign up | Confirmá tu correo en LEER+ | `confirmar-registro.html` |
| Reset password | Restablecé tu contraseña de LEER+ | `recuperar-contrasena.html` |

5. Probar ambos correos con lector e instituciones, enlaces nuevos/usados, Gmail y otros destinatarios. Verificar remitente, idioma, URL final y reglas de estado en la base antes de cerrar CU01.

## Enlace de confirmación

La plantilla de registro utiliza `.RedirectTo` (o `.SiteURL` con la ruta de respaldo), `.TokenHash` y `type=email`. Los envíos de CU01 ya especifican `/verificar-correo` como destino permitido.

La pantalla pide un clic explícito en **Confirmar mi correo** antes de llamar a `verifyOtp`. Abrir o previsualizar esa página no consume el token. Este paso reduce el riesgo de que un escáner de correo utilice un enlace por anticipado. No se afirma que un escáner haya causado el incidente observado: solo se comprobó que Auth había confirmado la cuenta y un acceso posterior devolvió `otp_expired`.

Los correos antiguos con `.ConfirmationURL` conservan el flujo implícito de Supabase y siguen siendo compatibles. El correo de recuperación mantiene ese flujo. El usuario confirmó que recibió el mensaje predeterminado y pudo cambiar la contraseña; esa prueba no valida todavía la entrega de esta nueva plantilla en español ni el rechazo de la contraseña anterior. Nunca registrar ni adjuntar tokens o URLs completas con credenciales como evidencia.

## Plazo

Auth tiene configurados **3600 segundos (1 hora)**. El aumento propuesto a 7200 no se aplicó: la confirmación ocurrió en minutos y el usuario pidió investigar el error. El ajuste es compartido con otros enlaces/OTP por correo, incluida recuperación. Los textos no prometen una vigencia distinta ni confunden `otp_expired` con un vencimiento exclusivamente temporal.

Referencias oficiales: [SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [plantillas y escaneo de enlaces](https://supabase.com/docs/guides/auth/auth-email-templates), [verifyOtp](https://supabase.com/docs/reference/javascript/auth-verifyotp).
