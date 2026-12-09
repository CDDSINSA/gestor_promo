import React, { useMemo, useState } from "react";
import { AlertTriangle, Archive, ArchiveRestore, BookOpenCheck, CalendarDays, ClipboardCheck, FileCheck2, FileText, FolderKanban, MessageSquare, Plus, Search, Settings2, X } from "lucide-react";
import { Button } from "../../components/ui";
import { classNames } from "../../utils/common";
import { PROJECT_STATES, formatDate, getProjectStateLabel } from "./designPresentation";
import { buildHubTotals, buildProjectSummary, canArchiveProject, getDeliveryLabel, isArchivedProject, isClosedProject, matchesHubStateFilter, sortProjectsForHub } from "./designProjectSummary";

const LEGEND_STATE = { listas: "lista-consolidar", aprobadas: "aprobada", revision: "en-revision", ajustes: "ajustes", enDiseno: "en-diseno", pendientes: "pendiente" };

const SEGMENTS = [
  ["listas", "Listas para consolidar", "is-listas"],
  ["aprobadas", "Aprobadas", "is-aprobadas"],
  ["revision", "En revisión", "is-revision"],
  ["ajustes", "Ajustes", "is-ajustes"],
  ["enDiseno", "En diseño", "is-diseno"],
  ["pendientes", "Pendientes", "is-pendientes"],
];

function ProjectProgress({ summary, isScoped }) {
  const { total } = summary;
  const breakdown = SEGMENTS.filter(([key]) => summary[key]).map(([key, label]) => `${label}: ${summary[key]}`).join(", ");
  return (
    <div className="design-hub-progress">
      <div className="design-hub-progress-head">
        <span>{total ? `${summary.approvedTotal} de ${total} ${isScoped ? "de sus hojas" : `hoja${total === 1 ? "" : "s"}`} aprobada${total === 1 ? "" : "s"}` : isScoped ? "Sin hojas asignadas" : "Sin hojas"}</span>
        <strong>{summary.porcentaje}%</strong>
      </div>
      <div className="catalog-design-progress design-hub-progress-bar-wrap">
        <div className="catalog-design-progress-bar" role="img" aria-label={total ? `${summary.porcentaje}% aprobado. ${breakdown}` : "Sin hojas"}>
          {total > 0 && SEGMENTS.map(([key, label, className]) => summary[key] > 0 && (
            <span key={key} className={className} style={{ width: `${(summary[key] / total) * 100}%` }} title={`${label}: ${summary[key]}`}/>
          ))}
        </div>
      </div>
    </div>
  );
}

function ProjectCard({ project, summary, catalogName, isSelected, isScoped, canManage, onOpenApprovals, onOpenConsolidated, onEdit, onArchive }) {
  const deliveryLabel = getDeliveryLabel(summary.delivery);
  const stateKey = String(project.estado || "planificacion").toLowerCase();
  const name = project.nombre_proyecto || "Proyecto sin nombre";
  const titleId = `design-hub-title-${project.id}`;
  const isArchived = isArchivedProject(project);
  const showArchiveAction = canManage && onArchive && (isArchived || canArchiveProject(project));
  return (
    <article className={classNames("design-hub-card", isSelected && "is-selected", isClosedProject(project) && "is-closed")} aria-labelledby={titleId} aria-current={isSelected ? "true" : undefined}>
      <header className="design-hub-card-head">
        <div className="design-hub-card-title">
          <h3 id={titleId} title={name}>{name}</h3>
          <span>{catalogName || project.catalogo_id || "Sin catálogo visible"}</span>
        </div>
        <div className="design-hub-card-badges">
          {isSelected && <span className="design-hub-working">En trabajo</span>}
          {isArchived && <span className="design-hub-archived"><Archive size={11} aria-hidden="true"/> Archivado</span>}
          <span className={classNames("design-hub-state", `is-${stateKey.replace(/_/g, "-")}`)}>{getProjectStateLabel(project.estado)}</span>
        </div>
      </header>

      <p className={classNames("design-hub-due", `is-${summary.delivery.status}`)}>
        {summary.delivery.status === "overdue" ? <AlertTriangle size={13} aria-hidden="true"/> : <CalendarDays size={13} aria-hidden="true"/>}
        <span>Entrega {formatDate(project.fecha_entrega) || "sin fecha"}</span>
        {deliveryLabel && <strong>{deliveryLabel}</strong>}
      </p>

      <ProjectProgress summary={summary} isScoped={isScoped}/>

      <dl className="design-hub-stats">
        <div className={summary.total - summary.withArt ? "" : "is-muted"}><dt>Sin arte</dt><dd>{summary.total - summary.withArt}</dd></div>
        <div><dt>En revisión</dt><dd>{summary.revision}</dd></div>
        <div className={summary.ajustes ? "is-warning" : ""}><dt>Ajustes</dt><dd>{summary.ajustes}</dd></div>
        <div className={summary.openComments ? "is-pending" : ""}><dt><MessageSquare size={12} aria-hidden="true"/> Abiertos</dt><dd>{summary.openComments}</dd></div>
      </dl>

      <p className="design-hub-final">
        {summary.hasFinalPdf
          ? <><FileCheck2 size={13} aria-hidden="true"/> PDF consolidado cargado</>
          : <><FileText size={13} aria-hidden="true"/> Sin PDF consolidado · {summary.withArt} de {summary.total} hojas con arte</>}
      </p>

      <footer className="design-hub-card-actions">
        <Button type="button" className="design-hub-btn" onClick={() => onOpenApprovals(project)} aria-label={`Abrir ${name} en Gestión de aprobaciones`}>
          <ClipboardCheck size={14} aria-hidden="true"/> Aprobaciones
        </Button>
        <Button type="button" variant="outline" className="design-hub-btn" onClick={() => onOpenConsolidated(project)} aria-label={`Ver el catálogo consolidado de ${name}`}>
          <BookOpenCheck size={14} aria-hidden="true"/> Consolidado
        </Button>
        <div className="design-hub-card-tools">
        {showArchiveAction && (
          <button
            type="button"
            className="catalog-design-tool-action-btn design-hub-archive"
            onClick={() => onArchive(project, !isArchived)}
            title={isArchived ? "Devolver el proyecto a la vista normal" : "Ocultar el proyecto finalizado de la vista normal. Se puede restaurar desde el filtro Archivados."}
            aria-label={`${isArchived ? "Restaurar" : "Archivar"} ${name}`}
          >
            {isArchived ? <ArchiveRestore size={15} aria-hidden="true"/> : <Archive size={15} aria-hidden="true"/>}
            <span className="catalog-design-sr-only">{isArchived ? "Restaurar" : "Archivar"}</span>
          </button>
        )}
        <button
          type="button"
          className="catalog-design-tool-action-btn design-hub-edit"
          onClick={() => onEdit(project)}
          title={canManage ? "Editar nombre, estado, fechas y cantidad de páginas" : "Ver datos del proyecto"}
          aria-label={`${canManage ? "Configurar" : "Ver detalles de"} ${name}`}
        >
          <Settings2 size={15} aria-hidden="true"/> <span>{canManage ? "Configurar" : "Detalles"}</span>
        </button>
        </div>
      </footer>
    </article>
  );
}

// Pestaña "Gestión de proyectos": crear, editar y ver el avance de todos los proyectos en cuadrícula.
export default function DesignProjectsHub({
  projects,
  pages,
  comments,
  finals,
  catalogoById,
  selectedProjectId,
  isScoped = false,
  canManage,
  canCreate,
  createDisabledReason,
  emptyMessage,
  onCreate,
  onOpenApprovals,
  onOpenConsolidated,
  onEdit,
  onArchive,
}) {
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState("activos");

  const summaries = useMemo(() => {
    const today = new Date();
    return Object.fromEntries(projects.map((project) => [project.id, buildProjectSummary(project, { pages, comments, finals }, today)]));
  }, [projects, pages, comments, finals]);

  const totals = useMemo(() => buildHubTotals(projects, summaries), [projects, summaries]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = projects.filter((project) => {
      if (!matchesHubStateFilter(project, stateFilter)) return false;
      if (!q) return true;
      const catalogName = catalogoById[String(project.catalogo_id || "").trim()]?.nombre || "";
      return `${project.nombre_proyecto || ""} ${catalogName}`.toLowerCase().includes(q);
    });
    return sortProjectsForHub(filtered, summaries);
  }, [projects, summaries, query, stateFilter, catalogoById]);

  const archivedCount = useMemo(() => projects.filter(isArchivedProject).length, [projects]);
  const hasFilters = Boolean(query.trim()) || stateFilter !== "activos";
  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const selectedHidden = Boolean(selectedProject) && !visible.some((project) => project.id === selectedProjectId);

  return (
    <section className="design-hub" aria-label="Gestión de proyectos">
      <div className="design-hub-summary" role="group" aria-label={isScoped ? "Resumen de sus hojas en proyectos activos" : "Resumen de proyectos activos"}>
        <div><span>Proyectos activos</span><strong>{totals.active}</strong></div>
        <div><span>{isScoped ? "Sus hojas en revisión" : "Hojas en revisión"}</span><strong>{totals.inReview}</strong></div>
        <div><span>{isScoped ? "Sus hojas sin aprobar" : "Hojas sin aprobar"}</span><strong>{totals.toApprove}</strong></div>
        <div className={totals.openComments ? "is-pending" : ""}><span>Comentarios abiertos</span><strong>{totals.openComments}</strong></div>
        <div className={totals.dueSoon ? "is-warning" : ""}><span>Entregas en 7 días o vencidas</span><strong>{totals.dueSoon}</strong></div>
      </div>

      <div className="design-hub-toolbar">
        <div className="search compact design-hub-search">
          <Search size={16} aria-hidden="true"/>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar proyecto o catálogo" aria-label="Buscar proyecto"/>
          {query && <button type="button" className="design-hub-search-clear" onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={14}/></button>}
        </div>
        <label className="design-hub-filter">
          <span>Estado</span>
          <select value={stateFilter} onChange={(event) => setStateFilter(event.target.value)}>
            <option value="activos">Activos</option>
            <option value="todos">Todos</option>
            {PROJECT_STATES.map((state) => <option key={state} value={state}>{getProjectStateLabel(state)}</option>)}
            <option value="archivados">Archivados ({archivedCount})</option>
          </select>
        </label>
        <span className="design-hub-count">{visible.length} proyecto{visible.length === 1 ? "" : "s"}</span>
        {canManage && (
          <Button type="button" className="design-hub-new" onClick={onCreate} disabled={!canCreate} title={canCreate ? "Crear un nuevo proyecto de catálogo" : createDisabledReason}>
            <Plus size={16} aria-hidden="true"/> Nuevo proyecto
          </Button>
        )}
      </div>

      <div className="catalog-design-final-legend design-hub-legend" aria-label="Colores de la barra de avance">
        {SEGMENTS.slice().reverse().map(([key, label, className]) => (
          <span key={key} className={classNames("catalog-design-final-legend-item", `state-${LEGEND_STATE[key]}`)}><i aria-hidden="true"/> {label}</span>
        ))}
      </div>

      {selectedHidden && (
        <p className="design-hub-hidden-note" role="note">
          El proyecto en trabajo ({selectedProject.nombre_proyecto}) está oculto por el filtro.
          <button type="button" onClick={() => { setQuery(""); setStateFilter(isArchivedProject(selectedProject) ? "archivados" : "todos"); }}>{isArchivedProject(selectedProject) ? "Ver archivados" : "Ver todos"}</button>
        </p>
      )}

      {visible.length ? (
        <div className="design-hub-grid">
          {visible.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              summary={summaries[project.id]}
              catalogName={catalogoById[String(project.catalogo_id || "").trim()]?.nombre}
              isSelected={project.id === selectedProjectId}
              isScoped={isScoped}
              canManage={canManage}
              onOpenApprovals={onOpenApprovals}
              onOpenConsolidated={onOpenConsolidated}
              onEdit={onEdit}
              onArchive={onArchive}
            />
          ))}
        </div>
      ) : (
        <div className="design-hub-empty">
          <FolderKanban size={32} aria-hidden="true"/>
          <strong>{!projects.length ? "Aún no hay proyectos" : stateFilter === "archivados" && !query.trim() ? "No hay proyectos archivados" : "No hay proyectos con estos filtros"}</strong>
          <span>{!projects.length ? emptyMessage : stateFilter === "archivados" && !query.trim() ? "Los proyectos consolidados o cancelados que se archiven aparecerán aquí." : "Cambie el estado o la búsqueda para ver más proyectos."}</span>
          {hasFilters && projects.length > 0 && <Button type="button" variant="outline" onClick={() => { setQuery(""); setStateFilter("todos"); }}>Ver todos</Button>}
          {!projects.length && canManage && canCreate && <Button type="button" onClick={onCreate}><Plus size={16} aria-hidden="true"/> Crear el primer proyecto</Button>}
        </div>
      )}
    </section>
  );
}
