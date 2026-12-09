import React from "react";
import { CalendarDays, Settings2 } from "lucide-react";
import { classNames } from "../../utils/common";
import { formatDate, getProjectStateLabel } from "./designPresentation";
import { getDeliveryLabel, getDeliveryStatus, isArchivedProject, isClosedProject, sortProjectsForHub } from "./designProjectSummary";

const SEGMENTS = [
  ["listas", "Listas para consolidar", "is-listas"],
  ["aprobadas", "Aprobadas", "is-aprobadas"],
  ["revision", "En revisión", "is-revision"],
  ["ajustes", "Ajustes", "is-ajustes"],
  ["enDiseno", "En diseño", "is-diseno"],
  ["pendientes", "Pendientes", "is-pendientes"],
];

// Selector del proyecto en el que se trabaja (pestañas Aprobaciones y Consolidado),
// con sus datos clave y el avance de un vistazo.
export default function DesignProjectContextBar({
  projects,
  selectedProject,
  catalogName,
  metrics,
  isScoped = false,
  canManage,
  onSelectProject,
  onOpenSettings,
  children,
}) {
  const delivery = selectedProject ? getDeliveryStatus(selectedProject) : { status: "none" };
  const deliveryLabel = getDeliveryLabel(delivery);
  // Mismo orden que la cuadrícula de proyectos; los cerrados van aparte.
  // Los archivados no se listan, salvo el que está abierto (p. ej. desde el filtro Archivados).
  const sorted = sortProjectsForHub(projects);
  const openProjects = sorted.filter((project) => !isClosedProject(project));
  const closedProjects = sorted.filter((project) => isClosedProject(project) && !isArchivedProject(project));
  const openArchived = selectedProject && isArchivedProject(selectedProject) ? [selectedProject] : [];
  const hasOptions = openProjects.length + closedProjects.length + openArchived.length > 0;
  const option = (project) => (
    <option key={project.id} value={project.id}>
      {project.nombre_proyecto || "Proyecto sin nombre"} · {getProjectStateLabel(project.estado)}
    </option>
  );
  return (
    <div className="design-context-bar">
      <label className="design-context-select">
        <span>Proyecto</span>
        <select
          value={selectedProject?.id || ""}
          onChange={(event) => onSelectProject(event.target.value)}
          disabled={!hasOptions}
        >
          {!hasOptions && <option value="">Sin proyectos</option>}
          {openProjects.map(option)}
          {closedProjects.length > 0 && <optgroup label="Consolidados y cancelados">{closedProjects.map(option)}</optgroup>}
          {openArchived.length > 0 && <optgroup label="Archivado">{openArchived.map(option)}</optgroup>}
        </select>
      </label>

      {selectedProject && (
        <div className="design-context-meta">
          <span>{catalogName || selectedProject.catalogo_id || "Sin catálogo visible"}</span>
          <span className={classNames("design-context-due", `is-${delivery.status}`)}>
            <CalendarDays size={13} aria-hidden="true"/> Entrega {formatDate(selectedProject.fecha_entrega) || "sin fecha"}
            {deliveryLabel && <strong> · {deliveryLabel}</strong>}
          </span>
          {metrics && (
            <span className="design-context-progress" title={`${metrics.aprobadas + metrics.listas} de ${metrics.total} ${isScoped ? "de sus hojas" : "hojas"} aprobadas o listas`}>
              <span className="catalog-design-progress design-context-progress-track" aria-hidden="true">
                <span className="catalog-design-progress-bar">
                  {metrics.total > 0 && SEGMENTS.map(([key, , className]) => metrics[key] > 0 && (
                    <span key={key} className={className} style={{ width: `${(metrics[key] / metrics.total) * 100}%` }}/>
                  ))}
                </span>
              </span>
              <strong>{metrics.porcentaje}%</strong> {isScoped ? "de sus hojas aprobado" : "aprobado"}
            </span>
          )}
        </div>
      )}

      <div className="design-context-actions">
        {children}
        {selectedProject && (
          <button
            type="button"
            className="catalog-design-tool-action-btn"
            onClick={onOpenSettings}
            title={canManage ? "Editar nombre, estado, fechas y cantidad de páginas" : "Ver datos del proyecto"}
          >
            <Settings2 size={15} aria-hidden="true"/> <span>{canManage ? "Configurar" : "Detalles"}</span>
          </button>
        )}
      </div>
    </div>
  );
}
