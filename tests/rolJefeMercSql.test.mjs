import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const sql = await readFile(new URL("../docs/supabase_g_comercial_rol_jefe_merc.sql", import.meta.url), "utf8");
const visibilidad = await readFile(new URL("../docs/supabase_g_comercial_especiales_visibilidad.sql", import.meta.url), "utf8");

test("JEFE_MERC: el rol existe y para permisos cuenta como MARK", () => {
  assert.match(sql, /check \(rol in \('ADMIN', 'BUYER', 'MARK', 'OPER', 'AUD', 'DISENADOR', 'JEFE_MERC'\)\)/);
  assert.match(sql, /create or replace function g_comercial\.current_user_role\(\)[\s\S]*?case when rol = 'JEFE_MERC' then 'MARK' else rol end/);
  assert.match(sql, /create or replace function g_comercial\.is_jefe_merc\(\)[\s\S]*?and rol = 'JEFE_MERC'/);
  assert.match(sql, /^begin;/m);
  assert.match(sql, /^commit;/m);
});

test("JEFE_MERC: lee encabezados de solicitudes especiales, no sus líneas ni comentarios", () => {
  assert.match(sql, /create policy campanas_especiales_scope on g_comercial\.campanas as restrictive for select/);
  assert.match(sql, /or \(select g_comercial\.is_jefe_merc\(\)\)/);
  // Conserva las reglas de Admin, Ejecutor y Comprador del script de visibilidad.
  assert.match(sql, /is_any_role\(array\['ADMIN', 'OPER'\]\)/);
  assert.match(sql, /solicitante_buyer_id = any\(\(select g_comercial\.current_buyer_scope_ids\(\)\)::uuid\[\]\)/);
  assert.match(visibilidad, /create policy campanas_especiales_scope/);
  assert.doesNotMatch(sql, /create policy (promociones|comentarios)_especiales_scope/);
});

test("JEFE_MERC: guarda solo catálogos y solo sus datos de configuración", () => {
  const fn = sql.slice(sql.indexOf("create or replace function g_comercial.guardar_catalogos_ajustes"), sql.indexOf("-- 5) Avisos"));
  assert.match(fn, /is_jefe_merc\(\) or coalesce\(g_comercial\.is_role\('ADMIN'\), false\)/);
  assert.match(fn, /<> 'CATALOGO' then\s+raise exception 'Solo se pueden guardar catalogos/);
  assert.match(fn, /v_tipo <> 'CATALOGO' then\s+raise exception 'No autorizado/);
  for (const column of ["solicitante_buyer_id", "responsable", "promo_ids", "oferta_ids", "comprador ="]) {
    assert.equal(fn.includes(column), false, column);
  }
  assert.match(fn, /revoke all on function g_comercial\.guardar_catalogos_ajustes\(jsonb\) from public, anon;/);
});

test("JEFE_MERC: recibe los avisos del rol Marketing", () => {
  assert.match(sql, /upper\(rol\) = 'JEFE_MERC' and 'MARK' = any\(p_roles\)/);
  for (const fn of ["create_live_notification", "subscription_user_ids", "send_admin_broadcast"]) {
    assert.match(sql, new RegExp(`\\('${fn}',`));
  }
});

test("JEFE_MERC: los textos que el script reemplaza existen en las funciones instaladas", async () => {
  const especiales = await readFile(new URL("../docs/supabase_g_comercial_notificaciones_especiales.sql", import.meta.url), "utf8");
  const responsable = await readFile(new URL("../docs/supabase_g_comercial_notificaciones_responsable.sql", import.meta.url), "utf8");
  assert.equal(especiales.includes("v_role := upper(v_actor.rol);"), true);
  assert.equal(especiales.includes("upper(u.rol) in ('MARK', 'ADMIN')"), true);
  assert.equal(responsable.includes("(s.destino_tipo = 'ROL' and upper(u.rol) = upper(s.destino_rol))"), true);
});
