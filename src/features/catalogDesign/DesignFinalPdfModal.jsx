import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, ArrowUpRight, FileText, LayoutGrid, MessageSquare, RefreshCw, Rows3, Upload, X } from "lucide-react";
import { Button } from "../../components/ui";
import { classNames } from "../../utils/common";
import { CATALOG_DESIGN_FINAL_BUCKET, FINAL_PDF_MAX_BYTES, getCatalogDesignSignedUrl, isPdfFile } from "../../services/supabase/catalogDesign";
import { PAGE_STATES, StateBadge, formatDate, getPageStateLabel, getUserLabel } from "./designPresentation";
import PdfPageCanvas from "./PdfPageCanvas";
import usePdfDocument from "./usePdfDocument";
import { formatBytes } from "./UploadConfirmModal";
import useDialogFocus from "./useDialogFocus";

const APPROVED_STATES = new Set(["aprobada", "lista_consolidar"]);
const FILTERS = [
  { id: "all", label: "Todas" },
  { id: "pending", label: "Sin aprobar" },
  { id: "approved", label: "Aprobadas" },
];
const FINAL_PDF_MAX_MB = Math.round(FINAL_PDF_MAX_BYTES / (1024 * 1024));

function stateClass(state) {
  return `state-${String(state || "pendiente").toLowerCase().replace(/_/g, "-")}`;
}

// Hoja del PDF consolidado con la marca del estado de la página del proyecto que le corresponde.
// La correspondencia es por orden: hoja 1 = página 1.
function FinalPdfSheet({ doc, sheetNumber, page, pendingCount, onGoToPage }) {
  const [renderState, setRenderState] = useState("loading");
  const state = page?.estado || "";
  return (
    <figure className={classNames("catalog-design-final-sheet", page ? stateClass(state) : "is-unmatched")}>
      <figcaption className="catalog-design-final-sheet-head">
        <span className="catalog-design-final-sheet-num">Hoja {sheetNumber}</span>
        {page ? <StateBadge state={state || "pendiente"}/> : <span className="catalog-design-final-sheet-nomatch">Sin página en el proyecto</span>}
      </figcaption>
      <div className="catalog-design-final-sheet-canvas">
        <PdfPageCanvas doc={doc} pageNumber={sheetNumber} lazy alt={`Hoja ${sheetNumber} del PDF consolidado`} onState={setRenderState}/>
        {renderState !== "ready" && (
          <div className="catalog-design-final-sheet-placeholder" aria-hidden="true">
            {renderState === "error" ? <AlertCircle size={18}/> : <RefreshCw size={18} className="catalog-design-spin"/>}
          </div>
        )}
      </div>
      {page && (
        <div className="catalog-design-final-sheet-foot">
          <span className="catalog-design-final-sheet-title" title={page.titulo_pagina || ""}>
            Pág. {page.numero_pagina}{page.titulo_pagina ? ` · ${page.titulo_pagina}` : ""}
          </span>
          {pendingCount > 0 && (
            <span className="catalog-design-filmstrip-comment-pill is-pending" title={`${pendingCount} observaciones pendientes`}>
              <MessageSquare size={12} aria-hidden="true"/> {pendingCount}
            </span>
          )}
          {onGoToPage && (
            <button type="button" className="catalog-design-link-btn" onClick={() => onGoToPage(page)} title={`Abrir la página ${page.numero_pagina} en el visor`}>
              Ver en visor <ArrowUpRight size={13} aria-hidden="true"/>
            </button>
          )}
        </div>
      )}
    </figure>
  );
}

// PDF consolidado del proyecto: cada hoja lleva la marca del estado de su página.
// ADMIN y Mercadeo pueden subirlo o reemplazarlo desde aquí.
// `embedded`: se muestra dentro de la pestaña "Catálogo consolidado" en lugar de como popup.
export default function DesignFinalPdfModal({
  embedded = false,
  project,
  finalRecord,
  pages = [],
  pendingCommentCountByPageId = {},
  connection,
  canUploadFinal = false,
  canOpenPage = () => true,
  onGoToPage,
  onUpload,
  userById = {},
  onClose,
}) {
  const [signed, setSigned] = useState({ url: "", error: "", loading: false });
  const [signRetry, setSignRetry] = useState(0);
  const [filter, setFilter] = useState("all");
  const [layout, setLayout] = useState("grid");
  const [pendingFile, setPendingFile] = useState(null);
  const [uploadError, setUploadError] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const confirmButtonRef = useRef(null);
  useDialogFocus(dialogRef, !embedded);
  const pdfPath = finalRecord?.pdf_path || "";
  const version = finalRecord?.fecha_consolidacion || finalRecord?.fecha_creacion || "";

  useEffect(() => {
    let cancelled = false;
    if (!pdfPath) {
      setSigned({ url: "", error: "", loading: false });
      return undefined;
    }
    setSigned({ url: "", error: "", loading: true });
    getCatalogDesignSignedUrl(connection, CATALOG_DESIGN_FINAL_BUCKET, pdfPath, 3600)
      .then((url) => { if (!cancelled) setSigned({ url, error: url ? "" : "No se recibió el enlace del PDF.", loading: false }); })
      .catch(() => { if (!cancelled) setSigned({ url: "", error: "No se pudo obtener el PDF. Revise la conexión o sus permisos.", loading: false }); });
    return () => { cancelled = true; };
  }, [connection, pdfPath, version, signRetry]);

  // El archivo se reemplaza en la misma ruta: la fecha de consolidación distingue cada carga.
  const { doc, status: docStatus, retry: retryDoc } = usePdfDocument(signed.url, `${pdfPath}|${version}`);
  const sheetCount = doc?.numPages || 0;

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key !== "Escape" || isUploading) return;
      if (pendingFile) setPendingFile(null);
      else if (!embedded) onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, isUploading, pendingFile, embedded]);

  const pageByNumber = useMemo(() => new Map(pages.map((page) => [Number(page.numero_pagina), page])), [pages]);
  const projectPageCount = useMemo(() => pages.reduce((max, page) => Math.max(max, Number(page.numero_pagina) || 0), 0), [pages]);

  const sheets = useMemo(() => Array.from({ length: sheetCount }, (_, index) => {
    const sheetNumber = index + 1;
    return { sheetNumber, page: pageByNumber.get(sheetNumber) || null };
  }), [sheetCount, pageByNumber]);

  const stateCounts = useMemo(() => sheets.reduce((acc, sheet) => {
    if (sheet.page) acc[sheet.page.estado || "pendiente"] = (acc[sheet.page.estado || "pendiente"] || 0) + 1;
    return acc;
  }, {}), [sheets]);
  const approvedCount = sheets.filter((sheet) => APPROVED_STATES.has(sheet.page?.estado)).length;
  const notApprovedCount = sheets.filter((sheet) => sheet.page && !APPROVED_STATES.has(sheet.page.estado)).length;

  const visibleSheets = sheets.filter((sheet) => {
    if (filter === "approved") return APPROVED_STATES.has(sheet.page?.estado);
    if (filter === "pending") return sheet.page && !APPROVED_STATES.has(sheet.page.estado);
    return true;
  });
  const filterCounts = { all: sheets.length, pending: notApprovedCount, approved: approvedCount };
  const projectNotApprovedCount = pages.filter((page) => !APPROVED_STATES.has(page.estado)).length;

  const chooseFile = (file) => {
    setUploadError("");
    if (!file) return;
    if (!isPdfFile(file)) {
      setUploadError("Seleccione un archivo PDF.");
      return;
    }
    if (file.size > FINAL_PDF_MAX_BYTES) {
      setUploadError(`El PDF pesa ${formatBytes(file.size)}. El máximo es ${FINAL_PDF_MAX_MB} MB.`);
      return;
    }
    setPendingFile(file);
    // El foco pasa a la confirmación para que el reemplazo no quede fuera de vista.
    window.setTimeout(() => confirmButtonRef.current?.focus(), 0);
  };

  const confirmUpload = async () => {
    if (!pendingFile || isUploading) return;
    setIsUploading(true);
    setUploadError("");
    const ok = await onUpload(pendingFile);
    setIsUploading(false);
    if (ok) setPendingFile(null);
    else setUploadError("No se pudo subir el PDF. Revise el mensaje en pantalla e intente de nuevo.");
  };

  const consolidatedBy = finalRecord?.consolidado_por ? userById[finalRecord.consolidado_por] : null;
  const subtitle = pdfPath
    ? [
      `Cargado ${formatDate(finalRecord?.fecha_consolidacion || finalRecord?.fecha_creacion) || "sin fecha"}`,
      consolidatedBy ? `por ${getUserLabel(consolidatedBy)}` : "",
      sheetCount ? `${sheetCount} hoja${sheetCount === 1 ? "" : "s"}` : "",
    ].filter(Boolean).join(" · ")
    : "Aún no se ha cargado el PDF consolidado de este proyecto.";
  const countMismatch = Boolean(sheetCount && projectPageCount && sheetCount !== projectPageCount);
  const isLoadingPdf = Boolean(pdfPath) && !signed.error && docStatus !== "error" && !doc;
  const loadFailed = Boolean(signed.error) || docStatus === "error";

  const content = (
    <>
        <div className="modal-head">
          <div>
            <h2 id="catalog-design-final-title">{embedded ? "PDF consolidado" : `PDF consolidado · ${project?.nombre_proyecto || "Proyecto"}`}</h2>
            <p>{subtitle}</p>
          </div>
          <div className="catalog-design-final-head-actions">
            {canUploadFinal && (
              <>
                <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={isUploading}>
                  <Upload size={15}/> {pdfPath ? "Reemplazar PDF" : "Subir PDF"}
                </Button>
                <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden onChange={(event) => { chooseFile(event.target.files?.[0]); event.target.value = ""; }}/>
              </>
            )}
            {!embedded && (
              <button type="button" className="icon-btn" onClick={onClose} disabled={isUploading} aria-label="Cerrar">
                <X size={18}/>
              </button>
            )}
          </div>
        </div>

        {(pendingFile || uploadError) && (
          <div className={classNames("catalog-design-final-confirm", uploadError && !pendingFile && "is-error")} role={uploadError ? "alert" : "status"}>
            {pendingFile ? (
              <>
                <AlertTriangle size={16} aria-hidden="true"/>
                <span>
                  {pdfPath ? "Se reemplazará el PDF consolidado actual por " : "Se cargará "}
                  <strong>{pendingFile.name}</strong> ({formatBytes(pendingFile.size)}). El proyecto pasará a estado <strong>Consolidado</strong>.
                  {projectNotApprovedCount > 0 && ` Hay ${projectNotApprovedCount} página${projectNotApprovedCount === 1 ? "" : "s"} sin aprobar.`}
                  {uploadError && <em className="catalog-design-final-confirm-error"> {uploadError}</em>}
                </span>
                <div className="catalog-design-final-confirm-actions">
                  <Button type="button" variant="outline" onClick={() => { setPendingFile(null); setUploadError(""); }} disabled={isUploading}>Cancelar</Button>
                  <Button ref={confirmButtonRef} type="button" onClick={confirmUpload} disabled={isUploading}>
                    {isUploading ? <><RefreshCw size={15} className="catalog-design-spin"/> Subiendo...</> : <><Upload size={15}/> {pdfPath ? "Reemplazar" : "Subir"}</>}
                  </Button>
                </div>
              </>
            ) : (
              <><AlertCircle size={16} aria-hidden="true"/><span>{uploadError}</span></>
            )}
          </div>
        )}

        {doc && (
          <div className="catalog-design-final-toolbar">
            <div className="catalog-design-final-filters" role="group" aria-label="Filtrar hojas">
              {FILTERS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={classNames("catalog-design-final-filter", filter === option.id && "active")}
                  aria-pressed={filter === option.id}
                  onClick={() => setFilter(option.id)}
                >
                  {option.label} <span>{filterCounts[option.id]}</span>
                </button>
              ))}
            </div>
            <div className="catalog-design-final-legend" role="group" aria-label="Hojas por estado">
              {PAGE_STATES.filter((state) => stateCounts[state]).map((state) => (
                <span key={state} className={classNames("catalog-design-final-legend-item", stateClass(state))} title={getPageStateLabel(state)}>
                  <i aria-hidden="true"/> {getPageStateLabel(state)} {stateCounts[state]}
                </span>
              ))}
            </div>
            <div className="catalog-design-final-layout" role="group" aria-label="Tamaño de las hojas">
              <button type="button" className={classNames("catalog-design-tool-btn", layout === "grid" && "selected")} aria-pressed={layout === "grid"} onClick={() => setLayout("grid")} title="Cuadrícula" aria-label="Cuadrícula">
                <LayoutGrid size={15} aria-hidden="true"/>
              </button>
              <button type="button" className={classNames("catalog-design-tool-btn", layout === "large" && "selected")} aria-pressed={layout === "large"} onClick={() => setLayout("large")} title="Hojas grandes" aria-label="Hojas grandes">
                <Rows3 size={15} aria-hidden="true"/>
              </button>
            </div>
          </div>
        )}

        <div className="catalog-design-final-body">
          {countMismatch && (
            <div className="catalog-design-upload-warning" role="note">
              <AlertTriangle size={16} aria-hidden="true"/>
              <span>El PDF tiene {sheetCount} hojas y el proyecto {projectPageCount} páginas. Las marcas se asignan por orden: hoja 1 = página 1.</span>
            </div>
          )}

          {!pdfPath && (
            <div className="catalog-design-final-empty">
              <FileText size={36} aria-hidden="true"/>
              <strong>Sin PDF consolidado</strong>
              <span>{canUploadFinal ? `Suba el PDF final del catálogo (máx. ${FINAL_PDF_MAX_MB} MB). Cada hoja mostrará el estado de su página.` : "Mercadeo lo cargará cuando el catálogo esté listo."}</span>
              {embedded && canUploadFinal && (
                <Button type="button" onClick={() => inputRef.current?.click()} disabled={isUploading}>
                  <Upload size={15}/> Subir PDF consolidado
                </Button>
              )}
            </div>
          )}

          {isLoadingPdf && (
            <div className="catalog-design-final-empty" role="status">
              <RefreshCw size={30} className="catalog-design-spin" aria-hidden="true"/>
              <strong>Abriendo PDF consolidado...</strong>
            </div>
          )}

          {loadFailed && (
            <div className="catalog-design-final-empty is-error" role="alert">
              <AlertCircle size={30} aria-hidden="true"/>
              <strong>No se pudo mostrar el PDF</strong>
              <span>{signed.error || "El archivo no se pudo abrir."}</span>
              <Button type="button" variant="outline" onClick={() => (signed.error ? setSignRetry((value) => value + 1) : retryDoc())}>Reintentar</Button>
            </div>
          )}

          {doc && (
            visibleSheets.length ? (
              <div className={classNames("catalog-design-final-grid", layout === "large" && "is-large")}>
                {visibleSheets.map((sheet) => (
                  <FinalPdfSheet
                    key={`${version}-${sheet.sheetNumber}`}
                    doc={doc}
                    sheetNumber={sheet.sheetNumber}
                    page={sheet.page}
                    pendingCount={sheet.page ? pendingCommentCountByPageId[sheet.page.id] || 0 : 0}
                    onGoToPage={sheet.page && canOpenPage(sheet.page) ? onGoToPage : null}
                  />
                ))}
              </div>
            ) : (
              <div className="catalog-design-final-empty">
                <strong>No hay hojas con este filtro.</strong>
              </div>
            )
          )}
        </div>
    </>
  );

  if (embedded) {
    return (
      <section className={classNames("catalog-design-final-embedded", (doc || isLoadingPdf) && "has-doc")} aria-labelledby="catalog-design-final-title">
        {content}
      </section>
    );
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={() => !isUploading && onClose()}>
      <div ref={dialogRef} tabIndex={-1} className={classNames("modal-card catalog-design-final-modal", (doc || isLoadingPdf) && "has-doc")} role="dialog" aria-modal="true" aria-labelledby="catalog-design-final-title" onClick={(event) => event.stopPropagation()}>
        {content}
      </div>
    </div>
  );
}
