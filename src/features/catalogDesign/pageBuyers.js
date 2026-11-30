// Una página de Diseño puede tener varios compradores (tabla catalogo_pagina_compradores,
// docs/supabase_g_comercial_diseno_varios_compradores.sql). Si la tabla aún no existe,
// la lista sale de la columna comprador_id (un solo comprador), como antes.

export const BUYER_REVIEW_LABELS = {
  pendiente: "Pendiente",
  aprobada: "Aprobó",
  ajustes: "Pidió ajustes",
  rechazada: "Rechazó",
};

// Agrega a cada página `compradores` (filas de la tabla) y `comprador_ids` (en orden).
// buyerRows === null significa que la tabla no está disponible.
export function attachPageBuyers(pages = [], buyerRows = null) {
  if (!Array.isArray(buyerRows)) {
    return pages.map((page) => {
      const ids = page.comprador_id ? [page.comprador_id] : [];
      return { ...page, comprador_ids: ids, compradores: ids.map((id) => ({ pagina_id: page.id, comprador_id: id, estado_revision: "pendiente" })) };
    });
  }
  const byPage = new Map();
  buyerRows.forEach((row) => {
    if (!row?.pagina_id || !row?.comprador_id) return;
    if (!byPage.has(row.pagina_id)) byPage.set(row.pagina_id, []);
    byPage.get(row.pagina_id).push(row);
  });
  return pages.map((page) => {
    const rows = (byPage.get(page.id) || []).slice().sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0));
    return { ...page, compradores: rows, comprador_ids: rows.map((row) => row.comprador_id) };
  });
}

export function getPageBuyerIds(page) {
  if (!page) return [];
  if (Array.isArray(page.comprador_ids)) return page.comprador_ids;
  return page.comprador_id ? [page.comprador_id] : [];
}

export function pageHasBuyer(page, buyerId) {
  return Boolean(buyerId) && getPageBuyerIds(page).includes(buyerId);
}

export function getBuyerReview(page, buyerId) {
  return (page?.compradores || []).find((row) => row.comprador_id === buyerId) || null;
}

// "2 de 3 aprobaron" para páginas con más de un comprador.
export function summarizeBuyerReviews(page) {
  const rows = page?.compradores || [];
  const approved = rows.filter((row) => row.estado_revision === "aprobada").length;
  return { total: rows.length, approved, pending: rows.filter((row) => row.estado_revision === "pendiente").length };
}

export function getBuyerNames(page, buyerById = {}, emptyLabel = "Sin asignar") {
  const names = getPageBuyerIds(page).map((id) => buyerById[id]?.comprador || "Comprador no disponible");
  return names.length ? names.join(", ") : emptyLabel;
}

// Nombre de archivo para descargar el arte de una página.
export function buildPageDownloadName(page, project, versionNumber, path) {
  const ext = (String(path || "").split("?")[0].match(/\.([a-z0-9]+)$/i)?.[1] || "png").toLowerCase();
  const clean = (value) => String(value || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  const base = [clean(project?.nombre_proyecto || project?.catalogo_id) || "catalogo", `pag${page?.numero_pagina || ""}`, versionNumber ? `v${versionNumber}` : ""]
    .filter(Boolean).join("_");
  return `${base}.${ext}`;
}
