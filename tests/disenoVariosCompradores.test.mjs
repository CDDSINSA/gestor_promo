import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  attachPageBuyers,
  buildPageDownloadName,
  getBuyerNames,
  getPageBuyerIds,
  pageHasBuyer,
  summarizeBuyerReviews,
} from "../src/features/catalogDesign/pageBuyers.js";
import { buildDesignReport } from "../src/features/designExport/designReport.js";

const pages = [
  { id: "p1", proyecto_id: "pr", numero_pagina: 1, comprador_id: "b1" },
  { id: "p2", proyecto_id: "pr", numero_pagina: 2, comprador_id: null },
];

test("sin la tabla nueva, la lista sale de comprador_id (un comprador)", () => {
  const result = attachPageBuyers(pages, null);
  assert.deepEqual(result[0].comprador_ids, ["b1"]);
  assert.deepEqual(result[1].comprador_ids, []);
  assert.equal(pageHasBuyer(result[0], "b1"), true);
  assert.equal(pageHasBuyer(result[1], "b1"), false);
});

test("con la tabla nueva, cada página trae todos sus compradores en orden", () => {
  const rows = [
    { pagina_id: "p1", comprador_id: "b3", orden: 2, estado_revision: "aprobada" },
    { pagina_id: "p1", comprador_id: "b1", orden: 1, estado_revision: "pendiente" },
    { pagina_id: "p2", comprador_id: "b2", orden: 1, estado_revision: "ajustes" },
  ];
  const [p1, p2] = attachPageBuyers(pages, rows);
  assert.deepEqual(getPageBuyerIds(p1), ["b1", "b3"]);
  assert.deepEqual(getPageBuyerIds(p2), ["b2"]);
  assert.equal(pageHasBuyer(p2, "b2"), true);
  assert.deepEqual(summarizeBuyerReviews(p1), { total: 2, approved: 1, pending: 1 });
  assert.equal(getBuyerNames(p1, { b1: { comprador: "Ana" }, b3: { comprador: "Luis" } }), "Ana, Luis");
  assert.equal(getBuyerNames({ comprador_ids: [] }, {}), "Sin asignar");
});

test("nombre de descarga: proyecto, página, versión y extensión del archivo", () => {
  assert.equal(
    buildPageDownloadName({ numero_pagina: 4 }, { nombre_proyecto: "Catálogo Navidad 2026" }, 3, "catalogos/X/paginas/p/abc.PDF"),
    "Catalogo_Navidad_2026_pag4_v3.pdf"
  );
  assert.equal(buildPageDownloadName({ numero_pagina: 1 }, { catalogo_id: "CAT-1" }, null, "a/b.png?x=1"), "CAT-1_pag1.png");
});

test("reporte de diseño: filtra y nombra a todos los compradores de la página", () => {
  const data = {
    projects: [{ id: "pr", catalogo_id: "CAT", nombre_proyecto: "Proyecto" }],
    pages,
    pageBuyers: [
      { pagina_id: "p1", comprador_id: "b1", orden: 1 },
      { pagina_id: "p1", comprador_id: "b2", orden: 2 },
    ],
    buyers: [{ id: "b1", comprador: "Ana" }, { id: "b2", comprador: "Luis" }],
    users: [], comments: [], versions: [],
  };
  const all = buildDesignReport(data, [], {}, { fullAccess: true });
  const buyerColumn = all.detail[0].indexOf("Comprador");
  assert.equal(all.detail[1][buyerColumn], "Ana, Luis");
  assert.equal(all.detail[2][buyerColumn], "Sin asignar");
  const onlyLuis = buildDesignReport(data, [], { buyer: "b2" }, { fullAccess: true });
  assert.equal(onlyLuis.detail.length, 2);
  assert.equal(onlyLuis.detail[1][4], 1);
});

test("script SQL: tabla puente, revisión de todos, comentarios por comprador y repetible", async () => {
  const sql = await readFile(new URL("../docs/supabase_g_comercial_diseno_varios_compradores.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists g_comercial\.catalogo_pagina_compradores/);
  assert.match(sql, /on conflict \(pagina_id, comprador_id\) do nothing/);
  assert.match(sql, /create or replace function g_comercial\.set_catalog_design_page_buyers\(p_page_id uuid, p_buyer_ids uuid\[\]\)/);
  // Estado de la página según la revisión de todos los compradores.
  assert.match(sql, /when bool_or\(estado_revision = 'rechazada'\) then 'rechazada'/);
  assert.match(sql, /when bool_and\(estado_revision = 'aprobada'\) then 'aprobada'/);
  assert.match(sql, /else 'en_revision'/);
  // El comprador no ve comentarios de otros compradores.
  assert.match(sql, /using \(g_comercial\.can_read_design_comment\(pagina_id, usuario_id\)\)/);
  // Se mantiene a AUD fuera de Diseño.
  const canRead = sql.slice(sql.indexOf("create or replace function g_comercial.can_read_design_page"), sql.indexOf("create or replace function g_comercial.can_read_design_comment"));
  assert.doesNotMatch(canRead, /AUD/);
  // Ninguna política o función de Diseño sigue usando comprador_id = current_buyer_id().
  assert.doesNotMatch(sql, /comprador_id = g_comercial\.current_buyer_id\(\)\)/);
  assert.doesNotMatch(sql, /--@@/);
  const rollback = await readFile(new URL("../docs/supabase_g_comercial_diseno_varios_compradores_rollback.sql", import.meta.url), "utf8");
  assert.match(rollback, /drop table if exists g_comercial\.catalogo_pagina_compradores/);
});
