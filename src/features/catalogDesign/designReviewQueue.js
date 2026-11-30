import { getBuyerReview, pageHasBuyer } from "./pageBuyers.js";

// Cola de revisión del visor: qué hojas esperan una acción del usuario actual y si puede aprobar.

const APPROVED_STATES = new Set(["aprobada", "lista_consolidar"]);
const ADJUST_STATES = new Set(["ajustes", "rechazada"]);

/**
 * ¿La hoja espera una acción de este usuario?
 * - Comprador: hoja suya, con arte, en revisión y sin su decisión sobre la versión vigente.
 * - Admin / Mercadeo: hoja con arte en revisión.
 * - Diseñador: hoja suya en ajustes o con observaciones abiertas.
 */
export function pageNeedsAttention(page, { role, currentUserId = "", currentBuyerId = "", openComments = 0 } = {}) {
  if (!page) return false;
  const estado = page.estado || "pendiente";
  if (role === "buyer") {
    if (!pageHasBuyer(page, currentBuyerId) || !page.archivo_path || estado !== "en_revision") return false;
    const review = getBuyerReview(page, currentBuyerId);
    return !review || review.estado_revision === "pendiente";
  }
  if (role === "manager") return Boolean(page.archivo_path) && estado === "en_revision";
  if (role === "designer") return page.disenador_id === currentUserId && (ADJUST_STATES.has(estado) || openComments > 0);
  return false;
}

// Siguiente hoja pendiente después de la actual (da la vuelta al final); null si no hay otra.
export function findNextPending(pages, currentId, isPending) {
  if (!pages.length) return null;
  const start = Math.max(0, pages.findIndex((page) => page.id === currentId));
  for (let step = 1; step <= pages.length; step += 1) {
    const page = pages[(start + step) % pages.length];
    if (page.id !== currentId && isPending(page)) return page;
  }
  return null;
}

/**
 * Si se puede aprobar la hoja en la versión vigente. Devuelve { canApprove, approved, reason }.
 */
export function getApprovalState(page, { isBuyer = false, currentBuyerId = "" } = {}) {
  if (!page) return { canApprove: false, approved: false, reason: "Seleccione una página." };
  if (!page.archivo_path) return { canApprove: false, approved: false, reason: "La página aún no tiene arte para aprobar." };
  if (APPROVED_STATES.has(page.estado)) return { canApprove: false, approved: true, reason: "La página ya está aprobada. Si necesita cambios, solicite ajustes." };
  if (isBuyer && (page.comprador_ids || []).length > 1 && getBuyerReview(page, currentBuyerId)?.estado_revision === "aprobada") {
    return { canApprove: false, approved: true, reason: "Usted ya aprobó esta versión; falta la aprobación de otros compradores." };
  }
  return { canApprove: true, approved: false, reason: "" };
}

// El texto de la observación cuenta solo si dice algo más que un prefijo de plantilla.
export function hasMeaningfulText(text) {
  return String(text || "").replace(/^\s*requiere ajuste:\s*/i, "").trim().length > 0;
}
