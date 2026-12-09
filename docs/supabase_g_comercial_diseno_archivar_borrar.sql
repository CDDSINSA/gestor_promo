-- =============================================================================
-- supabase_g_comercial_diseno_archivar_borrar.sql
-- Diseño de Catálogos · Gestión de proyectos: archivar y borrar proyectos.
-- =============================================================================
-- Depende de: supabase_g_comercial_consolidado.sql (tablas de diseño,
--   current_app_user_id, políticas RLS ADMIN/MARK) y de
--   supabase_g_comercial_rol_jefe_merc.sql si se usa JEFE_MERC.
-- Repetible: sí. Destructivo: no (solo agrega columnas, una regla y triggers).
--
-- ARCHIVAR
--   * Columnas nuevas en catalogo_proyecto_diseno: archivado (por defecto
--     false), fecha_archivado y archivado_por. La app solo envía
--     `archivado`; la fecha y el usuario los pone el trigger.
--   * Regla: solo se archiva un proyecto Consolidado o Cancelado, y mientras
--     esté archivado no puede volver a un estado abierto (restaurar primero).
--   * Quién: los mismos que hoy editan proyectos (política RLS existente
--     catalogo_proyecto_diseno_manage_admin_mark: ADMIN y MARK/JEFE_MERC).
--
-- BORRAR
--   * Quién: los mismos (la política existente ya permite DELETE a ADMIN y
--     MARK/JEFE_MERC). No se crean permisos nuevos.
--   * Guarda: un usuario de la app solo puede borrar un proyecto SIN TRABAJO:
--     sin arte en sus hojas, sin versiones, sin observaciones y sin PDF
--     consolidado. Al borrar, la cascada existente elimina sus hojas vacías.
--   * La guarda no aplica sin usuario de la app (SQL Editor como postgres),
--     para no romper supabase_g_comercial_borrar_campanas.sql.
--   * Los archivos de Storage no se tocan (un proyecto sin trabajo no tiene).
-- =============================================================================

begin;

-- 1) Columnas de archivo -------------------------------------------------------
alter table g_comercial.catalogo_proyecto_diseno
  add column if not exists archivado boolean not null default false,
  add column if not exists fecha_archivado timestamptz,
  add column if not exists archivado_por uuid references g_comercial.usuarios_app(id) on delete set null;

alter table g_comercial.catalogo_proyecto_diseno
  drop constraint if exists catalogo_proyecto_diseno_archivado_check,
  add constraint catalogo_proyecto_diseno_archivado_check
    check (not archivado or estado in ('consolidado', 'cancelado'));

create index if not exists idx_catalogo_proyecto_diseno_archivado
  on g_comercial.catalogo_proyecto_diseno(archivado);

-- 2) Fecha y usuario del archivo los pone la base de datos --------------------
create or replace function g_comercial.catalogo_proyecto_diseno_set_archivado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if TG_OP = 'INSERT' then
    new.archivado := false;
    new.fecha_archivado := null;
    new.archivado_por := null;
  elsif new.archivado is distinct from old.archivado then
    if new.archivado then
      new.fecha_archivado := now();
      new.archivado_por := g_comercial.current_app_user_id();
    else
      new.fecha_archivado := null;
      new.archivado_por := null;
    end if;
  else
    new.fecha_archivado := old.fecha_archivado;
    new.archivado_por := old.archivado_por;
  end if;
  return new;
end;
$$;

drop trigger if exists catalogo_proyecto_diseno_set_archivado on g_comercial.catalogo_proyecto_diseno;
create trigger catalogo_proyecto_diseno_set_archivado before insert or update on g_comercial.catalogo_proyecto_diseno
for each row execute function g_comercial.catalogo_proyecto_diseno_set_archivado();

-- 3) Guarda de borrado: solo proyectos sin trabajo ----------------------------
create or replace function g_comercial.catalogo_proyecto_diseno_guard_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Sin usuario de la app (SQL Editor / scripts de mantenimiento): no aplica.
  if g_comercial.current_app_user_id() is null then
    return old;
  end if;

  -- Bloquea las hojas para que nadie suba arte mientras se revisa y borra.
  perform 1 from g_comercial.catalogo_paginas_diseno where proyecto_id = old.id for update;

  if exists (select 1 from g_comercial.catalogo_consolidado_final where proyecto_id = old.id) then
    raise exception 'No se puede eliminar el proyecto: ya tiene PDF consolidado. Puede archivarlo cuando esté finalizado.';
  end if;

  if exists (select 1 from g_comercial.catalogo_paginas_diseno
             where proyecto_id = old.id and nullif(btrim(coalesce(archivo_path, '')), '') is not null) then
    raise exception 'No se puede eliminar el proyecto: ya tiene arte subido. Puede archivarlo cuando esté finalizado.';
  end if;

  if exists (select 1 from g_comercial.catalogo_pagina_versiones v
             join g_comercial.catalogo_paginas_diseno p on p.id = v.pagina_id
             where p.proyecto_id = old.id) then
    raise exception 'No se puede eliminar el proyecto: ya tiene versiones de arte. Puede archivarlo cuando esté finalizado.';
  end if;

  if exists (select 1 from g_comercial.catalogo_pagina_comentarios c
             join g_comercial.catalogo_paginas_diseno p on p.id = c.pagina_id
             where p.proyecto_id = old.id) then
    raise exception 'No se puede eliminar el proyecto: ya tiene observaciones. Puede archivarlo cuando esté finalizado.';
  end if;

  return old;
end;
$$;

drop trigger if exists catalogo_proyecto_diseno_guard_delete on g_comercial.catalogo_proyecto_diseno;
create trigger catalogo_proyecto_diseno_guard_delete before delete on g_comercial.catalogo_proyecto_diseno
for each row execute function g_comercial.catalogo_proyecto_diseno_guard_delete();

commit;

-- Verificación rápida (solo lectura):
-- select id, nombre_proyecto, estado, archivado, fecha_archivado, archivado_por
-- from g_comercial.catalogo_proyecto_diseno order by fecha_creacion desc;
