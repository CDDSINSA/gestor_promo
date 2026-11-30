import test from "node:test";
import assert from "node:assert/strict";
import { buildAvanceKey, findAvanceOwner, getAvanceDivisionsForOwner } from "../src/utils/avanceHelpers.js";

const compradores = [
  { comprador_id: "101", comprador: "Marcela Torres", categoria_comprador: "Senior", divisiones: ["10-Vida Exterior", "13-Hogar"] },
  { comprador_id: "201", comprador: "Kevin Aráuz", categoria_comprador: "Junior", senior_id: "101", divisiones: ["12-Pinturas"] },
  { comprador_id: "301", comprador: "Luis Ruiz", categoria_comprador: "Junior", divisiones: ["16-Limpieza"] },
];

test("un Junior registra el avance a nombre de su Senior", () => {
  assert.equal(findAvanceOwner(compradores[1], compradores).comprador, "Marcela Torres");
  assert.equal(findAvanceOwner(compradores[0], compradores).comprador, "Marcela Torres");
  // Junior sin Senior asignado: queda a su propio nombre.
  assert.equal(findAvanceOwner(compradores[2], compradores).comprador, "Luis Ruiz");
});

test("las divisiones del Senior incluyen las de sus Junior y respetan el catálogo", () => {
  assert.deepEqual(getAvanceDivisionsForOwner(compradores[0], compradores), ["10-Vida Exterior", "13-Hogar", "12-Pinturas"]);
  assert.deepEqual(getAvanceDivisionsForOwner(compradores[0], compradores, ["12-Pinturas", "10-Vida Exterior"]), ["10-Vida Exterior", "12-Pinturas"]);
});

test("la clave coincide con la que usa Gestión de Avances", () => {
  assert.equal(buildAvanceKey("cat-1", "10-Vida Exterior", "Marcela Torres"), "cat-1__10vidaexterior__marcelatorres");
});
