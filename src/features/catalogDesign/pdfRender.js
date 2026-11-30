// Dibujo de PDF con pdf.js. Se carga solo cuando se abre un PDF (import dinámico),
// así el resto de la app no paga el peso de la librería.

let pdfjsPromise = null;

export function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]).then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    }).catch((error) => {
      pdfjsPromise = null;
      throw error;
    });
  }
  return pdfjsPromise;
}

// Abre un PDF desde una URL firmada o desde un File/Blob local.
export async function openPdfDocument(source) {
  const pdfjs = await loadPdfjs();
  const params = typeof source === "string"
    ? { url: source }
    : { data: new Uint8Array(await source.arrayBuffer()) };
  return pdfjs.getDocument({ ...params, isEvalSupported: false }).promise;
}

// Libera el PDF y su worker. En pdf.js 6 se cierra desde la tarea de carga.
export function closePdfDocument(doc) {
  try {
    const result = doc?.loadingTask?.destroy?.() ?? doc?.destroy?.();
    result?.catch?.(() => {});
  } catch {
    // Cerrar nunca debe romper la pantalla.
  }
}

// Límite de píxeles del lienzo para no agotar memoria con zoom alto (≈ 4096 × 4096).
export const MAX_CANVAS_PIXELS = 16_777_216;

export function getRenderScale(baseWidth, baseHeight, targetCssWidth, pixelRatio = 1) {
  if (!baseWidth || !baseHeight || !targetCssWidth) return 0;
  let scale = (targetCssWidth / baseWidth) * Math.max(1, pixelRatio || 1);
  const pixels = baseWidth * scale * baseHeight * scale;
  if (pixels > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
  return scale;
}

// Dibuja una página en un lienzo con el ancho CSS indicado. Devuelve la tarea para poder cancelarla.
export function renderPdfPage(page, canvas, targetCssWidth, pixelRatio = 1) {
  const base = page.getViewport({ scale: 1 });
  const scale = getRenderScale(base.width, base.height, targetCssWidth, pixelRatio);
  const viewport = page.getViewport({ scale });
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  canvas.dataset.aspect = String(base.height / base.width);
  return page.render({ canvas, viewport });
}

// Genera una imagen PNG de la primera página (miniatura y vista previa antes de subir).
export async function renderPdfPreview(file, maxWidth = 1200) {
  const doc = await openPdfDocument(file);
  try {
    const page = await doc.getPage(1);
    const canvas = document.createElement("canvas");
    await renderPdfPage(page, canvas, maxWidth, 1).promise;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("No se pudo generar la vista previa del PDF.");
    return { blob, pageCount: doc.numPages };
  } finally {
    closePdfDocument(doc);
  }
}
