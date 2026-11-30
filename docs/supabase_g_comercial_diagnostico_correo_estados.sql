-- =====================================================================
-- supabase_g_comercial_diagnostico_correo_estados.sql
-- Diagnóstico (SOLO LECTURA) de correos por cambio de estado.
--
-- Responde dos preguntas:
--   A) ¿Falta migrar algún script SQL a este ambiente? (sección 1 y 2)
--   B) ¿En qué eslabón se corta el correo?            (secciones 3 a 9)
--        cambio de estado -> aviso en vivo -> cola -> pg_cron -> pg_net
--        -> Edge Function enviar-correos -> Microsoft Graph
--
-- Uso:
--   1. Pegar completo en el SQL Editor de PRODUCCIÓN y ejecutar.
--   2. Hacer lo mismo en PRUEBA (donde sí funciona).
--   3. Comparar las secciones 1 y 2: toda diferencia es algo no migrado
--      o una función que un script posterior volvió a pisar.
--
-- No modifica datos: usa una función temporal (pg_temp) que se borra sola.
-- No muestra secretos: de Vault solo indica si existen y la URL.
-- =====================================================================
create or replace function pg_temp.diag_correo_estados()
returns table (seccion text, paso text, estado text, detalle text)
language plpgsql
as $$
#variable_conflict use_column
declare
  v_txt text;
  v_n bigint;
  v_m bigint;
  v_ok boolean;
  v_rec record;
  v_src text;
begin
  seccion := '0 Ambiente'; paso := 'Base / hora';
  estado := 'INFO';
  detalle := current_database() || ' | ' || to_char(now() at time zone 'America/Managua', 'DD/MM/YYYY HH24:MI');
  return next;

  -- ===================================================================
  -- 1. ¿Qué scripts están instalados? (marcas que deja cada script)
  -- ===================================================================
  seccion := '1 Scripts instalados';

  paso := 'notificaciones_correo (cola + trigger)';
  select exists (select 1 from pg_trigger
                 where tgrelid = to_regclass('g_comercial.notificaciones_envivo')
                   and tgname = 'enqueue_email_notification' and tgenabled <> 'D')
    into v_ok;
  estado := case when to_regclass('g_comercial.notificaciones_correo') is not null and v_ok then 'OK' else 'FALTA' end;
  detalle := 'tabla notificaciones_correo + trigger enqueue_email_notification activo';
  return next;

  paso := 'correo_programar_envio (pg_cron)';
  v_ok := false;
  if to_regclass('cron.job') is not null then
    execute $q$select exists (select 1 from cron.job where jobname = 'notificaciones-correo-envio' and active)$q$ into v_ok;
  end if;
  estado := case when v_ok then 'OK' else 'FALTA' end;
  detalle := 'tarea notificaciones-correo-envio activa';
  return next;

  paso := 'notificaciones_responsable';
  select exists (select 1 from information_schema.columns
                 where table_schema = 'g_comercial' and table_name = 'notificaciones_eventos'
                   and column_name = 'admite_responsable') into v_ok;
  select pg_get_triggerdef(t.oid) into v_txt from pg_trigger t
   where t.tgrelid = to_regclass('g_comercial.campanas') and t.tgname = 'notify_special_request_state';
  estado := case when v_ok and coalesce(v_txt, '') ilike '%responsable%' then 'OK'
                 when v_ok then 'PISADO' else 'FALTA' end;
  detalle := 'columna admite_responsable=' || v_ok || '; trigger: ' || coalesce(v_txt, 'NO EXISTE');
  return next;

  paso := 'notificaciones_especiales';
  select coalesce(string_agg(p.prosrc, ' '), '') into v_src from pg_proc p
   where p.pronamespace = 'g_comercial'::regnamespace and p.proname = 'create_live_notification';
  estado := case when v_src = '' then 'FALTA' when v_src like '%special_request_promotions%' then 'OK' else 'FALTA/PISADO' end;
  detalle := 'create_live_notification omite PROMOCION_* de especiales';
  return next;

  paso := 'notificaciones_estados_solicitud';
  select exists (select 1 from information_schema.columns
                 where table_schema = 'g_comercial' and table_name = 'notificaciones_eventos'
                   and column_name = 'estados_aviso') into v_ok;
  select coalesce(string_agg(p.prosrc, ' '), '') into v_src from pg_proc p
   where p.pronamespace = 'g_comercial'::regnamespace and p.proname = 'notify_special_request_change';
  estado := case when v_ok and v_src like '%special_request_state_notifies%' then 'OK'
                 when v_ok then 'PISADO' else 'FALTA' end;
  detalle := 'columna estados_aviso=' || v_ok || '; notify_special_request_change usa el filtro de estados='
             || (v_src like '%special_request_state_notifies%');
  return next;

  paso := 'especiales_cambio_fecha_fin';
  estado := case when exists (select 1 from pg_trigger where tgrelid = to_regclass('g_comercial.campanas')
                              and tgname = 'notify_special_request_end_date') then 'OK' else 'FALTA' end;
  detalle := 'trigger notify_special_request_end_date';
  return next;

  paso := 'avisos_al_salir_de_borrador';
  estado := case when exists (select 1 from pg_trigger where tgrelid = to_regclass('g_comercial.campanas')
                              and tgname = 'catalog_enable_notifications_on_leave_draft') then 'OK' else 'FALTA' end;
  detalle := 'trigger catalog_enable_notifications_on_leave_draft (enciende avisos al salir de Borrador)';
  return next;

  paso := 'aviso_division_terminada';
  estado := case when exists (select 1 from pg_trigger where tgrelid = to_regclass('g_comercial.avances_catalogo')
                              and tgname = 'notify_avance_division_change') then 'OK' else 'FALTA' end;
  detalle := 'trigger notify_avance_division_change';
  return next;

  paso := 'rol_jefe_merc';
  select coalesce(string_agg(p.prosrc, ' '), '') into v_src from pg_proc p
   where p.pronamespace = 'g_comercial'::regnamespace and p.proname in ('role_user_ids', 'subscription_user_ids');
  estado := case when to_regprocedure('g_comercial.is_jefe_merc()') is null then 'FALTA'
                 when v_src like '%JEFE_MERC%' then 'OK' else 'PISADO' end;
  detalle := 'is_jefe_merc() y role_user_ids/subscription_user_ids con JEFE_MERC';
  return next;

  paso := 'diseno_varios_compradores';
  estado := case when to_regclass('g_comercial.catalogo_pagina_compradores') is not null
                  and exists (select 1 from pg_trigger where tgrelid = to_regclass('g_comercial.catalogo_pagina_compradores')
                              and tgname = 'notify_design_page_buyer_change') then 'OK' else 'FALTA' end;
  detalle := 'tabla catalogo_pagina_compradores + trigger notify_design_page_buyer_change';
  return next;

  -- ===================================================================
  -- 2. Huellas de funciones y triggers de avisos (comparar PRUEBA vs PRD)
  --    Mismo código = misma huella. Si difiere, ese objeto no está igual.
  -- ===================================================================
  seccion := '2 Huellas (comparar)';
  for v_rec in
    select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as nombre,
           left(md5(p.prosrc), 10) as huella, length(p.prosrc) as largo
    from pg_proc p
    where p.pronamespace = 'g_comercial'::regnamespace
      and (p.proname like 'notify%' or p.proname in (
            'create_live_notification', 'enqueue_email_notification', 'subscription_user_ids',
            'role_user_ids', 'special_request_state_notifies', 'special_request_responsable_ids',
            'claim_email_batch', 'mark_email_result', 'catalog_enable_notifications_on_leave_draft'))
    order by 1
  loop
    paso := 'fn ' || v_rec.nombre; estado := v_rec.huella; detalle := v_rec.largo || ' caracteres';
    return next;
  end loop;

  for v_rec in
    select c.relname || '.' || t.tgname as nombre,
           case when t.tgenabled = 'D' then 'DESACTIVADO' else left(md5(pg_get_triggerdef(t.oid)), 10) end as huella,
           pg_get_triggerdef(t.oid) as def
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where c.relnamespace = 'g_comercial'::regnamespace and not t.tgisinternal
      and (t.tgname like 'notify%' or t.tgname like 'enqueue%' or t.tgname like 'catalog_enable%')
    order by 1
  loop
    paso := 'trg ' || v_rec.nombre; estado := v_rec.huella;
    detalle := regexp_replace(v_rec.def, '^CREATE TRIGGER \S+ ', '');
    return next;
  end loop;

  -- ===================================================================
  -- 3. Configuración: qué tipos mandan correo y en qué estados
  -- ===================================================================
  seccion := '3 Configuración';
  if to_regclass('g_comercial.notificaciones_correo_tipos') is not null then
    for v_rec in select t.tipo_evento, t.activo from g_comercial.notificaciones_correo_tipos t
                 where t.tipo_evento like '%ESTADO%' or t.tipo_evento like '%STATE%'
                    or t.tipo_evento like 'AVANCE%' or t.tipo_evento like 'SOLICITUD%' or t.tipo_evento like 'FIDELIZACION%'
                 order by 1 loop
      paso := 'Correo ' || v_rec.tipo_evento;
      estado := case when v_rec.activo then 'OK' else 'APAGADO' end;
      detalle := 'notificaciones_correo_tipos.activo = ' || v_rec.activo;
      return next;
    end loop;
  end if;

  if exists (select 1 from information_schema.columns where table_schema = 'g_comercial'
             and table_name = 'notificaciones_eventos' and column_name = 'estados_aviso') then
    for v_rec in execute $q$select tipo_evento, admite_estados, estados_aviso
                           from g_comercial.notificaciones_eventos where admite_estados order by 1$q$ loop
      paso := 'Estados que avisan ' || v_rec.tipo_evento;
      estado := 'INFO';
      detalle := case when v_rec.estados_aviso is null then 'todos'
                      when cardinality(v_rec.estados_aviso) = 0 then 'NINGUNO'
                      else array_to_string(v_rec.estados_aviso, ', ') end
                 || '  (cambios a otros estados NO generan aviso ni correo)';
      return next;
    end loop;
  end if;

  if to_regclass('g_comercial.notificaciones_suscripciones') is not null then
    for v_rec in
      select e.tipo_evento, count(s.id) as n,
             string_agg(s.destino_tipo || coalesce(':' || s.destino_rol, ''), ', ') as dest
      from g_comercial.notificaciones_eventos e
      left join g_comercial.notificaciones_suscripciones s on s.tipo_evento = e.tipo_evento
      group by e.tipo_evento order by 1
    loop
      paso := 'Destinatarios ' || v_rec.tipo_evento;
      estado := case when v_rec.n = 0 then 'SIN DESTINO' else 'OK' end;
      detalle := coalesce(v_rec.dest, 'ninguno (Ajustes > Notificaciones)');
      return next;
    end loop;
  end if;

  -- ===================================================================
  -- 4. Embudo de los últimos 3 días por tipo: avisos -> cola -> enviado
  --    Avisos=0          -> el trigger/estado no generó aviso (sección 1/3).
  --    Avisos>0, cola=0  -> tipo de correo apagado, aviso solo a rol o usuario sin correo.
  --    Pendiente viejo   -> pg_cron / Edge Function no está corriendo (sección 7-9).
  --    Error             -> Microsoft / credenciales (ver detalle).
  -- ===================================================================
  seccion := '4 Embudo 3 días';
  for v_rec in
    select n.tipo_evento,
           count(*) as avisos,
           count(*) filter (where n.destinatario_usuario_id is null) as solo_rol,
           count(c.id) as en_cola,
           count(*) filter (where c.estado = 'enviado') as enviados,
           count(*) filter (where c.estado in ('pendiente', 'enviando')) as pendientes,
           count(*) filter (where c.estado = 'error') as errores,
           max(n.created_at) as ultimo
    from g_comercial.notificaciones_envivo n
    left join g_comercial.notificaciones_correo c on c.notificacion_id = n.id
    where n.created_at > now() - interval '3 days'
    group by n.tipo_evento order by n.tipo_evento
  loop
    paso := v_rec.tipo_evento;
    estado := case when v_rec.errores > 0 then 'FALLA'
                   when v_rec.en_cola = 0 then 'SIN COLA'
                   when v_rec.pendientes > 0 then 'PENDIENTE'
                   else 'OK' end;
    detalle := format('avisos %s (solo rol %s) | en cola %s | enviados %s | pendientes %s | error %s | último %s',
                      v_rec.avisos, v_rec.solo_rol, v_rec.en_cola, v_rec.enviados, v_rec.pendientes, v_rec.errores,
                      to_char(v_rec.ultimo at time zone 'America/Managua', 'DD/MM HH24:MI'));
    return next;
  end loop;
  if not found then
    paso := 'Avisos'; estado := 'NINGUNO';
    detalle := 'No hubo avisos en 3 días. Recuerde: quien hace el cambio nunca se notifica a sí mismo.';
    return next;
  end if;

  -- Últimos avisos de estado, uno por uno.
  for v_rec in
    select n.created_at, n.tipo_evento, coalesce(u.nombre, 'rol ' || n.destinatario_rol) as dest,
           coalesce(u.email, '') as email, coalesce(u.activo, false) as activo,
           n.actor_nombre, c.estado as correo_estado, c.ultimo_error
    from g_comercial.notificaciones_envivo n
    left join g_comercial.usuarios_app u on u.id = n.destinatario_usuario_id
    left join g_comercial.notificaciones_correo c on c.notificacion_id = n.id
    where (n.tipo_evento like '%ESTADO%' or n.tipo_evento like '%STATE%' or n.tipo_evento like 'AVANCE%')
      and n.created_at > now() - interval '3 days'
    order by n.created_at desc limit 15
  loop
    paso := 'Aviso ' || to_char(v_rec.created_at at time zone 'America/Managua', 'DD/MM HH24:MI');
    estado := coalesce(upper(v_rec.correo_estado), 'SIN COLA');
    detalle := format('%s -> %s <%s>%s (autor %s)%s', v_rec.tipo_evento, v_rec.dest, v_rec.email,
                      case when not v_rec.activo then ' INACTIVO' else '' end, v_rec.actor_nombre,
                      case when coalesce(v_rec.ultimo_error, '') <> '' then ' | error: ' || left(v_rec.ultimo_error, 300) else '' end);
    return next;
  end loop;

  -- ===================================================================
  -- 5. Cola de correo en general
  -- ===================================================================
  seccion := '5 Cola';
  for v_rec in select c.estado, count(*) as n, min(c.created_at) as primero, max(c.created_at) as ultimo
               from g_comercial.notificaciones_correo c group by c.estado loop
    paso := 'Estado ' || v_rec.estado;
    estado := case when v_rec.estado = 'enviado' then 'OK' when v_rec.estado = 'error' then 'FALLA' else 'INFO' end;
    detalle := format('%s correos; más viejo %s; último %s', v_rec.n,
                      to_char(v_rec.primero at time zone 'America/Managua', 'DD/MM HH24:MI'),
                      to_char(v_rec.ultimo at time zone 'America/Managua', 'DD/MM HH24:MI'));
    return next;
  end loop;

  select count(*) into v_n from g_comercial.notificaciones_correo
   where estado = 'pendiente' and disponible_desde < now() - interval '10 minutes';
  paso := 'Pendientes con más de 10 min';
  estado := case when v_n = 0 then 'OK' else 'FALLA' end;
  detalle := v_n || ' correos esperando: si hay, pg_cron no está llamando a la función o la función falla (secciones 8-9).';
  return next;

  for v_rec in select c.ultimo_error, count(*) n from g_comercial.notificaciones_correo c
               where c.ultimo_error <> '' and c.created_at > now() - interval '7 days'
               group by 1 order by 2 desc limit 3 loop
    paso := 'Error frecuente (7 días)'; estado := 'FALLA';
    detalle := format('(%s) %s', v_rec.n, left(v_rec.ultimo_error, 500));
    return next;
  end loop;

  -- ===================================================================
  -- 6. Usuarios y catálogos
  -- ===================================================================
  seccion := '6 Datos';
  select count(*), string_agg(u.nombre, ', ') into v_n, v_txt from g_comercial.usuarios_app u
   where u.activo and position('@' in coalesce(u.email, '')) <= 1;
  paso := 'Usuarios activos sin correo';
  estado := case when v_n = 0 then 'OK' else 'AVISO' end; detalle := coalesce(v_txt, '—');
  return next;

  paso := 'Catálogos abiertos con avisos APAGADOS';
  begin
    select count(*) filter (where not c.notificaciones_envivo), count(*),
           string_agg(c.nombre_actividad, ', ') filter (where not c.notificaciones_envivo)
      into v_n, v_m, v_txt
      from g_comercial.campanas c
     where upper(c.tipo_actividad) = 'CATALOGO'
       and upper(c.estado) not in ('BORRADOR', 'CERRADO', 'CANCELADO');
    estado := case when v_n = 0 then 'OK' else 'AVISO' end;
    detalle := format('%s de %s. Con el interruptor apagado no sale CATALOGO_ESTADO ni su correo (Ajustes > Catálogos). %s',
                      v_n, v_m, coalesce(left(v_txt, 300), ''));
  exception when others then
    estado := 'NO SE PUDO'; detalle := sqlerrm;
  end;
  return next;

  -- ===================================================================
  -- 7. Permisos que usa la Edge Function (service_role)
  -- ===================================================================
  seccion := '7 Permisos';
  paso := 'service_role USAGE g_comercial';
  estado := case when has_schema_privilege('service_role', 'g_comercial', 'USAGE') then 'OK' else 'FALLA' end;
  detalle := ''; return next;
  if to_regprocedure('g_comercial.claim_email_batch(integer)') is null then
    paso := 'claim_email_batch'; estado := 'FALLA'; detalle := 'No existe'; return next;
  else
    paso := 'service_role EXECUTE claim_email_batch';
    estado := case when has_function_privilege('service_role', 'g_comercial.claim_email_batch(integer)', 'EXECUTE') then 'OK' else 'FALLA' end;
    detalle := ''; return next;
  end if;
  if to_regprocedure('g_comercial.mark_email_result(uuid, boolean, text, boolean)') is not null then
    paso := 'service_role EXECUTE mark_email_result';
    estado := case when has_function_privilege('service_role', 'g_comercial.mark_email_result(uuid, boolean, text, boolean)', 'EXECUTE') then 'OK' else 'FALLA' end;
    detalle := ''; return next;
  end if;

  -- ===================================================================
  -- 8. Extensiones, Vault y pg_cron
  -- ===================================================================
  seccion := '8 Programación';
  for v_rec in select e from unnest(array['pg_cron', 'pg_net']) as e loop
    paso := 'Extensión ' || v_rec.e;
    estado := case when exists (select 1 from pg_extension where extname = v_rec.e) then 'OK' else 'FALLA' end;
    detalle := ''; return next;
  end loop;

  if to_regclass('vault.decrypted_secrets') is not null then
    execute $q$select max(case when name = 'correo_funcion_url' then decrypted_secret end),
                      count(*) filter (where name = 'correo_funcion_token' and length(decrypted_secret) > 0)
               from vault.decrypted_secrets where name in ('correo_funcion_url', 'correo_funcion_token')$q$
      into v_txt, v_n;
    paso := 'Vault correo_funcion_url';
    estado := case when v_txt like 'https://%.supabase.co/functions/v1/enviar-correos' then 'OK'
                   when v_txt is null then 'FALLA' else 'REVISAR' end;
    detalle := coalesce(v_txt, 'no existe') || '  (¿apunta al proyecto de PRODUCCIÓN?)';
    return next;
    paso := 'Vault correo_funcion_token';
    estado := case when v_n > 0 then 'OK' else 'FALLA' end;
    detalle := 'Debe ser igual al secreto CRON_TOKEN de la Edge Function de este proyecto.';
    return next;
  else
    paso := 'Vault'; estado := 'FALLA'; detalle := 'Sin acceso a vault.decrypted_secrets'; return next;
  end if;

  if to_regclass('cron.job') is not null then
    for v_rec in execute $q$select jobid, jobname, schedule, active from cron.job
                           where command ilike '%correo%' or jobname ilike '%correo%' order by jobid$q$ loop
      paso := 'Tarea ' || v_rec.jobname;
      estado := case when v_rec.active then 'OK' else 'INACTIVA' end;
      detalle := format('id %s, %s', v_rec.jobid, v_rec.schedule);
      return next;
    end loop;
    if to_regclass('cron.job_run_details') is not null then
      execute $q$select count(*) filter (where d.status <> 'succeeded'), count(*)
                 from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                 where j.jobname ilike '%correo%' and d.start_time > now() - interval '24 hours'$q$ into v_n, v_m;
      paso := 'Ejecuciones 24 h';
      estado := case when v_m = 0 then 'FALLA' when v_n > 0 then 'FALLA' else 'OK' end;
      detalle := format('%s ejecuciones, %s fallidas', v_m, v_n);
      return next;
      for v_rec in execute $q$select d.start_time, d.status, d.return_message, j.jobname
                             from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                             where j.jobname ilike '%correo%' and d.status <> 'succeeded'
                             order by d.start_time desc limit 3$q$ loop
        paso := 'Falla cron ' || to_char(v_rec.start_time at time zone 'America/Managua', 'DD/MM HH24:MI');
        estado := upper(v_rec.status);
        detalle := v_rec.jobname || ': ' || left(coalesce(v_rec.return_message, ''), 300);
        return next;
      end loop;
    end if;
  end if;

  -- ===================================================================
  -- 9. Respuestas de la Edge Function (pg_net guarda ~6 horas)
  -- ===================================================================
  seccion := '9 Edge Function';
  if to_regclass('net._http_response') is null then
    paso := 'Respuestas pg_net'; estado := 'SIN DATOS'; detalle := 'No existe net._http_response.'; return next;
  else
    for v_rec in execute $q$select created, status_code, error_msg, left(content, 400) as content
                           from net._http_response order by created desc limit 5$q$ loop
      paso := 'Respuesta ' || to_char(v_rec.created at time zone 'America/Managua', 'DD/MM HH24:MI');
      estado := case when v_rec.status_code = 200 and coalesce(v_rec.content, '') like '%"ok":true%' then 'OK' else 'FALLA' end;
      detalle := format('HTTP %s %s %s', coalesce(v_rec.status_code::text, '—'), coalesce(v_rec.error_msg, ''), coalesce(v_rec.content, ''));
      return next;
    end loop;
    if not found then
      paso := 'Respuestas pg_net'; estado := 'NINGUNA';
      detalle := 'Sin llamadas en ~6 h (solo llama si hay correos pendientes).';
      return next;
    end if;
  end if;
end;
$$;

select * from pg_temp.diag_correo_estados();
