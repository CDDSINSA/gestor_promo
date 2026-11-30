-- =====================================================================
-- supabase_g_comercial_diseno_varios_compradores.sql
-- Diseño de Catálogos: una página puede tener varios compradores.
--
-- Qué cambia:
--   * Tabla nueva g_comercial.catalogo_pagina_compradores (página × comprador)
--     con la revisión de cada comprador sobre la versión vigente
--     (pendiente / aprobada / ajustes / rechazada).
--   * La columna catalogo_paginas_diseno.comprador_id se conserva como
--     "comprador principal" (el primero de la lista) para reportes y
--     compatibilidad. La lista real está en la tabla nueva.
--   * RPC set_catalog_design_page_buyers(p_page_id, p_buyer_ids): ADMIN y MARK
--     (incluye JEFE_MERC) asignan la lista completa de compradores.
--   * Revisión (review_catalog_design_page): cada comprador aprueba o pide
--     ajustes por su lado. Estado de la página:
--       - algún comprador rechazó          → rechazada
--       - algún comprador pidió ajustes    → ajustes
--       - todos aprobaron                  → aprobada
--       - si no                            → en_revision (faltan compradores)
--     ADMIN y MARK siguen fijando el estado directamente, como antes.
--   * Una versión nueva del arte (o pasar la página a "En revisión") deja la
--     revisión de todos los compradores en "pendiente".
--   * Comentarios: el comprador ve sus comentarios y los de Mercadeo, Admin y
--     el diseñador; no ve los de otros compradores. Las respuestas siguen la
--     visibilidad del comentario. ADMIN, MARK y el diseñador ven todo.
--   * Permisos (páginas, comentarios, respuestas, versiones y archivos del
--     bucket sns_app_promo) consideran a todos los compradores de la página.
--   * Avisos: asignar o retirar un comprador le avisa a él; el cambio de
--     diseñador avisa a todos los compradores; las respuestas y los avisos
--     DISENO_* no llegan a un comprador sobre comentarios de otro comprador.
--
-- No cambia: carga de arte, versiones, PDF consolidado, roles DISENADOR/AUD,
-- interruptor "Notificaciones en vivo" del catálogo.
--
-- Esquema: g_comercial.
-- Requiere: supabase_g_comercial_consolidado.sql y, si se usan,
--   supabase_g_comercial_aud_sin_diseno.sql (este script mantiene a AUD sin
--   Diseño), supabase_g_comercial_notificaciones_especiales.sql,
--   supabase_g_comercial_rol_jefe_merc.sql y supabase_g_comercial_diseno_pdf.sql.
--   create_live_notification no se reemplaza: se ajusta solo su bloque de
--   compradores sobre la versión instalada.
-- Repetible: sí. Destructivo: no (crea una tabla, la llena con el comprador
--   actual de cada página y reemplaza funciones, triggers y políticas; no borra
--   datos).
-- Si se vuelve a ejecutar el consolidado, la parte 1, aud_sin_diseno,
-- notificaciones_especiales o rol_jefe_merc, ejecutar de nuevo este script
-- después.
-- Publicar junto con el frontend que asigna varios compradores. Con el
-- frontend anterior la app sigue funcionando: cambiar el comprador en la
-- tabla de páginas reemplaza al comprador principal en la lista.
-- Rollback: supabase_g_comercial_diseno_varios_compradores_rollback.sql
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Tabla página × comprador y carga inicial
-- ---------------------------------------------------------------------
create table if not exists g_comercial.catalogo_pagina_compradores (
  pagina_id uuid not null references g_comercial.catalogo_paginas_diseno(id) on delete cascade,
  comprador_id uuid not null references g_comercial.compradores(id) on delete cascade,
  orden smallint not null default 1,
  estado_revision text not null default 'pendiente',
  version_revisada integer,
  revisado_por uuid references g_comercial.usuarios_app(id) on delete set null,
  fecha_revision timestamptz,
  asignado_por uuid references g_comercial.usuarios_app(id) on delete set null,
  fecha_asignacion timestamptz not null default now(),
  constraint catalogo_pagina_compradores_pkey primary key (pagina_id, comprador_id),
  constraint catalogo_pagina_compradores_estado_check
    check (estado_revision in ('pendiente', 'aprobada', 'ajustes', 'rechazada'))
);

create index if not exists idx_catalogo_pagina_compradores_comprador
  on g_comercial.catalogo_pagina_compradores(comprador_id);

-- El comprador actual de cada página pasa a la lista. Su revisión se toma del
-- estado de la página cuando ya fue revisada.
insert into g_comercial.catalogo_pagina_compradores
  (pagina_id, comprador_id, orden, estado_revision, version_revisada, fecha_asignacion)
select p.id, p.comprador_id, 1,
  case when p.estado in ('aprobada', 'ajustes', 'rechazada') then p.estado else 'pendiente' end,
  case when p.estado in ('aprobada', 'ajustes', 'rechazada') then coalesce(p.version_actual, 1) end,
  coalesce(p.fecha_actualizacion, now())
from g_comercial.catalogo_paginas_diseno p
where p.comprador_id is not null
on conflict (pagina_id, comprador_id) do nothing;

-- ---------------------------------------------------------------------
-- 2. Funciones de alcance
-- ---------------------------------------------------------------------
-- Compradores asignados a la página, en el orden de la lista.
create or replace function g_comercial.design_page_buyer_ids(p_page_id uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(pc.comprador_id order by pc.orden, pc.fecha_asignacion), array[]::uuid[])
  from g_comercial.catalogo_pagina_compradores pc
  where pc.pagina_id = p_page_id;
$$;

-- ¿La sesión es un comprador asignado a la página?
create or replace function g_comercial.is_design_page_buyer(p_page_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(g_comercial.is_role('BUYER'), false)
    and exists (
      select 1 from g_comercial.catalogo_pagina_compradores pc
      where pc.pagina_id = p_page_id
        and pc.comprador_id = g_comercial.current_buyer_id()
    );
$$;

-- Lectura de una página (sin AUD, igual que supabase_g_comercial_aud_sin_diseno.sql).
create or replace function g_comercial.can_read_design_page(p_page_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from g_comercial.catalogo_paginas_diseno p where p.id = p_page_id
    and (g_comercial.is_any_role(array['ADMIN','MARK'])
      or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())
      or g_comercial.is_design_page_buyer(p.id)));
$$;

-- Un comentario lo ve quien ve la página; un comprador no ve los comentarios
-- de otros compradores.
create or replace function g_comercial.can_read_design_comment(p_page_id uuid, p_author_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select g_comercial.can_read_design_page(p_page_id)
    and (
      not coalesce(g_comercial.is_role('BUYER'), false)
      or p_author_id = g_comercial.current_app_user_id()
      or exists (
        select 1 from g_comercial.usuarios_app u
        where u.id = p_author_id
          and (upper(coalesce(u.rol, '')) <> 'BUYER' or u.buyer_id = g_comercial.current_buyer_id())
      )
    );
$$;

revoke all on function g_comercial.design_page_buyer_ids(uuid), g_comercial.is_design_page_buyer(uuid),
  g_comercial.can_read_design_page(uuid), g_comercial.can_read_design_comment(uuid, uuid) from public, anon;
grant execute on function g_comercial.design_page_buyer_ids(uuid), g_comercial.is_design_page_buyer(uuid),
  g_comercial.can_read_design_page(uuid), g_comercial.can_read_design_comment(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Seguridad de la tabla nueva (solo lectura; se escribe por RPC)
-- ---------------------------------------------------------------------
alter table g_comercial.catalogo_pagina_compradores enable row level security;
revoke all on g_comercial.catalogo_pagina_compradores from public, anon, authenticated;
grant select on g_comercial.catalogo_pagina_compradores to authenticated;

drop policy if exists catalogo_pagina_compradores_select on g_comercial.catalogo_pagina_compradores;
create policy catalogo_pagina_compradores_select on g_comercial.catalogo_pagina_compradores
for select to authenticated
using (g_comercial.can_read_design_page(pagina_id));

-- ---------------------------------------------------------------------
-- 4. Políticas de páginas, comentarios y respuestas
-- ---------------------------------------------------------------------
drop policy if exists catalogo_paginas_diseno_select_scoped on g_comercial.catalogo_paginas_diseno;
create policy catalogo_paginas_diseno_select_scoped on g_comercial.catalogo_paginas_diseno for select
to authenticated
using (
  g_comercial.is_any_role(array['ADMIN', 'MARK'])
  or (g_comercial.is_role('DISENADOR') and disenador_id = g_comercial.current_app_user_id())
  or g_comercial.is_design_page_buyer(id)
);

drop policy if exists catalogo_paginas_diseno_update_scoped on g_comercial.catalogo_paginas_diseno;
create policy catalogo_paginas_diseno_update_scoped on g_comercial.catalogo_paginas_diseno for update
to authenticated
using (
  g_comercial.is_any_role(array['ADMIN', 'MARK'])
  or (g_comercial.is_role('DISENADOR') and disenador_id = g_comercial.current_app_user_id())
  or g_comercial.is_design_page_buyer(id)
)
with check (
  g_comercial.is_any_role(array['ADMIN', 'MARK'])
  or (g_comercial.is_role('DISENADOR') and disenador_id = g_comercial.current_app_user_id())
  or g_comercial.is_design_page_buyer(id)
);

drop policy if exists catalogo_pagina_comentarios_select_scoped on g_comercial.catalogo_pagina_comentarios;
create policy catalogo_pagina_comentarios_select_scoped on g_comercial.catalogo_pagina_comentarios for select
to authenticated
using (g_comercial.can_read_design_comment(pagina_id, usuario_id));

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
        or g_comercial.is_design_page_buyer(p.id)
      )
  )
);

drop policy if exists catalogo_pagina_comentarios_update_status_scoped on g_comercial.catalogo_pagina_comentarios;
create policy catalogo_pagina_comentarios_update_status_scoped on g_comercial.catalogo_pagina_comentarios for update
to authenticated
using (
  g_comercial.can_read_design_comment(pagina_id, usuario_id)
  and exists (
    select 1
    from g_comercial.catalogo_paginas_diseno p
    where p.id = pagina_id
      and (
        g_comercial.is_any_role(array['ADMIN', 'MARK'])
        or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())
        or g_comercial.is_design_page_buyer(p.id)
      )
  )
)
with check (
  estado in ('abierto', 'resuelto')
  and g_comercial.can_read_design_comment(pagina_id, usuario_id)
  and exists (
    select 1
    from g_comercial.catalogo_paginas_diseno p
    where p.id = pagina_id
      and (
        g_comercial.is_any_role(array['ADMIN', 'MARK'])
        or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())
        or g_comercial.is_design_page_buyer(p.id)
      )
  )
);

drop policy if exists catalogo_respuestas_select on g_comercial.catalogo_pagina_respuestas;
create policy catalogo_respuestas_select on g_comercial.catalogo_pagina_respuestas
for select to authenticated using (
  exists (
    select 1 from g_comercial.catalogo_pagina_comentarios c
    where c.id = comentario_id
      and g_comercial.can_read_design_comment(c.pagina_id, c.usuario_id)
  )
);

drop policy if exists catalogo_respuestas_insert on g_comercial.catalogo_pagina_respuestas;
create policy catalogo_respuestas_insert on g_comercial.catalogo_pagina_respuestas
for insert to authenticated with check (
  usuario_id = g_comercial.current_app_user_id()
  and exists (
    select 1 from g_comercial.catalogo_pagina_comentarios c
    join g_comercial.catalogo_paginas_diseno p on p.id = c.pagina_id
    where c.id = comentario_id
      and g_comercial.can_read_design_comment(c.pagina_id, c.usuario_id)
      and (
        g_comercial.is_any_role(array['ADMIN', 'MARK'])
        or (g_comercial.is_role('DISENADOR') and p.disenador_id = g_comercial.current_app_user_id())
        or g_comercial.is_design_page_buyer(p.id)
      )
  )
);

-- ---------------------------------------------------------------------
-- 5. Guardia de actualización de páginas
--    El comprador ya no cambia la página directamente: su revisión pasa por
--    review_catalog_design_page, que calcula el estado de todos.
-- ---------------------------------------------------------------------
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
    if coalesce(current_setting('g_comercial.design_review_rpc', true), '') <> 'on'
      or not g_comercial.is_design_page_buyer(old.id)
      or new.comprador_id is distinct from old.comprador_id
      or new.disenador_id is distinct from old.disenador_id
      or new.proyecto_id is distinct from old.proyecto_id
      or new.numero_pagina is distinct from old.numero_pagina
      or new.estado not in ('aprobada', 'ajustes', 'rechazada', 'en_revision') then
      raise exception 'El comprador solo puede aprobar o solicitar ajustes en sus paginas asignadas.';
    end if;
    return new;
  end if;

  raise exception 'Rol no autorizado para actualizar paginas de diseño.';
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Sincronización y reinicio de revisiones
-- ---------------------------------------------------------------------
-- Compatibilidad: si se escribe comprador_id directamente (frontend anterior o
-- inserción), la lista refleja el cambio del comprador principal.
create or replace function g_comercial.sync_design_page_main_buyer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('g_comercial.design_buyers_rpc', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.comprador_id is not distinct from old.comprador_id then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.comprador_id is not null then
    delete from g_comercial.catalogo_pagina_compradores
    where pagina_id = new.id and comprador_id = old.comprador_id;
  end if;
  if new.comprador_id is not null then
    insert into g_comercial.catalogo_pagina_compradores(pagina_id, comprador_id, orden, asignado_por)
    values (new.id, new.comprador_id, 0, g_comercial.current_app_user_id())
    on conflict (pagina_id, comprador_id) do update set orden = 0;
  end if;
  return new;
end;
$$;

drop trigger if exists catalogo_paginas_diseno_sync_main_buyer on g_comercial.catalogo_paginas_diseno;
create trigger catalogo_paginas_diseno_sync_main_buyer
after insert or update of comprador_id on g_comercial.catalogo_paginas_diseno
for each row execute function g_comercial.sync_design_page_main_buyer();

-- Arte nuevo o página devuelta a "En revisión": todos los compradores revisan
-- de nuevo. No aplica a los cambios que hace la propia revisión.
create or replace function g_comercial.reset_design_page_buyer_reviews()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('g_comercial.design_review_rpc', true), '') = 'on' then
    return new;
  end if;
  if new.version_actual is distinct from old.version_actual
    or (new.estado = 'en_revision' and old.estado is distinct from 'en_revision') then
    update g_comercial.catalogo_pagina_compradores
       set estado_revision = 'pendiente', version_revisada = null, revisado_por = null, fecha_revision = null
     where pagina_id = new.id and estado_revision <> 'pendiente';
  end if;
  return new;
end;
$$;

drop trigger if exists catalogo_paginas_diseno_reset_buyer_reviews on g_comercial.catalogo_paginas_diseno;
create trigger catalogo_paginas_diseno_reset_buyer_reviews
after update of version_actual, estado on g_comercial.catalogo_paginas_diseno
for each row execute function g_comercial.reset_design_page_buyer_reviews();

revoke all on function g_comercial.sync_design_page_main_buyer(), g_comercial.reset_design_page_buyer_reviews()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. RPC: asignar la lista de compradores de una página (ADMIN / MARK)
-- ---------------------------------------------------------------------
create or replace function g_comercial.set_catalog_design_page_buyers(p_page_id uuid, p_buyer_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p g_comercial.catalogo_paginas_diseno%rowtype;
  v_ids uuid[];
  v_invalid uuid;
begin
  if not coalesce(g_comercial.is_any_role(array['ADMIN', 'MARK']), false) then
    raise exception 'Solo Administración o Mercadeo asignan compradores.' using errcode = '42501';
  end if;

  select * into p from g_comercial.catalogo_paginas_diseno where id = p_page_id for update;
  if not found then raise exception 'La página ya no está disponible.'; end if;

  -- Sin nulos ni repetidos, respetando el orden recibido.
  select coalesce(array_agg(b order by pos), array[]::uuid[]) into v_ids
  from (
    select b, min(pos) as pos
    from unnest(coalesce(p_buyer_ids, array[]::uuid[])) with ordinality as t(b, pos)
    where b is not null
    group by b
  ) d;

  if cardinality(v_ids) > 20 then raise exception 'Asigne como máximo 20 compradores por página.'; end if;

  -- Un comprador nuevo debe existir y estar activo; los ya asignados se conservan.
  select b into v_invalid from unnest(v_ids) as b
  where not exists (
      select 1 from g_comercial.catalogo_pagina_compradores pc where pc.pagina_id = p.id and pc.comprador_id = b)
    and not exists (
      select 1 from g_comercial.compradores c where c.id = b and coalesce(c.activo, true))
  limit 1;
  if v_invalid is not null then
    raise exception 'Comprador no disponible: %', v_invalid;
  end if;

  perform set_config('g_comercial.design_buyers_rpc', 'on', true);

  delete from g_comercial.catalogo_pagina_compradores
  where pagina_id = p.id and not (comprador_id = any(v_ids));

  insert into g_comercial.catalogo_pagina_compradores(pagina_id, comprador_id, orden, asignado_por)
  select p.id, b, pos::smallint, g_comercial.current_app_user_id()
  from unnest(v_ids) with ordinality as t(b, pos)
  on conflict (pagina_id, comprador_id) do update set orden = excluded.orden;

  update g_comercial.catalogo_paginas_diseno
     set comprador_id = v_ids[1], actualizado_por = g_comercial.current_app_user_id()
   where id = p.id and comprador_id is distinct from v_ids[1]
  returning * into p;
  if not found then
    select * into p from g_comercial.catalogo_paginas_diseno where id = p_page_id;
  end if;

  perform set_config('g_comercial.design_buyers_rpc', '', true);

  return jsonb_build_object(
    'page', to_jsonb(p),
    'buyers', coalesce((
      select jsonb_agg(to_jsonb(pc) order by pc.orden)
      from g_comercial.catalogo_pagina_compradores pc where pc.pagina_id = p.id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function g_comercial.set_catalog_design_page_buyers(uuid, uuid[]) from public, anon;
grant execute on function g_comercial.set_catalog_design_page_buyers(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- 8. RPC de revisión: cada comprador revisa por su lado
--    Misma firma que supabase_catalogo_diseno_operaciones_atomicas.sql.
-- ---------------------------------------------------------------------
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
  is_admin_mark boolean := coalesce(g_comercial.is_any_role(array['ADMIN','MARK']), false);
  next_state text;
begin
  if not coalesce(g_comercial.is_any_role(array['ADMIN','MARK','BUYER']),false) then raise exception 'No puede revisar páginas.'; end if;
  result := g_comercial.design_operation_result(p_operation_id,request);
  if result is not null then return result; end if;
  select * into p from g_comercial.catalogo_paginas_diseno where id = p_page_id for update;
  if not found then raise exception 'La página ya no está disponible.'; end if;
  if not (is_admin_mark or g_comercial.is_design_page_buyer(p.id)) then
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

  if is_admin_mark then
    next_state := p_status;
  else
    update g_comercial.catalogo_pagina_compradores
       set estado_revision = p_status, version_revisada = p_version_number,
           revisado_por = g_comercial.current_app_user_id(), fecha_revision = now()
     where pagina_id = p.id and comprador_id = g_comercial.current_buyer_id();
    select case
        when bool_or(estado_revision = 'rechazada') then 'rechazada'
        when bool_or(estado_revision = 'ajustes') then 'ajustes'
        when bool_and(estado_revision = 'aprobada') then 'aprobada'
        else 'en_revision'
      end
      into next_state
    from g_comercial.catalogo_pagina_compradores
    where pagina_id = p.id;
    next_state := coalesce(next_state, p_status);
  end if;

  perform set_config('g_comercial.design_review_rpc', 'on', true);
  update g_comercial.catalogo_paginas_diseno set estado = next_state,observacion_actual = review_text,
    actualizado_por = g_comercial.current_app_user_id() where id = p.id returning * into p;
  perform set_config('g_comercial.design_review_rpc', '', true);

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

-- ---------------------------------------------------------------------
-- 9. Avisos de asignación
-- ---------------------------------------------------------------------
-- Cambio de diseñador: avisa a todos los compradores de la página.
create or replace function g_comercial.notify_design_page_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project g_comercial.catalogo_proyecto_diseno%rowtype;
  v_label text;
  v_designer text;
  v_buyers uuid[];
begin
  if new.disenador_id is not distinct from old.disenador_id then
    return new;
  end if;
  v_buyers := g_comercial.design_page_buyer_ids(new.id);
  if cardinality(v_buyers) = 0 then
    return new;
  end if;
  select * into v_project from g_comercial.catalogo_proyecto_diseno where id = new.proyecto_id;
  v_label := format('%s · Página %s', coalesce(v_project.nombre_proyecto, v_project.catalogo_id), new.numero_pagina);
  select coalesce(nullif(btrim(nombre), ''), email) into v_designer from g_comercial.usuarios_app where id = new.disenador_id;

  perform g_comercial.notify_users(
    g_comercial.buyer_user_ids(v_buyers),
    'DISENO_ASIGNACION', 'Diseñador asignado a su página',
    case when v_designer is not null
      then format('%s ahora la trabaja %s.', v_label, v_designer)
      else format('%s quedó sin diseñador asignado.', v_label) end,
    g_comercial.campana_id_for_catalog(v_project.catalogo_id), 'catalogDesign',
    jsonb_build_object('proyectoId', new.proyecto_id, 'paginaId', new.id, 'numeroPagina', new.numero_pagina, 'cambio', 'disenador')
  );
  return new;
exception when others then
  -- Un fallo del aviso nunca debe revertir la operación de negocio.
  raise warning '%: %', 'notify_design_page_assignment', sqlerrm;
  return new;
end;
$$;

drop trigger if exists notify_design_page_assignment on g_comercial.catalogo_paginas_diseno;
create trigger notify_design_page_assignment after update of disenador_id on g_comercial.catalogo_paginas_diseno
  for each row
  when (old.disenador_id is distinct from new.disenador_id)
  execute function g_comercial.notify_design_page_assignment();

-- Comprador agregado o retirado de la lista.
create or replace function g_comercial.notify_design_page_buyer_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_page g_comercial.catalogo_paginas_diseno%rowtype;
  v_project g_comercial.catalogo_proyecto_diseno%rowtype;
  v_row g_comercial.catalogo_pagina_compradores%rowtype;
  v_label text;
  v_designer text;
begin
  if tg_op = 'INSERT' then v_row := new; else v_row := old; end if;
  select * into v_page from g_comercial.catalogo_paginas_diseno where id = v_row.pagina_id;
  if v_page.id is null then
    -- La página se eliminó (borrado en cascada): no se avisa.
    return null;
  end if;
  select * into v_project from g_comercial.catalogo_proyecto_diseno where id = v_page.proyecto_id;
  v_label := format('%s · Página %s', coalesce(v_project.nombre_proyecto, v_project.catalogo_id), v_page.numero_pagina);

  if tg_op = 'INSERT' then
    select coalesce(nullif(btrim(nombre), ''), email) into v_designer from g_comercial.usuarios_app where id = v_page.disenador_id;
    perform g_comercial.notify_users(
      g_comercial.buyer_user_ids(array[v_row.comprador_id]),
      'DISENO_ASIGNACION', 'Página de catálogo asignada',
      format('Se le asignó %s.%s', v_label,
        case when v_designer is not null then format(' Diseñador: %s.', v_designer) else ' Aún sin diseñador.' end),
      g_comercial.campana_id_for_catalog(v_project.catalogo_id), 'catalogDesign',
      jsonb_build_object('proyectoId', v_page.proyecto_id, 'paginaId', v_page.id, 'numeroPagina', v_page.numero_pagina, 'cambio', 'comprador_asignado')
    );
  else
    perform g_comercial.notify_users(
      g_comercial.buyer_user_ids(array[v_row.comprador_id]),
      'DISENO_ASIGNACION', 'Página de catálogo reasignada',
      format('%s ya no está asignada a usted.', v_label),
      g_comercial.campana_id_for_catalog(v_project.catalogo_id), 'catalogDesign',
      jsonb_build_object('proyectoId', v_page.proyecto_id, 'paginaId', v_page.id, 'numeroPagina', v_page.numero_pagina, 'cambio', 'comprador_retirado')
    );
  end if;
  return null;
exception when others then
  raise warning '%: %', 'notify_design_page_buyer_change', sqlerrm;
  return null;
end;
$$;

drop trigger if exists notify_design_page_buyer_change on g_comercial.catalogo_pagina_compradores;
create trigger notify_design_page_buyer_change after insert or delete on g_comercial.catalogo_pagina_compradores
  for each row execute function g_comercial.notify_design_page_buyer_change();

-- Respuesta a una observación: los compradores solo reciben avisos de
-- comentarios que pueden ver.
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
  v_author_is_buyer boolean;
  v_recipients uuid[];
begin
  select * into v_comment from g_comercial.catalogo_pagina_comentarios where id = new.comentario_id;
  select * into v_page from g_comercial.catalogo_paginas_diseno where id = v_comment.pagina_id;
  select * into v_project from g_comercial.catalogo_proyecto_diseno where id = v_page.proyecto_id;
  select upper(coalesce(rol, '')) = 'BUYER' into v_author_is_buyer from g_comercial.usuarios_app where id = v_comment.usuario_id;

  v_recipients := array_remove(array[v_comment.usuario_id, v_page.disenador_id], null)
    || coalesce((select array_agg(usuario_id) from g_comercial.catalogo_pagina_respuestas
       where comentario_id = new.comentario_id and id <> new.id and usuario_id is not null), array[]::uuid[]);
  if not coalesce(v_author_is_buyer, false) and v_comment.usuario_id is not null then
    v_recipients := v_recipients || g_comercial.buyer_user_ids(g_comercial.design_page_buyer_ids(v_page.id));
  end if;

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

revoke all on function g_comercial.notify_design_page_assignment(), g_comercial.notify_design_page_buyer_change(),
  g_comercial.notify_design_reply() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 10. create_live_notification (avisos DISENO_* que pide la app)
--     Se ajusta la versión instalada (conserva los cambios de
--     notificaciones_especiales y rol_jefe_merc) reemplazando solo el bloque
--     de compradores de la rama DISENO_*: ahora van todos los compradores de
--     la página, o solo el autor si el aviso es sobre el comentario de un
--     comprador (resuelto/reabierto). Si no se encuentra el texto, se avisa
--     con NOTICE y la función queda como estaba.
-- ---------------------------------------------------------------------
do $do$
declare
  v_fn record;
  v_def text;
  v_found boolean := false;
  v_buscar text := $t$    if v_role <> 'BUYER' and v_page.comprador_id is not null then
      v_recipients := v_recipients || g_comercial.buyer_user_ids(array[v_page.comprador_id]);
    end if;$t$;
  v_reemplazo text := $t$    if v_role <> 'BUYER' then
      -- Varios compradores por página (supabase_g_comercial_diseno_varios_compradores.sql).
      v_recipients := v_recipients || coalesce((
        select case when upper(coalesce(u.rol, '')) = 'BUYER' then array[c.usuario_id] end
        from g_comercial.catalogo_pagina_comentarios c
        join g_comercial.usuarios_app u on u.id = c.usuario_id
        where c.id::text = nullif(p_metadata ->> 'comentarioDisenoId', '')
          and c.pagina_id = v_page.id
      ), g_comercial.buyer_user_ids(g_comercial.design_page_buyer_ids(v_page.id)));
    end if;$t$;
begin
  for v_fn in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'g_comercial' and p.proname = 'create_live_notification'
  loop
    v_found := true;
    v_def := pg_get_functiondef(v_fn.oid);
    if position('design_page_buyer_ids' in v_def) > 0 then
      continue; -- ya estaba aplicado
    end if;
    if position(v_buscar in v_def) = 0 then
      raise notice 'Varios compradores: no se encontro el bloque de compradores en create_live_notification; queda sin cambio.';
      continue;
    end if;
    execute replace(v_def, v_buscar, v_reemplazo);
  end loop;
  if not v_found then
    raise notice 'Varios compradores: g_comercial.create_live_notification no existe; se omite.';
  end if;
end;
$do$;

notify pgrst, 'reload schema';
commit;

-- Verificación (ejecutar aparte):
-- select count(*) from g_comercial.catalogo_pagina_compradores;                 -- = páginas con comprador
-- select count(*) from g_comercial.catalogo_paginas_diseno where comprador_id is not null;
-- select pg_get_functiondef('g_comercial.can_read_design_page(uuid)'::regprocedure);  -- usa is_design_page_buyer
