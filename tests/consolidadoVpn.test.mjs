import test from "node:test";
import assert from "node:assert/strict";
import { getRowVpn, getUniqueSkus } from "../src/features/consolidado/skuVpn.js";

test("toma el VPN del maestro de artículos por SKU", () => {
  const master = { "12345": { sku: "12345", vpn: "AB-100" } };
  assert.equal(getRowVpn({ sku: "12345" }, master), "AB-100");
  assert.equal(getRowVpn({ sku: " 12345 " }, master), "AB-100");
});

test("si el maestro no tiene el SKU usa el num_parte de la línea", () => {
  assert.equal(getRowVpn({ sku: "999", num_parte: "XY-9" }, {}), "XY-9");
  assert.equal(getRowVpn({ sku: "999", numParte: "XY-8" }, {}), "XY-8");
});

test("el maestro manda sobre el dato de la línea y sin dato devuelve vacío", () => {
  assert.equal(getRowVpn({ sku: "1", num_parte: "VIEJO" }, { 1: { vpn: "NUEVO" } }), "NUEVO");
  assert.equal(getRowVpn({ sku: "2" }, { 2: { vpn: "" } }), "");
  assert.equal(getRowVpn({}, undefined), "");
});

test("getUniqueSkus quita vacíos y repetidos", () => {
  assert.deepEqual(getUniqueSkus([{ sku: "1" }, { sku: " 1" }, { sku: "" }, {}, { sku: 2 }]), ["1", "2"]);
});
