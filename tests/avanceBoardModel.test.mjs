import test from "node:test";
import assert from "node:assert/strict";
import {
  AVANCE_STAGES,
  CELL_STATES,
  applyFrozenOrder,
  buildDivisionTotals,
  buildReadyByDivisionText,
  buildReadyForOrceText,
  countByStage,
  filterSeniors,
  getAttentionList,
  getCellState,
  getOfertasTerminadas,
  getSeniorStage,
  sortSeniors,
} from "../src/features/avances/avanceBoardModel.js";

const div = (division, ofertas, terminado = false) => ({ division, ofertas, skus: ofertas * 2, terminado, juniors: [], fechaEstado: terminado ? "2026-11-14T15:00:00Z" : "" });
const seniors = [
  { key: "a", name: "Ana", juniors: [], ofertas: 0, skus: 0, divisions: [div("Hogar", 0)] },
  { key: "b", name: "Beto", juniors: ["Kevin"], ofertas: 30, skus: 60, divisions: [div("Hogar", 10, true), div("Ferretería", 20)] },
  { key: "c", name: "Carla", juniors: [], ofertas: 15, skus: 30, divisions: [div("Ferretería", 15, true)] },
];

test("clasifica cada comprador por estado", () => {
  assert.equal(getSeniorStage(seniors[0]), AVANCE_STAGES.SIN_INICIAR);
  assert.equal(getSeniorStage(seniors[1]), AVANCE_STAGES.EN_CARGA);
  assert.equal(getSeniorStage(seniors[2]), AVANCE_STAGES.LISTO);
  assert.deepEqual(countByStage(seniors), { todos: 3, listo: 1, en_carga: 1, sin_iniciar: 1 });
});

test("distingue terminado sin ofertas de terminado con ofertas", () => {
  assert.equal(getCellState(div("Hogar", 0, true)), CELL_STATES.TERMINADO_VACIO);
  assert.equal(getCellState(div("Hogar", 3, true)), CELL_STATES.TERMINADO);
  assert.equal(getCellState(div("Hogar", 3)), CELL_STATES.EN_CARGA);
  assert.equal(getCellState(div("Hogar", 0)), CELL_STATES.SIN_CARGA);
  assert.equal(getCellState(null), CELL_STATES.NO_APLICA);
});

test("ordena pendientes primero y listos primero", () => {
  assert.deepEqual(sortSeniors(seniors, "atrasados").map((s) => s.key), ["a", "b", "c"]);
  assert.deepEqual(sortSeniors(seniors, "listos").map((s) => s.key), ["c", "b", "a"]);
});

test("filtra por estado y busca por junior o división sin tildes", () => {
  assert.deepEqual(filterSeniors(seniors, { stage: AVANCE_STAGES.LISTO }).map((s) => s.key), ["c"]);
  assert.deepEqual(filterSeniors(seniors, { query: "kevin" }).map((s) => s.key), ["b"]);
  assert.deepEqual(filterSeniors(seniors, { query: "ferreteria" }).map((s) => s.key), ["b", "c"]);
});

test("mantiene el orden congelado y descarta claves que ya no existen", () => {
  assert.deepEqual(applyFrozenOrder(["c", "x", "a"], seniors).map((s) => s.key), ["c", "a"]);
  assert.equal(applyFrozenOrder(null, seniors), seniors);
});

test("totales por división y ofertas en divisiones terminadas", () => {
  const totals = buildDivisionTotals(["Hogar", "Ferretería"], seniors);
  assert.deepEqual(totals.map((t) => [t.division, t.terminados, t.responsables]), [["Hogar", 1, 2], ["Ferretería", 1, 2]]);
  assert.equal(getOfertasTerminadas(seniors), 25);
});

test("textos para ORCE: por comprador completo y por división", () => {
  const byBuyer = buildReadyForOrceText("Navidad", seniors);
  assert.match(byBuyer, /Carla: Ferretería \(15 ofertas, 30 SKU\)/);
  assert.doesNotMatch(byBuyer, /Beto/);
  const byDivision = buildReadyByDivisionText("Navidad", ["Hogar", "Ferretería"], seniors);
  assert.match(byDivision, /- Hogar: Beto \(10 ofertas/);
  assert.match(byDivision, /- Ferretería: Carla \(15 ofertas/);
});

test("lista de atención: sin ofertas, excluye a los listos", () => {
  const list = getAttentionList(seniors);
  assert.deepEqual(list.map((item) => item.key), ["a"]);
  assert.equal(list[0].reason, "sin ofertas cargadas");
});
