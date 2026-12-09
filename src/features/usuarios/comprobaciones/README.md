# Pruebas HTTP manuales de CU01

Abrir con Vite de desarrollo en el equipo que ya tiene `.env.local`:

`http://127.0.0.1:5173/src/features/usuarios/comprobaciones/index.html`

Esta entrada HTML no es una ruta de `App.jsx`. La compilación normal solo incluye `index.html` de la raíz y no publica esta herramienta. Además, sus controles arrancan deshabilitados y solo se habilitan con `import.meta.env.DEV`, host localhost/127.0.0.1 y las variables públicas de Supabase existentes.

La herramienta inicia su propia sesión con `persistSession:false`, `autoRefreshToken:false`, `detectSessionInUrl:false` y clave de almacenamiento única. No importa el cliente persistente de la aplicación ni copia su sesión. Las contraseñas las ingresa el titular en la página; el campo se vacía al enviar. No se registran ni exportan contraseñas, JWT, correo, identificadores ni nombres/rutas de PDF. El cierre usa exclusivamente `scope:local` para esta sesión de prueba.

## Secuencia

1. El titular de la Biblioteca ingresa con su clave actual y pulsa **Comprobar mis dos PDF**. Se consultan los metadatos propios y se descargan los dos objetos por Storage con esa sesión; solo se comprueba tamaño/MIME, sin abrirlos ni guardarlos en disco.
2. Mantener esta página y su sesión abiertas. En otra pestaña, usar el recorrido normal `/recuperar-contrasena`, recibir el email y guardar una contraseña nueva en la web.
3. Volver aquí y pulsar **Comprobar sesión anterior**. La renovación debe ser rechazada por Auth. No cerrar la sesión manualmente antes: eso invalidaría la interpretación del resultado. Fallos de red y tokens reutilizados quedan inconclusos; no se presentan como revocación por recuperación.
4. Probar en el formulario la clave realmente anterior con el modo correspondiente: debe rechazarse. Después probar la clave realmente nueva con su modo: debe permitir ingresar a la misma cuenta. La página no conserva ni compara la clave original: el titular debe seleccionar e ingresar la que corresponde a cada paso.
5. Para aislamiento, primero debe existir la descarga propia aprobada de los dos PDF. Después, otro probador con una cuenta de aplicación autorizada **sin rol administrador** ingresa en esta misma página con el modo **Otra cuenta** y pulsa **Comprobar rechazo de PDF ajenos**. Una consulta vacía y rechazos verificables de Storage deben impedir el acceso. No se solicita que nadie comparta su contraseña. Si no hay segundo probador disponible, esta comprobación queda pendiente.
6. Copiar el resumen para su revisión y pulsar **Terminar y cerrar esta sesión**. No copiar URLs de recuperación, contraseñas ni tokens. Cerrar la pestaña no garantiza que el servidor revoque una sesión; usar el botón cuando no se vaya a completar la recuperación global.

La herramienta no crea cuentas, no asigna roles, no aprueba solicitudes y no envía correos. El alta remota de Editorial es otra prueba pendiente: requiere un destinatario autorizado disponible o SMTP. No eliminar ni convertir de nuevo la Biblioteca del usuario para facilitarla.

Los tests locales de `comprobacionesHttp.test.js` validan que la herramienta no apruebe resultados por errores de red, claves anteriores todavía válidas, descargas incorrectas o una cuenta administrativa. **No sustituyen ejecutar los recorridos HTTP reales.**
