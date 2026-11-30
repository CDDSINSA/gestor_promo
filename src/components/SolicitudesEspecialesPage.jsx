import { getRowSegmentList } from "../features/promotions/application/segmentScope";
import { callRpc } from "../services/supabase/http";
import { useSkuLookup } from "../features/skuMaster/SkuLookupContext";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  Columns3,
  Download,
  Edit3,
  ListChecks,
  Plus,
  Rows3,
  Save,
  Search,
  Percent,
  X,
} from "lucide-react";
import { SPECIAL_REQUEST_ARCHIVED_STATUS, SPECIAL_REQUEST_STATUSES } from "../constants";
import { PERMISSIONS, ROLE_LABELS } from "../constants/permissions";
import { usePermissions } from "../hooks/usePermissions";
import { classNames } from "../utils/common";
import {
  addElapsedHours,
  diffHours,
  formatDurationHours,
  getSpecialRequestStatusKey,
  normalizeActividad,
  normalizeResponsableSolicitud,
  normalizeSpecialRequestStatus,
  numberFromHours,
} from "../utils/promoHelpers";
import PromosPageView from "./PromosPage";
import { Button, Card, CardContent, Header } from "./ui";
import SpecialRequestsBoard, { getStatusBoardLabel } from "../features/specialRequests/SpecialRequestsBoard";
import SpecialRequestDrawer from "../features/specialRequests/SpecialRequestDrawer";
import { checkStatusMove } from "../features/specialRequests/statusMoves";
import {
  exportFidelizacionOrce,
  finalizarSolicitudFidelizacion,
  loadFidelizacionExport,
} from "../services/fidelizacionService";
import { buildBuyerNameMap, resolveBuyerName } from "../features/fidelizacion/buyerNames";
import "../styles/pages/promociones-compartido.page.css";
import "../styles/pages/special-requests.page.css";

// Tiempo que un cambio de estado queda pendiente para poder deshacerlo antes de guardarlo
// (así no se envían notificaciones de un movimiento hecho por error).
const STATUS_UNDO_MS = 5000;
const TOAST_MS = 4500;

function normalizeIdList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .join(", ");
}

export default function SolicitudesEspecialesPage({ actividades = [], setActividades, rows = [], setRows, comentarios = [], setComentarios, compradores = [], jerarquiaCategorias = [], segmentosClientes = [], skuMaster = {}, skuMasterCount = 0, skuMasterStatus = null, onRefreshSkuMaster, onCancelSkuMaster, responsablesSolicitudes = [], setLogs, setActive, onSaveSupabase, supabaseReady, supabaseConnection = null, saveSupabaseStatus, isSyncing, refreshStatus = { type: "idle", message: "" } }) {
  const lookupSkus = useSkuLookup();
  const { can } = usePermissions();
  const canManageRequests = can(PERMISSIONS.MANAGE_SOLICITUDES);
  const canFidelizacion = can(PERMISSIONS.VIEW_FIDELIZACION);
  const canChangeStatus = can(PERMISSIONS.CHANGE_REQUEST_STATUS);
  const [statusSaving, setStatusSaving] = useState(false);
  const canCreateSpecial = can(PERMISSIONS.CREATE_SPECIAL_PROMO);
  // Comprador (crea especiales) y Administrador pueden corregir la vigencia; el Ejecutor solo la ve.
  const canEditRequestDates = canManageRequests || canCreateSpecial;
  const canSyncSupabase = can(PERMISSIONS.SYNC_SUPABASE);
  const [activeTab, setActiveTab] = useState("seguimiento");
  const [dismissedRefreshMessage, setDismissedRefreshMessage] = useState("");
  useEffect(() => {
    if (!refreshStatus.message || refreshStatus.type === "error") return undefined;
    const timer = window.setTimeout(() => setDismissedRefreshMessage(refreshStatus.message), 5000);
    return () => window.clearTimeout(timer);
  }, [refreshStatus.message, refreshStatus.type]);
  const visibleRefreshMessage = refreshStatus.message && (refreshStatus.type === "error" || refreshStatus.message !== dismissedRefreshMessage) ? refreshStatus.message : "";
  const [search, setSearch] = useState("");
  const [buyerFilter, setBuyerFilter] = useState("Todos");
  const [statusFilter, setStatusFilter] = useState("");
  const [viewMode, setViewMode] = useState("tablero");
  const [selectedId, setSelectedId] = useState("");
  const [detailId, setDetailId] = useState("");
  const [pendingMoves, setPendingMoves] = useState({});
  const [flashId, setFlashId] = useState("");
  const [toast, setToast] = useState(null);
  const [focusResponsableKey, setFocusResponsableKey] = useState(0);
  const [finishModal, setFinishModal] = useState(null);
  const [assignmentError, setAssignmentError] = useState("");

  const buyerNames = useMemo(() => buildBuyerNameMap(compradores), [compradores]);
  // Responsables: personas ADMIN u OPER (RPC solicitudes_responsables_directory).
  // Sin Supabase (modo local) se usa el catalogo responsables_solicitudes.
  const [usuariosResponsables, setUsuariosResponsables] = useState(null);
  useEffect(() => {
    if (!supabaseReady || !supabaseConnection) {
      setUsuariosResponsables(null);
      return undefined;
    }
    let cancelled = false;
    callRpc(supabaseConnection, "solicitudes_responsables_directory")
      .then((data) => {
        if (cancelled) return;
        setUsuariosResponsables((Array.isArray(data) ? data : []).map((user) => ({
          responsable_id: user.id,
          nombre: String(user.nombre || "").trim(),
          area: ROLE_LABELS[user.rol] || user.rol || "",
          activo: true,
        })));
      })
      .catch((error) => {
        if (cancelled) return;
        console.warn("No se pudo cargar la lista de responsables (ADMIN/OPER).", error);
        setUsuariosResponsables([]);
      });
    return () => { cancelled = true; };
  }, [supabaseReady, supabaseConnection]);
  const responsables = useMemo(() => {
    const seen = new Set();
    const source = usuariosResponsables || (responsablesSolicitudes || []).map(normalizeResponsableSolicitud);
    return source
      .filter((item) => item.activo !== false && item.nombre)
      .filter((item) => {
        const key = item.nombre.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }, [usuariosResponsables, responsablesSolicitudes]);
  const rowCounts = useMemo(() => rows.reduce((acc, row) => {
    const id = row.actividadId || row.actividad_id || "";
    if (id) acc.set(id, (acc.get(id) || 0) + 1);
    return acc;
  }, new Map()), [rows]);

  const specialRequests = useMemo(() => actividades
    .map(normalizeActividad)
    .filter((item) => canFidelizacion || !(String(item.actividad_id || "").startsWith("FID-") || item.subtipo === "FIDELIZACION"))
    .filter((item) => (item.tipo_actividad === "ESPECIAL" || String(item.actividad_id || "").startsWith("FID-")) && normalizeSpecialRequestStatus(item.estado) !== SPECIAL_REQUEST_ARCHIVED_STATUS), [actividades, canFidelizacion]);
  const buyerOptions = useMemo(() => {
    const values = specialRequests.map((item) => item.comprador || item.solicitante).filter(Boolean);
    return ["Todos", ...Array.from(new Set(values)).sort((a, b) => a.localeCompare(b))];
  }, [specialRequests]);
  const filteredRequests = useMemo(() => {
    const term = search.trim().toLowerCase();
    const buyerTerm = buyerFilter === "Todos" ? "" : buyerFilter;
    return specialRequests.filter((item) => {
      const buyer = item.comprador || item.solicitante || "";
      const matchesBuyer = !buyerTerm || buyer === buyerTerm;
      const matchesTerm = !term || `${item.actividad_id} ${item.nombre_actividad} ${buyer} ${item.responsable} ${item.canal} ${item.motivo_solicitud || ""}`.toLowerCase().includes(term);
      return matchesBuyer && matchesTerm;
    });
  }, [specialRequests, search, buyerFilter]);
  const selected = specialRequests.find((item) => item.actividad_id === selectedId) || filteredRequests[0] || null;
  const selectedRows = useMemo(() => selected ? rows.filter((row) => (row.actividadId || row.actividad_id || row.catalogo_id || row.catalogoId || "") === selected.actividad_id) : [], [rows, selected]);
  const firstSelectedRow = selectedRows[0] || {};
  const selectedInitialPromoType = firstSelectedRow.tipoPromo || firstSelectedRow.tipo_promo || "Descuento";
  const selectedActivityContext = selected ? {
    actividad_id: selected.actividad_id,
    nombre_actividad: selected.nombre_actividad,
    alcance_tipo: firstSelectedRow.alcanceTipo || firstSelectedRow.alcance_tipo || selected.alcance_tipo || "CANAL",
    alcance_valor: firstSelectedRow.alcanceValor || firstSelectedRow.alcance_valor || selected.alcance_valor || selected.canal || "",
    canal: selected.canal || "",
    // Aplica a segmentos si alguno de sus SKU tiene segmentos (cada SKU puede tener los suyos).
    aplica_segmento: selectedRows.some((row) => getRowSegmentList(row).length) ? "SI" : (selected.aplica_segmento || "NO"),
    segmento_cliente: (firstSelectedRow.alcanceTipo || firstSelectedRow.alcance_tipo) === "SEGMENTO" ? (firstSelectedRow.alcanceValor || firstSelectedRow.alcance_valor || "") : "",
  } : null;

  const clearFilters = () => {
    setSearch("");
    setBuyerFilter("Todos");
    setStatusFilter("");
  };

  const applyActivityChanges = (activity, changes, action) => {
    const updated = normalizeActividad({ ...activity, ...changes });
    setActividades((prev) => prev.map((item) => {
      const current = normalizeActividad(item);
      return current.actividad_id === updated.actividad_id ? updated : item;
    }));
    setSelectedId(updated.actividad_id);
    if (action) {
      setLogs((prev) => [{
        fecha: new Date().toLocaleString(),
        usuario: updated.responsable || updated.comprador || updated.solicitante || "Seguimiento",
        catalogo: updated.nombre_actividad,
        accion: action,
      }, ...prev]);
    }
  };

  const updateField = (activity, field, value) => {
    if (!activity) return;
    if (field === "responsable") {
      const currentStatus = normalizeSpecialRequestStatus(activity.estado);
      if (value && currentStatus !== "Aprobado" && currentStatus !== "En trabajo") {
        setAssignmentError("Primero debe aprobar la solicitud antes de asignar responsable.");
        return;
      }
      setAssignmentError("");
      const action = value !== activity.responsable ? `Asigno responsable de ${activity.actividad_id}: ${value || "Sin asignar"}` : "";
      if (value && currentStatus === "Aprobado") {
        performStatusChange({ ...activity, responsable: value }, "En trabajo", { responsable: value }, action || `Solicitud ${activity.actividad_id} pasa a En trabajo`);
        return;
      }
      applyActivityChanges(activity, { responsable: value, fecha_modificacion: new Date().toISOString() }, action);
      return;
    }
    const action = field === "nombre_actividad" && value !== activity.nombre_actividad
      ? `Actualizo nombre de solicitud ${activity.actividad_id}: ${value}`
      : (field === "fecha_inicio" || field === "fecha_fin") && value !== activity[field]
        ? `Cambio ${field === "fecha_fin" ? "fecha fin" : "fecha inicio"} de solicitud ${activity.actividad_id}: ${value || "sin fecha"}`
        : "";
    applyActivityChanges(activity, { [field]: value, fecha_modificacion: new Date().toISOString() }, action);
  };

  const performStatusChange = async (activity, nextStatus, extraChanges = {}, customAction = "", { queued = false } = {}) => {
    if (!activity || !canChangeStatus || (statusSaving && !queued)) return false;
    const currentStatus = normalizeSpecialRequestStatus(activity.estado);
    const targetStatus = normalizeSpecialRequestStatus(nextStatus);
    if (currentStatus === targetStatus) return;

    // Guardar cambios de estado del canvas directamente; la asignacion conserva su flujo de edicion.
    if (!canManageRequests || (supabaseReady && !Object.hasOwn(extraChanges, "responsable"))) {
      setStatusSaving(true);
      setAssignmentError("");
      try {
        const saved = await callRpc(supabaseConnection, "cambiar_estado_solicitud", {
          p_actividad_id: activity.actividad_id,
          p_estado: targetStatus,
          p_estado_anterior: activity.estado,
          p_promo_ids: extraChanges.promo_ids || "",
          p_oferta_ids: extraChanges.oferta_ids || "",
        });
        applyActivityChanges(activity, { ...saved, actividad_id: activity.actividad_id }, customAction);
        return true;
      } catch (error) {
        setAssignmentError(error.message || "No se pudo guardar el estado.");
        return false;
      } finally {
        setStatusSaving(false);
      }
    }

    const now = new Date();
    const isoNow = now.toISOString();
    const currentKey = getSpecialRequestStatusKey(currentStatus);
    const targetKey = getSpecialRequestStatusKey(targetStatus);
    const startedAt = activity.fecha_estado || activity[`fecha_${currentKey}`] || activity.fecha_modificacion || activity.fecha_creacion;
    const elapsed = diffHours(startedAt, now);

    applyActivityChanges(activity, {
      estado: targetStatus,
      fecha_modificacion: isoNow,
      fecha_estado: isoNow,
      [`fecha_${targetKey}`]: activity[`fecha_${targetKey}`] || isoNow,
      [`tiempo_${currentKey}_horas`]: addElapsedHours(activity[`tiempo_${currentKey}_horas`], elapsed),
      tiempo_total_horas: addElapsedHours(activity.tiempo_total_horas, elapsed),
      ...extraChanges,
    }, customAction || `Cambio estado de ${activity.actividad_id}: ${currentStatus} -> ${targetStatus}`);
    return true;
  };

  const requestStatusChange = (activity, nextStatus) => {
    if (!activity || !canChangeStatus || statusSaving) return;
    const currentStatus = normalizeSpecialRequestStatus(activity.estado);
    const targetStatus = normalizeSpecialRequestStatus(nextStatus);
    if (currentStatus === targetStatus) return;

    if (targetStatus === "Finalizado") {
      setFinishModal({
        activity,
        promoIds: activity.promo_ids || "",
        ofertaIds: activity.oferta_ids || "",
        error: "",
      });
      return;
    }

    performStatusChange(activity, targetStatus);
  };

  const confirmFinish = async () => {
    if (!finishModal?.activity || !canChangeStatus || statusSaving) return;
    const isFidelizacion = String(finishModal.activity.actividad_id || "").startsWith("FID-") || finishModal.activity.subtipo === "FIDELIZACION";
    const promoIds = normalizeIdList(finishModal.promoIds);
    const ofertaIds = normalizeIdList(finishModal.ofertaIds);
    if (isFidelizacion && (!promoIds || promoIds.toUpperCase() === "ORCE-CARGADO")) {
      setFinishModal((current) => ({ ...current, error: "Registre en ID de promos / ORCE la referencia de la carga realizada en ORCE antes de finalizar." }));
      return;
    }
    if (!isFidelizacion && (!promoIds || !ofertaIds)) {
      setFinishModal((current) => ({ ...current, error: "Para finalizar debe ingresar ID de promo e ID de oferta." }));
      return;
    }

    if (isFidelizacion && canManageRequests && !supabaseReady) {
      try {
        await finalizarSolicitudFidelizacion(supabaseConnection, finishModal.activity.actividad_id, promoIds);
      } catch (err) {
        setFinishModal((current) => ({ ...current, error: err.message }));
        return;
      }
    }

    const saved = await performStatusChange(finishModal.activity, "Finalizado", {
      promo_ids: promoIds || (isFidelizacion ? "ORCE-CARGADO" : ""),
      oferta_ids: ofertaIds || (isFidelizacion ? "ORCE-CARGADO" : ""),
    }, isFidelizacion ? `Finalizó y aplicó descuentos de fidelización para ${finishModal.activity.actividad_id}` : "");
    if (saved) setFinishModal(null);
  };

  const handleExportOrceFromCanvas = async (activity) => {
    if (!activity) return;
    const id = activity.actividad_id || activity.actividadId;
    try {
      const details = await loadFidelizacionExport(supabaseConnection, id);
      if (!details || !details.length) {
        alert(`No se encontraron registros de detalle para la solicitud ${id}.`);
        return;
      }
      const masterData = await lookupSkus(details.map((d) => d.sku));
      const enriched = details.map((d) => {
        const sKey = String(d.sku || "").trim().toLowerCase();
        const skuNum = Number(d.sku);
        const master =
          masterData[d.sku] ||
          masterData[sKey] ||
          (!Number.isNaN(skuNum) ? masterData[String(skuNum)] : null) ||
          {};
        return {
          ...d,
          comprador: resolveBuyerName(d, buyerNames),
          descripcion: d.descripcion || master.descripcion || "",
          division: d.division || master.dep_id || master.division || master.departamento || "",
        };
      });
      await exportFidelizacionOrce(enriched, `ORCE_${id}.xlsx`);
    } catch (e) {
      console.error("Error al exportar ORCE desde canvas:", e);
      alert(`Ocurrió un error al exportar la solicitud ${id}: ${e.message}`);
    }
  };

  const getCurrentElapsed = (activity) => {
    const status = normalizeSpecialRequestStatus(activity.estado);
    if (status === "Finalizado") return 0;
    const key = getSpecialRequestStatusKey(status);
    return diffHours(activity.fecha_estado || activity[`fecha_${key}`] || activity.fecha_creacion);
  };

  const getTotalElapsed = (activity) => numberFromHours(activity.tiempo_total_horas) + getCurrentElapsed(activity);
  // ---- Cambios de estado desde el tablero (arrastrar, botón de tarjeta o panel) ----
  const getEffectiveStatus = useCallback((item) => pendingMoves[item.actividad_id]?.to || normalizeSpecialRequestStatus(item.estado), [pendingMoves]);
  const statusTotals = SPECIAL_REQUEST_STATUSES.reduce((acc, status) => {
    acc[status] = filteredRequests.filter((item) => getEffectiveStatus(item) === status).length;
    return acc;
  }, {});
  const pendingIds = useMemo(() => new Set(Object.keys(pendingMoves)), [pendingMoves]);

  const showToast = useCallback((message, tone = "success", undo = null) => {
    setToast({ id: Date.now(), message, tone, undo });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), toast.undo ? STATUS_UNDO_MS : TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!flashId) return undefined;
    const timer = window.setTimeout(() => setFlashId(""), 1600);
    return () => window.clearTimeout(timer);
  }, [flashId]);

  // Referencias a lo más reciente para los temporizadores (evita cierres obsoletos).
  const performRef = useRef(performStatusChange);
  performRef.current = performStatusChange;
  const requestsRef = useRef(specialRequests);
  requestsRef.current = specialRequests;
  const pendingRef = useRef({});
  const commitChainRef = useRef(Promise.resolve());

  const commitMove = useCallback((actividadId) => {
    const pending = pendingRef.current[actividadId];
    if (!pending) return;
    window.clearTimeout(pending.timer);
    // Se guardan en serie para no chocar con el bloqueo de "guardando".
    commitChainRef.current = commitChainRef.current.then(async () => {
      const activity = requestsRef.current.find((item) => item.actividad_id === actividadId) || pending.activity;
      const action = pending.to === SPECIAL_REQUEST_ARCHIVED_STATUS ? `Archivo solicitud ${actividadId}` : "";
      const saved = await performRef.current(activity, pending.to, {}, action, { queued: true });
      delete pendingRef.current[actividadId];
      setPendingMoves((current) => {
        const nextMoves = { ...current };
        delete nextMoves[actividadId];
        return nextMoves;
      });
      if (saved === false) {
        setFlashId(actividadId);
        showToast(`No se pudo cambiar el estado de ${activity.nombre_actividad || actividadId}.`, "error");
      }
    });
  }, [showToast]);

  // Si se sale del módulo con cambios pendientes, se guardan de inmediato.
  useEffect(() => () => {
    Object.keys(pendingRef.current).forEach((id) => commitMove(id));
  }, [commitMove]);

  const undoMove = (actividadId) => {
    const pending = pendingRef.current[actividadId];
    if (!pending) return;
    window.clearTimeout(pending.timer);
    delete pendingRef.current[actividadId];
    setPendingMoves((current) => {
      const nextMoves = { ...current };
      delete nextMoves[actividadId];
      return nextMoves;
    });
    setFlashId(actividadId);
    setToast(null);
  };

  const scheduleMove = (activity, to) => {
    const id = activity.actividad_id;
    const from = normalizeSpecialRequestStatus(activity.estado);
    const timer = window.setTimeout(() => commitMove(id), STATUS_UNDO_MS);
    pendingRef.current[id] = { to, from, timer, activity };
    setPendingMoves((current) => ({ ...current, [id]: { to, from } }));
    setFlashId(id);
    setAssignmentError("");
    const name = activity.nombre_actividad || id;
    showToast(to === SPECIAL_REQUEST_ARCHIVED_STATUS ? `${name} archivada` : `${name} pasa a ${to}`, "success", () => undoMove(id));
  };

  const checkMove = useCallback((activity, to) => checkStatusMove({
    activity,
    from: getEffectiveStatus(activity),
    to,
    canManageRequests,
  }), [getEffectiveStatus, canManageRequests]);

  const openDetail = (actividadId) => {
    setDetailId(actividadId);
    setAssignmentError("");
  };

  const closeDetail = () => {
    const id = detailId;
    setDetailId("");
    setAssignmentError("");
    window.requestAnimationFrame(() => {
      document.querySelector(`[data-request-id="${CSS.escape(id)}"] .special-request-card-main, tr[data-request-id="${CSS.escape(id)}"]`)?.focus();
    });
  };

  const requestMove = (activity, to) => {
    if (!activity || !canChangeStatus) return;
    if (pendingRef.current[activity.actividad_id]) {
      showToast("Espere a que se guarde el cambio anterior de esta solicitud.", "error");
      return;
    }
    const result = checkMove(activity, to);
    if (result.same) return;
    if (!result.ok) {
      if (result.needsResponsable) {
        openDetail(activity.actividad_id);
        setFocusResponsableKey((value) => value + 1);
      }
      showToast(result.reason, "error");
      return;
    }
    if (result.needsIds) {
      requestStatusChange(activity, "Finalizado");
      return;
    }
    scheduleMove(activity, to);
  };

  const archiveFromDetail = (activity) => {
    if (!canChangeStatus || normalizeSpecialRequestStatus(activity.estado) !== "Finalizado" || pendingRef.current[activity.actividad_id]) return;
    setDetailId("");
    scheduleMove(activity, SPECIAL_REQUEST_ARCHIVED_STATUS);
  };

  const openEditFromDetail = (activity) => {
    setSelectedId(activity.actividad_id);
    setDetailId("");
    setActiveTab("editar");
  };

  // Esc cierra el panel (salvo que haya un modal abierto, que tiene prioridad).
  useEffect(() => {
    if (!detailId) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape" || finishModal || document.querySelector(".modal-backdrop")) return;
      closeDetail();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const detailActivity = detailId ? specialRequests.find((item) => item.actividad_id === detailId) || null : null;
  const detailStatus = detailActivity ? getEffectiveStatus(detailActivity) : "";
  const visibleListRequests = statusFilter ? filteredRequests.filter((item) => getEffectiveStatus(item) === statusFilter) : filteredRequests;
  const detailHidden = Boolean(detailActivity) && !(viewMode === "lista" ? visibleListRequests : filteredRequests).some((item) => item.actividad_id === detailId);
  const hasFilters = Boolean(search.trim()) || buyerFilter !== "Todos" || Boolean(statusFilter);
  const selectedStatus = selected ? normalizeSpecialRequestStatus(selected.estado) : "";
  const selectedIsFidelizacion = Boolean(selected) && (String(selected.actividad_id || "").startsWith("FID-") || selected.subtipo === "FIDELIZACION");
  const saveSupabaseLabel = saveSupabaseStatus === "saving" ? "Guardando..." : saveSupabaseStatus === "error" ? "Reintentar" : saveSupabaseStatus === "success" ? "Guardado" : "Guardar cambios";

  return <div className="special-requests-page">
    <Header title="Solicitudes especiales" subtitle="Seguimiento operativo de promociones especiales desde solicitud hasta resolución." />
    <div className="module-tabs-bar special-request-tabs-bar">
      <div className="special-request-tabs module-tabs" role="tablist" aria-label="Vista de solicitudes especiales">
        <button type="button" role="tab" aria-selected={activeTab === "seguimiento"} className={activeTab === "seguimiento" ? "selected" : ""} onClick={() => setActiveTab("seguimiento")}><ListChecks size={16} aria-hidden="true"/><span>Seguimiento</span></button>
        <button type="button" role="tab" aria-selected={activeTab === "editar"} className={activeTab === "editar" ? "selected" : ""} onClick={() => setActiveTab("editar")}><Edit3 size={16} aria-hidden="true"/><span>Editar solicitud</span></button>
      </div>
      <div className="special-tabs-end">
        {visibleRefreshMessage && <div role="status" aria-live="polite" className={classNames("module-tabs-status", refreshStatus.type === "error" && "error")}>
          {refreshStatus.type === "error" ? <CircleAlert size={14} aria-hidden="true"/> : <CircleCheck size={14} aria-hidden="true"/>}
          <span>{visibleRefreshMessage}</span>
        </div>}
        {canCreateSpecial && <Button className="special-btn-sm" onClick={() => setActive("especial")}><Plus size={15} aria-hidden="true"/> Nueva especial</Button>}
      </div>
    </div>

    <div className="special-toolbar">
      {activeTab === "seguimiento" && <div className="special-status-chips" role="group" aria-label="Filtrar por estado">
        {SPECIAL_REQUEST_STATUSES.map((status) => (
          <button key={status} type="button" className="special-status-chip" aria-pressed={statusFilter === status} onClick={() => setStatusFilter((current) => (current === status ? "" : status))}>
            <span className={classNames("special-status-dot", `status-dot-${getSpecialRequestStatusKey(status)}`)} aria-hidden="true"/>
            {getStatusBoardLabel(status)}
            <strong>{statusTotals[status] || 0}</strong>
          </button>
        ))}
      </div>}
      <div className="special-toolbar-end">
        <label className="special-request-buyer-filter">
          <span className="special-sr-only">Comprador</span>
          <select value={buyerFilter} onChange={(e) => setBuyerFilter(e.target.value)} aria-label="Filtrar por comprador">
            {buyerOptions.map((buyer) => <option key={buyer} value={buyer}>{buyer === "Todos" ? "Todos los compradores" : buyer}</option>)}
          </select>
        </label>
        <div className="search compact special-search">
          <Search size={16} aria-hidden="true"/>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre o ID" aria-label="Buscar solicitud" />
          {search && <button type="button" className="special-search-clear" onClick={() => setSearch("")} aria-label="Limpiar búsqueda"><X size={14}/></button>}
        </div>
        {activeTab === "seguimiento" && <div className="special-view-toggle" role="group" aria-label="Vista">
          <button type="button" aria-pressed={viewMode === "tablero"} onClick={() => setViewMode("tablero")}><Columns3 size={14} aria-hidden="true"/> Tablero</button>
          <button type="button" aria-pressed={viewMode === "lista"} onClick={() => setViewMode("lista")}><Rows3 size={14} aria-hidden="true"/> Lista</button>
        </div>}
      </div>
    </div>

    {activeTab === "seguimiento" && canChangeStatus && viewMode === "tablero" && <p className="special-board-tip">Arrastre una tarjeta a la columna siguiente para cambiar su estado, o use el botón que aparece al pasar el mouse.</p>}

    {activeTab === "seguimiento" && <div className={classNames("special-workspace", detailActivity && "has-drawer")}>
      {viewMode === "tablero" ? (
        <SpecialRequestsBoard
          items={filteredRequests}
          getStatus={getEffectiveStatus}
          statusFilter={statusFilter}
          selectedId={detailId}
          flashId={flashId}
          pendingIds={pendingIds}
          canDrag={canChangeStatus}
          hasDrawer={Boolean(detailActivity)}
          rowCounts={rowCounts}
          getTotalElapsed={getTotalElapsed}
          checkMove={checkMove}
          onOpen={openDetail}
          onRequestMove={requestMove}
        />
      ) : (
        <div className="special-list-view">
          <table className="special-list-table">
            <thead><tr><th>Solicitud</th><th>Estado</th><th>Comprador</th><th>Responsable</th><th>Canal</th><th className="is-number">SKU</th><th className="is-number">Tiempo total</th></tr></thead>
            <tbody>
              {visibleListRequests.map((item) => {
                const status = getEffectiveStatus(item);
                const isSelected = detailId === item.actividad_id;
                return <tr
                  key={item.actividad_id}
                  data-request-id={item.actividad_id}
                  className={classNames(isSelected && "is-selected", flashId === item.actividad_id && "is-flash")}
                  tabIndex={0}
                  aria-selected={isSelected}
                  onClick={() => openDetail(item.actividad_id)}
                  onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDetail(item.actividad_id); } }}
                >
                  <td><strong>{item.nombre_actividad || item.actividad_id}</strong><small>{item.actividad_id}</small></td>
                  <td><span className={classNames("status-badge", `status-${getSpecialRequestStatusKey(status)}`)}>{status}</span></td>
                  <td>{item.comprador || item.solicitante || "Sin comprador"}</td>
                  <td className={item.responsable ? "" : "is-unassigned"}>{item.responsable || "Sin asignar"}</td>
                  <td>{item.canal || "Sin canal"}</td>
                  <td className="is-number">{rowCounts.get(item.actividad_id) || 0}</td>
                  <td className="is-number">{formatDurationHours(getTotalElapsed(item))}</td>
                </tr>;
              })}
            </tbody>
          </table>
          {!visibleListRequests.length && <div className="empty-state">{specialRequests.length ? "No hay solicitudes con estos filtros." : "No hay solicitudes especiales activas."}</div>}
        </div>
      )}
      {detailActivity && <SpecialRequestDrawer
        activity={detailActivity}
        status={detailStatus}
        isPending={pendingIds.has(detailActivity.actividad_id)}
        isHidden={detailHidden}
        rowCount={rowCounts.get(detailActivity.actividad_id) || 0}
        responsables={responsables}
        assignmentError={assignmentError}
        canChangeStatus={canChangeStatus}
        canManageRequests={canManageRequests}
        canSyncSupabase={canSyncSupabase}
        statusSaving={statusSaving}
        saveLabel={saveSupabaseLabel}
        saveDisabled={!supabaseReady || isSyncing}
        focusResponsableKey={focusResponsableKey}
        currentHours={getCurrentElapsed(detailActivity)}
        totalHours={getTotalElapsed(detailActivity)}
        checkMove={checkMove}
        onRequestMove={requestMove}
        onArchive={archiveFromDetail}
        onUpdateField={updateField}
        onSave={onSaveSupabase}
        onExportOrce={handleExportOrceFromCanvas}
        onEditSku={openEditFromDetail}
        onOpenFidelizacion={() => setActive("fidelizacion")}
        onClearFilters={clearFilters}
        onClose={closeDetail}
      />}
    </div>}

    {activeTab === "editar" && assignmentError && <p role="alert" className="modal-error">{assignmentError}</p>}
    {activeTab === "editar" && <div className="special-request-top">
      <Card className="special-request-list-card">
        <CardContent>
          <div className="section-head">
            <div><h2>Solicitudes</h2><span>{filteredRequests.length} visibles</span></div>
          </div>
          <div className="special-request-list">
            {filteredRequests.map((item) => {
              const status = getEffectiveStatus(item);
              const isSelected = selected?.actividad_id === item.actividad_id;
              return <button type="button" key={item.actividad_id} className={classNames("special-request-row", isSelected && "selected")} onClick={() => setSelectedId(item.actividad_id)} aria-pressed={isSelected}>
                <div><strong>{item.nombre_actividad || item.actividad_id}</strong><span>{item.actividad_id} · {item.comprador || item.solicitante || "Sin comprador"}</span></div>
                <span className={classNames("status-badge", `status-${getSpecialRequestStatusKey(status)}`)}>{status}</span>
                <small>{rowCounts.get(item.actividad_id) || 0} SKU · {item.canal || "Sin canal"}</small>
              </button>;
            })}
            {!filteredRequests.length && <div className="empty-state">{hasFilters ? "No hay solicitudes especiales con ese filtro." : "No hay solicitudes especiales activas."}</div>}
          </div>
        </CardContent>
      </Card>

      <Card className="special-request-detail-card">
        <CardContent>
          <div className="section-head">
            <div><h2>{selected ? "Editar solicitud" : "Seleccione una solicitud"}</h2><span>{selected ? `${selected.actividad_id} · ${selectedRows.length} SKU` : "Use la lista para abrir la grilla"}</span></div>
            <div className="toolbar-actions">
              {canSyncSupabase && <Button onClick={onSaveSupabase} disabled={!supabaseReady || isSyncing}><Save size={16}/> {saveSupabaseLabel}</Button>}
            </div>
          </div>
          {selected ? <div className={classNames("special-edit-summary", !selectedIsFidelizacion && "with-dates")}>
            <label className="field"><span>Nombre de solicitud</span><input value={selected.nombre_actividad || ""} readOnly={!canManageRequests} onChange={(e) => updateField(selected, "nombre_actividad", e.target.value)} placeholder="Nombre de solicitud especial" /></label>
            {!selectedIsFidelizacion && <>
              <label className="field"><span>Fecha inicio</span><input type="date" value={selected.fecha_inicio || ""} readOnly={!canEditRequestDates} max={selected.fecha_fin || undefined} onChange={(e) => e.target.value && updateField(selected, "fecha_inicio", e.target.value)} /></label>
              <label className="field"><span>Fecha fin</span><input type="date" value={selected.fecha_fin || ""} readOnly={!canEditRequestDates} min={selected.fecha_inicio || undefined} onChange={(e) => e.target.value && (!selected.fecha_inicio || e.target.value >= selected.fecha_inicio) && updateField(selected, "fecha_fin", e.target.value)} /></label>
            </>}
            <div><strong>{selected.actividad_id}</strong><span>{selected.comprador || selected.solicitante || "Sin comprador"} · {selected.canal || "Sin canal"}</span></div>
            <span className={classNames("status-badge", `status-${getSpecialRequestStatusKey(selectedStatus)}`)}>{selectedStatus}</span>
          </div> : <div className="empty-state">Seleccione una solicitud de la lista para editar sus SKU.</div>}
          {selected && !selectedIsFidelizacion && canEditRequestDates && <small className="special-date-hint">Al guardar un cambio de fecha fin se avisa al Ejecutor. Si la solicitud estaba Aprobada o Finalizada, vuelve a «En trabajo» con el mismo responsable.</small>}
        </CardContent>
      </Card>
    </div>}

    {activeTab === "editar" && selected && (String(selected.actividad_id || "").startsWith("FID-") || selected.subtipo === "FIDELIZACION") ? (
      <Card style={{ marginTop: "1rem" }}>
        <CardContent style={{ padding: "2.5rem 1.5rem", textAlign: "center" }}>
          <div style={{ maxWidth: "560px", margin: "0 auto" }}>
            <div style={{ width: "3.5rem", height: "3.5rem", borderRadius: "0.85rem", background: "#e8f5ee", color: "#006b3f", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 1rem" }}>
              <Percent size={28} />
            </div>
            <h3 style={{ fontSize: "1.15rem", color: "#0f172a", marginBottom: "0.4rem" }}>Solicitud de Actualización de Fidelización</h3>
            <p style={{ color: "#64748b", fontSize: "0.85rem", lineHeight: "1.4", marginBottom: "1.5rem" }}>
              Esta tarea corresponde a la actualización de descuentos permanentes por segmento ({selected.canal}) para <strong>{selected.actividad_id}</strong>. Los SKUs y descuentos se encuentran almacenados en la tabla de staging y se descargan en formato ORCE desde el módulo de Fidelización.
            </p>
            <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap" }}>
              <Button style={{ background: "#006b3f", color: "#fff" }} onClick={() => handleExportOrceFromCanvas(selected)}>
                <Download size={16} /> Descargar Archivo para ORCE
              </Button>
              <Button variant="outline" onClick={() => setActive("fidelizacion")}>
                Abrir Módulo de Fidelización <ArrowRight size={16} />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    ) : activeTab === "editar" && selected ? <div className="special-request-editor">
      <PromosPageView
        key={selected.actividad_id}
        catalogoActivo={{ id: selected.actividad_id, nombre: selected.nombre_actividad, canal: selected.canal }}
        rows={rows}
        setRows={setRows}
        comentarios={comentarios}
        setComentarios={setComentarios}
        compradores={compradores}
        jerarquiaCategorias={jerarquiaCategorias}
        segmentosClientes={segmentosClientes}
        skuMaster={skuMaster}
        skuMasterCount={skuMasterCount}
        setLogs={setLogs}
        skuMasterStatus={skuMasterStatus}
        onRefreshSkuMaster={onRefreshSkuMaster}
        onCancelSkuMaster={onCancelSkuMaster}
        onSaveSupabase={onSaveSupabase}
        supabaseReady={supabaseReady}
        saveSupabaseStatus={saveSupabaseStatus}
        isSyncing={isSyncing}
        activityContext={selectedActivityContext}
        initialComprador={selected.comprador || selected.solicitante || ""}
        lockComprador
        initialTipoPromo={selectedInitialPromoType}
        title="Editar SKU de solicitud"
        subtitle="Corrija descuentos, precios, SKU y comentarios de la solicitud especial seleccionada."
      />
    </div> : activeTab === "editar" ? <div className="empty-state">Seleccione una solicitud de la lista para habilitar la edición.</div> : null}

    {finishModal && <div className="modal-backdrop" role="presentation">
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="finish-special-title">
        <div className="modal-head">
          <div>
            <h2 id="finish-special-title">Finalizar solicitud</h2>
            <p>{finishModal.activity.nombre_actividad || finishModal.activity.actividad_id}</p>
          </div>
          <button type="button" className="icon-btn" onClick={() => setFinishModal(null)}><X size={18}/></button>
        </div>
        <div className="modal-body">
          {String(finishModal.activity.actividad_id || "").startsWith("FID-") || finishModal.activity.subtipo === "FIDELIZACION" ? (
            <div style={{ background: "#ecfdf5", border: "1px solid #a7f3d0", padding: "0.75rem", borderRadius: "0.5rem", color: "#065f46", fontSize: "0.82rem" }}>
              <strong>Actualización de Fidelización:</strong> Finalice después de cargar el archivo en ORCE y registre su referencia en ID de promos / ORCE. Se aplicarán los descuentos al Canasto y el detalle quedará marcado como aplicado.
            </div>
          ) : (
            <p className="modal-note">Para cambiar a Finalizado debe registrar los ID de promos y los ID de oferta. Si hay varios, separelos por coma.</p>
          )}
          <label className="field"><span>ID de promos / ORCE</span><textarea value={finishModal.promoIds} onChange={(e) => setFinishModal((current) => ({ ...current, promoIds: e.target.value, error: "" }))} placeholder="Ej. PROMO-001 o ID ORCE" /></label>
          <label className="field"><span>ID de oferta / ORCE</span><textarea value={finishModal.ofertaIds} onChange={(e) => setFinishModal((current) => ({ ...current, ofertaIds: e.target.value, error: "" }))} placeholder="Ej. OFE-001 o ID ORCE" /></label>
          {assignmentError && <p className="modal-error">{assignmentError}</p>}
          {finishModal.error && <p className="modal-error">{finishModal.error}</p>}
        </div>
        <div className="modal-actions">
          <Button variant="outline" onClick={() => setFinishModal(null)}>Cancelar</Button>
          <Button disabled={statusSaving} onClick={confirmFinish}>Finalizar solicitud</Button>
        </div>
      </div>
    </div>}

    {toast && <div key={toast.id} className={classNames("special-toast", toast.tone === "error" && "is-error")} role={toast.tone === "error" ? "alert" : "status"} aria-live={toast.tone === "error" ? "assertive" : "polite"}>
      {toast.tone === "error" ? <CircleAlert size={16} aria-hidden="true"/> : <CircleCheck size={16} aria-hidden="true"/>}
      <span>{toast.message}</span>
      {toast.undo && <button type="button" className="special-toast-undo" onClick={toast.undo}>Deshacer</button>}
      <button type="button" className="special-toast-close" onClick={() => setToast(null)} aria-label="Cerrar aviso"><X size={14}/></button>
    </div>}
  </div>;
}
