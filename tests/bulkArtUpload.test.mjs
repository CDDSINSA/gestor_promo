import assert from "node:assert/strict";
import { test } from "node:test";
import { BULK_ITEM_STATUS, buildBulkUploadPlan, parsePageNumberFromFileName } from "../src/features/catalogDesign/bulkArtUpload.js";

test("carga masiva: lee el número de página de los nombres usados por diseño", () => {
  const cases = {
    "p1.jpg": 1, "P01.png": 1, "pag_1.pdf": 1, "pag 1.jpg": 1, "pág-12.png": 12, "pagina 1.jpg": 1,
    "Página_03.pdf": 3, "paguina_1.png": 1, "pagina1.png": 1, "pg7.jpg": 7, "page 9.jpg": 9, "hoja 4.png": 4,
    "12.jpg": 12, "Catalogo_Navidad2026_p05.pdf": 5, "promo 2x1 p3.jpg": 3, "pag.no.5.png": 5,
  };
  for (const [name, expected] of Object.entries(cases)) assert.equal(parsePageNumberFromFileName(name), expected, name);
  for (const name of ["portada.jpg", "catalogo2026.jpg", "00.jpg", ""]) assert.equal(parsePageNumberFromFileName(name), null, name);
});

test("carga masiva: arma el plan con permisos, páginas inexistentes, duplicados y corrección manual", () => {
  const pages = [
    { id: "a", numero_pagina: 1, disenador_id: "yo" },
    { id: "b", numero_pagina: 2, disenador_id: "otro" },
    { id: "c", numero_pagina: 3, disenador_id: "yo" },
  ];
  const files = [
    { name: "p1.jpg" }, { name: "pag_1_v2.jpg" }, { name: "p2.jpg" }, { name: "p9.jpg" }, { name: "portada.jpg" }, { name: "p3.gif" },
  ];
  const options = {
    canUploadPage: (page) => page.disenador_id === "yo",
    getFileError: (file) => (file.name.endsWith(".gif") ? "Tipo no permitido" : ""),
  };
  const byName = (plan) => Object.fromEntries(plan.map((item) => [item.file.name, item.status]));
  const plan = buildBulkUploadPlan(files, pages, options);
  assert.deepEqual(byName(plan), {
    "p1.jpg": BULK_ITEM_STATUS.READY,
    "pag_1_v2.jpg": BULK_ITEM_STATUS.DUPLICATE,
    "p2.jpg": BULK_ITEM_STATUS.NO_PERMISSION,
    "p9.jpg": BULK_ITEM_STATUS.NO_PAGE,
    "portada.jpg": BULK_ITEM_STATUS.NO_NUMBER,
    "p3.gif": BULK_ITEM_STATUS.INVALID,
  });
  // Los que requieren atención van primero.
  assert.equal(plan.at(-1).status, BULK_ITEM_STATUS.READY);

  // "portada.jpg" (índice 4) asignada a mano a la página 3.
  const fixed = buildBulkUploadPlan(files, pages, { ...options, overrides: { 4: 3 } });
  const portada = fixed.find((item) => item.file.name === "portada.jpg");
  assert.equal(portada.status, BULK_ITEM_STATUS.READY);
  assert.equal(portada.page.id, "c");
  assert.equal(portada.manual, true);
});

test("carga masiva: la página asignada a mano gana sobre la detectada en otro archivo", () => {
  const pages = [{ id: "p8", numero_pagina: 8 }];
  const files = [{ name: "p8.pdf" }, { name: "portada.png" }];
  const plan = buildBulkUploadPlan(files, pages, { overrides: { 1: 8 } });
  const byName = Object.fromEntries(plan.map((item) => [item.file.name, item]));
  assert.equal(byName["portada.png"].status, BULK_ITEM_STATUS.READY);
  assert.equal(byName["p8.pdf"].status, BULK_ITEM_STATUS.DUPLICATE);
  assert.equal(byName["p8.pdf"].duplicateOf, "portada.png");
});
