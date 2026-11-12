# Módulo Bibliotecas (Integrante 3)

| CU | Pantalla | Ruta | Rol |
|---|---|---|---|
| 08 Registrar Ejemplar | `GestionEjemplares.jsx` | `/ejemplares` | biblioteca |
| 09 Préstamo y devolución | `GestionPrestamos.jsx` | `/gestion-prestamos` | biblioteca |
| 10 Consultar préstamos | `MisPrestamos.jsx` | `/mis-prestamos` | lector_escritor |
| 11 Analíticas | `DashboardMetricas.jsx` | `/analiticas` | biblioteca, editorial |
| 16 Solicitudes de rol | `SolicitudesRol.jsx` | `/solicitudes-rol` | administrador |

- `bibliotecasApi.js`: todas las consultas a Supabase del módulo.
- `piezasBibliotecas.jsx`: encabezado, tarjetas, badges y buscador compartidos.
- `useCargaDatos.js`: carga de datos con estado de carga/error y `recargar`.

## Base de datos

Correr `database/bibliotecas_cu08_cu16.sql` en el SQL Editor de Supabase,
después de los scripts de CU01 (`cu01_autenticacion_registro.sql` y
`cu01_politicas_transversales.sql`). Agrega:

- `fn_registrar_prestamo` y `fn_registrar_devolucion`: cambian préstamo y
  ejemplar en la misma transacción.
- `fn_listar_solicitudes_rol` y `fn_resolver_solicitud_rol`: bandeja del
  administrador. Al aprobar, el trigger existente activa la cuenta.

## Decisiones

- "Atrasado" no se guarda: se calcula al leer (activo + fecha vencida).
- Un ejemplar pasa a "prestado" solo mediante un préstamo; desde Ejemplares
  se puede alternar entre "disponible" y "en reparación".
- Las métricas de la biblioteca se calculan en el momento; las de
  `metrica_institucion` se muestran si el servidor las cargó.
