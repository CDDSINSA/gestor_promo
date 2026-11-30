-- =====================================================================
-- supabase_g_comercial_diagnostico_correo_catalogo.sql
-- Diagnóstico (SOLO LECTURA) del aviso y correo CATALOGO_ESTADO.
--
-- Cómo funciona el aviso:
--   trigger notify_catalog_change (campanas, AFTER UPDATE OF estado)
--   -> notify_users() SOLO si campanas.notificaciones_envivo = true
--   -> destinatarios: compradores del catálogo + rol MARK (y JEFE_MERC),
--      activos, sin incluir a quien hizo el cambio. ADMIN y OPER NO reciben.
--   -> trigger enqueue_email_notification -> cola -> pg_cron -> Edge Function.
--
-- Consulta 1: cada catálogo, su interruptor y a cuántos les llegaría.
-- Consulta 2: los últimos avisos CATALOGO_ESTADO y en qué quedó su correo.
-- Ejecutar cada consulta por separado (seleccionarla y Run).
-- =====================================================================

-- 1) Catálogos: ¿pueden generar aviso y a quién?
select c.nombre_actividad,
       c.estado,
       c.notificaciones_envivo as avisos_encendidos,
       c.updated_at at time zone 'America/Managua' as ultima_modificacion,
       (select count(*) from g_comercial.usuarios_app u
         where u.id = any(g_comercial.catalog_buyer_user_ids(c.id)) and u.activo) as compradores,
       (select count(*) from g_comercial.usuarios_app u
         where u.activo and upper(u.rol) in ('MARK', 'JEFE_MERC')) as mercadeo,
       (select string_agg(u.nombre || ' <' || coalesce(u.email, 'SIN CORREO') || '>', ', ')
          from g_comercial.usuarios_app u
         where u.activo
           and (u.id = any(g_comercial.catalog_buyer_user_ids(c.id)) or upper(u.rol) in ('MARK', 'JEFE_MERC'))
       ) as recibirian,
       case
         when not c.notificaciones_envivo then 'NO AVISA: interruptor apagado (Ajustes > Catálogos)'
         else 'Avisa al cambiar de estado'
       end as diagnostico
from g_comercial.campanas c
where c.tipo_actividad = 'CATALOGO'
order by c.updated_at desc
limit 20;

-- 2) Últimos avisos CATALOGO_ESTADO (15 días) y su correo.
select n.created_at at time zone 'America/Managua' as fecha,
       c.nombre_actividad as catalogo,
       n.mensaje,
       n.actor_nombre as hizo_el_cambio,
       u.nombre as destinatario,
       u.email,
       coalesce(q.estado, 'SIN COLA') as correo,
       q.enviado_at at time zone 'America/Managua' as enviado,
       nullif(q.ultimo_error, '') as error,
       t.activo as tipo_correo_activo
from g_comercial.notificaciones_envivo n
left join g_comercial.campanas c on c.id = n.campana_id
left join g_comercial.usuarios_app u on u.id = n.destinatario_usuario_id
left join g_comercial.notificaciones_correo q on q.notificacion_id = n.id
left join g_comercial.notificaciones_correo_tipos t on t.tipo_evento = n.tipo_evento
where n.tipo_evento = 'CATALOGO_ESTADO'
  and n.created_at > now() - interval '15 days'
order by n.created_at desc
limit 30;
