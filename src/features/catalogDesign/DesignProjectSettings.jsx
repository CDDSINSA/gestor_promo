import React, { useEffect } from "react";
import { Archive, ArchiveRestore, Save, Trash2, X } from "lucide-react";
import { Button } from "../../components/ui";
import { Field, PROJECT_STATES, formatDate, getProjectStateLabel } from "./designPresentation";
import { canArchiveProject, isArchivedProject } from "./designProjectSummary";

// Configuración del proyecto en un modal: libera el espacio vertical que antes ocupaba la tarjeta fija sobre el visor.
export default function DesignProjectSettings({
  onClose,
  onCancel,
  selectedProject,
  catalogName,
  selectedProjectPageCount,
  canManage,
  saveSelectedProject,
  updateProjectField,
  targetPageCount,
  setTargetPageCount,
  isSaving,
  // Archivar / restaurar / eliminar (solo quien gestiona proyectos):
  // { isDirty, deleteBlocker, onArchive(archived), onDelete }.
  maintenance = null,
}) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  if (!selectedProject) return null;

  // Un proyecto archivado se ve en solo lectura: hay que restaurarlo para editarlo.
  const isArchived = isArchivedProject(selectedProject);
  const canEdit = canManage && !isArchived;
  const showMaintenance = canManage && Boolean(maintenance);
  const maintenanceLocked = isSaving || Boolean(maintenance?.isDirty);
  const canArchive = canArchiveProject(selectedProject);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onCancel}>
      <div className="modal-card catalog-design-create-modal" role="dialog" aria-modal="true" aria-labelledby="catalog-design-settings-title" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2 id="catalog-design-settings-title">Configuración del proyecto</h2>
            <p>{catalogName ? `Catálogo base: ${catalogName}` : "Proyecto de diseño por páginas"}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onCancel} aria-label="Cerrar configuración">
            <X size={18}/>
          </button>
        </div>
        <div className="modal-body">
          {isArchived && (
            <p className="catalog-design-archived-note" role="note">
              <Archive size={15} aria-hidden="true"/>
              <span>Proyecto archivado{selectedProject.fecha_archivado ? ` el ${formatDate(selectedProject.fecha_archivado)}` : ""}.{canManage ? " Restáurelo para editarlo." : ""}</span>
            </p>
          )}
          {canEdit ? <>
            <Field label="Nombre">
              <input value={selectedProject.nombre_proyecto || ""} onChange={(event) => updateProjectField("nombre_proyecto", event.target.value)} />
            </Field>
            <Field label="Estado">
              <select value={selectedProject.estado || "planificacion"} onChange={(event) => updateProjectField("estado", event.target.value)}>
                {PROJECT_STATES.map((state) => <option key={state} value={state}>{getProjectStateLabel(state)}</option>)}
              </select>
            </Field>
            <div className="catalog-design-two">
              <Field label="Inicio">
                <input type="date" value={selectedProject.fecha_inicio || ""} onChange={(event) => updateProjectField("fecha_inicio", event.target.value)} />
              </Field>
              <Field label="Entrega">
                <input type="date" value={selectedProject.fecha_entrega || ""} onChange={(event) => updateProjectField("fecha_entrega", event.target.value)} />
              </Field>
            </div>
            <Field label="Cantidad de páginas">
              <input type="number" min="1" max="120" value={targetPageCount} onChange={(event) => setTargetPageCount(event.target.value)} />
              <small className="catalog-design-field-hint">
                Cantidad actual: {selectedProjectPageCount} páginas. Si reduce la cantidad, solo se eliminan páginas vacías, sin imagen ni comentarios.
              </small>
            </Field>
          </> : (
            <dl className="catalog-design-settings-readonly">
              <div><dt>Nombre</dt><dd>{selectedProject.nombre_proyecto || "Sin nombre"}</dd></div>
              <div><dt>Estado</dt><dd>{getProjectStateLabel(selectedProject.estado)}</dd></div>
              <div><dt>Inicio</dt><dd>{formatDate(selectedProject.fecha_inicio) || "Sin fecha"}</dd></div>
              <div><dt>Entrega</dt><dd>{formatDate(selectedProject.fecha_entrega) || "Sin fecha"}</dd></div>
              <div><dt>Páginas</dt><dd>{selectedProjectPageCount}</dd></div>
            </dl>
          )}

          {showMaintenance && (
            <section className="catalog-design-maintenance" aria-labelledby="catalog-design-maintenance-title">
              <h3 id="catalog-design-maintenance-title">Mantenimiento</h3>
              {maintenance.isDirty && <p className="catalog-design-field-hint">Guarde o cancele los cambios para archivar o eliminar el proyecto.</p>}
              <div className="catalog-design-maintenance-row">
                <div>
                  <strong>{isArchived ? "Restaurar proyecto" : "Archivar proyecto"}</strong>
                  <small>
                    {isArchived
                      ? "Vuelve a la vista normal y al selector de Gestión de aprobaciones."
                      : canArchive
                        ? "Lo oculta de la vista normal y del selector de Gestión de aprobaciones. Se puede restaurar desde el filtro Archivados."
                        : "Disponible cuando el proyecto esté Consolidado o Cancelado."}
                  </small>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => maintenance.onArchive(!isArchived)}
                  disabled={maintenanceLocked || (!isArchived && !canArchive)}
                >
                  {isArchived ? <ArchiveRestore size={16} aria-hidden="true"/> : <Archive size={16} aria-hidden="true"/>}
                  {isArchived ? "Restaurar" : "Archivar"}
                </Button>
              </div>
              <div className="catalog-design-maintenance-row">
                <div>
                  <strong>Eliminar proyecto</strong>
                  <small>
                    {maintenance.deleteBlocker
                      ? `No se puede eliminar porque ${maintenance.deleteBlocker}.${isArchived ? "" : canArchive ? " Puede archivarlo." : " Cuando esté finalizado, podrá archivarlo."}`
                      : "Para proyectos creados por error. Elimina el proyecto y sus hojas vacías; no se puede deshacer."}
                  </small>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  onClick={maintenance.onDelete}
                  disabled={maintenanceLocked || Boolean(maintenance.deleteBlocker)}
                >
                  <Trash2 size={16} aria-hidden="true"/> Eliminar
                </Button>
              </div>
            </section>
          )}
        </div>
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={canEdit ? onCancel : onClose}>
            {canEdit ? "Cancelar" : "Cerrar"}
          </Button>
          {canEdit && (
            <Button type="button" onClick={saveSelectedProject} disabled={isSaving}>
              <Save size={16}/> Guardar proyecto
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
