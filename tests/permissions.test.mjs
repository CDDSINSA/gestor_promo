import assert from "node:assert/strict";
import { test } from "node:test";
import { PERMISSIONS, ROLES, roleHasPermission } from "../src/constants/permissions.js";

test("Ejecutor changes status without general request management or bulk synchronization", () => {
  assert.equal(roleHasPermission(ROLES.OPER, PERMISSIONS.CHANGE_REQUEST_STATUS), true);
  assert.equal(roleHasPermission(ROLES.OPER, PERMISSIONS.MANAGE_SOLICITUDES), false);
  assert.equal(roleHasPermission(ROLES.OPER, PERMISSIONS.SYNC_SUPABASE), false);
  assert.equal(roleHasPermission(ROLES.ADMIN, PERMISSIONS.CHANGE_REQUEST_STATUS), true);
  assert.equal(roleHasPermission(ROLES.BUYER, PERMISSIONS.CHANGE_REQUEST_STATUS), false);
});

test("Ejecutor ve y exporta Consolidado y ve Consulta SKU, sin editar", () => {
  assert.equal(roleHasPermission(ROLES.OPER, PERMISSIONS.VIEW_CONSOLIDADO), true);
  assert.equal(roleHasPermission(ROLES.OPER, PERMISSIONS.VIEW_CONSULTA), true);
  assert.equal(roleHasPermission("PRICING", PERMISSIONS.VIEW_CONSOLIDADO), true);
  assert.equal(roleHasPermission(ROLES.OPER, PERMISSIONS.MANAGE_MARKETING_COMMENTS), false);
  assert.equal(roleHasPermission(ROLES.OPER, PERMISSIONS.EXPORT_CONSOLIDADO), true);
  assert.equal(roleHasPermission(ROLES.OPER, PERMISSIONS.EDIT_PROMOS), false);
});

test("Auditor no accede a Diseño de Catálogos; conserva Seguimiento y Logs", () => {
  assert.equal(roleHasPermission(ROLES.AUD, PERMISSIONS.VIEW_CATALOG_DESIGN), false);
  assert.equal(roleHasPermission("AUDITOR", PERMISSIONS.VIEW_CATALOG_DESIGN), false);
  assert.equal(roleHasPermission(ROLES.AUD, PERMISSIONS.VIEW_SEGUIMIENTO), true);
  assert.equal(roleHasPermission(ROLES.AUD, PERMISSIONS.VIEW_LOGS), true);
});

test("Admin views Fidelizacion; only Comprador and Ejecutor create requests", () => {
  for (const role of [...Object.values(ROLES), "", "unknown", "PRICING", "PLANIMETRIA", "COMPRADOR"]) {
    const allowed = [ROLES.BUYER, ROLES.OPER, "PRICING", "PLANIMETRIA", "COMPRADOR"].includes(role);
    assert.equal(roleHasPermission(role, PERMISSIONS.VIEW_FIDELIZACION), allowed || role === ROLES.ADMIN, role);
    assert.equal(roleHasPermission(role, PERMISSIONS.MANAGE_FIDELIZACION), allowed, role);
  }
});

test("Promociones no aparece en el menú: se abre solo desde Inicio o Avances", async () => {
  const { MOBILE_NAV_ITEMS, NAV_PARENT_MODULE, SIDEBAR_NAV_ITEMS } = await import("../src/constants/ui.js");
  assert.equal(SIDEBAR_NAV_ITEMS.some((item) => item.id === "promos"), false);
  assert.equal(MOBILE_NAV_ITEMS.some((item) => item.id === "promos"), false);
  assert.equal(NAV_PARENT_MODULE.promos, "home");
});

test("Jefe de Mercadeo: igual que Marketing en Diseño y Consolidado, Ajustes limitado y baldosas de solo lectura", async () => {
  const { MODULE_PERMISSIONS, ROLE_LABELS, canAccessModule, isMarketingRole, normalizeRole } = await import("../src/constants/permissions.js");
  const jefe = ROLES.MARKETING_LEAD;
  assert.equal(jefe, "JEFE_MERC");
  assert.equal(ROLE_LABELS[jefe], "Jefe de Mercadeo");
  assert.equal(normalizeRole("jefe_mercadeo"), jefe);
  assert.equal(isMarketingRole(jefe), true);
  assert.equal(isMarketingRole(ROLES.MARK), true);
  assert.equal(isMarketingRole(ROLES.BUYER), false);

  // Módulos pedidos: Inicio, Ajustes, Seguimiento, Diseño de Catálogos y Consolidado.
  for (const moduleId of ["home", "ajustes", "seguimiento", "catalogDesign", "consolidado"]) {
    assert.equal(canAccessModule(jefe, moduleId), true, moduleId);
  }
  // No entra a las promociones ni a las solicitudes: solo ve sus baldosas en Inicio.
  for (const moduleId of ["promos", "solicitudes", "especial", "avances", "fidelizacion", "consulta", "logs", "margenes", "export"]) {
    assert.equal(canAccessModule(jefe, moduleId), false, moduleId);
  }
  assert.equal(roleHasPermission(jefe, PERMISSIONS.VIEW_PROCESS_TILES), true);
  assert.equal(roleHasPermission(jefe, PERMISSIONS.EDIT_PROMOS), false);

  // Mismo nivel que Marketing en Diseño y Consolidado.
  for (const permission of [
    PERMISSIONS.MANAGE_CATALOG_DESIGN, PERMISSIONS.UPLOAD_CATALOG_PAGE, PERMISSIONS.REVIEW_CATALOG_PAGE,
    PERMISSIONS.MANAGE_MARKETING_COMMENTS, PERMISSIONS.EXPORT_CONSOLIDADO, PERMISSIONS.DOWNLOAD_EXPORTS, PERMISSIONS.SYNC_SUPABASE,
  ]) {
    assert.equal(roleHasPermission(jefe, permission), roleHasPermission(ROLES.MARK, permission), permission);
    assert.equal(roleHasPermission(jefe, permission), true, permission);
  }

  // Ajustes: entra, pero Compradores y Maestro de SKU siguen siendo solo del Administrador.
  assert.equal(MODULE_PERMISSIONS.ajustes, PERMISSIONS.VIEW_SETTINGS);
  assert.equal(roleHasPermission(jefe, PERMISSIONS.MANAGE_SETTINGS), false);
  assert.equal(roleHasPermission(ROLES.ADMIN, PERMISSIONS.MANAGE_SETTINGS), true);
  for (const role of [ROLES.BUYER, ROLES.MARK, ROLES.OPER, ROLES.AUD, ROLES.DESIGNER]) {
    assert.equal(canAccessModule(role, "ajustes"), false, role);
    assert.equal(roleHasPermission(role, PERMISSIONS.VIEW_PROCESS_TILES), false, role);
  }
  // Marketing no cambia.
  assert.equal(canAccessModule(ROLES.MARK, "export"), true);
});

test("Jefe de Mercadeo: los catálogos de Ajustes viajan sin solicitudes especiales", async () => {
  const source = await (await import("node:fs/promises")).readFile(new URL("../src/services/supabase/save.js", import.meta.url), "utf8");
  assert.match(source, /role === ROLES\.MARKETING_LEAD/);
  assert.match(source, /guardar_catalogos_ajustes/);
  assert.match(source, /filter\(isCatalogActivity\)/);
});
