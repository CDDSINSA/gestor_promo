-- =====================================================================
-- supabase_g_comercial_rol_jefe_merc.sql
-- Rol nuevo JEFE_MERC (Jefe de Mercadeo).
--
-- Qué puede hacer:
--   * Diseño de Catálogos, Consolidado y Seguimiento: exactamente lo mismo que
--     Marketing (MARK). Tampoco ve las líneas ni los comentarios de las
--     solicitudes especiales.
--   * Inicio: ve las baldosas de Campañas y de Solicitudes especiales solo para
--     consultar. De las solicitudes especiales lee únicamente el encabezado
--     (nombre, solicitante, vigencia, estado, responsable). Fidelización (FID-...)
--     sigue oculta.
--   * Ajustes: pestañas General y Catálogos. Puede crear y editar catálogos.
--     No ve ni modifica Compradores ni Maestro de SKU.
--
-- Cómo se resuelve en la base:
--   * current_user_role() devuelve 'MARK' para un usuario JEFE_MERC ("rol
--     efectivo"). Así todas las políticas y funciones que ya aceptan a MARK lo
--     aceptan sin tocarlas una por una, y cualquier permiso nuevo de MARK lo
--     hereda. usuarios_app.rol conserva el valor real JEFE_MERC, que es el que
--     usa la app para armar el menú.
--   * is_jefe_merc() identifica el rol real para lo que es solo suyo:
--     leer encabezados de solicitudes especiales y guardar catálogos.
--   * guardar_catalogos_ajustes(jsonb) guarda los catálogos de Ajustes. Solo
--     acepta campañas tipo CATALOGO y solo toca los datos del catálogo.
--   * Avisos: el Jefe de Mercadeo recibe los mismos avisos que el rol Marketing.
--
-- Esquema: g_comercial.
-- Requiere: supabase_g_comercial_consolidado.sql (pasos 1–41),
--   supabase_g_comercial_especiales_visibilidad.sql y, si están instalados,
--   supabase_g_comercial_notificaciones_especiales.sql y
--   supabase_g_comercial_notificaciones_responsable.sql (deben ejecutarse ANTES).
-- Repetible: sí. Destructivo: no (no borra datos).
-- Si se vuelve a ejecutar supabase_g_comercial_consolidado.sql, parte1/parte2,
--   especiales_visibilidad, notificaciones_especiales o notificaciones_responsable,
--   hay que repetir este script. Mientras existan usuarios JEFE_MERC, el
--   consolidado se detiene al recrear la restricción de roles: es lo esperado.
--
-- Dar de alta a un usuario (ejecutar aparte, después de este script):
--   update g_comercial.usuarios_app set rol = 'JEFE_MERC' where email = 'correo@sinsa.com.ni';
-- =====================================================================
begin;

-- 1) El rol existe.
alter table g_comercial.usuarios_app drop constraint if exists usuarios_app_rol_check;
alter table g_comercial.usuarios_app add constraint usuarios_app_rol_check
  check (rol in ('ADMIN', 'BUYER', 'MARK', 'OPER', 'AUD', 'DISENADOR', 'JEFE_MERC'));

-- 2) Rol efectivo: para permisos, un JEFE_MERC cuenta como MARK.
create or replace function g_comercial.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case when rol = 'JEFE_MERC' then 'MARK' else rol end
  from g_comercial.usuarios_app
  where auth_user_id = auth.uid()
    and activo = true
  limit 1;
$$;

-- Rol real, para lo que es exclusivo del Jefe de Mercadeo.
create or replace function g_comercial.is_jefe_merc()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from g_comercial.usuarios_app
    where auth_user_id = auth.uid()
      and activo = true
      and rol = 'JEFE_MERC'
  );
$$;
revoke all on function g_comercial.is_jefe_merc() from public, anon;
grant execute on function g_comercial.is_jefe_merc() to authenticated;

-- 3) Encabezados de solicitudes especiales: se agrega al Jefe de Mercadeo.
--    Es la misma política de supabase_g_comercial_especiales_visibilidad.sql más una línea.
--    Las líneas (promociones) y los comentarios de especiales NO se abren.
drop policy if exists campanas_especiales_scope on g_comercial.campanas;
create policy campanas_especiales_scope on g_comercial.campanas as restrictive for select
to authenticated
using (
  tipo_actividad <> 'ESPECIAL'
  or (select g_comercial.is_any_role(array['ADMIN', 'OPER']))
  or (select g_comercial.is_jefe_merc())
  or (
    (select g_comercial.is_role('BUYER'))
    and (
      solicitante_buyer_id = any((select g_comercial.current_buyer_scope_ids())::uuid[])
      or (
        solicitante_buyer_id is null
        and exists (
          select 1 from g_comercial.promociones p
          where p.campana_id = campanas.id
            and p.buyer_id = any((select g_comercial.current_buyer_scope_ids())::uuid[])
        )
      )
    )
  )
);

-- 4) Guardar catálogos desde Ajustes > Catálogos.
--    El guardado general (save_catalog_transactional) solo escribe campañas para
--    ADMIN y BUYER. Esta función es la vía del Jefe de Mercadeo: recibe el mismo
--    formato (actividades + catalogos), acepta solo tipo CATALOGO y solo cambia
--    nombre, canal, vigencia, estado, color, documento, token, notificaciones,
--    correos y divisiones. No toca solicitante, responsable, tiempos ni promociones.
create or replace function g_comercial.guardar_catalogos_ajustes(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
  v_catalogo jsonb;
  v_id text;
  v_campana_id uuid;
  v_tipo text;
  v_nombre text;
  v_guardados integer := 0;
begin
  if not (g_comercial.is_jefe_merc() or coalesce(g_comercial.is_role('ADMIN'), false)) then
    raise exception 'Su rol no tiene permisos para guardar catalogos.' using errcode = '42501';
  end if;

  for v_row in select value from jsonb_array_elements(coalesce(p_payload -> 'actividades', '[]'::jsonb)) loop
    v_id := coalesce(nullif(btrim(v_row ->> 'actividad_id'), ''), nullif(btrim(v_row ->> 'catalogo_id'), ''), '');
    if v_id = '' then
      continue;
    end if;
    if upper(coalesce(nullif(v_row ->> 'tipo_actividad', ''), 'CATALOGO')) <> 'CATALOGO' then
      raise exception 'Solo se pueden guardar catalogos desde Ajustes (%).', v_id using errcode = '42501';
    end if;

    v_campana_id := null;
    v_tipo := null;
    select c.id, c.tipo_actividad into v_campana_id, v_tipo
    from g_comercial.campanas c
    where c.legacy_actividad_id = v_id
    for update;

    if v_campana_id is not null and v_tipo <> 'CATALOGO' then
      raise exception 'No autorizado para modificar la actividad %.', v_id using errcode = '42501';
    end if;

    v_catalogo := null;
    select value into v_catalogo
    from jsonb_array_elements(coalesce(p_payload -> 'catalogos', '[]'::jsonb))
    where coalesce(value ->> 'catalogo_id', value ->> 'id') = v_id
    limit 1;

    v_nombre := coalesce(nullif(v_row ->> 'nombre_actividad', ''), nullif(v_row ->> 'nombre', ''), nullif(v_catalogo ->> 'nombre', ''));

    if v_campana_id is null then
      insert into g_comercial.campanas (
        legacy_actividad_id, tipo_actividad, nombre_actividad, canal, fecha_inicio, fecha_fin,
        estado, color, doc_id, token_conexion, notificaciones, notificaciones_envivo, correos, divisiones
      )
      values (
        v_id,
        'CATALOGO',
        coalesce(v_nombre, ''),
        coalesce(nullif(v_row ->> 'canal', ''), v_catalogo ->> 'canal', ''),
        nullif(coalesce(v_row ->> 'fecha_inicio', v_catalogo ->> 'vigencia_inicio'), '')::date,
        nullif(coalesce(v_row ->> 'fecha_fin', v_catalogo ->> 'vigencia_fin'), '')::date,
        coalesce(nullif(v_row ->> 'estado', ''), nullif(v_catalogo ->> 'estado', ''), 'Borrador'),
        coalesce(nullif(v_catalogo ->> 'color', ''), 'bg-emerald-700'),
        coalesce(v_catalogo ->> 'doc_id', ''),
        coalesce(v_catalogo ->> 'token_conexion', ''),
        coalesce(nullif(v_catalogo ->> 'notificaciones', '')::boolean, false),
        coalesce(nullif(v_catalogo ->> 'notificaciones_envivo', '')::boolean, true),
        coalesce(v_catalogo ->> 'correos', ''),
        coalesce(v_catalogo ->> 'divisiones', '')
      );
    else
      -- Lo que no venga en el envío conserva su valor actual.
      update g_comercial.campanas c set
        nombre_actividad = coalesce(v_nombre, c.nombre_actividad),
        canal = coalesce(nullif(v_row ->> 'canal', ''), v_catalogo ->> 'canal', c.canal),
        fecha_inicio = case
          when v_row ? 'fecha_inicio' or v_catalogo ? 'vigencia_inicio'
            then nullif(coalesce(v_row ->> 'fecha_inicio', v_catalogo ->> 'vigencia_inicio'), '')::date
          else c.fecha_inicio end,
        fecha_fin = case
          when v_row ? 'fecha_fin' or v_catalogo ? 'vigencia_fin'
            then nullif(coalesce(v_row ->> 'fecha_fin', v_catalogo ->> 'vigencia_fin'), '')::date
          else c.fecha_fin end,
        estado = coalesce(nullif(v_row ->> 'estado', ''), nullif(v_catalogo ->> 'estado', ''), c.estado),
        color = coalesce(nullif(v_catalogo ->> 'color', ''), c.color),
        doc_id = coalesce(v_catalogo ->> 'doc_id', c.doc_id),
        token_conexion = coalesce(v_catalogo ->> 'token_conexion', c.token_conexion),
        notificaciones = coalesce(nullif(v_catalogo ->> 'notificaciones', '')::boolean, c.notificaciones),
        notificaciones_envivo = coalesce(nullif(v_catalogo ->> 'notificaciones_envivo', '')::boolean, c.notificaciones_envivo),
        correos = coalesce(v_catalogo ->> 'correos', c.correos),
        divisiones = coalesce(v_catalogo ->> 'divisiones', c.divisiones),
        updated_at = now()
      where c.id = v_campana_id;
    end if;
    v_guardados := v_guardados + 1;
  end loop;

  return jsonb_build_object('catalogos_guardados', v_guardados);
end;
$$;
revoke all on function g_comercial.guardar_catalogos_ajustes(jsonb) from public, anon;
grant execute on function g_comercial.guardar_catalogos_ajustes(jsonb) to authenticated;

-- 5) Avisos: el Jefe de Mercadeo recibe lo que recibe el rol Marketing.
create or replace function g_comercial.role_user_ids(p_roles text[])
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(id), array[]::uuid[])
  from g_comercial.usuarios_app
  where activo = true
    and (upper(rol) = any(p_roles) or (upper(rol) = 'JEFE_MERC' and 'MARK' = any(p_roles)));
$$;

-- 6) Funciones de avisos que leen el rol directo de usuarios_app. Se ajusta la
--    versión instalada (sea cual sea el último script que la definió) cambiando
--    solo la comparación de rol. Si un texto no se encuentra, se avisa con NOTICE
--    y esa función queda como estaba (el resto del script sí se aplica).
do $$
declare
  v_fix record;
  v_fn record;
  v_def text;
  v_found boolean;
begin
  for v_fix in
    select * from (values
      -- El Jefe de Mercadeo puede generar los avisos que genera Marketing (comentarios y Diseño).
      ('create_live_notification',
       'v_role := upper(v_actor.rol);',
       'v_role := case when upper(v_actor.rol) = ''JEFE_MERC'' then ''MARK'' else upper(v_actor.rol) end;'),
      -- Las respuestas de Compras llegan también al Jefe de Mercadeo que comentó.
      ('create_live_notification',
       'upper(u.rol) in (''MARK'', ''ADMIN'')',
       'upper(u.rol) in (''MARK'', ''JEFE_MERC'', ''ADMIN'')'),
      -- Suscripciones por rol de Ajustes > Notificaciones: "Marketing" incluye al Jefe de Mercadeo.
      ('subscription_user_ids',
       '(s.destino_tipo = ''ROL'' and upper(u.rol) = upper(s.destino_rol))',
       '(s.destino_tipo = ''ROL'' and (upper(u.rol) = upper(s.destino_rol) or (upper(u.rol) = ''JEFE_MERC'' and upper(s.destino_rol) = ''MARK'')))'),
      -- Difusión del Administrador.
      ('send_admin_broadcast',
       'rol in (''BUYER'', ''MARK'', ''OPER'')',
       'rol in (''BUYER'', ''MARK'', ''JEFE_MERC'', ''OPER'')')
    ) as t(fn, buscar, reemplazo)
  loop
    v_found := false;
    for v_fn in
      select p.oid
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'g_comercial' and p.proname = v_fix.fn
    loop
      v_found := true;
      v_def := pg_get_functiondef(v_fn.oid);
      if position(v_fix.reemplazo in v_def) > 0 then
        continue; -- ya estaba aplicado
      end if;
      if position(v_fix.buscar in v_def) = 0 then
        raise notice 'JEFE_MERC: no se encontro "%" en g_comercial.%; esa funcion queda sin cambio.', v_fix.buscar, v_fix.fn;
        continue;
      end if;
      execute replace(v_def, v_fix.buscar, v_fix.reemplazo);
    end loop;
    if not v_found then
      raise notice 'JEFE_MERC: g_comercial.% no existe en esta base; se omite.', v_fix.fn;
    end if;
  end loop;
end;
$$;

commit;

-- Verificación (ejecutar aparte):
-- 1) El rol se acepta y la política quedó como RESTRICTIVE:
--    select conname, pg_get_constraintdef(oid) from pg_constraint where conname = 'usuarios_app_rol_check';
--    select policyname, permissive, cmd from pg_policies
--     where schemaname = 'g_comercial' and policyname = 'campanas_especiales_scope';
-- 2) Las funciones de avisos quedaron ajustadas (debe devolver 3 filas con true):
--    select p.proname, position('JEFE_MERC' in pg_get_functiondef(p.oid)) > 0 as ajustada
--      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--     where n.nspname = 'g_comercial'
--       and p.proname in ('create_live_notification', 'subscription_user_ids', 'send_admin_broadcast');
-- 3) Prueba en la app con un usuario JEFE_MERC:
--    * Menú: Ajustes, Inicio, Seguimiento, Diseño Catálogos y Consolidado.
--    * Inicio: baldosas de Campañas y Solicitudes especiales, sin botones para entrar.
--    * Ajustes: solo General y Catálogos; cambiar el nombre de un catálogo de prueba y guardar.
--    * Consolidado: no aparecen solicitudes especiales.
