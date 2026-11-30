-- =====================================================================
-- supabase_g_comercial_diseno_pdf.sql
-- Diseño de Catálogos: el arte de una página también puede ser PDF.
--
-- Qué cambia:
--   * can_upload_design_path: además de <uuid>.jpg y <uuid>.png acepta <uuid>.pdf
--     en catalogos/<catalogo>/paginas/<pagina>/. Mismos roles que antes
--     (ADMIN, MARK —incluye JEFE_MERC— y el DISENADOR asignado a la página).
--   * can_read_design_path: quien puede ver un arte PDF también puede ver su
--     miniatura PNG, que la app guarda con el mismo nombre (<uuid>.png junto a
--     <uuid>.pdf). No abre ninguna otra lectura.
--   * Bucket sns_app_promo: si tiene lista de tipos permitidos
--     (allowed_mime_types), agrega application/pdf. Si la lista está vacía (null)
--     no la toca. No cambia el tamaño máximo del bucket.
--
-- No cambia: register_catalog_design_version, versiones, comentarios,
-- revisión, políticas de las tablas ni el bucket catalogo_final.
--
-- Esquema: g_comercial.
-- Requiere: supabase_g_comercial_consolidado.sql (o parte 1) y, si se usa,
--   supabase_g_comercial_aud_sin_diseno.sql (este script no toca
--   can_read_design_page, así que el Auditor sigue sin acceso).
-- Repetible: sí. Destructivo: no (solo reemplaza dos funciones).
-- Si se vuelve a ejecutar el consolidado o la parte 1, ejecutar de nuevo este
-- script: reinstalarían las funciones sin PDF.
-- Publicar junto con (o antes de) el frontend que sube PDF.
-- =====================================================================
begin;

create or replace function g_comercial.can_upload_design_path(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from g_comercial.catalogo_paginas_diseno p
    join g_comercial.catalogo_proyecto_diseno pr on pr.id = p.proyecto_id
    where split_part(p_path,'/',1) = 'catalogos'
      and split_part(p_path,'/',2) = pr.catalogo_id
      and split_part(p_path,'/',3) = 'paginas'
      and split_part(p_path,'/',4) = p.id::text
      and array_length(string_to_array(p_path,'/'),1) = 5
      and split_part(p_path,'/',5) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|pdf)$'
      and (g_comercial.is_any_role(array['ADMIN','MARK'])
        or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())));
$$;

create or replace function g_comercial.can_read_design_path(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from g_comercial.catalogo_paginas_diseno p
    where g_comercial.can_read_design_page(p.id) and (p.archivo_path = p_path
      or exists (select 1 from g_comercial.catalogo_pagina_versiones v where v.pagina_id = p.id and v.archivo_path = p_path)
      -- Miniatura PNG de un arte PDF registrado (misma ruta, extensión .png).
      or (p_path ~ '\.png$' and (
        p.archivo_path = regexp_replace(p_path, '\.png$', '.pdf')
        or exists (select 1 from g_comercial.catalogo_pagina_versiones v
          where v.pagina_id = p.id and v.archivo_path = regexp_replace(p_path, '\.png$', '.pdf'))))));
$$;

revoke all on function g_comercial.can_upload_design_path(text), g_comercial.can_read_design_path(text) from public, anon;
grant execute on function g_comercial.can_upload_design_path(text), g_comercial.can_read_design_path(text) to authenticated;

update storage.buckets
   set allowed_mime_types = array_append(allowed_mime_types, 'application/pdf')
 where id = 'sns_app_promo'
   and allowed_mime_types is not null
   and not ('application/pdf' = any(allowed_mime_types));

commit;

-- Verificación (ejecutar aparte):
-- select pg_get_functiondef('g_comercial.can_upload_design_path(text)'::regprocedure);  -- debe decir (jpg|png|pdf)
-- select id, file_size_limit, allowed_mime_types from storage.buckets where id in ('sns_app_promo','catalogo_final');
--   file_size_limit null = usa el límite global del proyecto (Settings > Storage). Debe permitir al menos 50 MB
--   para sns_app_promo (PDF de página) y 80 MB para catalogo_final (PDF consolidado).
