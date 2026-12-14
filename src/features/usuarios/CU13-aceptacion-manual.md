# CU13 — Aceptación manual para integrar

Fecha: 14 de diciembre de 2026. Entorno: rama `feature/cu13-foros` servida localmente en `http://127.0.0.1:5173`, conectada con `leer-mas-db`. Cuenta de prueba personal `franco.i.pinciroli@gmail.com`, creada y confirmada por su titular. No se registran contraseñas ni tokens.

## Recorrido confirmado por el titular

1. Acceso a `/foros` con la cuenta activa; se observaron las cinco categorías y el estado vacío.
2. Creación de un hilo en Recomendaciones, título «Prueba». Al abrirlo hubo un mensaje inicial. Se respondió y recargó; ambos mensajes persistieron. Consulta de solo lectura: un hilo, dos publicaciones, un participante.
3. Filtros: Recomendaciones mostró el hilo, Lecturas no lo mostró y Todas volvió a mostrarlo. Seguir el hilo y dejar de seguir persistieron tras recargar. Una respuesta propia mientras seguía el hilo no generó aviso para el mismo autor. Consulta de solo lectura: tres publicaciones, cero seguidores tras dejar de seguir y cero notificaciones de foro.
4. Se rechazó una respuesta de cuatro caracteres y un nuevo hilo con título de tres caracteres. La consulta posterior mantuvo un hilo y tres publicaciones.
5. El formulario permitió reportar una publicación e informó el envío. La base registró un único reporte pendiente sobre la publicación 3 del hilo 1, asociado a la cuenta de prueba. Para no dejar un aviso falso a Administración, se marcó únicamente ese reporte como `descartado` mediante un UPDATE restringido a su ID, motivo, autor y estado; la cola pendiente quedó en cero. La publicación continuó visible.

## Evidencia automática y alcance restante

[Validar plataforma #40](https://github.com/aabatedaga04-hue/leer-mas-platforma/actions/runs/49369446124) aprobó ambos jobs sobre la candidata anterior a este registro documental. `npm test`: 162 aprobadas, tres omitidas preexistentes y cero fallidas. Las cuatro pruebas nuevas de CU13 comprueban creación atómica, permisos de cuentas activas, avisos solo a otros seguidores, reporte único, resolución administrativa y ocultación del hilo cuando se oculta el mensaje inicial.

No se completó un recorrido manual entre dos cuentas activas para recibir un aviso positivo, ni ingreso manual como Biblioteca, Editorial o Administrador. Esas variantes tienen cobertura de base en pruebas automáticas, pero no se presentan como pruebas manuales aprobadas. La validación semántica frente a términos definitivos sigue pendiente de la definición de esos textos.

El titular pidió integrar CU13 si las pruebas necesarias funcionaban y confirmó el resultado de las tres tandas manuales. Esta aceptación no atribuye una revisión a los otros integrantes del equipo.
