import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CalendarClock, Check, ChevronDown, ChevronRight, ClipboardCopy, ListChecks, RotateCcw, Search, X } from "lucide-react";
import { DIVISIONES_CATALOGO } from "../constants";
import { PERMISSIONS, ROLES, normalizeRole } from "../constants/permissions";
import { useAuth } from "../hooks/useAuth";
import { usePermissions } from "../hooks/usePermissions";
import { classNames } from "../utils/common";
import { normalizeDivisionesCatalogo } from "../utils/promoHelpers";
import { Button, Header } from "./ui";
import {
  buildAvanceKey,
  getCatalogoAvanceId,
  compradorReferencesSenior,
  getCompradorCategoria,
  getCompradorDivisiones,
  getCompradorId,
  getCompradorNombre,
  getAuthorizedCompradoresForAppUser,
  getDivisionOptionsFromCompradores,
  getSeniorIds,
  isAvanceTerminado,
  isCompradorJunior,
  sameDivision,
  toggleAvanceTerminado,
} from "../utils/avanceHelpers";
import {
  AVANCE_STAGES,
  AVANCE_STAGE_LABELS,
  CELL_STATES,
  applyFrozenOrder,
  buildDivisionTotals,
  buildReadyByDivisionText,
  buildReadyForOrceText,
  countByStage,
  filterSeniors,
  findSeniorDivision,
  formatAvanceDate,
  formatCount,
  getAttentionList,
  getCellState,
  getMatrixDivisions,
  getOfertasTerminadas,
  getSeniorProgress,
  getSeniorStage,
  sortSeniors,
} from "../features/avances/avanceBoardModel";
import { formatCatalogDate, getCatalogSchedules } from "../features/catalogSchedule/catalogSchedule";
import { useCatalogToday } from "../features/catalogSchedule/useCatalogToday";
import "../styles/pages/gestion-avances.page.css";

function normalizeKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function getSeniorKey(senior) {
  return getCompradorId(senior) || normalizeKey(getCompradorNombre(senior));
}

function rowMatchesCatalog(row, catalogo) {
  const catalogKeys = [
    catalogo?.id,
    catalogo?.catalogo_id,
    catalogo?.actividad_id,
    catalogo?.actividadId,
    catalogo?.nombre,
    catalogo?.nombre_actividad,
  ].filter(Boolean).map(normalizeKey);
  const rowKeys = [
    row?.actividad_id,
    row?.actividadId,
    row?.catalogo_id,
    row?.catalogoId,
    row?.catalogo,
    row?.catalogo_nombre,
  ].filter(Boolean).map(normalizeKey);
  return rowKeys.some((key) => catalogKeys.includes(key));
}

function uniqueCount(rows, field) {
  return new Set((rows || []).map((row) => row?.[field]).filter(Boolean)).size;
}

function isBuyerName(row, names) {
  const rowBuyer = normalizeKey(row?.comprador);
  return names.some((name) => normalizeKey(name) === rowBuyer);
}

function useMediaQuery(query) {
  const getMatch = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(getMatch);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

const CELL_STATE_TEXT = {
  [CELL_STATES.TERMINADO]: "Terminado",
  [CELL_STATES.TERMINADO_VACIO]: "Terminado sin ofertas",
  [CELL_STATES.EN_CARGA]: "En proceso",
  [CELL_STATES.SIN_CARGA]: "Sin ofertas",
};

export default function GestionAvancesPage({
  catalogo,
  rows = [],
  catalogoResumen = [],
  compradores = [],
  jerarquiaCategorias = [],
  avances = {},
  setAvanceCatalogos,
  setLogs,
  onSaveAvance,
  onBack,
  onOpenCatalogo,
}) {
  const { can, role } = usePermissions();
  // Un comprador solo ve su equipo (él, su Senior y sus Junior). La vista completa es para
  // Admin, Marketing y Operaciones (igual criterio que Carga de promociones).
  const restrictBuyerScope = normalizeRole(role) === ROLES.BUYER;
  const { appUser } = useAuth();
  const currentUserName = appUser?.nombre || appUser?.email || "Usuario";
  const today = useCatalogToday();
  const isCompact = useMediaQuery("(max-width: 640px)");
  const canEditAvances = can(PERMISSIONS.EDIT_AVANCES);
  const canSyncSupabase = can(PERMISSIONS.SYNC_SUPABASE);
  const [savingAvanceKeys, setSavingAvanceKeys] = useState(() => new Set());
  // { message, retry } del último guardado fallido.
  const [avanceSaveError, setAvanceSaveError] = useState(null);
  // Los guardados de avance van en fila para que dos clics seguidos lleguen a Supabase en orden.
  const avanceSaveQueueRef = useRef(Promise.resolve());
  const canOpenPromos = can(PERMISSIONS.VIEW_PROMOS);
  const catalogoId = getCatalogoAvanceId(catalogo);
  const divisionOptions = useMemo(() => getDivisionOptionsFromCompradores(compradores, DIVISIONES_CATALOGO), [compradores]);
  const activeBuyers = useMemo(() => compradores.filter((buyer) => buyer.activo !== false), [compradores]);
  const buyerScopeNames = useMemo(() => {
    if (!restrictBuyerScope) return null;
    return new Set(getAuthorizedCompradoresForAppUser(appUser, compradores, true).map((buyer) => normalizeKey(getCompradorNombre(buyer))));
  }, [restrictBuyerScope, appUser, compradores]);
  const seniors = useMemo(() => activeBuyers.filter((buyer) => !isCompradorJunior(buyer)
    && (!buyerScopeNames || buyerScopeNames.has(normalizeKey(getCompradorNombre(buyer))))), [activeBuyers, buyerScopeNames]);
  const juniors = useMemo(() => activeBuyers.filter(isCompradorJunior), [activeBuyers]);
  const [stageFilter, setStageFilter] = useState("todos");
  const [query, setQuery] = useState("");
  const [sortMode, setSortMode] = useState("atrasados");
  const [expandedKeys, setExpandedKeys] = useState(() => new Set());
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");
  const [undoToast, setUndoToast] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [activeCellId, setActiveCellId] = useState("");
  const tableRef = useRef(null);
  const copyMenuRef = useRef(null);

  const scopedRows = useMemo(() => {
    return rows.filter((row) => rowMatchesCatalog(row, catalogo));
  }, [rows, catalogo]);
  const scopedSummaryRows = useMemo(() => {
    const catalogKeys = [
      catalogo?.id,
      catalogo?.catalogo_id,
      catalogo?.actividad_id,
      catalogo?.actividadId,
    ].filter(Boolean).map(normalizeKey);
    return (catalogoResumen || []).filter((item) => {
      const activityKey = normalizeKey(item.actividad_id || item.actividadId || item.catalogo_id);
      return activityKey && catalogKeys.includes(activityKey);
    });
  }, [catalogoResumen, catalogo]);
  const hasScopedSummary = scopedSummaryRows.length > 0;
  const hierarchyByDepId = useMemo(() => new Map((jerarquiaCategorias || []).filter((item) => item.activo !== false && item.dep_id).map((item) => [normalizeKey(item.dep_id), item])), [jerarquiaCategorias]);
  const buyerDivisionMap = useMemo(() => {
    const map = new Map();
    activeBuyers.forEach((buyer) => {
      const name = normalizeKey(getCompradorNombre(buyer));
      const divisions = getCompradorDivisiones(buyer);
      if (name && divisions.length) map.set(name, divisions);
    });
    return map;
  }, [activeBuyers]);
  const getRowDivisionCandidates = (row) => {
    const hierarchyDivision = hierarchyByDepId.get(normalizeKey(row?.dep_id || row?.depId || row?.dept))?.division;
    const rowDivisions = getCompradorDivisiones({ division: row?.division });
    const buyerDivisions = buyerDivisionMap.get(normalizeKey(row?.comprador)) || [];
    const primaryCandidates = hierarchyDivision
      ? [hierarchyDivision]
      : rowDivisions.length === 1
        ? rowDivisions
        : [];
    const candidates = primaryCandidates.length
      ? primaryCandidates
      : buyerDivisions.length === 1
        ? buyerDivisions
        : [];
    const seen = new Set();
    return candidates
      .map((division) => String(division || "").trim())
      .filter(Boolean)
      .filter((division) => {
        const key = normalizeKey(division);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  };
  const rowMatchesDivision = (row, division) => getRowDivisionCandidates(row).some((candidate) => sameDivision(candidate, division));
  const involvedDivisions = useMemo(() => {
    const divisions = [];
    const seen = new Set();
    scopedRows.forEach((row) => {
      getRowDivisionCandidates(row).forEach((division) => {
        const key = normalizeKey(division);
        if (!key || seen.has(key)) return;
        seen.add(key);
        divisions.push(division);
      });
    });
    return divisions;
  }, [scopedRows, hierarchyByDepId, buyerDivisionMap]);
  const divisionesCatalogo = useMemo(() => {
    const selected = normalizeDivisionesCatalogo(catalogo?.divisiones);
    const base = selected.length ? selected : divisionOptions.length ? divisionOptions : involvedDivisions;
    return base.filter((division, index, source) => source.findIndex((item) => sameDivision(item, division)) === index);
  }, [catalogo, divisionOptions, involvedDivisions]);

  const getSupportJuniors = (senior, division) => {
    const directMatches = juniors.filter((junior) => compradorReferencesSenior(junior, senior));
    const candidates = directMatches.length
      ? directMatches
      : juniors.filter((junior) => !getSeniorIds(junior).length && getCompradorDivisiones(junior).some((juniorDivision) => sameDivision(juniorDivision, division)));

    return candidates.filter((junior) => {
      const juniorDivisions = getCompradorDivisiones(junior);
      return !juniorDivisions.length || juniorDivisions.some((juniorDivision) => sameDivision(juniorDivision, division));
    });
  };

  const getSeniorConfiguredDivisions = (senior) => {
    const divisionsByKey = new Map();
    const addDivision = (division) => {
      if (!division || !divisionesCatalogo.some((catalogDivision) => sameDivision(catalogDivision, division))) return;
      const key = normalizeKey(division);
      if (key && !divisionsByKey.has(key)) divisionsByKey.set(key, division);
    };

    getCompradorDivisiones(senior).forEach(addDivision);
    juniors
      .filter((junior) => compradorReferencesSenior(junior, senior))
      .flatMap(getCompradorDivisiones)
      .forEach(addDivision);

    return Array.from(divisionsByKey.values());
  };

  const seniorSummaries = useMemo(() => seniors.map((senior) => {
    const seniorName = getCompradorNombre(senior);
    const managedDivisions = getSeniorConfiguredDivisions(senior);
    const divisions = managedDivisions.map((division) => {
      const supportJuniors = getSupportJuniors(senior, division);
      const responsibleNames = [seniorName, ...supportJuniors.map(getCompradorNombre).filter(Boolean)];
      const summaryRows = hasScopedSummary
        ? scopedSummaryRows.filter((row) => isBuyerName(row, responsibleNames) && sameDivision(row.division, division))
        : [];
      const divisionRows = hasScopedSummary
        ? []
        : scopedRows.filter((row) => isBuyerName(row, responsibleNames) && rowMatchesDivision(row, division));
      const summaryPromos = summaryRows.reduce((total, row) => total + (Number(row.promociones_count || row.promocionesCount || row.promociones || 0) || 0), 0);
      const summarySkus = summaryRows.reduce((total, row) => total + (Number(row.skus_count || row.skusCount || row.skus || 0) || 0), 0);
      const terminado = isAvanceTerminado(avances, catalogoId, division, seniorName);
      const avanceEntry = avances?.[buildAvanceKey(catalogoId, division, seniorName)];
      return {
        division,
        terminado,
        fechaEstado: terminado ? (avanceEntry?.fecha_estado || avanceEntry?.fecha || "") : "",
        juniors: supportJuniors.map(getCompradorNombre).filter(Boolean),
        tienePromos: hasScopedSummary ? summaryPromos > 0 : divisionRows.length > 0,
        ofertas: hasScopedSummary ? summaryPromos : divisionRows.length,
        ofertasEquipo: hasScopedSummary ? summaryPromos : divisionRows.length,
        skus: hasScopedSummary ? summarySkus : uniqueCount(divisionRows, "sku"),
        skusDivision: hasScopedSummary ? summarySkus : uniqueCount(divisionRows, "sku"),
      };
    });
    const completas = divisions.filter((division) => division.terminado).length;
    const divisionesConPromos = divisions.filter((division) => division.tienePromos).length;
    const completo = divisions.length > 0 && completas === divisions.length;
    return {
      key: getSeniorKey(senior),
      id: getCompradorId(senior),
      name: seniorName,
      categoria: getCompradorCategoria(senior) || "Senior",
      divisions,
      completas,
      divisionesConSku: divisionesConPromos,
      divisionesConPromos,
      completo,
      juniors: Array.from(new Set(divisions.flatMap((division) => division.juniors))),
      ofertas: divisions.reduce((total, division) => total + division.ofertas, 0),
      skus: divisions.reduce((total, division) => total + division.skus, 0),
    };
  }).filter((senior) => senior.divisions.length > 0), [avances, catalogoId, divisionesCatalogo, scopedRows, scopedSummaryRows, hasScopedSummary, seniors, juniors, buyerDivisionMap, hierarchyByDepId]);

  const totalDivisiones = seniorSummaries.reduce((total, senior) => total + senior.divisions.length, 0);
  const totalDivisionesCompletas = seniorSummaries.reduce((total, senior) => total + senior.completas, 0);
  const totalOfertas = seniorSummaries.reduce((total, senior) => total + senior.ofertas, 0);
  const ofertasTerminadas = getOfertasTerminadas(seniorSummaries);
  const ofertasTerminadasPct = totalOfertas ? Math.round((ofertasTerminadas / totalOfertas) * 100) : 0;
  const progress = totalDivisiones ? Math.round((totalDivisionesCompletas / totalDivisiones) * 100) : 0;
  const stageCounts = useMemo(() => countByStage(seniorSummaries), [seniorSummaries]);
  const matrixDivisions = useMemo(() => getMatrixDivisions(divisionesCatalogo, seniorSummaries, sameDivision), [divisionesCatalogo, seniorSummaries]);
  const divisionTotals = useMemo(() => buildDivisionTotals(matrixDivisions, seniorSummaries, sameDivision), [matrixDivisions, seniorSummaries]);
  const attentionList = useMemo(() => getAttentionList(seniorSummaries), [seniorSummaries]);
  const schedule = useMemo(() => (catalogo ? getCatalogSchedules(catalogo, today)[0] : null), [catalogo, today]);
  const summariesRef = useRef(seniorSummaries);
  summariesRef.current = seniorSummaries;

  // Orden congelado: se recalcula al cambiar filtro, búsqueda u orden, o al recargar datos,
  // pero NO al marcar una división. Así la fila no se mueve bajo el cursor.
  const freshOrderKeys = useMemo(
    () => sortSeniors(filterSeniors(seniorSummaries, { stage: stageFilter, query }), sortMode).map((senior) => senior.key),
    [seniorSummaries, stageFilter, query, sortMode],
  );
  const [frozenOrderKeys, setFrozenOrderKeys] = useState(null);
  // Cambia al recargar datos (compradores u ofertas), no al marcar terminado.
  const seniorKeysForExpand = seniorSummaries.map((senior) => senior.key).join("|");
  const dataSignature = seniorSummaries.map((senior) => `${senior.key}:${senior.ofertas}`).join("|");
  useEffect(() => {
    setFrozenOrderKeys(null);
  }, [stageFilter, query, sortMode, catalogoId, dataSignature]);
  useEffect(() => {
    if (frozenOrderKeys === null) setFrozenOrderKeys(freshOrderKeys);
  }, [frozenOrderKeys, freshOrderKeys]);
  const orderKeys = frozenOrderKeys || freshOrderKeys;
  const visibleSeniors = applyFrozenOrder(orderKeys, seniorSummaries);
  const freshKeySet = new Set(freshOrderKeys);
  const orderIsStale = orderKeys.join("|") !== freshOrderKeys.join("|");
  const reorderNow = () => setFrozenOrderKeys(freshOrderKeys);

  useEffect(() => {
    if (!copyMenuOpen) return undefined;
    const close = (event) => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      if (event.type === "mousedown" && copyMenuRef.current?.contains(event.target)) return;
      setCopyMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [copyMenuOpen]);

  useEffect(() => {
    if (!undoToast) return undefined;
    const timer = window.setTimeout(() => setUndoToast(null), 8000);
    return () => window.clearTimeout(timer);
  }, [undoToast]);

  // El comprador ve su fila ya desplegada con el detalle por división.
  useEffect(() => {
    if (restrictBuyerScope) setExpandedKeys(new Set(seniorSummaries.map((senior) => senior.key)));
  }, [restrictBuyerScope, seniorKeysForExpand]);

  const toggleExpanded = (key) => setExpandedKeys((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const goToSenior = (key) => {
    setStageFilter("todos");
    setQuery("");
    setExpandedKeys((current) => new Set(current).add(key));
    window.requestAnimationFrame(() => {
      document.getElementById(`avance-row-${key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  const copyText = async (text, okMessage) => {
    setCopyMenuOpen(false);
    try {
      await navigator.clipboard.writeText(text);
      setLiveMessage(okMessage);
    } catch {
      setLiveMessage("No se pudo copiar al portapapeles.");
    }
  };

  const setAvanceSaving = (key, saving) => setSavingAvanceKeys((current) => {
    const next = new Set(current);
    if (saving) next.add(key); else next.delete(key);
    return next;
  });

  // Cada clic se guarda solo en Supabase (sin botón Guardar). Si falla, se deshace en pantalla.
  const toggleDivision = async (divisionStatus, seniorName, { fromUndo = false } = {}) => {
    const division = divisionStatus?.division;
    if (!setAvanceCatalogos || !catalogoId || !division || !seniorName) return;
    const avanceKey = buildAvanceKey(catalogoId, division, seniorName);
    if (savingAvanceKeys.has(avanceKey)) return;
    const previousEntry = avances?.[avanceKey];
    const nextStatus = divisionStatus.terminado ? "Reabierto" : "Terminado";
    const previousStatus = divisionStatus.terminado ? "Terminado" : "Pendiente";
    const doneMessage = `${division} de ${seniorName}: ${nextStatus === "Terminado" ? "marcada terminada" : "reabierta"}.`;
    const addLog = () => setLogs?.((currentLogs) => [{
      fecha: new Date().toLocaleString(),
      usuario: currentUserName,
      catalogo: catalogo?.nombre || catalogoId,
      accion: `Avance de división ${division} (${seniorName}): ${nextStatus}`,
      row_id: "",
      campo: "avance_division",
      valor_anterior: previousStatus,
      valor_nuevo: nextStatus,
      fecha_cierre: nextStatus === "Terminado" ? new Date().toISOString() : "",
    }, ...currentLogs]);
    const offerUndo = () => {
      if (fromUndo) return;
      setUndoToast({ id: Date.now(), message: doneMessage, division, seniorName });
    };

    setUndoToast(null);
    setAvanceCatalogos((current) => toggleAvanceTerminado(current, catalogoId, division, seniorName));
    if (!canSyncSupabase || !onSaveAvance) {
      addLog();
      setLiveMessage(doneMessage);
      offerUndo();
      return;
    }

    setAvanceSaveError(null);
    setAvanceSaving(avanceKey, true);
    setLiveMessage(`Guardando ${division} de ${seniorName}…`);
    try {
      const save = () => onSaveAvance({
        ...(previousEntry || {}),
        catalogo_id: catalogoId,
        catalogo: catalogo?.nombre || previousEntry?.catalogo || "",
        division,
        comprador: seniorName,
        terminado: nextStatus === "Terminado",
        fecha_estado: new Date().toISOString(),
      });
      const pending = avanceSaveQueueRef.current.then(save, save);
      avanceSaveQueueRef.current = pending.catch(() => {});
      const result = await pending;
      if (result && result.ok === false) {
        setAvanceCatalogos((current) => {
          const next = { ...(current || {}) };
          if (previousEntry) next[avanceKey] = previousEntry; else delete next[avanceKey];
          return next;
        });
        const detail = result.message || "No se pudo guardar el avance.";
        setAvanceSaveError({
          message: `No se guardó ${division} de ${seniorName}. Se restauró el estado anterior. ${detail}`,
          retry: () => toggleDivision(divisionStatus, seniorName, { fromUndo }),
        });
        setLiveMessage(`Error al guardar ${division} de ${seniorName}.`);
      } else {
        addLog();
        setLiveMessage(`Guardado: ${doneMessage}`);
        offerUndo();
      }
    } catch (error) {
      setAvanceCatalogos((current) => {
        const next = { ...(current || {}) };
        if (previousEntry) next[avanceKey] = previousEntry; else delete next[avanceKey];
        return next;
      });
      setAvanceSaveError({
        message: `No se guardó ${division} de ${seniorName}. Se restauró el estado anterior. ${error?.message || ""}`.trim(),
        retry: () => toggleDivision(divisionStatus, seniorName, { fromUndo }),
      });
    } finally {
      setAvanceSaving(avanceKey, false);
    }
  };

  const undoLastChange = () => {
    if (!undoToast) return;
    const senior = summariesRef.current.find((item) => item.name === undoToast.seniorName);
    const status = findSeniorDivision(senior, undoToast.division, sameDivision);
    setUndoToast(null);
    if (status) toggleDivision(status, undoToast.seniorName, { fromUndo: true });
  };

  // Prevención de errores: se confirma solo lo riesgoso (terminar sin ofertas, o sacar a alguien de la lista de ORCE).
  const requestToggle = (status, senior) => {
    if (!status) return;
    if (!status.terminado && !status.ofertas) {
      setConfirmState({
        status, seniorName: senior.name,
        title: `¿Terminar ${status.division} sin ofertas?`,
        body: `${senior.name} no tiene ofertas cargadas en ${status.division}. Confirme solo si esta división no participa en ${catalogo?.nombre || "el catálogo"}.`,
        confirmLabel: "Sí, terminar sin ofertas",
      });
      return;
    }
    if (status.terminado && getSeniorStage(senior) === AVANCE_STAGES.LISTO) {
      setConfirmState({
        status, seniorName: senior.name,
        title: `¿Reabrir ${status.division}?`,
        body: `${senior.name} saldrá de la lista "Listo para ORCE". Si Operaciones ya cargó esta división, coordine con ellos antes de cambiarla.`,
        confirmLabel: "Reabrir división",
      });
      return;
    }
    toggleDivision(status, senior.name);
  };

  const confirmToggle = () => {
    const pending = confirmState;
    setConfirmState(null);
    if (pending) toggleDivision(pending.status, pending.seniorName);
  };

  // Matriz navegable con flechas: una sola parada de Tab (patrón grid con tabindex itinerante).
  const cellId = (rowIndex, colIndex) => `${rowIndex}:${colIndex}`;
  const focusCell = (rowIndex, colIndex, rowStep, colStep) => {
    const table = tableRef.current;
    if (!table) return;
    let r = rowIndex + rowStep;
    let c = colIndex + colStep;
    while (r >= 0 && c >= 0 && r < visibleSeniors.length && c < matrixDivisions.length) {
      const target = table.querySelector(`[data-cell="${cellId(r, c)}"]`);
      if (target) {
        setActiveCellId(cellId(r, c));
        target.focus();
        return;
      }
      r += rowStep;
      c += colStep;
    }
  };
  const onCellKeyDown = (event, rowIndex, colIndex) => {
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    focusCell(rowIndex, colIndex, move[0], move[1]);
  };
  const firstCellId = (() => {
    for (let r = 0; r < visibleSeniors.length; r += 1) {
      for (let c = 0; c < matrixDivisions.length; c += 1) {
        if (findSeniorDivision(visibleSeniors[r], matrixDivisions[c], sameDivision)) return cellId(r, c);
      }
    }
    return "";
  })();
  const activeExists = visibleSeniors.some((senior, r) => matrixDivisions.some((division, c) =>
    cellId(r, c) === activeCellId && findSeniorDivision(senior, division, sameDivision)));
  const tabStopId = activeExists ? activeCellId : firstCellId;

  const stageFilters = [
    { id: "todos", label: "Todos", count: stageCounts.todos },
    { id: AVANCE_STAGES.LISTO, label: AVANCE_STAGE_LABELS[AVANCE_STAGES.LISTO], count: stageCounts[AVANCE_STAGES.LISTO] },
    { id: AVANCE_STAGES.EN_CARGA, label: AVANCE_STAGE_LABELS[AVANCE_STAGES.EN_CARGA], count: stageCounts[AVANCE_STAGES.EN_CARGA] },
    { id: AVANCE_STAGES.SIN_INICIAR, label: AVANCE_STAGE_LABELS[AVANCE_STAGES.SIN_INICIAR], count: stageCounts[AVANCE_STAGES.SIN_INICIAR] },
  ];
  const columnCount = matrixDivisions.length + 3;

  const chipContent = (status, state, saving) => <>
    <span className="avance-chip-icon" aria-hidden="true">
      {saving ? <span className="avance-spinner"/> : status.terminado ? <Check size={12} strokeWidth={3}/> : null}
    </span>
    <span className="avance-chip-value">{state === CELL_STATES.TERMINADO_VACIO ? "–" : formatCount(status.ofertas)}</span>
  </>;

  const describeCell = (senior, status, state) => {
    const date = status.terminado ? formatAvanceDate(status.fechaEstado) : "";
    return `${CELL_STATE_TEXT[state]}${date ? ` el ${date}` : ""}, ${formatCount(status.ofertas)} ofertas, ${formatCount(status.skus)} SKU`;
  };

  // Chip de división: botón de alternancia (editor) o texto (solo lectura).
  const renderChip = (senior, status, { rowIndex, colIndex, compact = false } = {}) => {
    const state = getCellState(status);
    const saving = savingAvanceKeys.has(buildAvanceKey(catalogoId, status.division, senior.name));
    const description = describeCell(senior, status, state);
    if (!canEditAvances) {
      return <span className={classNames("avance-chip", `is-${state}`)} title={`${status.division}: ${description}`}>
        <span className="avance-sr-only">{status.division}: {description}</span>
        <span aria-hidden="true" className="avance-chip-inner">{chipContent(status, state, false)}</span>
      </span>;
    }
    const gridProps = compact ? {} : {
      "data-cell": cellId(rowIndex, colIndex),
      tabIndex: tabStopId === cellId(rowIndex, colIndex) ? 0 : -1,
      onKeyDown: (event) => onCellKeyDown(event, rowIndex, colIndex),
      onFocus: () => setActiveCellId(cellId(rowIndex, colIndex)),
    };
    return <button type="button" className={classNames("avance-chip", `is-${state}`, saving && "is-saving")} disabled={saving}
      aria-pressed={status.terminado} aria-label={`${status.division}, ${senior.name}: terminado`}
      title={`${status.division}: ${description}\nClic para ${status.terminado ? "reabrir" : "marcar terminado"}`}
      onClick={() => requestToggle(status, senior)} {...gridProps}>
      <span className="avance-sr-only">{description}</span>
      <span aria-hidden="true" className="avance-chip-inner">{chipContent(status, state, saving)}</span>
    </button>;
  };

  const renderProgress = (senior) => {
    const stage = getSeniorStage(senior);
    const seniorProgress = getSeniorProgress(senior);
    return <div className={classNames("avance-mini", `is-${stage}`)}>
      <div className="avance-bar is-small" aria-hidden="true"><span style={{ width: `${seniorProgress}%` }}/></div>
      <span className="avance-fraction">
        {stage === AVANCE_STAGES.LISTO && <Check size={12} strokeWidth={3} aria-hidden="true"/>}
        {senior.completas}/{senior.divisions.length}
      </span>
      <span className="avance-sr-only">{AVANCE_STAGE_LABELS[stage]}</span>
    </div>;
  };

  const renderDetail = (senior) => <tr className="avance-detail-row">
    <td colSpan={columnCount}>
      <ul className="avance-detail-list">
        {senior.divisions.map((status) => {
          const state = getCellState(status);
          const saving = savingAvanceKeys.has(buildAvanceKey(catalogoId, status.division, senior.name));
          const date = status.terminado ? formatAvanceDate(status.fechaEstado) : "";
          return <li key={status.division} className={`is-${state}`}>
            <div className="avance-detail-main">
              <strong>{status.division}</strong>
              <span>{formatCount(status.ofertas)} ofertas · {formatCount(status.skus)} SKU · {status.juniors.length ? `Apoyo: ${status.juniors.join(", ")}` : "Sin apoyo junior"}</span>
            </div>
            <span className={classNames("avance-state-tag", `is-${state}`)}>{CELL_STATE_TEXT[state]}{date ? ` · ${date}` : ""}</span>
            {canEditAvances && <Button variant="outline" className="avance-detail-action" disabled={saving} onClick={() => requestToggle(status, senior)}>
              {saving ? "Guardando..." : status.terminado ? "Reabrir" : "Marcar terminado"}
            </Button>}
          </li>;
        })}
      </ul>
    </td>
  </tr>;

  const renderCompactCards = () => <ul className="avance-cards">
    {visibleSeniors.map((senior) => {
      const stage = getSeniorStage(senior);
      return <li key={senior.key} id={`avance-row-${senior.key}`} className={classNames("avance-card", `is-${stage}`, !freshKeySet.has(senior.key) && "is-stale")}>
        <div className="avance-card-head">
          <div>
            <strong>{senior.name}</strong>
            {senior.juniors.length > 0 && <small>Jr: {senior.juniors.join(", ")}</small>}
          </div>
          {renderProgress(senior)}
        </div>
        <ul className="avance-card-divisions">
          {senior.divisions.map((status) => <li key={status.division}>
            <span>{status.division}</span>
            {renderChip(senior, status, { compact: true })}
          </li>)}
        </ul>
      </li>;
    })}
  </ul>;

  const renderMatrix = () => <div className="avance-matrix-wrap" role="region" aria-label="Matriz de avance por comprador y división" tabIndex={-1}>
    <table className="avance-matrix" ref={tableRef}>
      <caption className="avance-sr-only">Ofertas cargadas por comprador y división. Use las flechas para moverse entre divisiones y Enter para marcar o reabrir.</caption>
      <thead>
        <tr>
          <th scope="col" className="avance-col-buyer">Comprador</th>
          <th scope="col" className="avance-col-progress">Divisiones</th>
          {matrixDivisions.map((division) => <th key={division} scope="col" className="avance-col-division"><span title={division}>{division}</span></th>)}
          <th scope="col" className="avance-col-num">Ofertas</th>
        </tr>
      </thead>
      <tbody>
        {visibleSeniors.length ? visibleSeniors.map((senior, rowIndex) => {
          const stage = getSeniorStage(senior);
          const expanded = expandedKeys.has(senior.key);
          const stale = !freshKeySet.has(senior.key);
          return <React.Fragment key={senior.key}>
            <tr id={`avance-row-${senior.key}`} className={classNames("avance-row", `is-${stage}`, expanded && "is-expanded", stale && "is-stale")}>
              <th scope="row" className="avance-col-buyer">
                <button type="button" className="avance-expand" aria-expanded={expanded} onClick={() => toggleExpanded(senior.key)}>
                  {expanded ? <ChevronDown size={16} aria-hidden="true"/> : <ChevronRight size={16} aria-hidden="true"/>}
                  <span>
                    <strong>{senior.name}</strong>
                    {senior.juniors.length > 0 && <small>Jr: {senior.juniors.join(", ")}</small>}
                    {stale && <small className="avance-stale-note">Ya no coincide con el filtro</small>}
                  </span>
                </button>
              </th>
              <td className="avance-col-progress">{renderProgress(senior)}</td>
              {matrixDivisions.map((division, colIndex) => {
                const status = findSeniorDivision(senior, division, sameDivision);
                if (!status) return <td key={division} className="avance-cell is-na"><span aria-hidden="true">–</span><span className="avance-sr-only">No aplica</span></td>;
                return <td key={division} className="avance-cell">{renderChip(senior, status, { rowIndex, colIndex })}</td>;
              })}
              <td className="avance-col-num">{formatCount(senior.ofertas)}</td>
            </tr>
            {expanded && renderDetail(senior)}
          </React.Fragment>;
        }) : <tr><td colSpan={columnCount}><div className="empty-state">Ningún comprador coincide con el filtro.</div></td></tr>}
      </tbody>
      {!restrictBuyerScope && <tfoot>
        <tr>
          <th scope="row" className="avance-col-buyer">Total del catálogo</th>
          <td className="avance-col-progress"><span className="avance-fraction">{totalDivisionesCompletas}/{totalDivisiones}</span></td>
          {divisionTotals.map((total) => <td key={total.division} className={classNames("avance-cell", total.completa && "is-complete")}>
            <span className="avance-fraction" title={`${total.division}: ${total.terminados} de ${total.responsables} responsables terminaron`}>
              {total.completa && <Check size={12} strokeWidth={3} aria-hidden="true"/>}{total.terminados}/{total.responsables}
            </span>
          </td>)}
          <td className="avance-col-num"><strong>{formatCount(totalOfertas)}</strong></td>
        </tr>
      </tfoot>}
    </table>
  </div>;

  return <div className="avance-page">
    <div className="toolbar page-header-toolbar">
      <Header title={restrictBuyerScope ? "Mi avance" : "Gestión de Avances"} subtitle={`${restrictBuyerScope ? "Avance de su equipo por división" : "Estado de carga por comprador Senior"} · ${catalogo?.nombre || "catálogo planificado"}`} />
      <div className="toolbar-actions">
        <Button variant="outline" onClick={onBack}><ArrowLeft size={16}/> Volver</Button>
        {canOpenPromos && <Button onClick={() => onOpenCatalogo?.(catalogo)}><ListChecks size={16}/> Trabajar catálogo</Button>}
      </div>
    </div>

    <div className="avance-sr-only" role="status" aria-live="polite">{liveMessage}</div>

    {avanceSaveError && <div className="avance-autosave-error" role="alert">
      <span>{avanceSaveError.message}</span>
      <div>
        <Button variant="outline" onClick={() => { const retry = avanceSaveError.retry; setAvanceSaveError(null); retry?.(); }}><RotateCcw size={14}/> Reintentar</Button>
        <button type="button" className="avance-icon-btn" aria-label="Cerrar aviso" onClick={() => setAvanceSaveError(null)}><X size={16}/></button>
      </div>
    </div>}

    <section className={classNames("avance-summary card", restrictBuyerScope && "is-buyer")} aria-label="Resumen del catálogo">
      <div className="avance-summary-progress">
        <div className="avance-summary-label">
          <strong>{progress}%</strong>
          <span>avance general</span>
          {schedule?.next && <span className={classNames("avance-deadline", `is-${schedule.tone}`)}>
            <CalendarClock size={14} aria-hidden="true"/>
            {schedule.next.label} · {formatCatalogDate(schedule.next.date)} · <strong>{schedule.message}</strong>
          </span>}
        </div>
        <div className="avance-bar" role="progressbar" aria-label="Avance general" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <span style={{ width: `${progress}%` }}/>
        </div>
        <p className="avance-summary-note">
          <span>{totalDivisionesCompletas} de {totalDivisiones} divisiones terminadas</span>
          <span>{formatCount(ofertasTerminadas)} de {formatCount(totalOfertas)} ofertas ya en divisiones terminadas ({ofertasTerminadasPct}%)</span>
        </p>
      </div>
      {!restrictBuyerScope && <div className="avance-stage-filters" role="group" aria-label="Filtrar compradores por estado">
        {stageFilters.map((filter) => <button key={filter.id} type="button" aria-pressed={stageFilter === filter.id}
          className={classNames("avance-stage-filter", `is-${filter.id}`, stageFilter === filter.id && "is-active")}
          onClick={() => setStageFilter(filter.id)}>
          <strong>{filter.count}</strong>
          <span>{filter.label}</span>
        </button>)}
      </div>}
    </section>

    {!restrictBuyerScope && attentionList.length > 0 && <section className="avance-attention" aria-label="Compradores que requieren atención">
      <strong>Requieren atención</strong>
      <ul>
        {attentionList.slice(0, 4).map((item) => <li key={item.key}>
          <button type="button" onClick={() => goToSenior(item.key)}>{item.name}</button>
          <span> · {item.reason}{item.juniors.length ? ` · Jr: ${item.juniors.join(", ")}` : ""}</span>
        </li>)}
        {attentionList.length > 4 && <li><button type="button" onClick={() => { setStageFilter("todos"); setSortMode("atrasados"); }}>y {attentionList.length - 4} más</button></li>}
      </ul>
    </section>}

    <section className="avance-board card" aria-label="Avance por comprador y división">
      {!restrictBuyerScope && <div className="avance-board-tools">
        <label className="avance-search">
          <Search size={16} aria-hidden="true"/>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar comprador, junior o división" aria-label="Buscar comprador, junior o división"/>
        </label>
        <label className="avance-sort">
          <span>Ordenar</span>
          <select value={sortMode} onChange={(event) => setSortMode(event.target.value)}>
            <option value="atrasados">Pendientes primero</option>
            <option value="listos">Listos primero</option>
            <option value="nombre">Nombre (A-Z)</option>
          </select>
        </label>
        {orderIsStale && <button type="button" className="avance-reorder" onClick={reorderNow}><RotateCcw size={14} aria-hidden="true"/> Reordenar</button>}
        <div className="avance-copy" ref={copyMenuRef}>
          <Button variant="outline" aria-haspopup="true" aria-expanded={copyMenuOpen} onClick={() => setCopyMenuOpen((open) => !open)}>
            <ClipboardCopy size={16}/> Copiar para ORCE <ChevronDown size={14}/>
          </Button>
          {copyMenuOpen && <div className="avance-copy-menu" role="menu">
            <button type="button" role="menuitem" disabled={!stageCounts[AVANCE_STAGES.LISTO]}
              onClick={() => copyText(buildReadyForOrceText(catalogo?.nombre, seniorSummaries), "Lista de compradores listos copiada.")}>
              <strong>Compradores completos ({stageCounts[AVANCE_STAGES.LISTO]})</strong>
              <small>{stageCounts[AVANCE_STAGES.LISTO] ? "Quienes terminaron todas sus divisiones" : "Ningún comprador ha terminado todas sus divisiones"}</small>
            </button>
            <button type="button" role="menuitem" disabled={!divisionTotals.some((total) => total.terminados)}
              onClick={() => copyText(buildReadyByDivisionText(catalogo?.nombre, matrixDivisions, seniorSummaries, sameDivision), "Divisiones terminadas copiadas.")}>
              <strong>Por división terminada</strong>
              <small>Para cargar a ORCE sin esperar a que el comprador cierre todo</small>
            </button>
          </div>}
        </div>
      </div>}

      {seniorSummaries.length
        ? (isCompact ? renderCompactCards() : renderMatrix())
        : <div className="empty-state">{restrictBuyerScope
          ? "Su usuario no tiene divisiones asignadas en este catálogo. Pida al administrador que revise su comprador en Ajustes."
          : "No hay compradores Senior activos con divisiones en este catálogo."}</div>}

      <div className="avance-board-foot">
        <span className="avance-autosave-hint">
          {canEditAvances
            ? (canSyncSupabase ? "Clic en una división para marcarla o reabrirla · se guarda solo" : "Clic en una división para marcarla o reabrirla")
            : "Solo lectura"}
        </span>
        <ul className="avance-legend" aria-label="Leyenda">
          <li><span className="avance-chip is-terminado"><span className="avance-chip-inner"><span className="avance-chip-icon"><Check size={12} strokeWidth={3} aria-hidden="true"/></span><span className="avance-chip-value">12</span></span></span> Terminado</li>
          <li><span className="avance-chip is-en_carga"><span className="avance-chip-inner"><span className="avance-chip-icon"/><span className="avance-chip-value">12</span></span></span> En proceso</li>
          <li><span className="avance-chip is-sin_carga"><span className="avance-chip-inner"><span className="avance-chip-icon"/><span className="avance-chip-value">0</span></span></span> Sin ofertas</li>
          <li><span className="avance-chip is-terminado_vacio"><span className="avance-chip-inner"><span className="avance-chip-icon"><Check size={12} strokeWidth={3} aria-hidden="true"/></span><span className="avance-chip-value">–</span></span></span> No participa</li>
          <li><span className="avance-legend-na" aria-hidden="true">–</span> No le corresponde</li>
          <li className="avance-legend-note">El número es la cantidad de ofertas</li>
        </ul>
      </div>
    </section>

    {undoToast && <div className="avance-toast" role="status">
      <Check size={16} aria-hidden="true"/>
      <span>{undoToast.message}</span>
      <button type="button" onClick={undoLastChange}>Deshacer</button>
      <button type="button" className="avance-icon-btn" aria-label="Cerrar" onClick={() => setUndoToast(null)}><X size={16}/></button>
    </div>}

    {confirmState && <ConfirmDialog {...confirmState} onCancel={() => setConfirmState(null)} onConfirm={confirmToggle}/>}
  </div>;
}

function ConfirmDialog({ title, body, confirmLabel, onCancel, onConfirm }) {
  const confirmRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    confirmRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape") onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous && typeof previous.focus === "function") previous.focus();
    };
  }, [onCancel]);
  return <div className="avance-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
    <div className="avance-dialog" role="alertdialog" aria-modal="true" aria-labelledby="avance-dialog-title" aria-describedby="avance-dialog-body">
      <h2 id="avance-dialog-title">{title}</h2>
      <p id="avance-dialog-body">{body}</p>
      <div className="avance-dialog-actions">
        <Button variant="outline" onClick={onCancel}>Cancelar</Button>
        <Button onClick={onConfirm} ref={confirmRef}>{confirmLabel}</Button>
      </div>
    </div>
  </div>;
}
