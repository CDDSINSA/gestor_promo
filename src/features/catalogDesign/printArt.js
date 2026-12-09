// Impresión del arte de una hoja (solo el arte: sin marcas, barras ni paneles).
// Se usa un iframe oculto para no abrir ventanas nuevas ni salir del visor.

const CLEANUP_DELAY_MS = 60000;

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function createHiddenFrame() {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0", visibility: "hidden" });
  document.body.appendChild(frame);
  return frame;
}

function scheduleCleanup(frame, objectUrl = "") {
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    frame.remove();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };
  try { frame.contentWindow?.addEventListener("afterprint", () => window.setTimeout(cleanup, 500)); } catch { /* sin acceso: queda el temporizador */ }
  window.setTimeout(cleanup, CLEANUP_DELAY_MS);
}

function waitForFrameLoad(frame) {
  return new Promise((resolve, reject) => {
    frame.onload = () => resolve();
    frame.onerror = () => reject(new Error("No se pudo preparar la impresión."));
  });
}

async function printImage(url, title) {
  const frame = createHiddenFrame();
  const loaded = waitForFrameLoad(frame);
  frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
    @page { margin: 8mm; }
    html, body { margin: 0; padding: 0; height: 100%; background: #fff; }
    body { display: flex; align-items: center; justify-content: center; }
    img { display: block; max-width: 100%; max-height: 100vh; object-fit: contain; }
  </style></head><body><img alt="" src="${escapeHtml(url)}"></body></html>`;
  try {
    await loaded;
    const img = frame.contentDocument.querySelector("img");
    if (!img.complete) {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error("No se pudo cargar el arte para imprimir."));
      });
    }
    if (!img.naturalWidth) throw new Error("No se pudo cargar el arte para imprimir.");
    frame.contentWindow.focus();
    frame.contentWindow.print();
    scheduleCleanup(frame);
  } catch (error) {
    frame.remove();
    throw error;
  }
}

async function printPdf(url) {
  // El enlace firmado es de otro dominio: se descarga como blob para poder imprimir desde el iframe.
  let objectUrl = "";
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
  } catch {
    // Respaldo: abrir el PDF en otra pestaña para imprimirlo con el visor del navegador.
    const win = window.open(url, "_blank");
    if (win) win.opener = null;
    if (!win) throw new Error("No se pudo abrir el PDF para imprimir. Permita ventanas emergentes e intente de nuevo.");
    return;
  }
  const frame = createHiddenFrame();
  const loaded = waitForFrameLoad(frame);
  frame.src = objectUrl;
  await loaded;
  // El visor de PDF del navegador necesita un instante para quedar listo tras el evento load.
  await new Promise((resolve) => window.setTimeout(resolve, 300));
  try {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    scheduleCleanup(frame, objectUrl);
  } catch {
    frame.remove();
    window.open(objectUrl, "_blank");
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), CLEANUP_DELAY_MS);
  }
}

export async function printDesignArt({ url, isPdf = false, title = "Arte de la hoja" }) {
  if (!url) throw new Error("La hoja no tiene arte para imprimir.");
  if (isPdf) return printPdf(url);
  return printImage(url, title);
}
