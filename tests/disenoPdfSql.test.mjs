import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const sql = await readFile(new URL("../docs/supabase_g_comercial_diseno_pdf.sql", import.meta.url), "utf8");

test("arte PDF: se puede subir <uuid>.pdf con los mismos roles que las imágenes", () => {
  const fn = sql.slice(sql.indexOf("create or replace function g_comercial.can_upload_design_path"), sql.indexOf("create or replace function g_comercial.can_read_design_path"));
  assert.match(fn, /\\\.\(jpg\|png\|pdf\)\$/);
  assert.match(fn, /is_any_role\(array\['ADMIN','MARK'\]\)/);
  assert.match(fn, /is_role\('DISENADOR'\) and p\.disenador_id = g_comercial\.current_app_user_id\(\)/);
  assert.doesNotMatch(fn, /BUYER|AUD/);
});

test("arte PDF: la miniatura PNG solo se lee si su PDF está registrado y la página es visible", () => {
  const fn = sql.slice(sql.indexOf("create or replace function g_comercial.can_read_design_path"), sql.indexOf("revoke all on function"));
  assert.match(fn, /g_comercial\.can_read_design_page\(p\.id\)/);
  assert.match(fn, /p\.archivo_path = regexp_replace\(p_path, '\\\.png\$', '\.pdf'\)/);
  assert.match(fn, /v\.archivo_path = regexp_replace\(p_path, '\\\.png\$', '\.pdf'\)/);
  assert.doesNotMatch(sql, /create or replace function g_comercial\.can_read_design_page/);
});

test("arte PDF: script repetible y no destructivo", () => {
  assert.match(sql, /^begin;/m);
  assert.match(sql, /^commit;/m);
  assert.doesNotMatch(sql, /\b(drop table|delete from|truncate)\b/i);
  assert.match(sql, /not \('application\/pdf' = any\(allowed_mime_types\)\)/);
});
