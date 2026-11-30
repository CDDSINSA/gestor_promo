-- =====================================================================
-- supabase_g_comercial_diseno_varios_compradores_rollback.sql
-- Revierte supabase_g_comercial_diseno_varios_compradores.sql: vuelve a un
-- solo comprador por página (columna catalogo_paginas_diseno.comprador_id).
--
-- DESTRUCTIVO: elimina la tabla catalogo_pagina_compradores. Los compradores
-- adicionales y la revisión individual de cada uno se pierden; cada página
-- conserva su comprador principal (comprador_id).
-- Repetible: sí.
-- Publicar a la vez el frontend anterior.
-- =====================================================================
begin;

drop trigger if exists catalogo_paginas_diseno_sync_main_buyer on g_comercial.catalogo_paginas_diseno;
drop trigger if exists catalogo_paginas_diseno_reset_buyer_reviews on g_comercial.catalogo_paginas_diseno;
drop trigger if exists notify_design_page_buyer_change on g_comercial.catalogo_pagina_compradores;

-- Funciones y políticas anteriores (sin la tabla nueva).
drop policy if exists catalogo_paginas_diseno_select_scoped on g_comercial.catalogo_paginas_diseno;
create policy catalogo_paginas_diseno_select_scoped on g_comercial.catalogo_paginas_diseno for select
to authenticated
using (
  g_comercial.is_any_role(array['ADMIN', 'MARK'])
  or (g_comercial.is_role('DISENADOR') and disenador_id = g_comercial.current_app_user_id())
  or (g_comercial.is_role('BUYER') and comprador_id = g_comercial.current_buyer_id())
);

create or replace function g_comercial.can_read_design_page(p_page_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from g_comercial.catalogo_paginas_diseno p where p.id = p_page_id
    and (g_comercial.is_any_role(array['ADMIN','MARK'])
      or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())
      or (g_comercial.is_role('BUYER') and p.comprador_id = g_comercial.current_buyer_id())));
$$;
revoke all on function g_comercial.can_read_design_page(uuid) from public, anon;
grant execute on function g_comercial.can_read_design_page(uuid) to authenticated;

drop policy if exists catalogo_paginas_diseno_update_scoped on g_comercial.catalogo_paginas_diseno;
create policy catalogo_paginas_diseno_update_scoped on g_comercial.catalogo_paginas_diseno for update
to authenticated
using (
  g_comercial.is_any_role(array['ADMIN', 'MARK'])
  or (g_comercial.is_role('DISENADOR') and disenador_id = g_comercial.current_app_user_id())
  or (g_comercial.is_role('BUYER') and comprador_id = g_comercial.current_buyer_id())
)
with check (
  g_comercial.is_any_role(array['ADMIN', 'MARK'])
  or (g_comercial.is_role('DISENADOR') and disenador_id = g_comercial.current_app_user_id())
  or (g_comercial.is_role('BUYER') and comprador_id = g_comercial.current_buyer_id())
);

drop policy if exists catalogo_pagina_comentarios_select_scoped on g_comercial.catalogo_pagina_comentarios;
create policy catalogo_pagina_comentarios_select_scoped on g_comercial.catalogo_pagina_comentarios for select
to authenticated
using (
  exists (
    select 1
    from g_comercial.catalogo_paginas_diseno p
    where p.id = pagina_id
  )
);

drop policy if exists catalogo_pagina_comentarios_insert_scoped on g_comercial.catalogo_pagina_comentarios;
create policy catalogo_pagina_comentarios_insert_scoped on g_comercial.catalogo_pagina_comentarios for insert
to authenticated
with check (
  usuario_id = g_comercial.current_app_user_id()
  and exists (
    select 1
    from g_comercial.catalogo_paginas_diseno p
    where p.id = pagina_id
      and (
        g_comercial.is_any_role(array['ADMIN', 'MARK'])
        or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())
        or (g_comercial.is_role('BUYER') and p.comprador_id = g_comercial.current_buyer_id())
      )
  )
);

drop policy if exists catalogo_pagina_comentarios_update_status_scoped on g_comercial.catalogo_pagina_comentarios;
create policy catalogo_pagina_comentarios_update_status_scoped on g_comercial.catalogo_pagina_comentarios for update
to authenticated
using (
  exists (
    select 1
    from g_comercial.catalogo_paginas_diseno p
    where p.id = pagina_id
      and (
        g_comercial.is_any_role(array['ADMIN', 'MARK'])
        or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())
        or (g_comercial.is_role('BUYER') and p.comprador_id = g_comercial.current_buyer_id())
      )
  )
)
with check (
  estado in ('abierto', 'resuelto')
  and
  exists (
    select 1
    from g_comercial.catalogo_paginas_diseno p
    where p.id = pagina_id
      and (
        g_comercial.is_any_role(array['ADMIN', 'MARK'])
        or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())
        or (g_comercial.is_role('BUYER') and p.comprador_id = g_comercial.current_buyer_id())
      )
  )
);

drop policy if exists catalogo_respuestas_select on g_comercial.catalogo_pagina_respuestas;
create policy catalogo_respuestas_select on g_comercial.catalogo_pagina_respuestas
for select to authenticated using (
  exists (select 1 from g_comercial.catalogo_pagina_comentarios c where c.id = comentario_id)
);

drop policy if exists catalogo_respuestas_insert on g_comercial.catalogo_pagina_respuestas;
create policy catalogo_respuestas_insert on g_comercial.catalogo_pagina_respuestas
for insert to authenticated with check (
  usuario_id = g_comercial.current_app_user_id()
  and exists (
    select 1 from g_comercial.catalogo_pagina_comentarios c
    join g_comercial.catalogo_paginas_diseno p on p.id = c.pagina_id
    where c.id = comentario_id
      and (
        g_comercial.is_any_role(array['ADMIN', 'MARK'])
        or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())
        or (g_comercial.is_role('BUYER') and p.comprador_id = g_comercial.current_buyer_id())
      )
  )
);

create or replace function g_comercial.catalogo_paginas_diseno_guard_restricted_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role_name text := g_comercial.current_user_role();
begin
  if g_comercial.is_any_role(array['ADMIN', 'MARK']) then
    return new;
  end if;

  if role_name = 'DISENADOR' then
    if old.disenador_id is distinct from g_comercial.current_app_user_id()
      or new.disenador_id is distinct from old.disenador_id
      or new.comprador_id is distinct from old.comprador_id
      or new.proyecto_id is distinct from old.proyecto_id
      or new.numero_pagina is distinct from old.numero_pagina
      or new.estado not in ('en_diseno', 'en_revision') then
      raise exception 'El diseñador solo puede actualizar la imagen de sus paginas asignadas.';
    end if;
    return new;
  end if;

  if role_name = 'BUYER' then
    if old.comprador_id is distinct from g_comercial.current_buyer_id()
      or new.comprador_id is distinct from old.comprador_id
      or new.disenador_id is distinct from old.disenador_id
      or new.proyecto_id is distinct from old.proyecto_id
      or new.numero_pagina is distinct from old.numero_pagina
      or new.estado not in ('aprobada', 'ajustes', 'rechazada') then
      raise exception 'El comprador solo puede aprobar o solicitar ajustes en sus paginas asignadas.';
    end if;
    return new;
  end if;

  raise exception 'Rol no autorizado para actualizar paginas de diseño.';
end;
$$;

create or replace function g_comercial.review_catalog_design_page(
  p_operation_id uuid, p_page_id uuid, p_status text, p_comment text, p_annotations jsonb,
  p_version_number integer, p_version_id uuid, p_image_path text
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p g_comercial.catalogo_paginas_diseno%rowtype;
  request jsonb := jsonb_build_object('action','review','page',p_page_id,'status',p_status,'comment',p_comment,
    'annotations',p_annotations,'version',p_version_number,'versionId',p_version_id,'path',p_image_path);
  result jsonb;
  resolved_version_id uuid;
  review_text text;
begin
  if not coalesce(g_comercial.is_any_role(array['ADMIN','MARK','BUYER']),false) then raise exception 'No puede revisar páginas.'; end if;
  result := g_comercial.design_operation_result(p_operation_id,request);
  if result is not null then return result; end if;
  select * into p from g_comercial.catalogo_paginas_diseno where id = p_page_id for update;
  if not found then raise exception 'La página ya no está disponible.'; end if;
  if not coalesce(g_comercial.is_any_role(array['ADMIN','MARK']) or (g_comercial.is_role('BUYER') and p.comprador_id = g_comercial.current_buyer_id()),false) then
    raise exception 'No puede revisar una página sin asignación.';
  end if;
  if p_status is null or p_status not in ('aprobada','ajustes','rechazada') then raise exception 'Estado de revisión inválido.'; end if;
  if p_version_number is distinct from coalesce(p.version_actual,1) or p_image_path is distinct from p.archivo_path then
    raise exception 'Solo se puede revisar la versión vigente. Actualice la página.';
  end if;
  select id into resolved_version_id from g_comercial.catalogo_pagina_versiones where pagina_id = p.id and numero_version = p_version_number and archivo_path = p.archivo_path;
  if p_version_id is not null and p_version_id is distinct from resolved_version_id then raise exception 'La versión no corresponde a esta página.'; end if;
  if jsonb_typeof(p_annotations) is distinct from 'array' then raise exception 'Anotaciones inválidas.'; end if;
  review_text := coalesce(nullif(btrim(p_comment),''),case when p_status = 'aprobada' then 'Pagina aprobada.' else 'Pagina requiere ajustes.' end);
  update g_comercial.catalogo_paginas_diseno set estado = p_status,observacion_actual = review_text,
    actualizado_por = g_comercial.current_app_user_id() where id = p.id returning * into p;
  insert into g_comercial.catalogo_pagina_comentarios(pagina_id,usuario_id,comentario,tipo,estado,anotaciones,numero_version,version_id)
    values(p.id,g_comercial.current_app_user_id(),review_text,case when p_status = 'aprobada' then 'aprobacion' else 'rechazo' end,
      case when p_status = 'aprobada' then 'resuelto' else 'abierto' end,p_annotations,p_version_number,resolved_version_id);
  result := to_jsonb(p);
  insert into g_comercial.catalogo_diseno_operaciones(id,usuario_id,solicitud,resultado) values(p_operation_id,g_comercial.current_app_user_id(),request,result);
  return result;
end;
$$;
revoke all on function g_comercial.review_catalog_design_page(uuid,uuid,text,text,jsonb,integer,uuid,text) from public, anon;
grant execute on function g_comercial.review_catalog_design_page(uuid,uuid,text,text,jsonb,integer,uuid,text) to authenticated;

create or replace function g_comercial.notify_design_page_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project g_comercial.catalogo_proyecto_diseno%rowtype;
  v_campana_id uuid;
  v_label text;
  v_designer text;
  v_meta jsonb;
begin
  select * into v_project from g_comercial.catalogo_proyecto_diseno where id = new.proyecto_id;
  v_campana_id := g_comercial.campana_id_for_catalog(v_project.catalogo_id);
  v_label := format('%s · Página %s', coalesce(v_project.nombre_proyecto, v_project.catalogo_id), new.numero_pagina);
  select coalesce(nullif(btrim(nombre), ''), email) into v_designer from g_comercial.usuarios_app where id = new.disenador_id;
  v_meta := jsonb_build_object('proyectoId', new.proyecto_id, 'paginaId', new.id, 'numeroPagina', new.numero_pagina);

  if new.comprador_id is distinct from old.comprador_id then
    if new.comprador_id is not null then
      perform g_comercial.notify_users(
        g_comercial.buyer_user_ids(array[new.comprador_id]),
        'DISENO_ASIGNACION', 'Página de catálogo asignada',
        format('Se le asignó %s.%s', v_label,
          case when v_designer is not null then format(' Diseñador: %s.', v_designer) else ' Aún sin diseñador.' end),
        v_campana_id, 'catalogDesign', v_meta || jsonb_build_object('cambio', 'comprador_asignado')
      );
    end if;
    if old.comprador_id is not null then
      perform g_comercial.notify_users(
        g_comercial.buyer_user_ids(array[old.comprador_id]),
        'DISENO_ASIGNACION', 'Página de catálogo reasignada',
        format('%s ya no está asignada a usted.', v_label),
        v_campana_id, 'catalogDesign', v_meta || jsonb_build_object('cambio', 'comprador_retirado')
      );
    end if;
  elsif new.disenador_id is distinct from old.disenador_id and new.comprador_id is not null then
    perform g_comercial.notify_users(
      g_comercial.buyer_user_ids(array[new.comprador_id]),
      'DISENO_ASIGNACION', 'Diseñador asignado a su página',
      case when v_designer is not null
        then format('%s ahora la trabaja %s.', v_label, v_designer)
        else format('%s quedó sin diseñador asignado.', v_label) end,
      v_campana_id, 'catalogDesign', v_meta || jsonb_build_object('cambio', 'disenador')
    );
  end if;

  return new;
exception when others then
  -- Un fallo del aviso nunca debe revertir la operación de negocio.
  raise warning '%: %', 'notify_design_page_assignment', sqlerrm;
  return new;
end;
$$;

drop trigger if exists notify_design_page_assignment on g_comercial.catalogo_paginas_diseno;
create trigger notify_design_page_assignment after update of comprador_id, disenador_id on g_comercial.catalogo_paginas_diseno
  for each row
  when (old.comprador_id is distinct from new.comprador_id or old.disenador_id is distinct from new.disenador_id)
  execute function g_comercial.notify_design_page_assignment();

-- -----------------------------------------------------------------------------
-- 5. Trigger: respuesta a una observación de Diseño.
--    Destinatarios: autor de la observación, quien respondió antes, diseñador y
--    comprador de la página. Se excluye a quien responde.
-- -----------------------------------------------------------------------------
create or replace function g_comercial.notify_design_reply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_comment g_comercial.catalogo_pagina_comentarios%rowtype;
  v_page g_comercial.catalogo_paginas_diseno%rowtype;
  v_project g_comercial.catalogo_proyecto_diseno%rowtype;
  v_recipients uuid[];
begin
  select * into v_comment from g_comercial.catalogo_pagina_comentarios where id = new.comentario_id;
  select * into v_page from g_comercial.catalogo_paginas_diseno where id = v_comment.pagina_id;
  select * into v_project from g_comercial.catalogo_proyecto_diseno where id = v_page.proyecto_id;

  v_recipients := array_remove(array[v_comment.usuario_id, v_page.disenador_id], null)
    || g_comercial.buyer_user_ids(array_remove(array[v_page.comprador_id], null))
    || coalesce((select array_agg(usuario_id) from g_comercial.catalogo_pagina_respuestas
       where comentario_id = new.comentario_id and id <> new.id and usuario_id is not null), array[]::uuid[]);

  perform g_comercial.notify_users(
    v_recipients,
    'DISENO_RESPUESTA', 'Nueva respuesta a una observación',
    format('%s · Página %s: %s', coalesce(v_project.nombre_proyecto, v_project.catalogo_id), v_page.numero_pagina, left(new.comentario, 160)),
    g_comercial.campana_id_for_catalog(v_project.catalogo_id), 'catalogDesign',
    jsonb_build_object('proyectoId', v_project.id, 'paginaId', v_page.id, 'comentarioDisenoId', new.comentario_id)
  );
  return new;
exception when others then
  -- Un fallo del aviso nunca debe revertir la operación de negocio.
  raise warning '%: %', 'notify_design_reply', sqlerrm;
  return new;
end;
$$;

drop trigger if exists notify_design_reply on g_comercial.catalogo_pagina_respuestas;
create trigger notify_design_reply after insert on g_comercial.catalogo_pagina_respuestas
  for each row execute function g_comercial.notify_design_reply();

-- create_live_notification: vuelve al bloque de un solo comprador.
do $do$
declare
  v_fn record;
  v_def text;
  v_ini integer;
  v_fin integer;
  v_original text := $t$    if v_role <> 'BUYER' and v_page.comprador_id is not null then
      v_recipients := v_recipients || g_comercial.buyer_user_ids(array[v_page.comprador_id]);
    end if;$t$;
begin
  for v_fn in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'g_comercial' and p.proname = 'create_live_notification'
  loop
    v_def := pg_get_functiondef(v_fn.oid);
    v_ini := position($t$    if v_role <> 'BUYER' then
      -- Varios compradores por página$t$ in v_def);
    if v_ini = 0 then continue; end if;
    v_fin := v_ini + position('end if;' in substr(v_def, v_ini)) + length('end if;') - 1;
    execute substr(v_def, 1, v_ini - 1) || v_original || substr(v_def, v_fin);
  end loop;
end;
$do$;

drop function if exists g_comercial.set_catalog_design_page_buyers(uuid, uuid[]);
drop function if exists g_comercial.notify_design_page_buyer_change();
drop function if exists g_comercial.sync_design_page_main_buyer();
drop function if exists g_comercial.reset_design_page_buyer_reviews();
drop function if exists g_comercial.can_read_design_comment(uuid, uuid);
drop table if exists g_comercial.catalogo_pagina_compradores;
drop function if exists g_comercial.is_design_page_buyer(uuid);
drop function if exists g_comercial.design_page_buyer_ids(uuid);

notify pgrst, 'reload schema';
commit;
