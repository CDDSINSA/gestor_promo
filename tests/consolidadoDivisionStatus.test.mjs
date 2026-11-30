import test from "node:test";
import assert from "node:assert/strict";
import { buildAvanceKey } from "../src/utils/avanceHelpers.js";
import { DIVISION_STATUS, buildDivisionStatusResolver } from "../src/features/consolidado/divisionStatus.js";

const compradores = [
  { comprador_id: "101", comprador: "Marcela Torres", categoria_comprador: "Senior", divisiones: ["10-Vida Exterior", "13-Hogar"] },
  { comprador_id: "201", comprador: "Kevin Aráuz", categoria_comprador: "Junior", senior_id: "101", divisiones: ["12-Pinturas"] },
];
const jerarquiaCategorias = [{ dep_id: "D10", division: "10-Vida Exterior" }, { dep_id: "D12", division: "12-Pinturas" }];
const avances = {
  [buildAvanceKey("cat-1", "10-Vida Exterior", "Marcela Torres")]: { terminado: true },
  [buildAvanceKey("cat-1", "12-Pinturas", "Marcela Torres")]: { terminado: true },
};
const resolve = buildDivisionStatusResolver({ avances, compradores, jerarquiaCategorias });

test("división cerrada por la jerarquía del SKU", () => {
  assert.equal(resolve({ comprador: "Marcela Torres", dep_id: "D10" }, "cat-1"), DIVISION_STATUS.CERRADA);
});

test("línea de un Junior usa el avance de su Senior", () => {
  assert.equal(resolve({ comprador: "Kevin Aráuz", dep_id: "D12" }, "cat-1"), DIVISION_STATUS.CERRADA);
  // Kevin tiene una sola división: sin dep_id se toma esa.
  assert.equal(resolve({ comprador: "Kevin Aráuz" }, "cat-1"), DIVISION_STATUS.CERRADA);
});

test("división abierta, sin división y no aplica", () => {
  assert.equal(resolve({ comprador: "Marcela Torres", division: "13-Hogar" }, "cat-1"), DIVISION_STATUS.ABIERTA);
  assert.equal(resolve({ comprador: "Marcela Torres", dep_id: "D10" }, "cat-2"), DIVISION_STATUS.ABIERTA);
  // Marcela tiene dos divisiones y la línea no dice cuál: no se puede saber.
  assert.equal(resolve({ comprador: "Marcela Torres" }, "cat-1"), DIVISION_STATUS.SIN_DIVISION);
  assert.equal(resolve({ comprador: "Marcela Torres", dep_id: "D10" }, "esp-1", false), DIVISION_STATUS.NO_APLICA);
});
