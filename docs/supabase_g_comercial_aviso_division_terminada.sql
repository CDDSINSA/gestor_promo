-- =====================================================================
-- supabase_g_comercial_aviso_division_terminada.sql
-- Aviso en vivo cuando un comprador termina (o reabre) una división
-- del avance de un catálogo.
--
-- Antes: marcar una división como Terminado (en Gestión de Avances o en
-- el panel "Avance por División" de Carga de promociones) no avisaba a nadie.
--
-- Cambio:
--   1. Nuevo evento configurable AVANCE_DIVISION en
--      g_comercial.notificaciones_eventos. Aparece en Ajustes > Notificaciones,
--      donde el ADMIN puede cambiar los roles o grupos que lo reciben.
--      Destinatarios iniciales: roles ADMIN y OPER (Ejecutor / Operaciones).
--   2. Trigger AFTER INSERT/UPDATE en g_comercial.avances_catalogo:
--        - estado pasa a Terminado  -> "División terminada"
--        - estado pasa de Terminado a Pendiente -> "División reabierta"
--      Mensaje: «Nombre de la actividad» · comprador · división.
--      Al abrir el aviso, la app va a Gestión de Avances de ese catálogo.
--   3. Correo: el tipo queda registrado en notificaciones_correo_tipos
--      APAGADO (activo = false). Para recibirlo también por correo:
--        update g_comercial.notificaciones_correo_tipos
--        set activo = true where tipo_evento = 'AVANCE_DIVISION';
--
-- Reglas que se mantienen (iguales a los demás avisos):
--   - Quien hace el cambio no recibe su propio aviso.
--   - Si el catálogo tiene apagadas las "Notificaciones en vivo"
--     (p. ej. sigue en Borrador), no sale el aviso.
--   - Guardar de nuevo una división que ya estaba Terminado no repite el aviso.
--   - Un fallo del aviso nunca revierte el guardado del avance.
--
-- Esquema: g_comercial.
-- Requiere: supabase_g_comercial_consolidado.sql (notify_users,
--   notificaciones_eventos / notificaciones_suscripciones) y
--   supabase_g_comercial_notificaciones_responsable.sql (subscription_user_ids
--   de 3 parámetros). Si ese script no se ejecutó, la función usa la versión
--   de 2 parámetros automáticamente.
-- Repetible: sí. Destructivo: no (no borra datos; no pisa suscripciones
--   ya configuradas en Ajustes).
-- Si se vuelve a ejecutar el consolidado, ejecutar de nuevo este script.
-- Reversa: ver al final.
-- =====================================================================
begin;

-- 1) Evento configurable y destinatarios iniciales -----------------------
insert into g_comercial.notificaciones_eventos (tipo_evento, etiqueta, descripcion, admite_dueno, orden)
values ('AVANCE_DIVISION', 'Avance: división terminada o reabierta',
        'Un comprador marca una división del catálogo como terminada, o la reabre.', false, 60)
on conflict (tipo_evento) do update set
  etiqueta = excluded.etiqueta,
  descripcion = excluded.descripcion,
  admite_dueno = excluded.admite_dueno;

-- Solo si el evento todavía no tiene destinatarios (no pisa lo configurado en Ajustes).
insert into g_comercial.notificaciones_suscripciones (tipo_evento, destino_tipo, destino_rol)
select 'AVANCE_DIVISION', 'ROL', r.rol
from (values ('ADMIN'), ('OPER')) as r(rol)
where not exists (
  select 1 from g_comercial.notificaciones_suscripciones s where s.tipo_evento = 'AVANCE_DIVISION'
);

-- Correo: registrado pero apagado (opcional, ver encabezado).
do $$
begin
  if to_regclass('g_comercial.notificaciones_correo_tipos') is not null then
    insert into g_comercial.notificaciones_correo_tipos (tipo_evento, activo, descripcion)
    values ('AVANCE_DIVISION', false, 'División del avance terminada o reabierta')
    on conflict (tipo_evento) do nothing;
  end if;
end;
$$;

-- 2) Trigger ---------------------------------------------------------------
create or replace function g_comercial.notify_avance_division_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_terminado boolean := new.estado = 'Terminado';
  v_campana_id uuid := coalesce(new.campana_id, g_comercial.campana_id_for_catalog(new.catalogo_id));
  v_actividad text;
  v_recipients uuid[];
begin
  -- Solo cambios reales: nueva fila Terminado, o paso Pendiente <-> Terminado.
  if tg_op = 'INSERT' then
    if not v_terminado then return new; end if;
  elsif old.estado is not distinct from new.estado then
    return new;
  end if;

  v_actividad := coalesce(
    (select nullif(btrim(c.nombre_actividad), '') from g_comercial.campanas c where c.id = v_campana_id),
    nullif(btrim(new.catalogo), ''),
    new.catalogo_id
  );

  if to_regprocedure('g_comercial.subscription_user_ids(text, uuid[], uuid[])') is not null then
    v_recipients := g_comercial.subscription_user_ids('AVANCE_DIVISION', null, null);
  else
    v_recipients := g_comercial.subscription_user_ids('AVANCE_DIVISION', null);
  end if;

  perform g_comercial.notify_users(
    v_recipients,
    'AVANCE_DIVISION',
    case when v_terminado then 'División terminada' else 'División reabierta' end,
    case when v_terminado
      then format('«%s»: %s terminó la división %s. Ya puede cargarse a ORCE.', v_actividad, new.comprador, new.division)
      else format('«%s»: %s reabrió la división %s. Si ya se cargó a ORCE, coordinar con el comprador.', v_actividad, new.comprador, new.division)
    end,
    v_campana_id,
    'avances',
    jsonb_build_object(
      'catalogoId', new.catalogo_id,
      'actividad', v_actividad,
      'comprador', new.comprador,
      'division', new.division,
      'estado', new.estado,
      'avanceId', new.avance_id
    )
  );
  return new;
exception when others then
  -- Un fallo del aviso nunca debe revertir el guardado del avance.
  raise warning '%: %', 'notify_avance_division_change', sqlerrm;
  return new;
end;
$$;

revoke all on function g_comercial.notify_avance_division_change() from public, anon, authenticated;

drop trigger if exists notify_avance_division_change on g_comercial.avances_catalogo;
create trigger notify_avance_division_change
  after insert or update of estado on g_comercial.avances_catalogo
  for each row
  execute function g_comercial.notify_avance_division_change();

commit;

-- Verificación (solo lectura):
--   select tipo_evento, etiqueta from g_comercial.notificaciones_eventos where tipo_evento = 'AVANCE_DIVISION';
--   select destino_tipo, destino_rol from g_comercial.notificaciones_suscripciones where tipo_evento = 'AVANCE_DIVISION';
--   select tgname, tgenabled from pg_trigger
--   where tgrelid = 'g_comercial.avances_catalogo'::regclass and tgname = 'notify_avance_division_change';
--   -- Después de marcar una división:
--   select destinatario_rol, titulo, mensaje, created_at from g_comercial.notificaciones_envivo
--   where tipo_evento = 'AVANCE_DIVISION' order by created_at desc limit 10;
--
-- Reversa:
--   drop trigger if exists notify_avance_division_change on g_comercial.avances_catalogo;
--   drop function if exists g_comercial.notify_avance_division_change();
--   delete from g_comercial.notificaciones_eventos where tipo_evento = 'AVANCE_DIVISION'; -- borra también sus suscripciones
--   delete from g_comercial.notificaciones_correo_tipos where tipo_evento = 'AVANCE_DIVISION';
