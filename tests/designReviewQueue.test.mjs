import test from "node:test";
import assert from "node:assert/strict";
import { findNextPending, getApprovalState, hasMeaningfulText, pageNeedsAttention } from "../src/features/catalogDesign/designReviewQueue.js";

const page = (id, extra = {}) => ({ id, estado: "en_revision", archivo_path: `${id}.png`, comprador_ids: ["b1"], compradores: [{ comprador_id: "b1", estado_revision: "pendiente" }], disenador_id: "d1", ...extra });

test("comprador: solo sus hojas en revisión, con arte y sin su decisión", () => {
  const ctx = { role: "buyer", currentBuyerId: "b1" };
  assert.equal(pageNeedsAttention(page("a"), ctx), true);
  assert.equal(pageNeedsAttention(page("a", { archivo_path: "" }), ctx), false);
  assert.equal(pageNeedsAttention(page("a", { estado: "en_diseno" }), ctx), false);
  assert.equal(pageNeedsAttention(page("a", { comprador_ids: ["b2"], compradores: [] }), ctx), false);
  assert.equal(pageNeedsAttention(page("a", { compradores: [{ comprador_id: "b1", estado_revision: "aprobada" }] }), ctx), false);
});

test("diseñador: sus hojas en ajustes o con observaciones abiertas", () => {
  assert.equal(pageNeedsAttention(page("a", { estado: "ajustes" }), { role: "designer", currentUserId: "d1" }), true);
  assert.equal(pageNeedsAttention(page("a"), { role: "designer", currentUserId: "d1", openComments: 2 }), true);
  assert.equal(pageNeedsAttention(page("a"), { role: "designer", currentUserId: "d1" }), false);
  assert.equal(pageNeedsAttention(page("a", { estado: "ajustes", disenador_id: "d2" }), { role: "designer", currentUserId: "d1" }), false);
});

test("siguiente pendiente da la vuelta y omite la actual", () => {
  const pages = [page("1"), page("2", { estado: "aprobada" }), page("3"), page("4", { estado: "aprobada" })];
  const pending = (p) => p.estado === "en_revision";
  assert.equal(findNextPending(pages, "1", pending).id, "3");
  assert.equal(findNextPending(pages, "3", pending).id, "1");
  assert.equal(findNextPending([page("1")], "1", pending), null);
});

test("aprobación bloqueada sin arte, ya aprobada o ya aprobada por el comprador", () => {
  assert.equal(getApprovalState(page("a")).canApprove, true);
  assert.equal(getApprovalState(page("a", { archivo_path: "" })).canApprove, false);
  assert.deepEqual(getApprovalState(page("a", { estado: "lista_consolidar" })).approved, true);
  const shared = page("a", { comprador_ids: ["b1", "b2"], compradores: [{ comprador_id: "b1", estado_revision: "aprobada" }, { comprador_id: "b2", estado_revision: "pendiente" }] });
  assert.equal(getApprovalState(shared, { isBuyer: true, currentBuyerId: "b1" }).canApprove, false);
  assert.equal(getApprovalState(shared, { isBuyer: true, currentBuyerId: "b2" }).canApprove, true);
});

test("el prefijo de plantilla no cuenta como explicación", () => {
  assert.equal(hasMeaningfulText("Requiere ajuste: "), false);
  assert.equal(hasMeaningfulText("Requiere ajuste: el precio"), true);
  assert.equal(hasMeaningfulText("  "), false);
});
