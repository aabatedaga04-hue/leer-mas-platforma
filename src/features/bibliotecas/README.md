# Módulo Bibliotecas (Integrante 3)

| CU | Pantalla | Ruta | Rol |
|---|---|---|---|
| 08 Gestionar ejemplares | `GestionEjemplares.jsx` | `/ejemplares` | biblioteca |
| 09 Préstamo y devolución | `GestionPrestamos.jsx` | `/gestion-prestamos` | biblioteca |
| 10 Consultar préstamos | `MisPrestamos.jsx` | `/mis-prestamos` | lector_escritor |
| 11 Métricas | `DashboardMetricas.jsx` | `/metricas` | biblioteca, editorial |
| 16 Solicitudes de rol | `SolicitudesRol.jsx` | `/solicitudes-rol` | administrador |

- `bibliotecasApi.js`: todas las consultas a Supabase del módulo.
- `piezasBibliotecas.jsx`: encabezado, tarjetas, badges y buscador compartidos.
- `useCargaDatos.js`: carga de datos con estado de carga/error y `recargar`.

## Base de datos

Correr `database/bibliotecas_cu08_cu16.sql` en el SQL Editor de Supabase,
después de los scripts de CU01 (`cu01_autenticacion_registro.sql` y
`cu01_politicas_transversales.sql`). Se puede volver a correr sin problema,
también después de `obra_ediciones.sql`.

Un ejemplar es la copia física de una **edición** (`ejemplar.id_edicion`, ver
`obra_ediciones.sql`): al registrarlo se elige el libro y, si tiene varias
ediciones, cuál. `bibliotecasDatabase.test.js` corre los scripts del equipo en
PGlite y prueba préstamo, devolución, sanción y baja:
`node --test src/features/bibliotecas/*.test.js`.
Agrega:

- Estados de ejemplar `deteriorado` y `baja` (baja = eliminación lógica).
- Tabla `sancion`: días de suspensión por devolver tarde.
- `fn_registrar_prestamo`: valida lector activo, sin sanción vigente ni
  préstamos vencidos, y ejemplar disponible; cambia préstamo y ejemplar juntos.
- `fn_registrar_devolucion`: cierra el préstamo y, si hubo atraso, crea la
  sanción (1 día de suspensión por cada día de mora).
- `fn_listar_solicitudes_rol` y `fn_resolver_solicitud_rol`: bandeja del
  administrador. Al aprobar, el trigger existente activa la cuenta.

## Decisiones

- "Atrasado" no se guarda: se calcula al leer (activo + fecha vencida).
- Un ejemplar pasa a "prestado" solo mediante un préstamo; desde Ejemplares
  se elige entre disponible, en reparación y deteriorado, o se da de baja.
- Un ejemplar dado de baja desaparece del inventario y del catálogo, pero
  sigue en el historial de los préstamos que tuvo.
- La sanción se calcula como 1 día por día de mora (constante
  `DIAS_POR_DIA_MORA` en el SQL, fácil de cambiar).
- Las métricas de la biblioteca se calculan en el momento; las de
  `metrica_institucion` se muestran si el servidor las cargó.
