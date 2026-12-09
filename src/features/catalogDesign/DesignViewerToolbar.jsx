import React, { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, SkipForward, ZoomOut, ZoomIn, Pencil, Square, Circle, Undo2, Minimize2, Maximize2, ImageUp, CheckCircle2, XCircle, Eye, EyeOff, Layers, Keyboard, Printer } from "lucide-react";
import { classNames } from "../../utils/common";
import { Button } from "../../components/ui";
import { PAGE_STATES, StateBadge, getPageStateLabel } from "./designPresentation";
import { PAGE_IMAGE_ACCEPT } from "./UploadConfirmModal";

const SHORTCUTS = [
  ["← / →", "Página anterior / siguiente"],
  ["N", "Siguiente hoja pendiente"],
  ["+ / −", "Acercar / alejar"],
  ["Ctrl + rueda", "Zoom en el punto del cursor"],
  ["0", "Ajustar al ancho"],
  ["H", "Ajustar a la altura"],
  ["Espacio + arrastrar", "Desplazar la imagen"],
  ["F", "Pantalla completa"],
  ["Esc", "Salir de pantalla completa / cerrar"],
  ["?", "Mostrar esta ayuda"],
];

function ShortcutsPopover({ open, setOpen }) {
  const containerRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open, setOpen]);

  return (
    <div className="catalog-design-shortcuts" ref={containerRef}>
      <button
        type="button"
        className={classNames("catalog-design-tool-btn", open && "selected")}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label="Atajos de teclado"
        title="Atajos de teclado (?)"
      >
        <Keyboard size={15}/>
      </button>
      {open && (
        <div className="catalog-design-shortcuts-popover" role="dialog" aria-label="Atajos de teclado">
          <strong>Atajos de teclado</strong>
          <dl>
            {SHORTCUTS.map(([keys, label]) => (
              <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{label}</dd></div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}

const ANNOTATION_TOOLS = [
  ["rect", "Rectángulo", Square],
  ["circle", "Círculo", Circle],
  ["freehand", "Libre", Pencil],
];

// Barra única del visor: contexto de la página, herramientas del lienzo y decisiones de revisión.
// Los accesos a Observaciones / SKU viven solo en las pestañas del panel lateral.
export default function DesignViewerToolbar({
  goToViewerPage,
  selectedPageIndex,
  visiblePages,
  selectedPage,
  canManage,
  updatePageField,
  zoomTo,
  fitViewerToHeight,
  viewerZoom,
  shortcutsOpen = false,
  setShortcutsOpen,
  annotationMode,
  toggleAnnotationMode,
  annotationsHidden,
  toggleAnnotationsVisibility,
  canUseAnnotations,
  annotationTool,
  setAnnotationTool,
  undoAnnotation,
  draftAnnotations,
  focusMode,
  setFocusMode,
  canUploadSelectedPage,
  uploadPageImage,
  canReviewSelectedPage,
  approvalState = { canApprove: false, approved: false, reason: "" },
  onApprove,
  onRequestAdjust,
  nextPendingPage = null,
  pendingForMeCount = 0,
  onNextPending,
  pendingLabel = "Pendientes",
  currentPageVersions = [],
  activeVersionNumber = 1,
  latestVersionNumber = 1,
  onSelectVersion,
  isHistoricalVersion = false,
  canPrintArt = false,
  isPrintingArt = false,
  onPrintArt,
}) {
  return (
    <div className="catalog-design-workspace-toolbar">
      <div className="catalog-design-toolbar-row">
        <div className="catalog-design-toolbar-group-left">
          <div className="catalog-design-page-nav-pill" role="group" aria-label="Navegación de páginas">
            <button
              type="button"
              className="catalog-design-nav-arrow-btn"
              onClick={() => goToViewerPage(-1)}
              disabled={selectedPageIndex <= 0}
              title="Página anterior (flecha izquierda)"
              aria-label="Página anterior"
            >
              <ChevronLeft size={15}/>
            </button>
            <span className="catalog-design-page-count-text" title="Página actual">
              {visiblePages.length ? `${selectedPageIndex + 1} / ${visiblePages.length}` : "0 / 0"}
            </span>
            <button
              type="button"
              className="catalog-design-nav-arrow-btn"
              onClick={() => goToViewerPage(1)}
              disabled={selectedPageIndex < 0 || selectedPageIndex >= visiblePages.length - 1}
              title="Página siguiente (flecha derecha)"
              aria-label="Página siguiente"
            >
              <ChevronRight size={15}/>
            </button>
          </div>

          <button
            type="button"
            className={classNames("catalog-design-tool-action-btn catalog-design-next-pending", nextPendingPage && "has-pending")}
            onClick={onNextPending}
            disabled={!nextPendingPage}
            title={nextPendingPage ? `Ir a la página ${nextPendingPage.numero_pagina}, la siguiente que espera su acción (N)` : "No hay otras hojas que esperen su acción"}
            aria-label={nextPendingPage ? `Siguiente pendiente: página ${nextPendingPage.numero_pagina}. ${pendingForMeCount} ${pendingLabel.toLowerCase()} en total` : "No hay otras hojas pendientes"}
          >
            <SkipForward size={14} aria-hidden="true"/>
            <span>Siguiente pendiente</span>
            <span className="catalog-design-next-pending-count" title={`${pendingForMeCount} ${pendingLabel.toLowerCase()}`}>{pendingForMeCount}</span>
          </button>

          <strong className="catalog-design-page-title-text" title={selectedPage?.titulo_pagina || "Sin página"}>
            {selectedPage ? (selectedPage.titulo_pagina || `Página ${selectedPage.numero_pagina}`) : "Sin página seleccionada"}
          </strong>

          {selectedPage && currentPageVersions.length > 1 && (
            <div className={classNames("catalog-design-version-pill", isHistoricalVersion && "is-historical")} title="Seleccionar versión visible del arte">
              <Layers size={14} className="catalog-design-version-icon" />
              <select
                className="catalog-design-version-select"
                value={activeVersionNumber}
                onChange={(e) => onSelectVersion?.(Number(e.target.value))}
                aria-label="Seleccionar versión del arte"
              >
                {currentPageVersions.map((v) => {
                  const isLatest = Number(v.numero_version) === latestVersionNumber;
                  return (
                    <option key={v.numero_version} value={v.numero_version}>
                      v{v.numero_version} {isLatest ? "(actual)" : "(histórica)"}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {selectedPage && currentPageVersions.length <= 1 && selectedPage?.archivo_path && (
            <div className="catalog-design-version-pill is-single" title={`Versión vigente: v${activeVersionNumber}`}>
              <Layers size={13} className="catalog-design-version-icon" />
              <span className="catalog-design-version-select-static">v{activeVersionNumber}</span>
            </div>
          )}

          {selectedPage && (
            canManage ? (
              <select
                className="catalog-design-quick-state-select"
                value={selectedPage.estado || "pendiente"}
                disabled={isHistoricalVersion}
                onChange={(e) => updatePageField(selectedPage, "estado", e.target.value)}
                title="Cambiar estado de esta página"
                aria-label="Estado de la página"
              >
                {PAGE_STATES.map((state) => (
                  <option key={state} value={state}>{getPageStateLabel(state)}</option>
                ))}
              </select>
            ) : (
              <StateBadge state={selectedPage.estado}/>
            )
          )}
        </div>

        <div className="catalog-design-toolbar-group-tools">
          <div className="catalog-design-segmented-zoom" role="group" aria-label="Controles de zoom">
            <button type="button" onClick={() => zoomTo((v) => v - 15)} disabled={!selectedPage} title="Alejar (−)" aria-label="Alejar"><ZoomOut size={14}/></button>
            <span className="catalog-design-zoom-val" title="Nivel de zoom actual">{viewerZoom}%</span>
            <button type="button" onClick={() => zoomTo((v) => v + 15)} disabled={!selectedPage} title="Acercar (+)" aria-label="Acercar"><ZoomIn size={14}/></button>
            <button type="button" className={viewerZoom === 100 ? "active" : ""} onClick={() => zoomTo(100)} disabled={!selectedPage} title="Ajustar al ancho (0)">Ancho</button>
            <button type="button" onClick={fitViewerToHeight} disabled={!selectedPage?.archivo_path} title="Ajustar a la altura: ver la página completa (H)">Alto</button>
          </div>

          <button
            type="button"
            className={classNames("catalog-design-tool-action-btn", annotationMode && "active")}
            onClick={toggleAnnotationMode}
            disabled={!canUseAnnotations}
            aria-pressed={annotationMode}
            aria-label="Señalar sobre el arte"
            title={canUseAnnotations ? (annotationMode ? "Desactivar modo señalar" : "Señalar sobre la imagen (dibujar)") : isHistoricalVersion ? "Modo histórico (solo lectura). Vuelva a la versión actual para señalar." : "Cargue una imagen para poder señalar"}
          >
            <Pencil size={15}/> <span>Señalar</span>
          </button>

          {annotationMode && (
            <div className="catalog-design-annotation-shapes-group">
              {ANNOTATION_TOOLS.map(([tool, label, Icon]) => (
                <button
                  key={tool}
                  type="button"
                  className={classNames("catalog-design-tool-btn", annotationTool === tool && "selected")}
                  onClick={() => setAnnotationTool(tool)}
                  title={label}
                  aria-label={label}
                  aria-pressed={annotationTool === tool}
                >
                  <Icon size={15}/>
                </button>
              ))}
              <button
                type="button"
                className="catalog-design-tool-btn"
                onClick={undoAnnotation}
                disabled={!draftAnnotations.length}
                title="Deshacer última señal"
                aria-label="Deshacer última señal"
              >
                <Undo2 size={15}/>
              </button>
            </div>
          )}

          <button
            type="button"
            className={classNames("catalog-design-tool-btn", annotationsHidden && "selected")}
            onClick={toggleAnnotationsVisibility}
            disabled={!canUseAnnotations && !selectedPage}
            aria-label={annotationsHidden ? "Mostrar marcas de revisión" : "Ocultar marcas de revisión"}
            aria-pressed={annotationsHidden}
            title={annotationsHidden ? "Mostrar marcas de revisión" : "Ocultar marcas de revisión"}
          >
            {annotationsHidden ? <EyeOff size={15} aria-hidden="true"/> : <Eye size={15} aria-hidden="true"/>}
          </button>

          <button
            id="design-fullscreen-toggle"
            type="button"
            className={classNames("catalog-design-tool-action-btn catalog-design-fullscreen-btn", focusMode && "active")}
            onClick={() => setFocusMode((v) => !v)}
            disabled={!selectedPage}
            aria-pressed={focusMode}
            aria-label={focusMode ? "Salir de pantalla completa" : "Pantalla completa"}
            title={focusMode ? "Salir de pantalla completa (F o Esc)" : "Ver la página en pantalla completa para revisar, marcar y comentar (F)"}
          >
            {focusMode ? <Minimize2 size={15} aria-hidden="true"/> : <Maximize2 size={15} aria-hidden="true"/>}
            <span>{focusMode ? "Salir" : "Pantalla completa"}</span>
          </button>

          <button
            type="button"
            className="catalog-design-tool-btn"
            onClick={onPrintArt}
            disabled={!canPrintArt || isPrintingArt}
            aria-label={isPrintingArt ? "Preparando impresión del arte" : "Imprimir el arte de la hoja"}
            title={canPrintArt ? (isPrintingArt ? "Preparando impresión..." : `Imprimir el arte de esta hoja (v${activeVersionNumber})`) : "La página aún no tiene arte"}
          >
            <Printer size={15} aria-hidden="true"/>
          </button>

          <ShortcutsPopover open={shortcutsOpen} setOpen={setShortcutsOpen}/>
        </div>

        <div className="catalog-design-toolbar-group-right">
          {canUploadSelectedPage && (
            <label className="btn btn-outline catalog-design-upload-cta is-secondary" title="Subir o actualizar el arte de la página (JPG, PNG o PDF)">
              <ImageUp size={15}/> Subir arte
              <input
                type="file"
                accept={PAGE_IMAGE_ACCEPT}
                className="catalog-design-file-input"
                onChange={(e) => { uploadPageImage(selectedPage, e.target.files?.[0]); e.target.value = ""; }}
              />
            </label>
          )}

          {canReviewSelectedPage && (
            <div className="catalog-design-decision-group">
              <Button
                variant="outline"
                className="btn-reject-sm"
                onClick={onRequestAdjust}
                disabled={!selectedPage?.archivo_path}
                title={selectedPage?.archivo_path ? "Escribir qué hay que corregir y enviar la página a ajustes" : "La página aún no tiene arte"}
              >
                <XCircle size={15}/> Solicitar ajustes
              </Button>
              {approvalState.approved ? (
                <span className="catalog-design-approved-chip" title={approvalState.reason} role="status">
                  <CheckCircle2 size={15} aria-hidden="true"/> Aprobada
                </span>
              ) : (
                <span title={approvalState.canApprove ? "Aprobar la página para publicación" : approvalState.reason}>
                  <Button className="btn-approve-sm" onClick={onApprove} disabled={!approvalState.canApprove} aria-describedby={approvalState.canApprove ? undefined : "design-approve-reason"}>
                    <CheckCircle2 size={15}/> Aprobar
                  </Button>
                  {!approvalState.canApprove && <span id="design-approve-reason" className="catalog-design-sr-only">{approvalState.reason}</span>}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
