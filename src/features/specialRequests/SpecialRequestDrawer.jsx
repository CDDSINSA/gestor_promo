import React, { useEffect, useRef } from "react";
import { Archive, ArrowLeft, ArrowRight, CircleAlert, Download, Edit3, Info, Save, X } from "lucide-react";
import { SPECIAL_REQUEST_STATUSES } from "../../constants";
import { classNames, formatDateTime } from "../../utils/common";
import { formatDurationHours, getSpecialRequestStatusKey, numberFromHours } from "../../utils/promoHelpers";
import { getAdjacentStatuses, isFidelizacionRequest } from "./statusMoves";

// La base guarda la etapa Aprobado como "aprovado" (fecha_aprovado / tiempo_aprovado_horas).
function getStepValue(activity, prefix, key, suffix = "") {
  return activity[`${prefix}_${key}${suffix}`] || (key === "aprobado" ? activity[`${prefix}_aprovado${suffix}`] : "") || "";
}

// Panel lateral con el detalle de una solicitud especial (vista Seguimiento).
export default function SpecialRequestDrawer({
  activity,
  status,
  isPending,
  isHidden,
  rowCount,
  responsables,
  assignmentError,
  canChangeStatus,
  canManageRequests,
  canSyncSupabase,
  statusSaving,
  saveLabel,
  saveDisabled,
  focusResponsableKey,
  currentHours,
  totalHours,
  checkMove,
  onRequestMove,
  onArchive,
  onUpdateField,
  onSave,
  onExportOrce,
  onEditSku,
  onOpenFidelizacion,
  onClearFilters,
  onClose,
}) {
  const titleRef = useRef(null);
  const responsableRef = useRef(null);
  const activityId = activity?.actividad_id;

  // Al abrir otra solicitud, el foco va al panel (teclado y lectores de pantalla).
  useEffect(() => {
    if (activityId) titleRef.current?.focus();
  }, [activityId]);

  useEffect(() => {
    if (focusResponsableKey) responsableRef.current?.focus();
  }, [focusResponsableKey]);

  if (!activity) return null;

  const isFidelizacion = isFidelizacionRequest(activity);
  const statusIndex = SPECIAL_REQUEST_STATUSES.indexOf(status);
  const { previous, next } = getAdjacentStatuses(status);
  const nextCheck = next ? checkMove(activity, next) : null;
  const previousCheck = previous ? checkMove(activity, previous) : null;
  const statusKey = getSpecialRequestStatusKey(status);
  const responsableMissing = !activity.responsable && nextCheck?.needsResponsable;
  const actionsLocked = !canChangeStatus || statusSaving || isPending;

  return (
    <aside className="special-drawer" aria-labelledby="special-drawer-title">
      <div className="special-drawer-head">
        <div>
          <h2 id="special-drawer-title" ref={titleRef} tabIndex={-1}>{activity.nombre_actividad || activity.actividad_id}</h2>
          <p>
            {activity.actividad_id} · {activity.comprador || activity.solicitante || "Sin comprador"} · {activity.canal || "Sin canal"}
            <span className={classNames("status-badge", `status-${statusKey}`)}>{status}</span>
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar detalle (Esc)" title="Cerrar (Esc)"><X size={18}/></button>
      </div>

      <div className="special-drawer-body">
        {isHidden && (
          <div className="special-drawer-note">
            <Info size={14} aria-hidden="true"/>
            <span>Esta solicitud no aparece con los filtros actuales.</span>
            <button type="button" onClick={onClearFilters}>Quitar filtros</button>
          </div>
        )}

        <ol className="special-stepper" aria-label="Etapas de la solicitud">
          {SPECIAL_REQUEST_STATUSES.map((step, index) => {
            const key = getSpecialRequestStatusKey(step);
            const date = getStepValue(activity, "fecha", key);
            const state = index < statusIndex ? "done" : index === statusIndex ? "current" : "pending";
            const hours = index === statusIndex && next ? currentHours : numberFromHours(getStepValue(activity, "tiempo", key, "_horas"));
            return (
              <li key={step} className={`is-${state}`} aria-current={state === "current" ? "step" : undefined}>
                <span className="special-stepper-bar" aria-hidden="true"/>
                <strong>{step}</strong>
                <small>{date && state !== "pending" ? formatDateTime(date) : "—"}</small>
                <small>{state === "done" ? formatDurationHours(hours) : state === "current" && next ? `${formatDurationHours(hours)} en curso` : ""}</small>
              </li>
            );
          })}
        </ol>

        {canChangeStatus && (next ? (
          <div className="special-next-step">
            <div>
              <p>Siguiente paso: <strong>{next}</strong></p>
              {responsableMissing && <p className="is-warning">Asigne un responsable; al asignarlo pasa a En trabajo.</p>}
              {nextCheck?.needsIds && <p>Se pedirán los ID de promoción y oferta.</p>}
              {isPending && <p>Guardando el cambio de estado…</p>}
            </div>
            <div className="special-next-actions">
              {previous && previousCheck?.ok && (
                <button type="button" className="special-link-btn" onClick={() => onRequestMove(activity, previous)} disabled={actionsLocked}>
                  <ArrowLeft size={13} aria-hidden="true"/> Regresar a {previous}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary special-btn-sm"
                onClick={() => onRequestMove(activity, next)}
                disabled={actionsLocked}
                aria-describedby={responsableMissing ? "special-responsable" : undefined}
              >
                <ArrowRight size={14} aria-hidden="true"/> Pasar a {next}
              </button>
            </div>
          </div>
        ) : (
          <div className="special-next-step">
            <p>Solicitud <strong>finalizada</strong>. Archívela cuando ya no necesite seguimiento.</p>
            <div className="special-next-actions">
              {previousCheck?.ok && (
                <button type="button" className="special-link-btn" onClick={() => onRequestMove(activity, previous)} disabled={actionsLocked}>
                  <ArrowLeft size={13} aria-hidden="true"/> Regresar a {previous}
                </button>
              )}
              <button type="button" className="btn btn-outline special-btn-sm" onClick={() => onArchive(activity)} disabled={actionsLocked}>
                <Archive size={14} aria-hidden="true"/> Archivar
              </button>
            </div>
          </div>
        ))}

        {isFidelizacion && (
          <div className="special-drawer-callout">
            <Info size={15} aria-hidden="true"/>
            <span>Actualización de Fidelización: los SKU y descuentos están en staging y se descargan en formato ORCE desde este panel o el módulo de Fidelización.</span>
          </div>
        )}

        <section className="special-drawer-section">
          <h3>Asignación</h3>
          <label className={classNames("field", responsableMissing && "is-invalid")}>
            <span>Responsable</span>
            <select
              id="special-responsable"
              ref={responsableRef}
              value={activity.responsable || ""}
              onChange={(event) => onUpdateField(activity, "responsable", event.target.value)}
              disabled={!canManageRequests || isPending}
            >
              <option value="">Sin asignar</option>
              {activity.responsable && !responsables.some((item) => item.nombre === activity.responsable) && <option value={activity.responsable}>{activity.responsable} - no está en catálogo</option>}
              {responsables.map((item) => <option key={item.responsable_id || item.nombre} value={item.nombre}>{item.area ? `${item.nombre} - ${item.area}` : item.nombre}</option>)}
            </select>
          </label>
          {assignmentError && <p className="special-field-error" role="alert"><CircleAlert size={13} aria-hidden="true"/>{assignmentError}</p>}
          <label className="field">
            <span>Recursos ocupados</span>
            <textarea
              value={activity.recursos_ocupados || ""}
              onChange={(event) => onUpdateField(activity, "recursos_ocupados", event.target.value)}
              placeholder="Ej. pricing, pauta digital, diseño, rotulación"
              readOnly={!canManageRequests}
            />
          </label>
        </section>

        <section className="special-drawer-section">
          <h3>Información</h3>
          <dl className="special-info-list">
            {activity.motivo_solicitud && <><dt>Motivo</dt><dd>{activity.motivo_solicitud}</dd></>}
            <dt>SKU</dt><dd>{rowCount}</dd>
            {(activity.fecha_inicio || activity.fecha_fin) && <><dt>Vigencia</dt><dd>{activity.fecha_inicio || "—"} al {activity.fecha_fin || "—"}</dd></>}
            <dt>Tiempo en etapa</dt><dd>{next ? formatDurationHours(currentHours) : "—"}</dd>
            <dt>Tiempo total</dt><dd>{formatDurationHours(totalHours)}</dd>
            <dt>ID promociones</dt><dd className={activity.promo_ids ? "" : "is-pending"}>{activity.promo_ids || "Pendiente"}</dd>
            <dt>ID ofertas</dt><dd className={activity.oferta_ids ? "" : "is-pending"}>{activity.oferta_ids || "Pendiente"}</dd>
          </dl>
        </section>
      </div>

      <div className="special-drawer-foot">
        {canSyncSupabase ? (
          <button type="button" className="btn btn-primary special-btn-sm" onClick={onSave} disabled={saveDisabled}>
            <Save size={14} aria-hidden="true"/> {saveLabel}
          </button>
        ) : <span/>}
        <div className="special-drawer-foot-actions">
          {isFidelizacion && (
            <button type="button" className="btn btn-outline special-btn-sm" onClick={() => onExportOrce(activity)} title="Descargar archivo plano para ORCE">
              <Download size={14} aria-hidden="true"/> Exportar ORCE
            </button>
          )}
          <button type="button" className="btn btn-outline special-btn-sm" onClick={() => (isFidelizacion ? onOpenFidelizacion() : onEditSku(activity))}>
            <Edit3 size={14} aria-hidden="true"/> {isFidelizacion ? "Abrir Fidelización" : "Editar SKU"}
          </button>
        </div>
      </div>
    </aside>
  );
}
