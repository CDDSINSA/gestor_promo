import React, { useRef, useState } from "react";
import { ArrowRight, Clock3, UserCheck, Users } from "lucide-react";
import { SPECIAL_REQUEST_STATUSES } from "../../constants";
import { classNames } from "../../utils/common";
import { formatDurationHours, getSpecialRequestStatusKey } from "../../utils/promoHelpers";
import { getAdjacentStatuses, getDropHint, isFidelizacionRequest } from "./statusMoves";

// Chrome emite dragleave antes de dragend cuando se suelta en una zona no permitida;
// se usa el último dragover reciente para saber sobre qué columna se soltó.
const RECENT_DRAGOVER_MS = 250;

export function getStatusBoardLabel(status) {
  if (status === "Aprobado") return "Aprobadas";
  if (status === "Nuevo") return "Nuevas";
  if (status === "Finalizado") return "Finalizadas";
  return status;
}

function SpecialRequestCard({ item, status, isSelected, isFlash, isPending, isDragging, canDrag, rowCount, totalHours, onOpen, onRequestMove, onDragStart, onDragEnd }) {
  const { next } = getAdjacentStatuses(status);
  const isFidelizacion = isFidelizacionRequest(item);
  const buyer = item.comprador || item.solicitante || "Sin comprador";
  return (
    <article
      data-request-id={item.actividad_id}
      className={classNames("special-request-card", isSelected && "is-selected", isFlash && "is-flash", isPending && "is-pending", isDragging && "is-dragging")}
      draggable={canDrag && !isPending}
      onDragStart={(event) => onDragStart(event, item)}
      onDragEnd={(event) => onDragEnd(event, item)}
    >
      <button type="button" className="special-request-card-main" onClick={() => onOpen(item.actividad_id)} aria-pressed={isSelected}>
        <strong className="special-request-card-title">{item.nombre_actividad || item.actividad_id}</strong>
        <span className="special-request-card-id">{item.actividad_id} · {rowCount} SKU · {item.canal || "Sin canal"}</span>
        {isFidelizacion && <span className="special-request-card-tag">Fidelización</span>}
        {item.motivo_solicitud && <span className="special-request-card-motivo">{item.motivo_solicitud}</span>}
        <span className="special-request-card-meta">
          <span><Users size={13} aria-hidden="true"/>{buyer}</span>
          <span className={item.responsable ? "" : "is-unassigned"}><UserCheck size={13} aria-hidden="true"/>{item.responsable || "Sin asignar"}</span>
          <span><Clock3 size={13} aria-hidden="true"/>{formatDurationHours(totalHours)}</span>
        </span>
      </button>
      {isPending && <span className="special-request-card-pending">Guardando cambio…</span>}
      {canDrag && next && !isPending && (
        <div className="special-request-card-actions">
          <button type="button" className="special-btn-sm special-request-card-advance" onClick={() => onRequestMove(item, next)} aria-label={`Pasar ${item.nombre_actividad || item.actividad_id} a ${next}`}>
            <ArrowRight size={13} aria-hidden="true"/> {next}
          </button>
        </div>
      )}
    </article>
  );
}

export default function SpecialRequestsBoard({
  items,
  getStatus,
  statusFilter,
  selectedId,
  flashId,
  pendingIds,
  canDrag,
  hasDrawer,
  rowCounts,
  getTotalElapsed,
  checkMove,
  onOpen,
  onRequestMove,
}) {
  const [dragItem, setDragItem] = useState(null);
  const [overStatus, setOverStatus] = useState("");
  const dropRef = useRef({ status: "", at: 0, dropped: false });

  const handleDragStart = (event, item) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", item.actividad_id);
    dropRef.current = { status: "", at: 0, dropped: false };
    // Se difiere para que el navegador capture la imagen de arrastre antes de atenuar la tarjeta.
    window.requestAnimationFrame(() => setDragItem(item));
  };

  const handleDragEnd = (_event, item) => {
    const { status, at, dropped } = dropRef.current;
    setDragItem(null);
    setOverStatus("");
    if (dropped || !status || Date.now() - at > RECENT_DRAGOVER_MS) return;
    // Se soltó sobre una columna no permitida: explicar el motivo (y llevar al campo que falta).
    const result = checkMove(item, status);
    if (!result.ok && !result.same) onRequestMove(item, status);
  };

  return (
    <div className={classNames("special-kanban", hasDrawer && "has-drawer", dragItem && "is-dragging")}>
      {SPECIAL_REQUEST_STATUSES.map((status) => {
        const key = getSpecialRequestStatusKey(status);
        const columnItems = items.filter((item) => getStatus(item) === status);
        const result = dragItem ? checkMove(dragItem, status) : null;
        const dropState = !result || result.same ? "" : result.ok ? (result.back ? "drop-back" : "drop-ok") : "drop-no";
        const dimmed = !dragItem && statusFilter && statusFilter !== status;
        return (
          <section
            key={status}
            data-status={key}
            className={classNames("special-column", dimmed && "is-dimmed", dropState, overStatus === status && dropState !== "drop-no" && "is-over")}
            aria-label={`${getStatusBoardLabel(status)}: ${columnItems.length}`}
            onDragOver={(event) => {
              if (!dragItem) return;
              dropRef.current.status = status;
              dropRef.current.at = Date.now();
              if (result?.ok) {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (overStatus !== status) setOverStatus(status);
              } else {
                event.dataTransfer.dropEffect = "none";
              }
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget) && overStatus === status) setOverStatus("");
            }}
            onDrop={(event) => {
              event.preventDefault();
              const item = dragItem;
              dropRef.current.dropped = true;
              setDragItem(null);
              setOverStatus("");
              if (item && result?.ok) onRequestMove(item, status);
            }}
          >
            <header className="special-column-head">
              <strong><span className={classNames("special-status-dot", `status-dot-${key}`)} aria-hidden="true"/>{getStatusBoardLabel(status)}</strong>
              <span>{columnItems.length}</span>
            </header>
            <div className="special-column-list">
              {dropState && <div className="special-drop-hint">{getDropHint(result, status)}</div>}
              {columnItems.map((item) => (
                <SpecialRequestCard
                  key={item.actividad_id}
                  item={item}
                  status={status}
                  isSelected={selectedId === item.actividad_id}
                  isFlash={flashId === item.actividad_id}
                  isPending={pendingIds.has(item.actividad_id)}
                  isDragging={dragItem?.actividad_id === item.actividad_id}
                  canDrag={canDrag}
                  rowCount={rowCounts.get(item.actividad_id) || 0}
                  totalHours={getTotalElapsed(item)}
                  onOpen={onOpen}
                  onRequestMove={onRequestMove}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                />
              ))}
              {!columnItems.length && !dropState && <div className="special-column-empty">Sin solicitudes</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
