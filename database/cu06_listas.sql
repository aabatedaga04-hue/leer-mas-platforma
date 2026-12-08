-- ============================================================
-- CU06a / CU06b — Listas personales de obras
-- Ejecutar en el SQL Editor DESPUES de ficha_obra_completa.sql
-- y de los scripts de CU01.
-- ============================================================
--
-- No crea tablas: lista_personal y lista_obra ya existen. Cierra los huecos
-- de integridad y seguridad que se detectaron al inspeccionar la base real:
--
--   lista_personal_nombre_no_vacio  la base no impedia nombres en blanco
--   lista_personal_usuario_nombre_uniq
--                                   un usuario no repite nombre de lista
--                                   (sin distinguir mayusculas). Protege
--                                   tambien la lista reservada "Favoritos"
--                                   de duplicados. Cubre ademas el indice
--                                   de la FK id_usuario.
--   lista_obra_id_obra_idx          indice de la FK hacia obra
--   FK id_usuario ON DELETE CASCADE borrar la cuenta ya no queda bloqueado
--                                   por sus listas (los items se van por la
--                                   cascada existente de lista_obra.id_lista)
--   politicas RLS                   mismas reglas que antes (cada usuario
--                                   activo gestiona solo sus listas), pero
--                                   solo para authenticated y con auth.uid()
--                                   evaluado una vez por consulta
--   REVOKE anon                     anon no necesita acceso a las listas
--
-- La obra no se repite en una lista gracias a la PK (id_lista, id_obra), que
-- ya existia. Solo las cuentas lector_escritor pueden tener listas: la FK
-- apunta a lector_escritor.
--
-- Pendiente de decision (no incluido): descripcion y visibilidad de listas,
-- y listas para otros tipos de usuario (requiere mover la FK a usuario).
--
-- Requiere que no haya dos listas del mismo usuario con el mismo nombre; al
-- escribirse este script las tablas estaban vacias.
-- ============================================================

BEGIN;

-- Nombre no vacio y unico por usuario (sin distinguir mayusculas).
ALTER TABLE public.lista_personal
  ADD CONSTRAINT lista_personal_nombre_no_vacio CHECK (length(btrim(nombre)) > 0);
CREATE UNIQUE INDEX IF NOT EXISTS lista_personal_usuario_nombre_uniq
  ON public.lista_personal (id_usuario, lower(btrim(nombre)));

-- Indice para la FK hacia obra.
CREATE INDEX IF NOT EXISTS lista_obra_id_obra_idx ON public.lista_obra (id_obra);

-- Borrar la cuenta borra sus listas.
ALTER TABLE public.lista_personal DROP CONSTRAINT lista_personal_id_usuario_fkey;
ALTER TABLE public.lista_personal
  ADD CONSTRAINT lista_personal_id_usuario_fkey
  FOREIGN KEY (id_usuario) REFERENCES public.lector_escritor(id_usuario) ON DELETE CASCADE;

-- Politicas solo para authenticated, con auth.uid() evaluado una vez.
DROP POLICY IF EXISTS lista_personal_propia ON public.lista_personal;
CREATE POLICY lista_personal_propia ON public.lista_personal
  FOR ALL TO authenticated
  USING ((select auth.uid()) = id_usuario AND public.fn_usuario_activo())
  WITH CHECK ((select auth.uid()) = id_usuario AND public.fn_usuario_activo());

DROP POLICY IF EXISTS lista_obra_propia ON public.lista_obra;
CREATE POLICY lista_obra_propia ON public.lista_obra
  FOR ALL TO authenticated
  USING (public.fn_usuario_activo() AND EXISTS (
    SELECT 1 FROM public.lista_personal lp
    WHERE lp.id_lista = lista_obra.id_lista AND lp.id_usuario = (select auth.uid())))
  WITH CHECK (public.fn_usuario_activo() AND EXISTS (
    SELECT 1 FROM public.lista_personal lp
    WHERE lp.id_lista = lista_obra.id_lista AND lp.id_usuario = (select auth.uid())));

REVOKE ALL ON public.lista_personal, public.lista_obra FROM anon;

COMMIT;
