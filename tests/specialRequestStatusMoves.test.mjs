import test from "node:test";
import assert from "node:assert/strict";
import { checkStatusMove, getAdjacentStatuses, getDropHint } from "../src/features/specialRequests/statusMoves.js";

const esp = (extra = {}) => ({ actividad_id: "ESP-1", responsable: "", ...extra });
const fid = (extra = {}) => ({ actividad_id: "FID-1", responsable: "Ana", ...extra });

test("solo permite mover un paso a la vez", () => {
  assert.equal(checkStatusMove({ activity: esp(), from: "Nuevo", to: "Aprobado" }).ok, true);
  const skip = checkStatusMove({ activity: esp(), from: "Nuevo", to: "En trabajo" });
  assert.equal(skip.ok, false);
  assert.match(skip.reason, /un paso/);
});

test("misma columna no es un cambio", () => {
  assert.deepEqual(checkStatusMove({ activity: esp(), from: "Aprobado", to: "Aprobado" }), { ok: false, same: true });
});

test("regresar una etapa se permite y se marca como retroceso", () => {
  const result = checkStatusMove({ activity: esp(), from: "En trabajo", to: "Aprobado" });
  assert.equal(result.ok, true);
  assert.equal(result.back, true);
});

test("quien gestiona solicitudes pasa a En trabajo asignando responsable", () => {
  const blocked = checkStatusMove({ activity: esp(), from: "Aprobado", to: "En trabajo", canManageRequests: true });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.needsResponsable, true);
  assert.equal(checkStatusMove({ activity: esp({ responsable: "Ana" }), from: "Aprobado", to: "En trabajo", canManageRequests: true }).ok, true);
  // El Ejecutor (sin gestionar solicitudes) conserva el flujo actual.
  assert.equal(checkStatusMove({ activity: esp(), from: "Aprobado", to: "En trabajo", canManageRequests: false }).ok, true);
});

test("finalizar pide los ID de promo y oferta", () => {
  const result = checkStatusMove({ activity: esp(), from: "En trabajo", to: "Finalizado" });
  assert.equal(result.ok, true);
  assert.equal(result.needsIds, true);
  assert.match(getDropHint(result, "Finalizado"), /ID de promo/);
});

test("la Fidelización finalizada no puede reabrirse (igual que la RPC)", () => {
  const result = checkStatusMove({ activity: fid(), from: "Finalizado", to: "En trabajo" });
  assert.equal(result.ok, false);
  assert.match(result.reason, /no puede reabrirse/);
  assert.equal(checkStatusMove({ activity: esp(), from: "Finalizado", to: "En trabajo" }).ok, true);
});

test("estados vecinos", () => {
  assert.deepEqual(getAdjacentStatuses("Nuevo"), { previous: "", next: "Aprobado" });
  assert.deepEqual(getAdjacentStatuses("Finalizado"), { previous: "En trabajo", next: "" });
});
