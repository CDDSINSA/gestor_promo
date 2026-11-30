import React, { useMemo, useState } from "react";
import { ArrowUpRight, FileText, ImageOff, LayoutGrid, MessageSquare, RefreshCw, Rows3 } from "lucide-react";
import { classNames } from "../../utils/common";
import { PAGE_STATES, StateBadge, getPageStateLabel } from "./designPresentation";
import { APPROVED_PAGE_STATES } from "./designProjectSummary";
import DesignFinalPdfModal from "./DesignFinalPdfModal";

const FILTERS = [
  { id: "all", label: "Todas" },
  { id: "pending", label: "Sin aprobar" },
  { id: "approved", label: "Aprobadas" },
];

function stateClass(state) {
  return `state-${String(state || "pendiente").toLowerCase().replace(/_/g, "-")}`;
}

function PageSheet({ page, imageUrl, imageError, pendingCount, canOpen, onGoToPage }) {
  const [loaded, setLoaded] = useState(false);
  const state = page.estado || "pendiente";
  const hasArt = Boolean(page.archivo_path);
  const label = `Página ${page.numero_pagina}${page.titulo_pagina ? ` · ${page.titulo_pagina}` : ""}`;
  return (
    <figure className={classNames("catalog-design-final-sheet design-consolidated-sheet", stateClass(state))}>
      <figcaption className="catalog-design-final-sheet-head">
        <span className="catalog-design-final-sheet-num">Pág. {page.numero_pagina}{hasArt && page.version_actual ? <small> · v{page.version_actual}</small> : null}</span>
        <StateBadge state={state}/>
      </figcaption>
      <div className="catalog-design-final-sheet-canvas design-consolidated-thumb">
        {hasArt && imageUrl && (
          <img src={imageUrl} alt={`Arte de la ${label}`} loading="lazy" onLoad={() => setLoaded(true)} className={loaded ? "is-loaded" : ""}/>
        )}
        {(!hasArt || !imageUrl || !loaded) && (
          <div className="catalog-design-final-sheet-placeholder">
            {!hasArt
              ? <span className="design-consolidated-noart"><ImageOff size={20} aria-hidden="true"/> Sin arte cargado</span>
              : imageError
                ? <span className="design-consolidated-noart">{imageError}</span>
                : <RefreshCw size={18} className="catalog-design-spin" aria-label="Cargando arte"/>}
          </div>
        )}
      </div>
      <div className="catalog-design-final-sheet-foot">
        <span className="catalog-design-final-sheet-title" title={page.titulo_pagina || ""}>{page.titulo_pagina || "Sin título"}</span>
        {pendingCount > 0 && (
          <span className="catalog-design-filmstrip-comment-pill is-pending" title={`${pendingCount} observaciones pendientes`}>
            <MessageSquare size={12} aria-hidden="true"/> {pendingCount}
          </span>
        )}
        {canOpen && (
          <button type="button" className="catalog-design-link-btn" onClick={() => onGoToPage(page)} aria-label={`Abrir la ${label} en Gestión de aprobaciones`}>
            Revisar <ArrowUpRight size={13} aria-hidden="true"/>
          </button>
        )}
      </div>
    </figure>
  );
}

// Pestaña "Catálogo consolidado": todas las hojas del proyecto armadas en orden con su arte vigente,
// o el PDF final que carga Mercadeo.
export default function DesignConsolidatedView({
  project,
  pages,
  allPages,
  prefs,
  onPrefsChange,
  thumbnailUrls,
  thumbnailErrors,
  pendingCommentCountByPageId,
  finalRecord,
  connection,
  canUploadFinal,
  canOpenPage,
  onGoToPage,
  onUploadFinal,
  userById,
  isScoped,
}) {
  const { mode, filter, layout } = prefs;
  const setMode = (value) => onPrefsChange({ mode: value });
  const setFilter = (value) => onPrefsChange({ filter: value });
  const setLayout = (value) => onPrefsChange({ layout: value });

  const ordered = useMemo(() => [...pages].sort((a, b) => (Number(a.numero_pagina) || 0) - (Number(b.numero_pagina) || 0)), [pages]);
  const approvedCount = ordered.filter((page) => APPROVED_PAGE_STATES.has(page.estado)).length;
  const counts = { all: ordered.length, approved: approvedCount, pending: ordered.length - approvedCount };
  const stateCounts = ordered.reduce((acc, page) => {
    const key = page.estado || "pendiente";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const visible = ordered.filter((page) => {
    if (filter === "approved") return APPROVED_PAGE_STATES.has(page.estado);
    if (filter === "pending") return !APPROVED_PAGE_STATES.has(page.estado);
    return true;
  });

  if (!project) {
    return <div className="catalog-design-final-empty design-consolidated-empty"><FileText size={32} aria-hidden="true"/><strong>Seleccione un proyecto</strong></div>;
  }

  return (
    <section className="design-consolidated" aria-label="Catálogo consolidado">
      <div className="design-consolidated-toolbar">
        <div className="design-segmented" role="group" aria-label="Qué mostrar">
          <button type="button" aria-pressed={mode === "hojas"} onClick={() => setMode("hojas")}>
            <LayoutGrid size={14} aria-hidden="true"/> Hojas del proyecto
          </button>
          <button type="button" aria-pressed={mode === "pdf"} onClick={() => setMode("pdf")}>
            <FileText size={14} aria-hidden="true"/> PDF final
            {finalRecord ? <span className="catalog-design-final-dot" aria-hidden="true"/> : null}
            <span className="catalog-design-sr-only">{finalRecord ? "(disponible)" : "(sin cargar)"}</span>
          </button>
        </div>

        {mode === "hojas" && (
          <>
            <div className="catalog-design-final-filters" role="group" aria-label="Filtrar hojas">
              {FILTERS.map((option) => (
                <button key={option.id} type="button" className={classNames("catalog-design-final-filter", filter === option.id && "active")} aria-pressed={filter === option.id} onClick={() => setFilter(option.id)}>
                  {option.label} <span>{counts[option.id]}</span>
                </button>
              ))}
            </div>
            <div className="catalog-design-final-legend" role="group" aria-label="Hojas por estado">
              {PAGE_STATES.filter((state) => stateCounts[state]).map((state) => (
                <span key={state} className={classNames("catalog-design-final-legend-item", stateClass(state))}>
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
          </>
        )}
      </div>

      {mode === "hojas" ? (
        <div className="design-consolidated-body">
          {isScoped && <p className="design-consolidated-note">Se muestran solo las hojas asignadas a su usuario.</p>}
          {visible.length ? (
            <div className={classNames("catalog-design-final-grid", layout === "large" && "is-large")}>
              {visible.map((page) => {
                const thumb = thumbnailUrls[page.id] || "";
                return (
                  <PageSheet
                    key={`${page.id}-${page.version_actual || 0}`}
                    page={page}
                    imageUrl={thumb}
                    imageError={thumbnailErrors[page.id] || ""}
                    pendingCount={pendingCommentCountByPageId[page.id] || 0}
                    canOpen={canOpenPage(page)}
                    onGoToPage={onGoToPage}
                  />
                );
              })}
            </div>
          ) : (
            <div className="catalog-design-final-empty">
              <strong>{ordered.length ? "No hay hojas con este filtro." : isScoped ? "No tiene hojas asignadas en este proyecto." : "Este proyecto aún no tiene hojas."}</strong>
            </div>
          )}
        </div>
      ) : (
        <DesignFinalPdfModal
          embedded
          project={project}
          finalRecord={finalRecord}
          pages={allPages || pages}
          pendingCommentCountByPageId={pendingCommentCountByPageId}
          connection={connection}
          canUploadFinal={canUploadFinal}
          canOpenPage={canOpenPage}
          onGoToPage={onGoToPage}
          onUpload={onUploadFinal}
          userById={userById}
        />
      )}
    </section>
  );
}
