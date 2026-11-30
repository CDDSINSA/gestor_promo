// Carga masiva de artes: cada archivo indica su página en el nombre.
// Ejemplos aceptados: p1, p01, pag_1, pag 1, pág-1, pagina 1, página_01, paguina_1, pg1, page 1, hoja 1, 12.jpg

const PAGE_PREFIX = "(?:paguina|pagina|pagine|page|hoja|pag|pg|p)";
const PAGE_PATTERN = new RegExp(`(?:^|[^a-z])${PAGE_PREFIX}s?[\\s._#-]*(?:n(?:o|um|ro)?[\\s._#-]*)?0*(\\d{1,3})(?!\\d)`, "i");

function stripAccents(value) {
  return String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function baseName(fileName) {
  return stripAccents(fileName).toLowerCase().replace(/\.[a-z0-9]+$/i, "").trim();
}

// Devuelve el número de página que indica el nombre del archivo, o null si no lo encuentra.
export function parsePageNumberFromFileName(fileName) {
  const name = baseName(fileName);
  if (!name) return null;
  const match = PAGE_PATTERN.exec(name);
  if (match) {
    const number = Number(match[1]);
    return number > 0 ? number : null;
  }
  // Nombre que es solo el número: "12", "012".
  if (/^\d{1,3}$/.test(name)) {
    const number = Number(name);
    return number > 0 ? number : null;
  }
  return null;
}

export const BULK_ITEM_STATUS = {
  READY: "ready",
  NO_NUMBER: "no_number",
  NO_PAGE: "no_page",
  NO_PERMISSION: "no_permission",
  INVALID: "invalid",
  DUPLICATE: "duplicate",
};

export const BULK_STATUS_LABELS = {
  ready: "Lista para subir",
  no_number: "Sin número de página en el nombre",
  no_page: "La página no existe en el proyecto",
  no_permission: "No tiene permiso para subir a esa página",
  invalid: "Archivo no válido",
  duplicate: "Otro archivo ya va a esta página",  // se completa con el nombre en la pantalla
};

// Arma el plan de carga. `pages` son las páginas del proyecto; `canUploadPage(page)` decide el permiso;
// `getFileError(file)` valida tipo y tamaño. `overrides` = { [index]: numeroPagina } elegido a mano.
export function buildBulkUploadPlan(files = [], pages = [], { canUploadPage = () => true, getFileError = () => "", overrides = {} } = {}) {
  const pageByNumber = new Map();
  pages.forEach((page) => {
    const number = Number(page?.numero_pagina);
    if (number > 0 && !pageByNumber.has(number)) pageByNumber.set(number, page);
  });

  const items = files.map((file, index) => {
    const detected = parsePageNumberFromFileName(file?.name);
    const override = Number(overrides[index]);
    const pageNumber = override > 0 ? override : detected;
    const page = pageNumber ? pageByNumber.get(pageNumber) || null : null;
    const fileError = getFileError(file);
    let status = BULK_ITEM_STATUS.READY;
    if (fileError) status = BULK_ITEM_STATUS.INVALID;
    else if (!pageNumber) status = BULK_ITEM_STATUS.NO_NUMBER;
    else if (!page) status = BULK_ITEM_STATUS.NO_PAGE;
    else if (!canUploadPage(page)) status = BULK_ITEM_STATUS.NO_PERMISSION;
    return { index, file, detectedPageNumber: detected, pageNumber, page, status, error: fileError, manual: override > 0 };
  });

  // Si dos archivos van a la misma página solo sube uno: gana el asignado a mano y, si no, el primero.
  // El resto queda marcado para corregir, indicando qué archivo ya ocupa la página.
  const taken = new Map();
  [...items.filter((item) => item.manual), ...items.filter((item) => !item.manual)].forEach((item) => {
    if (item.status !== BULK_ITEM_STATUS.READY) return;
    if (taken.has(item.page.id)) {
      item.status = BULK_ITEM_STATUS.DUPLICATE;
      item.duplicateOf = taken.get(item.page.id).file?.name || "";
    } else {
      taken.set(item.page.id, item);
    }
  });

  // Primero los que requieren atención; después los listos, por número de página.
  return items.sort((a, b) => {
    const aReady = a.status === BULK_ITEM_STATUS.READY ? 1 : 0;
    const bReady = b.status === BULK_ITEM_STATUS.READY ? 1 : 0;
    if (aReady !== bReady) return aReady - bReady;
    return (a.pageNumber || 9999) - (b.pageNumber || 9999) || a.index - b.index;
  });
}
