import { SPECIAL_REQUEST_STATUSES } from "../../constants/promoConstants.js";

// Reglas de cambio de estado de Solicitudes especiales.
// Una sola fuente para el tablero (arrastrar), el botón de la tarjeta y el panel de detalle.
// La base valida de nuevo en g_comercial.cambiar_estado_solicitud; esto solo guía al usuario.

export function isFidelizacionRequest(activity) {
  return String(activity?.actividad_id || "").startsWith("FID-") || activity?.subtipo === "FIDELIZACION";
}

export function getAdjacentStatuses(status) {
  const index = SPECIAL_REQUEST_STATUSES.indexOf(status);
  return {
    previous: index > 0 ? SPECIAL_REQUEST_STATUSES[index - 1] : "",
    next: index >= 0 && index < SPECIAL_REQUEST_STATUSES.length - 1 ? SPECIAL_REQUEST_STATUSES[index + 1] : "",
  };
}

/**
 * @returns {{ ok: boolean, same?: boolean, back?: boolean, needsIds?: boolean, needsResponsable?: boolean, reason?: string }}
 */
export function checkStatusMove({ activity, from, to, canManageRequests = false }) {
  const fromIndex = SPECIAL_REQUEST_STATUSES.indexOf(from);
  const toIndex = SPECIAL_REQUEST_STATUSES.indexOf(to);
  if (fromIndex < 0 || toIndex < 0) return { ok: false, reason: "Estado no válido" };
  if (fromIndex === toIndex) return { ok: false, same: true };
  if (Math.abs(toIndex - fromIndex) > 1) return { ok: false, reason: "Avance un paso a la vez" };

  const back = toIndex < fromIndex;
  if (back && from === "Finalizado" && isFidelizacionRequest(activity)) {
    return { ok: false, reason: "La Fidelización aplicada no puede reabrirse" };
  }
  // Quien gestiona solicitudes pasa a En trabajo asignando responsable (la asignación mueve el estado).
  if (!back && to === "En trabajo" && canManageRequests && !activity?.responsable) {
    return { ok: false, needsResponsable: true, reason: "Asigne un responsable; al asignarlo pasa a En trabajo" };
  }
  if (to === "Finalizado") return { ok: true, needsIds: true };
  return { ok: true, back };
}

export function getDropHint(result, to) {
  if (!result || result.same) return "";
  if (!result.ok) return result.reason || "No permitido";
  if (result.needsIds) return "Soltar para finalizar (pedirá ID de promo y oferta)";
  return result.back ? `Soltar para regresar a ${to}` : `Soltar para pasar a ${to}`;
}
