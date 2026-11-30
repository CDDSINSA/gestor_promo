import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, FileText, ImageIcon, Images, Loader2, RotateCcw, Upload, X } from "lucide-react";
import { Button } from "../../components/ui";
import { classNames } from "../../utils/common";
import { isPdfFile } from "../../services/supabase/catalogDesign";
import { BULK_ITEM_STATUS, BULK_STATUS_LABELS, buildBulkUploadPlan } from "./bulkArtUpload";
import { PAGE_IMAGE_ACCEPT, formatBytes, getPageImageError } from "./UploadConfirmModal";
import { renderPdfPreview } from "./pdfRender";
import useDialogFocus from "./useDialogFocus";

const NAME_EXAMPLES = ["p1", "pag_2", "pagina 3", "paguina_4"];

// Carga varios artes a la vez. La página sale del nombre del archivo y se puede corregir a mano.
// Cada archivo usa la misma carga que "Subir arte": nueva versión y la página pasa a revisión.
// openCommentCountByPageId: comentarios sin resolver por página; se avisa antes de enviarlas a revisión.
export default function BulkUploadModal({ initialFiles = [], pages = [], canUploadPage, onUploadItem, onFinish, onClose, openCommentCountByPageId = {} }) {
  const [files, setFiles] = useState(() => [...initialFiles]);
  const [overrides, setOverrides] = useState({});
  const [progress, setProgress] = useState({});
  const [phase, setPhase] = useState("review");
  const [isDragging, setIsDragging] = useState(false);
  const [batch, setBatch] = useState({ total: 0, processed: 0 });
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const isUploading = phase === "uploading";
  useDialogFocus(dialogRef);

  const plan = useMemo(() => buildBulkUploadPlan(files, pages, {
    canUploadPage,
    getFileError: getPageImageError,
    overrides,
  }), [files, pages, canUploadPage, overrides]);

  // Orden fijo de las filas: se calcula al agregar o quitar archivos, no al corregir una página,
  // para que la fila no salte de lugar mientras el usuario la edita.
  const [order, setOrder] = useState([]);
  useEffect(() => {
    setOrder(plan.map((item) => item.index));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);
  const planByIndex = useMemo(() => new Map(plan.map((item) => [item.index, item])), [plan]);
  const orderedPlan = order.length === plan.length ? order.map((index) => planByIndex.get(index)).filter(Boolean) : plan;
  const usedPageIds = useMemo(() => new Map(plan
    .filter((item) => item.status === BULK_ITEM_STATUS.READY)
    .map((item) => [item.page.id, item.index])), [plan]);

  const readyItems = plan.filter((item) => item.status === BULK_ITEM_STATUS.READY && progress[item.index]?.state !== "done");
  const attentionCount = plan.filter((item) => item.status !== BULK_ITEM_STATUS.READY).length;
  const doneCount = plan.filter((item) => progress[item.index]?.state === "done").length;
  const failedCount = plan.filter((item) => progress[item.index]?.state === "error").length;
  const freshItems = readyItems.filter((item) => !progress[item.index]);
  const openCommentPages = freshItems.filter((item) => (openCommentCountByPageId[item.page?.id] || 0) > 0).length;
  const failedItems = readyItems.filter((item) => progress[item.index]?.state === "error");
  const uploadablePages = useMemo(() => pages
    .filter((page) => canUploadPage(page))
    .sort((a, b) => Number(a.numero_pagina) - Number(b.numero_pagina)), [pages, canUploadPage]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !isUploading) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, isUploading]);

  // Avisa si se intenta cerrar la pestaña con la carga a medias.
  useEffect(() => {
    if (!isUploading) return undefined;
    const handleBeforeUnload = (event) => event.preventDefault();
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isUploading]);

  const addFiles = (list) => {
    const incoming = Array.from(list || []);
    if (!incoming.length) return;
    setFiles((current) => {
      const known = new Set(current.map((file) => `${file.name}|${file.size}|${file.lastModified}`));
      return [...current, ...incoming.filter((file) => !known.has(`${file.name}|${file.size}|${file.lastModified}`))];
    });
    setPhase("review");
  };

  const removeFile = (index) => {
    if (isUploading) return;
    setFiles((current) => current.filter((_, position) => position !== index));
    // Los índices cambian al quitar un archivo: se reacomodan las correcciones y el avance.
    const shift = (map) => Object.fromEntries(Object.entries(map)
      .filter(([key]) => Number(key) !== index)
      .map(([key, value]) => [Number(key) > index ? Number(key) - 1 : Number(key), value]));
    setOverrides(shift);
    setProgress(shift);
  };

  const setPageOverride = (index, value) => {
    setOverrides((current) => ({ ...current, [index]: value ? Number(value) : 0 }));
    setProgress((current) => {
      if (current[index]?.state !== "error") return current;
      const next = { ...current };
      delete next[index];
      return next;
    });
  };

  const startUpload = async (items) => {
    if (!items.length || isUploading) return;
    setPhase("uploading");
    setBatch({ total: items.length, processed: 0 });
    setProgress((current) => {
      const next = { ...current };
      items.forEach((item) => { next[item.index] = { state: "queued" }; });
      return next;
    });
    const uploaded = [];
    for (const item of items) {
      setProgress((current) => ({ ...current, [item.index]: { state: "uploading" } }));
      try {
        let preview = null;
        let note = "";
        if (isPdfFile(item.file)) {
          let rendered;
          try {
            rendered = await renderPdfPreview(item.file);
          } catch {
            throw new Error("No se pudo leer el PDF. Verifique que no esté dañado ni protegido.");
          }
          preview = rendered.blob;
          if (rendered.pageCount > 1) note = `PDF de ${rendered.pageCount} páginas: se muestra la primera.`;
        }
        const result = await onUploadItem(item.page, item.file, preview);
        uploaded.push({ page: item.page, result });
        setProgress((current) => ({ ...current, [item.index]: { state: "done", version: result?.versionNumber, note } }));
      } catch (error) {
        setProgress((current) => ({ ...current, [item.index]: { state: "error", message: error?.message || "No se pudo subir." } }));
      }
      setBatch((current) => ({ ...current, processed: current.processed + 1 }));
    }
    await onFinish(uploaded);
    setPhase("finished");
  };

  const retryFailed = () => startUpload(failedItems);

  const handleDrop = (event) => {
    event.preventDefault();
    setIsDragging(false);
    if (!isUploading) addFiles(event.dataTransfer?.files);
  };

  const renderStatus = (item) => {
    const run = progress[item.index];
    if (run?.state === "queued") return <span className="catalog-design-bulk-status is-muted">En cola</span>;
    if (run?.state === "uploading") return <span className="catalog-design-bulk-status is-progress"><Loader2 size={13} className="catalog-design-spin" aria-hidden="true"/> Subiendo...</span>;
    if (run?.state === "done") return (
      <>
        <span className="catalog-design-bulk-status is-ok"><CheckCircle2 size={13} aria-hidden="true"/> Subida{run.version ? ` como v${run.version}` : ""}</span>
        {run.note && <small className="catalog-design-bulk-manual">{run.note}</small>}
      </>
    );
    if (run?.state === "error") return <span className="catalog-design-bulk-status is-error" title={run.message}><AlertCircle size={13} aria-hidden="true"/> {run.message}</span>;
    if (item.status === BULK_ITEM_STATUS.READY) {
      const nextVersion = item.page.archivo_path ? (Number(item.page.version_actual) || 1) + 1 : 1;
      const openComments = openCommentCountByPageId[item.page.id] || 0;
      return (
        <>
          <span className="catalog-design-bulk-status is-ready">Lista · se subirá como v{nextVersion}</span>
          {openComments > 0 && (
            <small className="catalog-design-bulk-open-comments">
              <AlertCircle size={12} aria-hidden="true"/> {openComments} comentario{openComments === 1 ? "" : "s"} sin resolver
            </small>
          )}
        </>
      );
    }
    const label = item.status === BULK_ITEM_STATUS.INVALID
      ? item.error
      : item.status === BULK_ITEM_STATUS.DUPLICATE && item.duplicateOf
        ? `La página ya la usa ${item.duplicateOf}`
        : BULK_STATUS_LABELS[item.status];
    return <span className="catalog-design-bulk-status is-warning"><AlertCircle size={13} aria-hidden="true"/> {label}</span>;
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={() => !isUploading && onClose()}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="modal-card catalog-design-bulk-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="catalog-design-bulk-title"
        onClick={(event) => event.stopPropagation()}
        onDragOver={(event) => { event.preventDefault(); if (!isUploading) setIsDragging(true); }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setIsDragging(false); }}
        onDrop={handleDrop}
      >
        <div className="modal-head">
          <div>
            <h2 id="catalog-design-bulk-title">Carga masiva de artes</h2>
            <p>Cada archivo se sube como nueva versión de su página y la página pasa a revisión.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={isUploading} aria-label="Cerrar">
            <X size={18}/>
          </button>
        </div>

        <div className="modal-body catalog-design-bulk-body">
          <div
            className={classNames("catalog-design-bulk-dropzone", files.length > 0 && "is-compact", isDragging && "is-dragging")}
          >
            <Images size={files.length ? 18 : 30} aria-hidden="true"/>
            <div>
              <strong>{files.length ? "Agregar más archivos" : "Arrastre aquí los artes del proyecto"}</strong>
              <span>
                JPG o PNG hasta 10 MB, PDF hasta 50 MB. La página se toma del nombre:{" "}
                {NAME_EXAMPLES.map((example, position) => (
                  <React.Fragment key={example}>{position ? ", " : ""}<code>{example}</code></React.Fragment>
                ))}.
              </span>
            </div>
            <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={isUploading}>
              <Upload size={15}/> Seleccionar archivos
            </Button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={PAGE_IMAGE_ACCEPT}
              onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }}
              hidden
            />
          </div>

          {files.length > 0 && (
            <>
              <div className="catalog-design-bulk-summary" role="status" aria-live="polite">
                {phase === "review" ? (
                  <>
                    <span className="catalog-design-bulk-chip is-ready">{readyItems.length} lista{readyItems.length === 1 ? "" : "s"}</span>
                    {attentionCount > 0 && <span className="catalog-design-bulk-chip is-warning">{attentionCount} requiere{attentionCount === 1 ? "" : "n"} atención</span>}
                    {openCommentPages > 0 && <span className="catalog-design-bulk-chip is-warning">{openCommentPages} página{openCommentPages === 1 ? "" : "s"} con comentarios sin resolver</span>}
                    {attentionCount > 0 && <span className="catalog-design-bulk-hint">Corrija la página en la lista o quite el archivo. Los que no estén listos no se suben.</span>}
                  </>
                ) : (
                  <>
                    <span className="catalog-design-bulk-chip is-ready">{doneCount} subida{doneCount === 1 ? "" : "s"}</span>
                    {failedCount > 0 && <span className="catalog-design-bulk-chip is-error">{failedCount} con error</span>}
                    {!isUploading && attentionCount > 0 && <span className="catalog-design-bulk-chip is-warning">{attentionCount} sin subir</span>}
                    {isUploading && <span className="catalog-design-bulk-hint">Subiendo {Math.min(batch.processed + 1, batch.total)} de {batch.total}. No cierre esta ventana.</span>}
                  </>
                )}
              </div>
              {isUploading && (
                <div className="catalog-design-bulk-progress" aria-hidden="true">
                  <span style={{ width: `${batch.total ? Math.round((batch.processed / batch.total) * 100) : 0}%` }}/>
                </div>
              )}

              <div className="catalog-design-bulk-table-wrap">
                <table className="catalog-design-bulk-table">
                  <thead>
                    <tr>
                      <th>Archivo</th>
                      <th>Página</th>
                      <th>Estado</th>
                      <th><span className="catalog-design-sr-only">Quitar</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderedPlan.map((item) => {
                      const run = progress[item.index];
                      const locked = isUploading || run?.state === "done";
                      const FileIcon = isPdfFile(item.file) ? FileText : ImageIcon;
                      return (
                        <tr key={`${item.index}-${item.file.name}`} className={classNames(item.status !== BULK_ITEM_STATUS.READY && "needs-attention", run?.state === "done" && "is-done")}>
                          <td>
                            <div className="catalog-design-bulk-file">
                              <FileIcon size={15} aria-hidden="true"/>
                              <span title={item.file.name}>{item.file.name}</span>
                              <small>{formatBytes(item.file.size)}</small>
                            </div>
                          </td>
                          <td>
                            <select
                              value={item.pageNumber && item.page ? String(item.pageNumber) : ""}
                              onChange={(event) => setPageOverride(item.index, event.target.value)}
                              disabled={locked || item.status === BULK_ITEM_STATUS.INVALID}
                              aria-label={`Página para ${item.file.name}`}
                            >
                              <option value="">{item.pageNumber && !item.page ? `Pág. ${item.pageNumber} (no existe)` : "Elegir página"}</option>
                              {uploadablePages.map((page) => {
                                const usedBy = usedPageIds.get(page.id);
                                const takenByOther = usedBy !== undefined && usedBy !== item.index;
                                return (
                                  <option key={page.id} value={String(page.numero_pagina)}>
                                    Pág. {page.numero_pagina}{page.titulo_pagina ? ` · ${page.titulo_pagina}` : ""}{takenByOther ? " (ya asignada)" : ""}
                                  </option>
                                );
                              })}
                            </select>
                            {item.manual && <small className="catalog-design-bulk-manual">Asignada a mano</small>}
                          </td>
                          <td>{renderStatus(item)}</td>
                          <td>
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => removeFile(item.index)}
                              disabled={locked}
                              aria-label={`Quitar ${item.file.name}`}
                              title="Quitar de la carga"
                            >
                              <X size={15}/>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={onClose} disabled={isUploading}>
            {phase === "finished" ? "Cerrar" : "Cancelar"}
          </Button>
          {!isUploading && failedItems.length > 0 && (
            <Button type="button" variant="outline" onClick={retryFailed}>
              <RotateCcw size={15}/> Reintentar con error ({failedItems.length})
            </Button>
          )}
          {(phase === "review" || freshItems.length > 0 || isUploading) && (
            <Button type="button" onClick={() => startUpload(freshItems)} disabled={isUploading || !freshItems.length}>
              <Upload size={15}/> {isUploading ? "Subiendo..." : `Subir ${freshItems.length} arte${freshItems.length === 1 ? "" : "s"}`}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
