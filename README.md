# LEER+

Plataforma web de la Fundación Literaria Comunitaria para descubrir obras, publicar escritos y conectar lectores-escritores, bibliotecas y editoriales.

## Requisitos

- Node.js 24 LTS para usar el mismo entorno de desarrollo y pruebas que CI.
- Un proyecto de Supabase con autenticación por correo habilitada.
- Una clave de Google Books API para probar el catálogo externo.

## Configuración local

1. Instalar dependencias:

   ```bash
   npm install
   ```

2. Copiar `.env.example` como `.env.local` y completar:

   ```env
   VITE_SUPABASE_URL=
   VITE_SUPABASE_ANON_KEY=
   VITE_GOOGLE_BOOKS_API_KEY=
   ```

   `.env.local` está excluido de Git y nunca debe subirse al repositorio.

3. Iniciar el proyecto:

   ```bash
   npm run dev
   ```

## Base de datos

- Proyecto nuevo: ejecutar `database/schema_LEER_supabase.sql` y después los tres scripts de CU01 indicados abajo. El esquema base se conserva igual al de `main` para evitar conflictos con otros módulos.
- Proyecto con el esquema base ya creado: ejecutar `database/cu01_autenticacion_registro.sql`, `database/cu01_politicas_transversales.sql` y `database/cu01_cierre_seguridad.sql`, en ese orden y sin habilitar registros entre los pasos.
- Ejecutar `database/cu01_verificar_despliegue.sql` al terminar. La guía de despliegue, contratos compartidos y pruebas reales está en `src/features/usuarios/CU01-integracion.md`.
- `cu01_politicas_transversales.sql` limita las acciones de cuentas pendientes en tablas de Contenido y Bibliotecas. Requiere revisión de los responsables de esos módulos antes de integrarse a `main`.
- `database/cu01_mejoras_registro.sql` es solo para una instalación donde ya se hubiera ejecutado una versión anterior del primer script de CU01; no se ejecuta después de la versión actual.
- Los demás scripts de `database/` agregan funciones, vistas y datos del catálogo.

Para el CU01, configurar en Supabase Auth:

- Confirmación de correo habilitada.
- Site URL local: `http://localhost:5173`. Autorizar únicamente estas cuatro redirecciones, sin comodines: `/verificar-correo` y `/restablecer-contrasena` tanto en `http://localhost:5173` como en `http://127.0.0.1:5173`.
- Si se incorpora CU02, conservar esas cuatro y agregar `/confirmar-cambio-correo` en ambos hosts: seis URLs exactas en total. En leer-mas-db ya se configuraron y se habilitó `CU02_CAMBIO_CORREO_HABILITADO=true`. La preparación del cierre y las pruebas manuales pendientes están en `src/features/usuarios/CU02-cierre.md`; el detalle de configuración está en `CU02-etapa-6.md` del mismo módulo.
- Contraseña: mínimo 8 caracteres, mayúscula A-Z, minúscula a-z, número 0-9 y símbolo ASCII. Configurar en Supabase el preset correspondiente y mantenerlo igual en la web y la función institucional. Ver `src/features/usuarios/CU01-politica-contrasenas.md`.

El registro consulta el catálogo público de CountriesNow para ofrecer países, prefijos telefónicos y localidades normalizadas. No requiere una clave adicional y muestra un error recuperable si el servicio no está disponible.

El script crea el bucket privado `documentacion-institucional`. Cada Biblioteca o Editorial adjunta exactamente dos archivos PDF de hasta 10 MB al registrarse y luego verifica su correo para consultar la solicitud.

La revisión incremental `database/cu01_permisos_solicitudes.sql` acota los grants de dos RPC administrativas existentes de CU16. Se entrega para revisión compartida: no reemplaza esas funciones y aborta si sus definiciones cambiaron desde la auditoría. No aplicar el esquema base ni recrear usuarios para este ajuste. Su validación remota con ROLLBACK y los pendientes de publicación están registrados en `src/features/usuarios/CU01-integracion.md`.

### Registro institucional con documentos

Bibliotecas y editoriales adjuntan los dos PDF en el mismo formulario de registro. La carga se procesa en una Edge Function para que la clave administrativa nunca quede expuesta en el navegador.

Configurar el origen autorizado y desplegar la función:

```bash
npx supabase login
npx supabase link --project-ref ID_DEL_PROYECTO
npx supabase secrets set APP_ORIGIN=http://localhost:5173,http://127.0.0.1:5173
npx supabase functions deploy registro-institucional
```

El identificador del proyecto se obtiene en el panel de Supabase; no es una clave secreta. Para un entorno publicado, agregar el dominio HTTPS real a `APP_ORIGIN` (separado por comas de los orígenes locales que se quieran conservar) y a las URL de redirección de Auth. La función utiliza las claves que Supabase incorpora automáticamente; no deben copiarse claves secretas a `.env.local`.

## Verificación antes de publicar una rama

```bash
npm test
npm run lint
npm run build
```

El trabajo debe realizarse en ramas `feature/...` creadas desde un `main` actualizado. La integración a `main` se hace mediante Pull Request revisado por el equipo.
