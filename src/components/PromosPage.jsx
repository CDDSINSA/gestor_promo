import { getBulkSkuCodes } from "../features/promotions/application/bulkImport";
import { priceWithIva } from "../features/promotions/application/promoPrices";
import { useSkuLookup } from "../features/skuMaster/SkuLookupContext";
import { useAiresWeightsLoader } from "../features/promotions/application/AiresWeightsContext";
import {
  buildAiresLineComment,
  getAiresGroupTotal,
  getAiresWeightRequest,
  indexExistingAires,
  isAiresRewardRow,
  isAiresRow,
  normalizeAiresCostWeights,
  parseAiresTable,
  redistributeAiresGroup,
} from "../features/promotions/application/airesCombo";
import React, { useMemo } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  CircleDashed,
  FileSpreadsheet,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Users,
  X,
  Eye,
} from "lucide-react";
import {
  allPromoTypes as todosTipos,
  isComplexPromoType,
  promoLabels as labels,
} from "../promoTypes/promoTypeEngine";
import {
  AIRES_COMPONENT_ROLE,
  AIRES_PROMO_TYPE,
  BULK_COLUMN_AIRES_TABLE,
  BULK_COLUMN_BUY_X_GET_X_TABLE,
  BULK_COLUMN_COMBO_TABLE,
  BULK_COLUMN_MEGAPACK_TABLE,
  BULK_COLUMN_SEGMENT_TABLE,
  BULK_COLUMN_UMBRAL_TABLE,
  BUY_X_GET_X_PROMO_TYPE,
  BUY_X_GET_X_PROMO_TYPES,
  BUY_X_GET_X_V2_PROMO_TYPE,
  MEGAPACK_PROMO_TYPE,
} from "../constants";
import {
  checkSuspiciousPrice,
  formatSegmentValue,
  getRowSegmentList,
  getSegmentKey,
  getSegmentOverlap,
  normalizeSpecialScope,
  orderSegments,
  parseSegmentMatrix,
  resolveRowSegment,
  resolveSegmentInput,
  rowSegmentFieldsFor,
  segmentFields,
} from "../features/promotions/application/segmentScope";
import {
  buildAiresBulkPreview,
  buildBuyXGetXBulkPreview,
  buildComboBulkPreview,
  buildMegapackBulkPreview,
  buildUmbralBulkPreview,
  getDefaultBulkColumnForPromoType,
  getSimplePasteLayout,
  getBulkPasteContent,
  isBulkTableColumn,
  isNumericSku,
  normalizeDiscountValue,
  isDiscountOverLimit,
  blockDiscountOverLimit,
  blockMissingFixedPrice,
  withDiscountLimitNotice,
  MAX_DISCOUNT_PERCENT,
  normalizePastedNumber,
  parseClipboardRows,
  parseClipboardValues,
  readPromoTemplateFile,
} from "../features/promotions/application/bulkImport";
import {
  canUseComboBenefit,
  comboBenefitNeedsValue,
  getComboBenefitValues,
} from "../features/promotions/application/comboBenefits";
import {
  getGridColumnsForPromoType,
  getPromoRowClass,
  hasDiscountWarning,
  toAppRow,
} from "../features/promotions/application/promoGridRows";
import {
  applyPromotionAnulation,
  getPromotionAnulationScope,
  getPromotionAnulationScopeByIds,
  summarizePromotionAnulation,
} from "../features/promotions/application/promotionAnulation";
import {
  countSelectedVisibleIds,
  pruneSelectionToVisible,
  toggleSelectedId,
  toggleVisibleSelection,
} from "../features/promotions/application/promoSelection";
import { buildPromotionCellIssues } from "../features/promotions/application/promotionGridValidation";
import { focusAdjacentPromoGridInput } from "../features/promotions/ui/promoGridKeyboard";
import { getPromoRowActivityId, getPromoRowBuyer, usePromoFilters } from "../hooks/usePromoFilters";
import { usePromoForm } from "../hooks/usePromoForm";
import { usePromos } from "../hooks/usePromos";
import { PERMISSIONS, ROLES, normalizeRole } from "../constants/permissions";
import { useAuth } from "../hooks/useAuth";
import { usePermissions } from "../hooks/usePermissions";
import { formatPromotionValidationIssue, validatePromotions } from "../services/promotionValidationService";
import { classNames, makeId, normalizeValue } from "../utils/common";
import {
  getSegmentosByCanal,
  hasPromoFieldValue,
  isComboRewardRole,
  normalizeCanal,
  normalizeDivisionesCatalogo,
} from "../utils/promoHelpers";
import {
  findAvanceOwner,
  getAvanceDivisionsForOwner,
  getCatalogoAvanceId,
  getAuthorizedCompradorNamesForAppUser,
  getCompradorNombre,
  isAvanceTerminado,
} from "../utils/avanceHelpers";
import { useAvanceAutoSave } from "../features/avances/useAvanceAutoSave";
import { Button, Card, CardContent, Header } from "./ui";
import CatalogPromosModal from "./CatalogPromosModal";
import { SIMPLE_PROMO_MODAL_TYPES, createSimplePromoDraft, getAuditUserLabel } from "../features/promotions/application/simplePromoDraft";
import { renderCell } from "../features/promotions/ui/renderPromoGridCell";
import { TIPOS_CANTIDAD, normalizeTipoCantidad } from "../features/promotions/application/tipoCantidad.js";
import SegmentMultiSelect from "../features/promotions/ui/SegmentMultiSelect";
import "../styles/pages/promociones-compartido.page.css";

// Se mantiene la exportación para no romper importaciones existentes.
export { SegmentMultiSelect };

const PROMO_GRID_PAGE_SIZE = 100;

export default function PromosPage({ catalogoActivo, rows, setRows, comentarios, setComentarios, compradores, jerarquiaCategorias = [], segmentosClientes, skuMaster, skuMasterCount = 0, setLogs, skuMasterStatus, onRefreshSkuMaster, onCancelSkuMaster, onSaveSupabase, onSaveSupabaseDirect, onRefreshPromotionScope, promotionScopeRefreshStatus = { type: "idle", message: "" }, supabaseReady, saveSupabaseStatus, isSyncing, avanceCatalogos = {}, setAvanceCatalogos, onSaveAvance, activityContext = null, initialComprador = "", lockComprador = false, initialTipoPromo = "Descuento", title = "Carga de promociones", subtitle = "Grilla controlada para registrar promociones simples y complejas por comprador.", hideHeader = false, getPromotionSaveStatus = null }) {
  const lookupSkus = useSkuLookup();
  const loadAiresCostWeights = useAiresWeightsLoader();
  // AIRES: pesos por costo de la última tabla leída y aviso si no se pudieron consultar.
  const airesWeightsRef = React.useRef({ weights: {}, notice: "" });
  const masterRef = React.useRef(skuMaster || {});
  masterRef.current = skuMaster || {};
  const [masterError, setMasterError] = React.useState("");
  const [masterBusy, setMasterBusy] = React.useState(false);
  const masterActionRef = React.useRef(false);
  const withArticles = (getSkus, action) => async (...args) => {
    args[0]?.preventDefault?.();
    if (masterActionRef.current) return;
    masterActionRef.current = true;
    setMasterBusy(true);
    setMasterError("");
    try {
      masterRef.current = await lookupSkus(getSkus(...args));
      return await action(...args);
    } catch (error) {
      setMasterError(error.message || "No se pudieron consultar los artículos en la BD. Reintente.");
    } finally {
      masterActionRef.current = false;
      setMasterBusy(false);
    }
  };
  const { appUser } = useAuth();
  const { can, role } = usePermissions();
  const canEditPromos = can(PERMISSIONS.EDIT_PROMOS);
  const canEditAvances = can(PERMISSIONS.EDIT_AVANCES);
  const canSyncSupabase = can(PERMISSIONS.SYNC_SUPABASE);
  const [saveWarning, setSaveWarning] = React.useState(null);
  const [simplePromoModalOpen, setSimplePromoModalOpen] = React.useState(false);
  const [simplePromoDraft, setSimplePromoDraft] = React.useState(() => createSimplePromoDraft(initialTipoPromo));
  const [selectedPromoIds, setSelectedPromoIds] = React.useState(() => new Set());
  const [catalogPromosModalOpen, setCatalogPromosModalOpen] = React.useState(false);
  const [promoGridPage, setPromoGridPage] = React.useState(1);
  const selectVisibleCheckboxRef = React.useRef(null);
  const simplePromoSkuInputRef = React.useRef(null);
  const {
    comprador,
    setComprador,
    tipoActivo,
    setTipoActivo,
    search,
    setSearch,
    bulkColumn,
    setBulkColumn,
    bulkText,
    setBulkText,
    bulkPreview,
    setBulkPreview,
    segmentMode,
    setSegmentMode,
    selectedSegments,
    setSelectedSegments,
    comboDraft,
    setComboDraft,
    showActivityComment,
    setShowActivityComment,
    activityCommentDraft,
    setActivityCommentDraft,
    segmentText,
  } = usePromoForm({ initialComprador, initialTipoPromo });
  const [showBulkTools, setShowBulkTools] = React.useState(false);
  const promoTemplateFileInputRef = React.useRef(null);
  const restrictBuyerScope = normalizeRole(role) === ROLES.BUYER;
  const buyerList = useMemo(
    () => getAuthorizedCompradorNamesForAppUser(appUser, compradores, restrictBuyerScope),
    [appUser, compradores, restrictBuyerScope],
  );
  const compradorSeleccionado = Boolean(comprador);
  const esCompleja = isComplexPromoType(tipoActivo);
  const columnas = getGridColumnsForPromoType(tipoActivo);
  const segmentOptions = getSegmentosByCanal(segmentosClientes, catalogoActivo?.canal);
  // Solicitud especial: alcance canal/tiendas + "¿aplica a segmentos?". Una solicitud vieja con
  // alcance SEGMENTO se trata como canal con esos segmentos por defecto.
  const scopeContext = useMemo(
    () => normalizeSpecialScope(activityContext, activityContext?.canal || catalogoActivo?.canal || ""),
    [activityContext, catalogoActivo?.canal],
  );
  // Segmentos elegidos en la ventana, en el orden del maestro ("1002 | 1003" sin importar el clic).
  const segmentSelectionText = segmentMode && selectedSegments.length ? formatSegmentValue(orderSegments(selectedSegments, segmentOptions)) : "";
  // Segmento que recibe una fila nueva sin segmento propio (selección → valor por defecto de la solicitud).
  const defaultRowSegment = resolveRowSegment({ selection: segmentSelectionText, segmentMode, context: scopeContext });
  const defaultSegmentKey = getSegmentKey(defaultRowSegment);
  // En una solicitud especial con segmentos, una fila sin segmento queda incompleta (no general).
  const requireRowSegment = Boolean(scopeContext) && segmentMode;
  const currentActivityId = activityContext?.actividad_id || catalogoActivo?.actividad_id || catalogoActivo?.actividadId || catalogoActivo?.id || catalogoActivo?.catalogo_id || "";
  const currentActivityName = activityContext?.nombre_actividad || catalogoActivo?.nombre || "Sin catalogo";
  const currentCatalogoAvanceId = getCatalogoAvanceId(activityContext || catalogoActivo) || currentActivityId;
  const canCreatePromotion = compradorSeleccionado && Boolean(currentActivityId);
  const currentBuyerRows = useMemo(() => rows.filter((row) => {
    if (!compradorSeleccionado || !currentActivityId) return false;
    return getPromoRowActivityId(row) === currentActivityId && getPromoRowBuyer(row) === comprador;
  }), [rows, compradorSeleccionado, currentActivityId, comprador]);

  const validationIssues = useMemo(() => {
    if (!compradorSeleccionado) return { errors: [], warnings: [] };
    return validatePromotions(currentBuyerRows, {
      actividades: [activityContext || catalogoActivo].filter(Boolean),
      compradores,
    });
  }, [currentBuyerRows, catalogoActivo, activityContext, compradores, compradorSeleccionado]);

  const cellErrors = useMemo(() => buildPromotionCellIssues(validationIssues), [validationIssues]);

  const handleGridKeyDown = focusAdjacentPromoGridInput;

  const selectedBuyerConfig = compradores.find((buyer) => getCompradorNombre(buyer) === comprador);
  const auditUser = getAuditUserLabel(appUser);
  const stampCreatedPromo = (row) => {
    if (!auditUser) return row;
    return {
      ...row,
      usuarioCrea: row.usuarioCrea || row.usuario_crea || auditUser,
      usuario_crea: row.usuario_crea || row.usuarioCrea || auditUser,
      usuarioEdita: auditUser,
      usuario_edita: auditUser,
      ultima_modificacion_por: auditUser,
      fecha_creacion: row.fecha_creacion || new Date().toISOString(),
      fecha_modificacion: new Date().toISOString(),
    };
  };
  const stampEditedPromo = (row) => {
    if (!auditUser) return row;
    return {
      ...row,
      usuarioEdita: auditUser,
      usuario_edita: auditUser,
      ultima_modificacion_por: auditUser,
      fecha_modificacion: new Date().toISOString(),
    };
  };
  const hierarchyByDepId = useMemo(() => new Map((jerarquiaCategorias || []).filter((item) => item.activo !== false && item.dep_id).map((item) => [normalizeCanal(item.dep_id), item])), [jerarquiaCategorias]);
  const getMasterDivision = (master, fallback = "") => hierarchyByDepId.get(normalizeCanal(master?.dep_id || master?.dept))?.division || fallback;
  // El avance se registra a nombre del Senior (igual que en Gestión de Avances). Si el comprador
  // elegido es un Junior, se muestra y se marca el avance de su Senior.
  const avanceOwner = findAvanceOwner(selectedBuyerConfig, compradores);
  const avanceOwnerName = getCompradorNombre(avanceOwner) || comprador;
  const avanceCatalogo = activityContext || catalogoActivo;
  const buyerDivisionesAvance = avanceOwner
    ? getAvanceDivisionsForOwner(avanceOwner, compradores, normalizeDivisionesCatalogo(avanceCatalogo?.divisiones))
    : [];
  const avanceAutoSave = useAvanceAutoSave({
    avances: avanceCatalogos,
    setAvanceCatalogos,
    onSaveAvance,
    canSync: canSyncSupabase,
    catalogoId: currentCatalogoAvanceId,
    catalogoNombre: avanceCatalogo?.nombre || avanceCatalogo?.nombre_actividad || "",
  });
  const toggleBuyerAvance = (division) => avanceAutoSave.toggle(division, avanceOwnerName);
  const simpleRequiredBulkColumn = tipoActivo === "Precio fijo" ? "precioAhora" : tipoActivo === "Descuento" ? "descuento" : "";
  const isSimpleRequiredValuePaste = bulkColumn === simpleRequiredBulkColumn;
  const {
    activityComments,
    openActivityComments,
    latestActivityComment,
    rowMatchesSkuSegment,
    createGroupForCurrentActivity,
    rowMatchesActiveScope,
    activeRows,
    filteredRows,
    missingBenefitCount,
    benefitStatusText,
    comboGroups,
  } = usePromoFilters({
    rows,
    comentarios,
    currentActivityId,
    compradorSeleccionado,
    comprador,
    tipoActivo,
    search,
    segmentMode,
    segmentText: segmentSelectionText,
  });
  const createComboLine = (role = "principal", overrides = {}) => ({
    id: makeId(role === "reward" ? "combo-reward" : "combo-principal"),
    sku: "",
    cantidad: 1,
    beneficio: role === "reward" ? "gratis" : "descuento",
    valor: "",
    ...overrides,
  });
  const createEmptyComboDraft = (overrides = {}) => ({
    group: "",
    principals: [createComboLine("principal")],
    rewards: [createComboLine("reward")],
    ...overrides,
  });
  const comboPrincipals = Array.isArray(comboDraft.principals) && comboDraft.principals.length
    ? comboDraft.principals
    : [createComboLine("principal", {
      sku: comboDraft.principalSku || "",
      cantidad: comboDraft.principalCantidad || 1,
      beneficio: comboDraft.principalBeneficio || "descuento",
      valor: comboDraft.principalValor || "",
    })];
  const comboRewards = Array.isArray(comboDraft.rewards) && comboDraft.rewards.length
    ? comboDraft.rewards
    : [createComboLine("reward", {
      sku: comboDraft.rewardSku || "",
      cantidad: comboDraft.rewardCantidad || 1,
      beneficio: comboDraft.rewardBeneficio || "gratis",
      valor: comboDraft.rewardValor || "",
    })];
  const comboGroup = comboDraft.group || createGroupForCurrentActivity("Combo");
  const pushLog = (accion) => setLogs((prev) => [{ fecha: new Date().toLocaleString(), usuario: comprador, catalogo: currentActivityName, accion }, ...prev]);
  const toggleSegment = (segmentoId) => setSelectedSegments((prev) => prev.includes(segmentoId) ? prev.filter((item) => item !== segmentoId) : [...prev, segmentoId]);
  const toggleSegmentMode = () => { setSegmentMode((prev) => { if (prev) setSelectedSegments([]); return !prev; }); };
  const applySegmentsToGrid = () => {
    const rowIds = new Set(displayRows.map((row) => row.id));
    const value = segmentMode ? segmentSelectionText : "";
    setRows((prev) => prev.map((row) => rowIds.has(row.id) ? toAppRow(stampEditedPromo({ ...row, ...segmentFields(value) })) : row));
    pushLog(value ? `Aplicó segmentos ${value}` : "Marcó promociones para público general");
  };
  const addActivityComment = () => {
    const texto = normalizeValue(activityCommentDraft);
    if (!texto || !currentActivityId) return;
    const id = makeId("CMT");
    setComentarios((prev) => [{
      id,
      comentario_id: id,
      actividadId: currentActivityId,
      actividad_id: currentActivityId,
      rowId: "",
      row_id: "",
      alcanceComentario: "ACTIVITY",
      alcance_comentario: "ACTIVITY",
      usuario: comprador || "Comprador",
      tipo_usuario: "Comprador",
      texto,
      comentario: texto,
      estado: "Abierto",
      fecha: new Date().toLocaleString(),
      prioridad: "MEDIA",
    }, ...prev]);
    setActivityCommentDraft("");
    setShowActivityComment(false);
    pushLog(`Agregó comentario general en ${currentActivityName}`);
  };
  const buildPromoRow = ({ sku = "", numPagina = "", numero_pagina = "", promoType = tipoActivo, group = "", tipoSku = "", tipoCantidad = "Exacta", cantidadMinima = 1, precioAhora = "", descuento = "", comentario = "", variante = "", segmento = "", aplicaSegmento = "", descripcion = "" } = {}) => {
    const cleanSku = normalizeValue(sku);
    const master = masterRef.current[cleanSku] || {};
    const rowId = makeId("ROW");
    const promoIsComplex = isComplexPromoType(promoType);
    const nextGroup = group || (promoIsComplex ? createGroupForCurrentActivity(promoType) : promoType);
    const buyer = compradores.find((c) => (c.comprador || c.nombre) === comprador);
    // Segmento de la fila: el de la fila (columna Segmento, modal o tabla) → la selección de la
    // ventana → el valor por defecto de la solicitud especial.
    const explicitSegment = aplicaSegmento === "NO" ? "Todos" : segmento;
    const hasExplicitSegment = normalizeValue(explicitSegment) !== "";
    const rowSegment = resolveRowSegment({ explicit: explicitSegment, selection: segmentSelectionText, segmentMode, context: scopeContext });
    const segmentValues = rowSegmentFieldsFor({ segment: rowSegment, requireSegment: requireRowSegment && !hasExplicitSegment });
    const actividadId = currentActivityId;
    const division = getMasterDivision(master, buyer?.division || "");
    const compradorId = buyer?.comprador_id || buyer?.compradorId || buyer?.id || "";
    const resolvedNumPagina = numPagina || numero_pagina || "";
    return toAppRow(stampCreatedPromo({
      row_id: rowId,
      actividad_id: actividadId,
      tipo_promo: promoType,
      grupo_oferta: nextGroup,
      tipo_sku: tipoSku || (promoIsComplex ? "principal" : "simple"),
      variante,
      sku: cleanSku,
      num_pagina: resolvedNumPagina,
      numero_pagina: resolvedNumPagina,
      numPagina: resolvedNumPagina,
      dep_id: master.dep_id || "",
      num_parte: master.vpn || "",
      // AIRES: la descripción de la plantilla reemplaza la del maestro.
      descripcion: descripcion || master.descripcion || "",
      tipo_cantidad: tipoCantidad,
      cantidad_minima: cantidadMinima,
      precio_antes: priceWithIva(master.precio),
      precio_ahora: precioAhora,
      descuento,
      comentario_comprador: comentario,
      ...segmentValues,
      alcance_tipo: scopeContext?.alcance_tipo || "CANAL",
      alcance_valor: scopeContext?.alcance_valor || catalogoActivo?.canal || "",
      comprador_id: compradorId,
      comprador,
      division,
      estado_registro: "BORRADOR",
    }));
  };
  const updateComboDraft = (field, value) => setComboDraft((prev) => ({ ...prev, [field]: value }));
  const updateComboLine = (role, id, field, value) => {
    const collection = role === "reward" ? "rewards" : "principals";
    const fallback = role === "reward" ? comboRewards : comboPrincipals;
    setComboDraft((prev) => ({
      ...prev,
      [collection]: (Array.isArray(prev[collection]) && prev[collection].length ? prev[collection] : fallback)
        .map((line) => line.id === id ? { ...line, [field]: value } : line),
    }));
  };
  const addComboDraftLine = (role) => {
    const collection = role === "reward" ? "rewards" : "principals";
    const fallback = role === "reward" ? comboRewards : comboPrincipals;
    setComboDraft((prev) => ({
      ...prev,
      [collection]: [...(Array.isArray(prev[collection]) && prev[collection].length ? prev[collection] : fallback), createComboLine(role)],
    }));
  };
  const removeComboDraftLine = (role, id) => {
    const collection = role === "reward" ? "rewards" : "principals";
    const fallback = role === "reward" ? comboRewards : comboPrincipals;
    setComboDraft((prev) => {
      const current = Array.isArray(prev[collection]) && prev[collection].length ? prev[collection] : fallback;
      const next = current.filter((line) => line.id !== id);
      return { ...prev, [collection]: next.length ? next : current };
    });
  };
  const startNewCombo = () => setComboDraft(createEmptyComboDraft());
  const addComboPair = withArticles(() => [...comboPrincipals, ...comboRewards].map((line) => line.sku), () => {
    if (!compradorSeleccionado) return;
    const validPrincipals = comboPrincipals
      .map((line) => ({ ...line, sku: normalizeValue(line.sku), cantidad: Math.max(1, Number(line.cantidad) || 1) }))
      .filter((line) => line.sku && canUseComboBenefit(line.beneficio, line.valor));
    const validRewards = comboRewards
      .map((line) => ({ ...line, sku: normalizeValue(line.sku), cantidad: Math.max(1, Number(line.cantidad) || 1) }))
      .filter((line) => line.sku && canUseComboBenefit(line.beneficio, line.valor));
    if (!validPrincipals.length || !validRewards.length) return;
    const group = comboGroup;
    const principalRows = validPrincipals.map((line) => {
      const benefit = getComboBenefitValues(line.beneficio, line.valor);
      return buildPromoRow({
        sku: line.sku,
        promoType: "Combo",
        group,
        tipoSku: "principal",
        tipoCantidad: "Exacta",
        cantidadMinima: line.cantidad,
        precioAhora: benefit.precioAhora,
        descuento: benefit.descuento,
        comentario: `Combo ${group}: principal compra ${line.cantidad}`,
      });
    });
    const rewardRows = validRewards.map((line) => {
      const benefit = getComboBenefitValues(line.beneficio, line.valor, true);
      return buildPromoRow({
        sku: line.sku,
        promoType: "Combo",
        group,
        tipoSku: "regalia",
        tipoCantidad: "Exacta",
        cantidadMinima: line.cantidad,
        precioAhora: benefit.precioAhora,
        descuento: benefit.descuento,
        comentario: `Combo ${group}: regalia entrega ${line.cantidad}`,
      });
    });
    setRows((prev) => [...prev, ...principalRows, ...rewardRows]);
    setComboDraft(createEmptyComboDraft());
    pushLog(`Agregó combo completo ${group}: ${validPrincipals.length} principal(es) y ${validRewards.length} regalía(s)`);
  });
  const addRow = (sku = "") => {
    if (!canCreatePromotion) return;
    sku = normalizeValue(sku);
    if (sku && !isNumericSku(sku)) return;
    if (tipoActivo === "Combo" || tipoActivo === AIRES_PROMO_TYPE) return;
    const newRow = buildPromoRow({ sku });
    setRows((prev) => [...prev, newRow]);
    pushLog(`Agregó SKU ${sku || "sin código"} en ${tipoActivo}`);
  };
  const openAddPromoModal = () => {
    if (!canCreatePromotion) return;
    if (!SIMPLE_PROMO_MODAL_TYPES.includes(tipoActivo)) {
      addRow();
      return;
    }
    setSimplePromoDraft(createSimplePromoDraft(tipoActivo, segmentMode ? selectedSegments : []));
    setSimplePromoModalOpen(true);
  };
  const updateSimplePromoDraft = (field, value) => {
    setSimplePromoDraft((current) => ({ ...current, [field]: value, error: "" }));
  };
  const closeSimplePromoModal = () => {
    setSimplePromoModalOpen(false);
    setSimplePromoDraft(createSimplePromoDraft(tipoActivo, segmentMode ? selectedSegments : []));
  };
  const submitSimplePromo = withArticles(() => [simplePromoDraft.sku], (event) => {
    event.preventDefault();
    if (!canCreatePromotion) return;
    const sku = normalizeValue(simplePromoDraft.sku);
    const promoType = SIMPLE_PROMO_MODAL_TYPES.includes(simplePromoDraft.tipoPromo) ? simplePromoDraft.tipoPromo : tipoActivo;
    const precioAhora = normalizeValue(simplePromoDraft.precioAhora);
    const descuento = normalizeValue(simplePromoDraft.descuento);
    if (!sku) {
      setSimplePromoDraft((current) => ({ ...current, error: "Ingrese un SKU para crear la promocion." }));
      return;
    }
    if (!isNumericSku(sku)) {
      setSimplePromoDraft((current) => ({ ...current, error: "El SKU debe contener solo numeros." }));
      return;
    }
    if (promoType === "Descuento" && !descuento) {
      setSimplePromoDraft((current) => ({ ...current, error: "Ingrese el descuento de la promocion." }));
      return;
    }
    if (descuento && isDiscountOverLimit(descuento)) {
      setSimplePromoDraft((current) => ({ ...current, error: `El descuento no puede ser mayor a ${MAX_DISCOUNT_PERCENT}%.` }));
      return;
    }
    if (promoType === "Precio fijo" && !precioAhora) {
      setSimplePromoDraft((current) => ({ ...current, error: "Ingrese el precio fijo con IVA." }));
      return;
    }
    const draftSegments = Array.isArray(simplePromoDraft.segmentos) ? simplePromoDraft.segmentos : [];
    // Sin segmentos en el modal: la fila toma la selección de la ventana o la de la solicitud.
    const segmentoVal = segmentMode ? formatSegmentValue(orderSegments(draftSegments, segmentOptions)) : "Todos";
    const aplicaSegmento = segmentMode ? "" : "NO";
    if (requireRowSegment && !segmentoVal && !defaultRowSegment) {
      setSimplePromoDraft((current) => ({ ...current, error: "La solicitud aplica a segmentos: seleccione al menos un segmento para este SKU." }));
      return;
    }
    const newRow = buildPromoRow({
      sku,
      numPagina: simplePromoDraft.numPagina || "",
      numero_pagina: simplePromoDraft.numPagina || "",
      promoType,
      tipoCantidad: simplePromoDraft.tipoCantidad || "Exacta",
      cantidadMinima: Math.max(1, Number(simplePromoDraft.cantidadMinima) || 1),
      precioAhora: precioAhora ? normalizePastedNumber(precioAhora) : "",
      descuento: descuento ? normalizeDiscountValue(descuento) : "",
      comentario: normalizeValue(simplePromoDraft.comentario),
      segmento: segmentoVal,
      aplicaSegmento,
    });
    setRows((prev) => [...prev, newRow]);
    pushLog(`Agregó SKU ${sku} en ${promoType}`);
    closeSimplePromoModal();
  });
  const pasteSkus = async () => {
    if (!canCreatePromotion) return;
    setShowBulkTools(true);
    try {
      const text = await navigator.clipboard.readText();
      masterRef.current = await lookupSkus(getBulkSkus(text, getDefaultBulkColumnForPromoType(tipoActivo) || "sku"));
      if (tipoActivo === "Umbral") { setBulkColumn(BULK_COLUMN_UMBRAL_TABLE); setBulkText(text); setBulkPreview(buildUmbralBulkPreview(text, masterRef.current)); return; }
      if (tipoActivo === "Combo") { setBulkColumn(BULK_COLUMN_COMBO_TABLE); setBulkText(text); setBulkPreview(buildComboBulkPreview(text, masterRef.current)); return; }
      if (tipoActivo === AIRES_PROMO_TYPE) { await refreshAiresWeights(text); setBulkColumn(BULK_COLUMN_AIRES_TABLE); setBulkText(text); setBulkPreview(buildBulkPreviewItems(text, BULK_COLUMN_AIRES_TABLE)); return; }
      if (BUY_X_GET_X_PROMO_TYPES.includes(tipoActivo)) { setBulkColumn(BULK_COLUMN_BUY_X_GET_X_TABLE); setBulkText(text); setBulkPreview(buildBuyXGetXBulkPreview(text, masterRef.current, tipoActivo)); return; }
      if (tipoActivo === MEGAPACK_PROMO_TYPE) { setBulkColumn(BULK_COLUMN_MEGAPACK_TABLE); setBulkText(text); setBulkPreview(buildMegapackBulkPreview(text, masterRef.current)); return; }
      parseClipboardValues(text).forEach(addRow);
    } catch (error) {
      setMasterError(error.message || "No se pudo consultar la BD o leer el portapapeles.");
      setBulkColumn(getDefaultBulkColumnForPromoType(tipoActivo) || "sku");
    }
  };
  const changeBulkColumn = (value) => { setBulkColumn(value); setBulkPreview([]); };
  const changeTipoActivo = (value) => {
    setTipoActivo(value);
    setBulkPreview([]);
    setShowBulkTools(false);
    const nextBulkColumn = getDefaultBulkColumnForPromoType(value);
    if (nextBulkColumn) setBulkColumn(nextBulkColumn);
    else if (isBulkTableColumn(bulkColumn)) setBulkColumn("sku");
  };
  const getBulkSkus = (text, column) => getBulkSkuCodes(text, column, tipoActivo);
  // AIRES: pide a Supabase los pesos por costo de cada aire. Si la consulta falla o no hay
  // conexión, el aire se reparte por precio regular y la vista previa lo avisa.
  const refreshAiresWeights = async (text) => {
    // Solo las piezas (VPN base repetido en el maestro) entran al reparto; las regalías no.
    const request = getAiresWeightRequest(parseAiresTable(parseClipboardRows(text)), masterRef.current);
    if (!request.length) { airesWeightsRef.current = { weights: {}, notice: "" }; return; }
    if (typeof loadAiresCostWeights !== "function") {
      airesWeightsRef.current = { weights: {}, notice: "Sin conexión para consultar costos: el precio se repartió por precio regular." };
      return;
    }
    try {
      airesWeightsRef.current = { weights: normalizeAiresCostWeights(await loadAiresCostWeights(request)), notice: "" };
    } catch (error) {
      airesWeightsRef.current = { weights: {}, notice: `No se pudo consultar el costo (${error?.message || "error de red"}): el precio se repartió por precio regular. Revise antes de aplicar.` };
    }
  };
  const buildAiresPreview = (text) => {
    const existingAires = indexExistingAires(rows.filter((row) => rowMatchesActiveScope(row) && isAiresRow(row) && String(row.estado_registro || "").toUpperCase() !== "ANULADO"));
    const preview = buildAiresBulkPreview(text, masterRef.current, { costWeightsByCombo: airesWeightsRef.current.weights, existingAires });
    const notice = airesWeightsRef.current.notice;
    return notice ? [{ index: "Aviso", sku: "Costo", descripcion: notice, campo: "Reparto", valorActual: "", valorNuevo: "Precio regular", warning: true, canApply: false }, ...preview] : preview;
  };
  // Tabla SKU × segmento (Descuento / Precio fijo): una fila por SKU y grupo de segmentos con el
  // mismo valor. Si ya existe la fila con ese SKU y esos segmentos, se actualiza.
  const buildSegmentMatrixPreview = (pastedRows) => {
    const isFixedPrice = tipoActivo === "Precio fijo";
    if (!segmentMode) return [{ index: "Aviso", sku: "Segmentos", descripcion: "Active \"¿Aplica a segmentos?\" para usar la tabla SKU × segmento.", campo: "Formato", valorActual: "", valorNuevo: "Sin filas para aplicar", warning: true, canApply: false }];
    const normalizeCell = (raw) => (isFixedPrice ? normalizePastedNumber(raw) : normalizeDiscountValue(raw));
    const { entries, issues } = parseSegmentMatrix(pastedRows, segmentOptions, { normalizeValueCell: normalizeCell });
    const notices = issues.map((issue, index) => ({ index: "Aviso", sku: `Encabezado ${index + 1}`, descripcion: issue.message, campo: "Formato", valorActual: "", valorNuevo: "Revise la tabla", warning: true, canApply: false, blocking: issue.type === "header", blockReason: issue.type === "header" ? "segmento" : undefined }));
    const field = isFixedPrice ? "precioAhora" : "descuento";
    const items = entries.filter((entry) => isNumericSku(entry.sku)).map((entry, index) => {
      const segmentValue = formatSegmentValue(entry.segments);
      const segmentKey = getSegmentKey(segmentValue);
      const master = masterRef.current[entry.sku];
      const matches = rows.filter((row) => rowMatchesActiveScope(row) && rowMatchesSkuSegment(row, entry.sku, segmentKey));
      const overlapRows = rows.filter((row) => rowMatchesActiveScope(row) && normalizeValue(row.sku) === entry.sku && !matches.includes(row) && getRowSegmentList(row).length && getSegmentOverlap(row, segmentFields(segmentValue)).length);
      const suspicious = isFixedPrice ? checkSuspiciousPrice({ price: entry.value, regularPrice: priceWithIva(master?.precio), options: segmentOptions, promoType: tipoActivo }) : null;
      const notes = [
        entry.repeatedSegments.length ? `Segmento(s) ${entry.repeatedSegments.join(", ")} en más de una columna` : "",
        suspicious?.message || "",
        matches.length ? `Actualizara ${matches.length} fila(s) existente(s)` : master?.descripcion || "SKU nuevo sin descripcion del maestro en la BD",
        entry.page ? `Pág. ${entry.page}` : "",
        overlapRows.length ? `Se cruza con fila(s) del mismo SKU (segmentos ${overlapRows.map((row) => row.segmento_cliente).join(" / ")})` : "",
      ].filter(Boolean).join(" | ");
      const extraValues = {};
      if (entry.comment) extraValues.comentario = entry.comment;
      if (entry.page) { extraValues.numPagina = entry.page; extraValues.num_pagina = entry.page; extraValues.numero_pagina = entry.page; }
      const item = { index: index + 1, rowId: matches[0]?.id || null, rowIds: matches.map((row) => row.id), sku: entry.sku, descripcion: notes, campo: `${labels[field]} · Segmentos ${segmentValue}`, valorActual: matches.length ? matches.map((row) => row[field] || "").join(" | ") : "", valorNuevo: entry.value, extraValues, segmentValue, matrixField: field, warning: !master || Boolean(suspicious) || overlapRows.length > 0 || entry.repeatedSegments.length > 0, canApply: entry.repeatedSegments.length === 0 };
      const checked = isFixedPrice ? blockMissingFixedPrice(item, entry.value) : item;
      return isFixedPrice ? checked : blockDiscountOverLimit(checked, entry.value);
    });
    if (!items.length && !notices.length) return [{ index: "Aviso", sku: "Sin filas", descripcion: "Pegue filas con SKU y valores debajo de cada segmento.", campo: "Formato", valorActual: "", valorNuevo: "Sin filas para aplicar", warning: true, canApply: false }];
    return [...notices, ...items];
  };
  const buildBulkPreviewItems = (text = bulkText, column = bulkColumn) => withDiscountLimitNotice(buildBulkPreviewItemsRaw(text, column));
  const buildBulkPreviewItemsRaw = (text = bulkText, column = bulkColumn) => {
    const pastedRows = parseClipboardRows(text); if (!pastedRows.length) return [];
    if (column === BULK_COLUMN_UMBRAL_TABLE) return buildUmbralBulkPreview(text, masterRef.current);
    if (column === BULK_COLUMN_COMBO_TABLE) return buildComboBulkPreview(text, masterRef.current);
    if (column === BULK_COLUMN_AIRES_TABLE) return buildAiresPreview(text);
    if (column === BULK_COLUMN_BUY_X_GET_X_TABLE) return buildBuyXGetXBulkPreview(text, masterRef.current, tipoActivo);
    if (column === BULK_COLUMN_MEGAPACK_TABLE) return buildMegapackBulkPreview(text, masterRef.current);
    const numericRows = pastedRows.filter((cells) => isNumericSku(cells[0]));
    if (column === "sku") return numericRows.map((cells, index) => { const value = cells[0]; return { index:index+1, rowId:null, sku:value, descripcion:masterRef.current[value]?.descripcion || "SKU no encontrado en maestro en la BD", campo:"Nuevo SKU", valorActual:"", valorNuevo:value, warning:!value || !masterRef.current[value] }; });
    const simpleRequiredPaste = column === (tipoActivo === "Precio fijo" ? "precioAhora" : tipoActivo === "Descuento" ? "descuento" : "");
    if (simpleRequiredPaste) {
      const layout = getSimplePasteLayout(pastedRows[0], column);
      const cellAt = (cells, index) => (index >= 0 && cells.length > index ? normalizeValue(cells[index]) : "");
      const dataRows = pastedRows.filter((cells) => isNumericSku(cellAt(cells, layout.sku)));
      const segmentColumnWithoutSegments = layout.segment >= 0 && !segmentMode;
      const notices = segmentColumnWithoutSegments
        ? [{ index: "Aviso", sku: "Segmento", descripcion: "La tabla trae columna Segmento: active \"¿Aplica a segmentos?\" para usarla. Mientras tanto se ignora.", campo: "Segmento", valorActual: "", valorNuevo: "Sin segmentos", warning: true, canApply: false }]
        : [];
      return [...notices, ...dataRows.map((cells, index) => {
        const sku = cellAt(cells, layout.sku);
        const rawValue = cellAt(cells, layout.value);
        // Precio fijo: quita separadores de miles ("2,999.00" -> "2999.00"). Descuento: "30", "-30", "0.3" -> "30%".
        const value = !rawValue ? rawValue : column === "precioAhora" ? normalizePastedNumber(rawValue) : normalizeDiscountValue(rawValue);
        const optionalValue = cellAt(cells, layout.optional);
        const commentValue = cellAt(cells, layout.comment);
        const pageValue = cellAt(cells, layout.page);
        const extraValues = {};
        if (optionalValue && column === "descuento") { const precioAhora = normalizePastedNumber(optionalValue); extraValues.precioAhora = precioAhora; extraValues.precio_ahora = precioAhora; }
        if (optionalValue && column === "precioAhora") extraValues.descuento = normalizeDiscountValue(optionalValue);
        if (commentValue) extraValues.comentario = commentValue;
        if (pageValue) {
          extraValues.numPagina = pageValue;
          extraValues.num_pagina = pageValue;
          extraValues.numero_pagina = pageValue;
        }
        // Segmento de la fila: columna "Segmento" (si hay) → selección de la ventana → solicitud.
        const rawSegment = segmentMode ? cellAt(cells, layout.segment) : "";
        const resolvedSegment = rawSegment ? resolveSegmentInput(rawSegment, segmentOptions) : null;
        const segmentValue = resolvedSegment ? (resolvedSegment.general ? "Todos" : resolvedSegment.value) : "";
        const effectiveSegment = resolveRowSegment({ explicit: segmentValue, selection: segmentSelectionText, segmentMode, context: scopeContext });
        const segmentKey = getSegmentKey(effectiveSegment);
        const segmentLabel = effectiveSegment || (requireRowSegment && !segmentValue ? "(falta)" : "Todos");
        const extraSummary = [hasPromoFieldValue(extraValues.precioAhora) ? `Precio ${extraValues.precioAhora}` : "", hasPromoFieldValue(extraValues.descuento) ? `Descuento ${extraValues.descuento}` : "", extraValues.comentario ? "Comentario" : "", extraValues.numPagina ? `Pág. ${extraValues.numPagina}` : "", segmentMode ? `Segmentos ${segmentLabel}` : ""].filter(Boolean).join(" | ");
        const matches = rows.filter((row) => rowMatchesActiveScope(row) && rowMatchesSkuSegment(row, sku, segmentKey));
        const missingSecondColumn = cells.length <= layout.value;
        const missingRequired = !sku || missingSecondColumn;
        const master = masterRef.current[sku];
        const baseDescripcion = missingRequired ? `Pegue dos columnas: SKU y ${labels[column]}` : matches.length ? `Actualizara ${matches.length} fila(s) existente(s)` : master?.descripcion || "SKU nuevo sin descripcion del maestro en la BD";
        // Descuento sin "Ahora c/iva" en la plantilla: el precio se calcula desde el precio regular del maestro.
        const missingRegularPrice = column === "descuento" && !missingRequired && !hasPromoFieldValue(extraValues.precioAhora) && !hasPromoFieldValue(master?.precio);
        const priceNote = missingRegularPrice ? "Sin precio regular en maestro: no se puede calcular Ahora c/iva" : "";
        // Ahora c/IVA sospechoso: mayor al precio regular o igual a un código de segmento.
        const pastedPrice = column === "precioAhora" ? value : extraValues.precioAhora;
        const suspicious = !missingRequired ? checkSuspiciousPrice({ price: pastedPrice, regularPrice: priceWithIva(master?.precio), options: segmentOptions, promoType: tipoActivo }) : null;
        const unknownSegments = resolvedSegment?.unknown?.length ? `Segmento(s) ${resolvedSegment.unknown.join(", ")} no existen en el canal` : "";
        const unverifiedSegments = resolvedSegment?.unverified?.length ? "Canal sin maestro de segmentos: códigos sin verificar" : "";
        const missingSegment = requireRowSegment && !effectiveSegment && !rawSegment ? "Falta segmento: agregue la columna Segmento o seleccione segmentos" : "";
        const overlapRows = !missingRequired && segmentMode
          ? rows.filter((row) => rowMatchesActiveScope(row) && normalizeValue(row.sku) === sku && getRowSegmentList(row).length && !matches.includes(row) && getSegmentOverlap(row, segmentFields(effectiveSegment)).length)
          : [];
        const overlapNote = overlapRows.length ? `Se cruza con ${overlapRows.length} fila(s) del mismo SKU (segmentos ${overlapRows.map((row) => row.segmento_cliente).join(" / ")})` : "";
        const descripcion = [unknownSegments, suspicious?.message, missingSegment, baseDescripcion, extraSummary, priceNote, unverifiedSegments, overlapNote].filter(Boolean).join(" | ");
        const previewItem = { index:index+1, rowId:matches[0]?.id || null, rowIds:matches.map((row) => row.id), sku:sku || "SKU vacio", descripcion, campo:labels[column], valorActual:matches.length ? matches.map((row) => row[column] || "").join(" | ") : "", valorNuevo:value, extraValues, segmentValue, warning:missingRequired || !master || missingRegularPrice || Boolean(suspicious) || Boolean(missingSegment) || Boolean(unverifiedSegments) || Boolean(overlapNote), canApply:!missingRequired && !missingSegment };
        const checkedItem = column === "precioAhora" && !missingRequired ? blockMissingFixedPrice(previewItem, value) : previewItem;
        const blockedSegment = unknownSegments ? { ...checkedItem, warning: true, canApply: false, blocking: true, blockReason: "segmento" } : checkedItem;
        const blockedPrice = suspicious?.blocking ? { ...blockedSegment, warning: true, canApply: false, blocking: true, blockReason: "precio_regular" } : blockedSegment;
        return blockDiscountOverLimit(blockedPrice, column === "descuento" ? value : extraValues.descuento);
      })];
    }
    if (column === BULK_COLUMN_SEGMENT_TABLE) return buildSegmentMatrixPreview(pastedRows);
    return numericRows.map((cells, index) => {
      const sku = cells[0];
      const value = cells.length > 1 ? cells[1] : "";
      const matches = rows.filter((row) => rowMatchesActiveScope(row) && rowMatchesSkuSegment(row, sku, defaultSegmentKey));
      const row = matches.length === 1 ? matches[0] : null;
      const missingSecondColumn = cells.length < 2;
      const duplicated = matches.length > 1;
      const descripcion = missingSecondColumn ? `Pegue dos columnas: SKU y ${labels[column]}` : duplicated ? "SKU duplicado en la grilla; revise manualmente" : row?.descripcion || "No existe una fila con este SKU";
      const warning = !sku || missingSecondColumn || !row || duplicated;
      return { index:index+1, rowId:row?.id || null, sku:sku || "SKU vacio", descripcion, campo:labels[column], valorActual:row ? row[column] : "", valorNuevo:value, warning, canApply:!warning };
    });
  };
  const buildBulkPreview = withArticles(() => getBulkSkus(bulkText, bulkColumn), async () => {
    if (!canCreatePromotion) return;
    if (bulkColumn === BULK_COLUMN_AIRES_TABLE) await refreshAiresWeights(bulkText);
    setBulkPreview(buildBulkPreviewItems());
  });
  const loadPromoTemplate = async (event) => {
    const file = event.target.files?.[0];
    if (!file || !canCreatePromotion) return;
    setShowBulkTools(true);
    try {
      const result = await readPromoTemplateFile(file, tipoActivo);
      masterRef.current = await lookupSkus(getBulkSkus(result.text, result.bulkColumn));
      if (result.bulkColumn === BULK_COLUMN_AIRES_TABLE) await refreshAiresWeights(result.text);
      const preview = buildBulkPreviewItems(result.text, result.bulkColumn);
      setBulkColumn(result.bulkColumn);
      setBulkText(result.text);
      setBulkPreview(preview.length ? preview : [{ index:"Aviso", sku:"Plantilla", descripcion:`La pestaña ${result.sheetName} no generó vista previa.`, campo:"Archivo", valorActual:"", valorNuevo:file.name, warning:true, canApply:false }]);
    } catch (error) {
      setBulkPreview([{ index:"Aviso", sku:"Plantilla", descripcion:error?.message || "No se pudo leer la plantilla.", campo:"Archivo", valorActual:"", valorNuevo:file.name, warning:true, canApply:false }]);
    } finally {
      event.target.value = "";
    }
  };
  const openTemplatePicker = () => {
    if (!canCreatePromotion) return;
    setShowBulkTools(true);
    promoTemplateFileInputRef.current?.click();
  };
  const applyBulkPaste = withArticles(() => bulkPreview.flatMap((item) => [item.principalSku || item.sku, ...(item.rewards || []).map((reward) => reward.sku)]).filter(isNumericSku), () => {
    if (!canCreatePromotion) return;
    if (!bulkPreview.length) return;
    if (bulkPreview.some((item) => item.blocking)) return;
    if (bulkColumn === "sku") { bulkPreview.forEach((item) => addRow(item.valorNuevo)); setBulkText(""); setBulkPreview([]); return; }
    if (bulkColumn === BULK_COLUMN_UMBRAL_TABLE) {
      const applicableItems = bulkPreview.filter((item) => item.canApply !== false);
      const groupsBySku = new Map();
      const newRows = [];
      applicableItems.forEach((item) => {
        if (!groupsBySku.has(item.sku)) groupsBySku.set(item.sku, createGroupForCurrentActivity("Umbral", [...rows, ...newRows]));
        newRows.push(buildPromoRow({ sku: item.sku, promoType: "Umbral", group: groupsBySku.get(item.sku), tipoSku: "principal", tipoCantidad: "Mínimo", cantidadMinima: item.cantidadMinima, precioAhora: item.precioAhora, descuento: item.descuento, numPagina: item.numPagina, numero_pagina: item.numero_pagina }));
      });
      if (!newRows.length) return;
      setRows((prev) => [...prev, ...newRows]);
      pushLog(`Pegó ${newRows.length} filas de umbral para ${groupsBySku.size} SKU`);
      setBulkText("");
      setBulkPreview([]);
      return;
    }
    if (bulkColumn === BULK_COLUMN_COMBO_TABLE) {
      const applicableItems = bulkPreview.filter((item) => item.canApply !== false);
      const groupsByScenario = new Map();
      const newRows = [];
      applicableItems.forEach((item) => {
        if (!groupsByScenario.has(item.scenario)) groupsByScenario.set(item.scenario, createGroupForCurrentActivity("Combo", [...rows, ...newRows]));
        const reward = isComboRewardRole(item.role);
        const comboQuantity = Number(item.cantidadMinima) > 0 ? Number(item.cantidadMinima) : 1;
        const comboComment = [`${item.scenario}: ${reward ? "regalia" : "principal"} cantidad ${comboQuantity}`, item.comentario].filter(Boolean).join(" | ");
        newRows.push(buildPromoRow({ sku: item.sku, promoType: "Combo", group: groupsByScenario.get(item.scenario), tipoSku: reward ? "regalia" : "principal", tipoCantidad: "Exacta", cantidadMinima: comboQuantity, precioAhora: item.precioAhora, descuento: item.descuento, comentario: comboComment, numPagina: item.numPagina, numero_pagina: item.numero_pagina }));
      });
      if (!newRows.length) return;
      setRows((prev) => [...prev, ...newRows]);
      setComboDraft((prev) => ({ ...prev, group: Array.from(groupsByScenario.values()).at(-1) || prev.group }));
      pushLog(`Pegó ${newRows.length} filas de combo para ${groupsByScenario.size} combos`);
      setBulkText("");
      setBulkPreview([]);
      return;
    }
    if (bulkColumn === BULK_COLUMN_AIRES_TABLE) {
      const applicableItems = bulkPreview.filter((item) => item.canApply !== false && item.index !== "Aviso");
      const linesByAire = new Map();
      applicableItems.forEach((item) => {
        if (!linesByAire.has(item.scenario)) linesByAire.set(item.scenario, []);
        linesByAire.get(item.scenario).push(item);
      });
      const isReward = (item) => item.airesRol === "regalia";
      // Regalía: precio propio (0 = 100 %), descuento y cantidad de la plantilla; descripción
      // de la plantilla o, si viene vacía, la del maestro.
      const rewardValues = (item, comentario) => ({
        precioAhora: item.precioAhora, precio_ahora: item.precioAhora,
        descuento: item.descuento, cantidadMinima: item.cantidadMinima, cantidad_minima: item.cantidadMinima,
        comentario, comentario_comprador: comentario,
        ...(item.regaliaDescripcion ? { descripcion: item.regaliaDescripcion } : {}),
        ...(item.numPagina ? { numPagina: item.numPagina, num_pagina: item.numPagina, numero_pagina: item.numPagina } : {}),
      });
      const buildRewardRow = (item, group) => buildPromoRow({ sku: item.sku, promoType: AIRES_PROMO_TYPE, group, tipoSku: "regalia", tipoCantidad: "Exacta", cantidadMinima: item.cantidadMinima, precioAhora: item.precioAhora, descuento: item.descuento, comentario: buildAiresLineComment(item, group), numPagina: item.numPagina, numero_pagina: item.numero_pagina, descripcion: item.regaliaDescripcion || "" });
      const newRows = [];
      const updates = new Map();
      const removedRewards = [];
      let createdCount = 0;
      let updatedCount = 0;
      let rewardCount = 0;
      linesByAire.forEach((lines) => {
        const pieces = lines.filter((item) => !isReward(item));
        const rewards = lines.filter(isReward);
        rewardCount += rewards.length;
        const existingGroup = lines[0].existingGroup;
        if (existingGroup) {
          // Mismas piezas ya cargadas en la actividad: se actualiza el aire. La plantilla manda
          // también en las regalías: se actualizan, se agregan las nuevas y se quitan las que ya no vienen.
          const existingRows = rows.filter((row) => rowMatchesActiveScope(row) && isAiresRow(row) && String(row.estado_registro || "").toUpperCase() !== "ANULADO" && (row.grupoOferta || row.grupo_oferta) === existingGroup);
          const existingPieces = existingRows.filter((row) => !isAiresRewardRow(row));
          const existingRewards = existingRows.filter(isAiresRewardRow);
          pieces.forEach((piece) => {
            existingPieces.filter((row) => row.sku === piece.sku).forEach((row) => {
              const comentario = buildAiresLineComment(piece, existingGroup);
              updates.set(row.id, {
                precioAhora: piece.precioAhora, precio_ahora: piece.precioAhora,
                descuento: "",
                descripcion: piece.aireDescripcion,
                cantidadMinima: piece.cantidadMinima, cantidad_minima: piece.cantidadMinima,
                comentario, comentario_comprador: comentario,
                ...(piece.numPagina ? { numPagina: piece.numPagina, num_pagina: piece.numPagina, numero_pagina: piece.numPagina } : {}),
              });
            });
          });
          rewards.forEach((reward) => {
            const matches = existingRewards.filter((row) => row.sku === reward.sku);
            if (matches.length) {
              matches.forEach((row) => updates.set(row.id, rewardValues(reward, buildAiresLineComment(reward, existingGroup))));
              return;
            }
            const offerSource = existingRows[0] || {};
            const offerId = offerSource.ofertaId || offerSource.oferta_id;
            const newRow = buildRewardRow(reward, existingGroup);
            newRows.push(offerId ? toAppRow({ ...newRow, oferta_id: offerId, ofertaId: offerId }) : newRow);
          });
          const keptRewardSkus = new Set(rewards.map((reward) => reward.sku));
          existingRewards.filter((row) => !keptRewardSkus.has(row.sku)).forEach((row) => removedRewards.push(row));
          updatedCount += 1;
          return;
        }
        const group = createGroupForCurrentActivity(AIRES_PROMO_TYPE, [...rows, ...newRows]);
        pieces.forEach((piece) => {
          newRows.push(buildPromoRow({ sku: piece.sku, promoType: AIRES_PROMO_TYPE, group, tipoSku: AIRES_COMPONENT_ROLE, tipoCantidad: "Exacta", cantidadMinima: piece.cantidadMinima, precioAhora: piece.precioAhora, descuento: "", comentario: buildAiresLineComment(piece, group), numPagina: piece.numPagina, numero_pagina: piece.numero_pagina, descripcion: piece.aireDescripcion }));
        });
        rewards.forEach((reward) => newRows.push(buildRewardRow(reward, group)));
        createdCount += 1;
      });
      if (!newRows.length && !updates.size && !removedRewards.length) return;
      // Regalías que ya no vienen en la plantilla: guardadas se anulan, nuevas se descartan.
      setRows((prev) => {
        const updatedRows = prev.map((row) => (updates.has(row.id) ? toAppRow(stampEditedPromo({ ...row, ...updates.get(row.id) })) : row));
        const nextRows = removedRewards.length ? applyPromotionAnulation(updatedRows, removedRewards, stampEditedPromo) : updatedRows;
        return [...nextRows, ...newRows];
      });
      pushLog(`Cargó AIRES: ${createdCount} aire(s) nuevo(s) y ${updatedCount} actualizado(s)${rewardCount ? `, ${rewardCount} regalía(s)` : ""}${removedRewards.length ? `; quitó ${removedRewards.length} regalía(s) que ya no venían en la plantilla` : ""}`);
      setBulkText("");
      setBulkPreview([]);
      return;
    }
    if (bulkColumn === BULK_COLUMN_BUY_X_GET_X_TABLE) {
      const applicableItems = bulkPreview.filter((item) => item.canApply !== false);
      const newRows = [];
      applicableItems.forEach((item) => {
        const promoType = BUY_X_GET_X_PROMO_TYPES.includes(tipoActivo) ? tipoActivo : BUY_X_GET_X_PROMO_TYPE;
        const group = createGroupForCurrentActivity(promoType, [...rows, ...newRows]);
        if (promoType === BUY_X_GET_X_V2_PROMO_TYPE) {
          newRows.push(buildPromoRow({ sku: item.sku, promoType, group, tipoSku: "principal", tipoCantidad: "Exacta", cantidadMinima: item.principalQty, precioAhora: item.precioAhora, descuento: item.descuento, comentario: `Variante ${item.variant}: principal ${item.principalQty}; regalia ${item.rewardQty}`, variante: item.variant, numPagina: item.numPagina, numero_pagina: item.numero_pagina }));
          return;
        }
        newRows.push(buildPromoRow({ sku: item.sku, promoType, group, tipoSku: "principal", tipoCantidad: "Exacta", cantidadMinima: item.principalQty, precioAhora: item.precioAhora, descuento: item.descuento, comentario: `Variante ${item.variant}: principal ${item.principalQty}`, variante: item.variant, numPagina: item.numPagina, numero_pagina: item.numero_pagina }));
        newRows.push(buildPromoRow({ sku: item.sku, promoType, group, tipoSku: "regalia", tipoCantidad: "Exacta", cantidadMinima: item.rewardQty, precioAhora: 0, descuento: "100%", comentario: `Variante ${item.variant}: regalia ${item.rewardQty}`, variante: item.variant, numPagina: item.numPagina, numero_pagina: item.numero_pagina }));
      });
      if (!newRows.length) return;
      setRows((prev) => [...prev, ...newRows]);
      pushLog(`Pegó ${newRows.length} filas de ${tipoActivo} para ${applicableItems.length} variantes`);
      setBulkText("");
      setBulkPreview([]);
      return;
    }
    if (bulkColumn === BULK_COLUMN_MEGAPACK_TABLE) {
      const applicableItems = bulkPreview.filter((item) => item.canApply !== false);
      const newRows = [];
      applicableItems.forEach((item) => {
        const group = createGroupForCurrentActivity(MEGAPACK_PROMO_TYPE, [...rows, ...newRows]);
        const baseComment = [`Megapack: compra ${item.principalQty}`, item.comentario].filter(Boolean).join(" | ");
        newRows.push(buildPromoRow({ sku: item.principalSku, promoType: MEGAPACK_PROMO_TYPE, group, tipoSku: "principal", tipoCantidad: "Exacta", cantidadMinima: item.principalQty, comentario: baseComment, numPagina: item.numPagina, numero_pagina: item.numero_pagina }));
        item.rewards.forEach((reward) => {
          const rewardComment = [`Megapack: obsequio ${reward.quantity}`, item.comentario].filter(Boolean).join(" | ");
          newRows.push(buildPromoRow({ sku: reward.sku, promoType: MEGAPACK_PROMO_TYPE, group, tipoSku: "regalia", tipoCantidad: "Exacta", cantidadMinima: reward.quantity, precioAhora: 0, descuento: "100%", comentario: rewardComment, numPagina: item.numPagina, numero_pagina: item.numero_pagina }));
        });
      });
      if (!newRows.length) return;
      setRows((prev) => [...prev, ...newRows]);
      pushLog(`Pegó ${newRows.length} filas de ${MEGAPACK_PROMO_TYPE} para ${applicableItems.length} megapack`);
      setBulkText("");
      setBulkPreview([]);
      return;
    }
    if (bulkColumn === BULK_COLUMN_SEGMENT_TABLE) {
      const applicableItems = bulkPreview.filter((item) => item.canApply !== false && item.index !== "Aviso" && isNumericSku(item.sku));
      if (!applicableItems.length) return;
      setRows((prev) => {
        let nextRows = [...prev];
        applicableItems.forEach((item) => {
          const field = item.matrixField;
          const segmentKey = getSegmentKey(item.segmentValue);
          const matches = nextRows.filter((row) => rowMatchesActiveScope(row) && rowMatchesSkuSegment(row, item.sku, segmentKey));
          const extraValues = item.extraValues || {};
          if (matches.length) {
            const ids = new Set(matches.map((row) => row.id));
            // Descuento: Ahora c/iva se recalcula desde el precio regular.
            const priceReset = field === "descuento" ? { precioAhora: "", precio_ahora: "" } : {};
            nextRows = nextRows.map((row) => (ids.has(row.id) ? toAppRow(stampEditedPromo({ ...row, [field]: item.valorNuevo, [field === "precioAhora" ? "precio_ahora" : field]: item.valorNuevo, ...priceReset, ...extraValues })) : row));
            return;
          }
          const values = field === "precioAhora" ? { precioAhora: item.valorNuevo } : { descuento: item.valorNuevo };
          nextRows = [...nextRows, buildPromoRow({ sku: item.sku, promoType: tipoActivo, ...values, ...extraValues, segmento: item.segmentValue })];
        });
        return nextRows;
      });
      pushLog(`Pegó tabla SKU × segmento: ${applicableItems.length} fila(s) en ${tipoActivo}`);
      setBulkText("");
      setBulkPreview([]);
      return;
    }
    if (isSimpleRequiredValuePaste) {
      const applicableItems = bulkPreview.filter((item) => item.canApply !== false && isNumericSku(item.sku));
      if (!applicableItems.length) return;
      setRows((prev) => {
        let nextRows = [...prev];
        applicableItems.forEach((item) => {
          const itemSegmentKey = getSegmentKey(resolveRowSegment({ explicit: item.segmentValue, selection: segmentSelectionText, segmentMode, context: scopeContext }));
          const matches = nextRows.filter((row) => rowMatchesActiveScope(row) && rowMatchesSkuSegment(row, item.sku, itemSegmentKey));
          const extraValues = item.extraValues || {};
          if (matches.length) {
            const ids = new Set(matches.map((row) => row.id));
            // Al cambiar el descuento se recalcula Ahora c/iva (salvo que la plantilla traiga uno explicito).
            const recalcDiscountPrice = bulkColumn === "descuento" && !hasPromoFieldValue(extraValues.precioAhora);
            const masterPrice = priceWithIva(masterRef.current[item.sku]?.precio);
            nextRows = nextRows.map((row) => {
              if (!ids.has(row.id)) return row;
              const priceReset = recalcDiscountPrice ? { precioAhora: "", precio_ahora: "", ...(hasPromoFieldValue(row.precioAntes) || hasPromoFieldValue(row.precio_antes) || !hasPromoFieldValue(masterPrice) ? {} : { precioAntes: masterPrice, precio_antes: masterPrice }) } : {};
              return toAppRow(stampEditedPromo({ ...row, [bulkColumn]: item.valorNuevo, [bulkColumn === "precioAhora" ? "precio_ahora" : bulkColumn]: item.valorNuevo, ...priceReset, ...extraValues }));
            });
            return;
          }
          const values = bulkColumn === "precioAhora" ? { precioAhora: item.valorNuevo } : { descuento: item.valorNuevo };
          nextRows = [...nextRows, buildPromoRow({ sku: item.sku, promoType: tipoActivo, ...values, ...extraValues, segmento: item.segmentValue || "" })];
        });
        return nextRows;
      });
      pushLog(`Pegó ${applicableItems.length} valores de ${labels[bulkColumn]} en ${tipoActivo}`);
      setBulkText("");
      setBulkPreview([]);
      return;
    }
    const map = new Map(bulkPreview.filter((item) => item.rowId && !item.warning && isNumericSku(item.sku)).map((item) => [item.rowId, item.valorNuevo]));
    setRows((prev) => prev.map((row) => map.has(row.id) ? toAppRow(stampEditedPromo({ ...row, [bulkColumn]: map.get(row.id), [bulkColumn === "precioAhora" ? "precio_ahora" : bulkColumn]: map.get(row.id), ...(bulkColumn === "numPagina" ? { numero_pagina: map.get(row.id), num_pagina: map.get(row.id) } : {}) })) : row));
    setBulkText("");
    setBulkPreview([]);
  });
  const clearPromosWorkspace = () => {
    setSearch("");
    setBulkText("");
    setBulkPreview([]);
    setBulkColumn(getDefaultBulkColumnForPromoType(tipoActivo, { includeMegapack: false }) || "sku");
    setSegmentMode(false);
    setSelectedSegments([]);
    setComboDraft(createEmptyComboDraft());
  };
  const { updateRow: updatePromoRow, isResolvingSku } = usePromos({
    lookupSkus,
    onLookupError: setMasterError,
    setRows,
    skuMaster,
    selectedBuyerConfig,
    getMasterDivision,
    normalizeRow: toAppRow,
    auditUser,
  });
  // Piezas de un mismo aire (misma oferta en la actividad); las regalías no se reparten.
  const getAiresOfferKey = (row) => [row.actividadId || row.actividad_id || "", row.ofertaId || row.oferta_id || row.grupoOferta || row.grupo_oferta || ""].join("::");
  const getAiresLines = (row, sourceRows = rows) => {
    const key = getAiresOfferKey(row);
    return sourceRows.filter((item) => isAiresRow(item) && !isAiresRewardRow(item) && String(item.estado_registro || "").toUpperCase() !== "ANULADO" && getAiresOfferKey(item) === key);
  };
  // Precio del aire = suma de sus piezas (se muestra en cada línea del aire).
  const airesTotals = useMemo(() => {
    const groups = new Map();
    rows.forEach((row) => {
      if (!isAiresRow(row) || String(row.estado_registro || "").toUpperCase() === "ANULADO") return;
      const key = getAiresOfferKey(row);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    });
    return new Map(Array.from(groups.entries()).map(([key, lines]) => [key, getAiresGroupTotal(lines)]));
  }, [rows]);
  const updateRow = (id, field, value) => {
    // Segmentos escritos en la grilla: "1003, 1002" o "1102-1104" → "1002 | 1003" en orden del maestro.
    if (field === "segmento") {
      const resolved = resolveSegmentInput(value, segmentOptions);
      const normalized = resolved.general ? "Todos" : resolved.unknown.length ? value : resolved.value;
      return updatePromoRow(id, field, normalized);
    }
    if (field !== "precioAire") return updatePromoRow(id, field, value);
    const target = rows.find((row) => row.id === id);
    if (!target) return undefined;
    const lines = getAiresLines(target);
    const prices = redistributeAiresGroup(lines, value);
    if (!prices) {
      setMasterError(`Precio del aire inválido (${value || "vacío"}): use un número mayor a 0.`);
      return undefined;
    }
    setMasterError("");
    setRows((prev) => prev.map((row) => (Object.prototype.hasOwnProperty.call(prices, row.id) ? toAppRow(stampEditedPromo({ ...row, precioAhora: prices[row.id], precio_ahora: prices[row.id] })) : row)));
    pushLog(`Cambió precio del aire ${target.grupoOferta || target.grupo_oferta || ""} a ${value}`);
    return undefined;
  };
  React.useEffect(() => {
    if (comprador && !buyerList.includes(comprador)) {
      setComprador("");
      return;
    }
    if (!comprador && buyerList.length === 1) {
      setComprador(buyerList[0]);
    }
  }, [buyerList, comprador, setComprador]);
  React.useEffect(() => {
    if (!supabaseReady || !onRefreshPromotionScope || !currentActivityId || !comprador || !tipoActivo) return;
    onRefreshPromotionScope({ actividadId: currentActivityId, comprador, tipoPromo: tipoActivo });
  }, [supabaseReady, onRefreshPromotionScope, currentActivityId, comprador, tipoActivo]);
  React.useEffect(() => {
    setPromoGridPage(1);
    setSelectedPromoIds(new Set());
  }, [currentActivityId, comprador, tipoActivo, search, segmentMode, segmentSelectionText]);
  // Solicitud especial: "¿Aplica a segmentos?" arranca con lo que se definió al crearla (o, en una
  // solicitud existente, con lo que ya tienen sus SKU). El usuario puede cambiarlo en la carga.
  const scopeSegmentDefault = scopeContext ? scopeContext.aplica_segmento === "SI" : null;
  React.useEffect(() => {
    if (scopeSegmentDefault === null) return;
    setSegmentMode(scopeSegmentDefault);
    if (!scopeSegmentDefault) setSelectedSegments([]);
  }, [scopeContext?.actividad_id, scopeSegmentDefault]);
  React.useEffect(() => {
    if (segmentMode || bulkColumn !== BULK_COLUMN_SEGMENT_TABLE) return;
    setBulkColumn(getDefaultBulkColumnForPromoType(tipoActivo) || "sku");
    setBulkPreview([]);
  }, [segmentMode]);
  React.useEffect(() => {
    if (!simplePromoModalOpen) return undefined;
    const timer = window.setTimeout(() => simplePromoSkuInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [simplePromoModalOpen]);
  // Filtro "Todas / Guardadas en BD / Pendientes". En promociones complejas se filtra por oferta
  // completa: si una linea del grupo esta pendiente, se muestra todo el grupo.
  const [saveFilter, setSaveFilter] = React.useState("all");
  const showSaveFilter = typeof getPromotionSaveStatus === "function";
  const saveStatusById = useMemo(() => {
    const map = new Map();
    if (!showSaveFilter) return map;
    activeRows.forEach((row) => map.set(row.id, getPromotionSaveStatus(row)));
    return map;
  }, [activeRows, getPromotionSaveStatus, showSaveFilter]);
  const getRowSaveKey = (row) => (esCompleja ? (row.grupoOferta || row.grupo_oferta || row.id) : row.id);
  const pendingSaveKeys = useMemo(() => {
    const keys = new Set();
    activeRows.forEach((row) => { if ((saveStatusById.get(row.id) || "saved") !== "saved") keys.add(getRowSaveKey(row)); });
    return keys;
  }, [activeRows, saveStatusById, esCompleja]);
  const saveFilterCounts = useMemo(() => {
    const pending = filteredRows.filter((row) => pendingSaveKeys.has(getRowSaveKey(row))).length;
    return { all: filteredRows.length, saved: filteredRows.length - pending, pending };
  }, [filteredRows, pendingSaveKeys, esCompleja]);
  const displayRows = useMemo(() => {
    if (!showSaveFilter || saveFilter === "all") return filteredRows;
    const wantPending = saveFilter === "pending";
    return filteredRows.filter((row) => pendingSaveKeys.has(getRowSaveKey(row)) === wantPending);
  }, [filteredRows, pendingSaveKeys, saveFilter, showSaveFilter, esCompleja]);
  React.useEffect(() => {
    setPromoGridPage(1);
    setSelectedPromoIds(new Set());
  }, [saveFilter]);
  const promoGridTotalPages = Math.max(1, Math.ceil(displayRows.length / PROMO_GRID_PAGE_SIZE));
  const safePromoGridPage = Math.min(promoGridPage, promoGridTotalPages);
  React.useEffect(() => {
    if (promoGridPage > promoGridTotalPages) setPromoGridPage(promoGridTotalPages);
  }, [promoGridPage, promoGridTotalPages]);
  const paginatedRows = useMemo(() => {
    const start = (safePromoGridPage - 1) * PROMO_GRID_PAGE_SIZE;
    return displayRows.slice(start, start + PROMO_GRID_PAGE_SIZE);
  }, [displayRows, safePromoGridPage]);
  const selectableFilteredRowIds = useMemo(() => paginatedRows.map((row) => row.id).filter(Boolean), [paginatedRows]);
  React.useEffect(() => {
    setSelectedPromoIds((current) => pruneSelectionToVisible(current, selectableFilteredRowIds));
  }, [selectableFilteredRowIds]);
  const selectedFilteredRowCount = useMemo(() => countSelectedVisibleIds(selectableFilteredRowIds, selectedPromoIds), [selectableFilteredRowIds, selectedPromoIds]);
  const selectedPromoCount = selectedPromoIds.size;
  const allFilteredRowsSelected = selectableFilteredRowIds.length > 0 && selectedFilteredRowCount === selectableFilteredRowIds.length;
  React.useEffect(() => {
    if (!selectVisibleCheckboxRef.current) return;
    selectVisibleCheckboxRef.current.indeterminate = selectedFilteredRowCount > 0 && selectedFilteredRowCount < selectableFilteredRowIds.length;
  }, [selectedFilteredRowCount, selectableFilteredRowIds.length]);
  const togglePromoSelection = (id) => {
    setSelectedPromoIds((current) => toggleSelectedId(current, id));
  };
  const toggleVisiblePromoSelection = () => {
    setSelectedPromoIds((current) => toggleVisibleSelection(current, selectableFilteredRowIds, allFilteredRowsSelected));
  };
  const buildAnulationConfirmMessage = (scopeRows = []) => {
    const summary = summarizePromotionAnulation(scopeRows);
    const hasComplexScope = scopeRows.length > 1;
    const actionParts = [];
    if (summary.persisted) actionParts.push(`${summary.persisted} línea(s) guardada(s) se marcarán como ANULADO`);
    if (summary.local) actionParts.push(`${summary.local} línea(s) sin guardar se eliminarán de la grilla`);
    const scopeText = hasComplexScope ? "La oferta completa será afectada para evitar promociones incompletas." : "La línea seleccionada será afectada.";
    return `${scopeText}\n\n${actionParts.join(" y ")}.\n\n¿Desea continuar?`;
  };
  const applyAnulationScope = (scopeRows = []) => {
    if (!scopeRows.length) return;
    const nextRows = applyPromotionAnulation(rows, scopeRows, stampEditedPromo);
    setRows(nextRows);
    setSelectedPromoIds(new Set());
    const summary = summarizePromotionAnulation(scopeRows);
    const actionLabel = summary.persisted
      ? `Anuló ${summary.persisted} línea(s) de promoción${summary.local ? ` y descartó ${summary.local} línea(s) sin guardar` : ""}`
      : `Descartó ${summary.local} línea(s) sin guardar`;
    pushLog(actionLabel);
    if (canSyncSupabase && supabaseReady && !isSyncing && onSaveSupabaseDirect) {
      onSaveSupabaseDirect({ rows: nextRows });
    }
  };
  const requestAnulation = (scopeRows = []) => {
    if (!scopeRows.length) return;
    if (!window.confirm(buildAnulationConfirmMessage(scopeRows))) return;
    applyAnulationScope(scopeRows);
  };
  const deletePromoRow = (row) => {
    requestAnulation(getPromotionAnulationScope(row, rows));
  };
  const deleteSelectedPromos = () => {
    const ids = Array.from(selectedPromoIds);
    if (!ids.length) return;
    requestAnulation(getPromotionAnulationScopeByIds(ids, rows));
  };
  const { bulkInstructions, bulkPlaceholder } = getBulkPasteContent({ bulkColumn, tipoActivo, labels, isSimpleRequiredValuePaste });
  const canApplyBulkPreview = bulkPreview.length > 0 && !bulkPreview.some((item) => item.blocking) && bulkPreview.some((item) => item.canApply !== false);
  const isComboActive = tipoActivo === "Combo";
  const principalCompleteCount = comboPrincipals.filter((line) => normalizeValue(line.sku) && canUseComboBenefit(line.beneficio, line.valor)).length;
  const rewardCompleteCount = comboRewards.filter((line) => normalizeValue(line.sku) && canUseComboBenefit(line.beneficio, line.valor)).length;
  const canAddComboPair = canCreatePromotion
    && principalCompleteCount > 0
    && rewardCompleteCount > 0
    && principalCompleteCount === comboPrincipals.length
    && rewardCompleteCount === comboRewards.length;
  const validateBeforeSave = () => {
    return validatePromotions(currentBuyerRows, {
      actividades: [activityContext || catalogoActivo].filter(Boolean),
      compradores,
    });
  };
  const handleSaveSupabase = () => {
    if (masterBusy || isResolvingSku) return;
    const validation = validateBeforeSave();
    if (validation.errors.length) {
      setSaveWarning(validation);
      return;
    }
    onSaveSupabase?.();
  };
  const renderComboLine = (role, line, index, total) => {
    const isReward = role === "reward";
    const collectionLabel = isReward ? "regalía" : "principal";
    const needsValue = comboBenefitNeedsValue(line.beneficio);
    return <div className="combo-line" key={line.id}>
      <div className="combo-line-head">
        <strong>{collectionLabel} {index + 1}</strong>
        <button type="button" className="icon-btn" onClick={() => removeComboDraftLine(role, line.id)} disabled={total <= 1} title={`Quitar ${collectionLabel}`} aria-label={`Quitar ${collectionLabel}`}><Trash2 size={15}/></button>
      </div>
      <label className="field"><span>SKU</span><input value={line.sku || ""} onChange={(e) => updateComboLine(role, line.id, "sku", e.target.value)} disabled={!compradorSeleccionado} placeholder={isReward ? "SKU de regalía" : "SKU principal"} /></label>
      <label className="field"><span>{isReward ? "Cantidad entregada" : "Cantidad comprada"}</span><input type="number" min="1" step="1" value={line.cantidad || 1} onChange={(e) => updateComboLine(role, line.id, "cantidad", e.target.value)} disabled={!compradorSeleccionado} /></label>
      <label className="field"><span>Beneficio</span><select value={line.beneficio || (isReward ? "gratis" : "descuento")} onChange={(e) => updateComboLine(role, line.id, "beneficio", e.target.value)} disabled={!compradorSeleccionado}>{isReward && <option value="gratis">Gratis / regalía</option>}<option value="descuento">Descuento</option><option value="precio">Precio fijo</option><option value="sin">Sin beneficio</option></select></label>
      <label className="field"><span>Valor beneficio</span><input value={line.valor || ""} onChange={(e) => updateComboLine(role, line.id, "valor", e.target.value)} disabled={!compradorSeleccionado || !needsValue} placeholder={line.beneficio === "precio" ? "250" : "10%"} /></label>
    </div>;
  };
  const comboBuilder = isComboActive && canEditPromos ? <Card className="combo-builder-card"><CardContent><div className="combo-builder-head"><div><h2>Constructor de combo</h2><p>{comboGroup}</p></div><Button variant="outline" onClick={startNewCombo} disabled={!compradorSeleccionado}><Plus size={16}/> Nuevo combo</Button></div><div className="combo-builder combo-builder-pair"><label className="field wide"><span>Oferta</span><select value={comboDraft.group || ""} onChange={(e) => updateComboDraft("group", e.target.value)} disabled={!compradorSeleccionado}><option value="">Nueva oferta: {createGroupForCurrentActivity("Combo")}</option>{comboGroups.map((group) => <option key={group}>{group}</option>)}</select></label><div className="combo-role-panel principal"><div className="combo-role-head"><div><strong>Principales</strong><span>SKU que compra el cliente</span></div><Button variant="outline" onClick={() => addComboDraftLine("principal")} disabled={!compradorSeleccionado}><Plus size={16}/> Agregar</Button></div><div className="combo-line-list">{comboPrincipals.map((line, index) => renderComboLine("principal", line, index, comboPrincipals.length))}</div></div><div className="combo-role-panel reward"><div className="combo-role-head"><div><strong>Regalías</strong><span>SKU entregados como beneficio</span></div><Button variant="outline" onClick={() => addComboDraftLine("reward")} disabled={!compradorSeleccionado}><Plus size={16}/> Agregar</Button></div><div className="combo-line-list">{comboRewards.map((line, index) => renderComboLine("reward", line, index, comboRewards.length))}</div></div><div className="combo-builder-summary"><span>{principalCompleteCount}/{comboPrincipals.length} principales completos</span><span>{rewardCompleteCount}/{comboRewards.length} regalías completas</span></div><div className="button-row combo-pair-actions"><Button onClick={addComboPair} disabled={!canAddComboPair}><Plus size={16}/> Agregar combo completo</Button></div></div></CardContent></Card> : null;
  const saveSupabaseLabel = saveSupabaseStatus === "saving" ? "Guardando..." : saveSupabaseStatus === "error" ? "Reintentar" : saveSupabaseStatus === "success" ? "Guardado" : "Guardar cambios";
  const activityCommentStatus = openActivityComments.length ? `${openActivityComments.length} abierto(s)` : activityComments.length ? `${activityComments.length} registrado(s)` : "Sin comentarios";
  const simplePromoDraftType = SIMPLE_PROMO_MODAL_TYPES.includes(simplePromoDraft.tipoPromo) ? simplePromoDraft.tipoPromo : tipoActivo;
  const simplePromoSku = normalizeValue(simplePromoDraft.sku);
  React.useEffect(() => {
    if (!simplePromoSku) return;
    const timer = setTimeout(() => { void lookupSkus([simplePromoSku]).catch(() => {}); }, 300);
    return () => clearTimeout(timer);
  }, [simplePromoSku, lookupSkus]);
  const simplePromoMaster = simplePromoSku ? masterRef.current[simplePromoSku] : null;
  const simplePromoRequiredLabel = simplePromoDraftType === "Precio fijo" ? "Precio ahora c/IVA" : "Descuento";
  const totalDivisiones = buyerDivisionesAvance.length;
  const divisionesTerminadas = buyerDivisionesAvance.filter((division) =>
    isAvanceTerminado(avanceCatalogos, currentCatalogoAvanceId, division, avanceOwnerName)
  ).length;
  const pctAvance = totalDivisiones > 0 ? Math.round((divisionesTerminadas / totalDivisiones) * 100) : 0;
  const activityCommentPanel = <div className="activity-comment-panel"><div className="activity-comment-head"><div><strong>Comentario general</strong><span>{activityCommentStatus}</span></div>{canEditPromos && <Button variant="outline" onClick={() => setShowActivityComment((value) => !value)} disabled={!currentActivityId || !compradorSeleccionado}><MessageSquare size={16}/> {showActivityComment ? "Ocultar" : "Agregar"}</Button>}</div>{latestActivityComment && <div className="activity-comment-latest"><span className={String(latestActivityComment.estado).toLowerCase() === "abierto" ? "pill yellow" : "pill green"}>{latestActivityComment.estado}</span><p>{latestActivityComment.texto || latestActivityComment.comentario}</p></div>}{canEditPromos && showActivityComment && <div className="activity-comment-form"><textarea value={activityCommentDraft} onChange={(e) => setActivityCommentDraft(e.target.value)} placeholder="Ej. 20% de descuento en categoria Puertas" /><div className="button-row"><Button onClick={addActivityComment} disabled={!normalizeValue(activityCommentDraft)}><Save size={16}/> Guardar comentario</Button></div></div>}</div>;
  return <div>
    {masterError && <p role="alert" className="error">{masterError}</p>}
    {masterBusy && <p role="status">Consultando artículos en la BD...</p>}
    {!hideHeader && <div className="promo-page-head">
      <Header title={title} subtitle={subtitle} />
    </div>}
    <div className="promos-layout">
      {/* 1. SECCIÓN DE CABECERA: Contexto (Izquierda) y Estado de Carga Compacto (Derecha) */}
      <div className="promo-header-grid">
        <Card className="promo-context-card">
          <CardContent>
            <div className="promo-section-header">
              <div>
                <h3>Parámetros de Trabajo</h3>
                <p>Configure el comprador y la mecánica de promoción</p>
              </div>
            </div>

            <div className="promo-context-fields">
              <label className="field">
                <span>{activityContext ? "Actividad" : "Catálogo activo"}</span>
                <div className="readonly">{activityContext?.nombre_actividad || catalogoActivo?.nombre || "Seleccione catálogo"}</div>
              </label>

              <label className="field">
                <span>Comprador *</span>
                <select value={comprador} onChange={(e) => setComprador(e.target.value)} disabled={lockComprador || buyerList.length <= 1}>
                  <option value="">Seleccione comprador...</option>
                  {buyerList.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>

              <label className="field">
                <span>Tipo de promoción</span>
                <select value={tipoActivo} onChange={(e) => changeTipoActivo(e.target.value)} disabled={!compradorSeleccionado}>
                  {todosTipos.map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>

              {canEditPromos && (
                <label className="field">
                  <span>¿Aplica a segmentos?</span>
                  <select
                    value={segmentMode ? "SI" : "NO"}
                    onChange={(e) => {
                      const isSi = e.target.value === "SI";
                      setSegmentMode(isSi);
                      if (!isSi) setSelectedSegments([]);
                    }}
                    disabled={!compradorSeleccionado}
                  >
                    <option value="NO">No (Público general)</option>
                    <option value="SI">Sí (Segmentado)</option>
                  </select>
                </label>
              )}
            </div>

            {promotionScopeRefreshStatus.message && (
              <div className={classNames("status-message", promotionScopeRefreshStatus.type === "error" && "error")}>
                {promotionScopeRefreshStatus.message}
              </div>
            )}
            <input ref={promoTemplateFileInputRef} type="file" accept=".xlsx,.xls" hidden onChange={loadPromoTemplate}/>
          </CardContent>
        </Card>

        <Card className="promo-progress-card">
          <CardContent>
            <div className="promo-section-header">
              <div>
                <h3>Avance por División</h3>
                <p>{avanceOwnerName && avanceOwnerName !== comprador
                  ? `Avance del equipo de ${avanceOwnerName} · se guarda solo`
                  : "Marque sus divisiones listas al completar ofertas · se guarda solo"}</p>
              </div>
            </div>

            {!compradorSeleccionado ? (
              <div className="avance-unselected-hint">
                <CircleDashed size={24} className="hint-icon" />
                <div>
                  <strong>Sin comprador seleccionado</strong>
                  <p>Elija un comprador a la izquierda para visualizar sus divisiones y registrar el avance.</p>
                </div>
              </div>
            ) : !canEditAvances ? (
              <div className="avance-unselected-hint">
                <p>Modo solo lectura para estado de avance.</p>
              </div>
            ) : buyerDivisionesAvance.length === 0 ? (
              <div className="empty-state">Este comprador no tiene divisiones configuradas en Ajustes.</div>
            ) : (
              <div className="avance-compact-content">
                <div className="avance-metrics-row">
                  <div className="avance-progress-bar-wrap">
                    <div className="avance-progress-bar">
                      <div className="avance-progress-fill" style={{ width: `${pctAvance}%` }} />
                    </div>
                  </div>
                  <span className={classNames("avance-pill-stat", pctAvance === 100 ? "complete" : "pending")}>
                    {divisionesTerminadas}/{totalDivisiones} ({pctAvance}%)
                  </span>
                </div>
                <div className="compact-chips-grid">
                  {buyerDivisionesAvance.map((division) => {
                    const terminado = isAvanceTerminado(avanceCatalogos, currentCatalogoAvanceId, division, avanceOwnerName);
                    const saving = avanceAutoSave.isSaving(division, avanceOwnerName);
                    return (
                      <button
                        key={division}
                        type="button"
                        className={classNames("compact-division-chip", terminado && "selected")}
                        onClick={() => toggleBuyerAvance(division)}
                        disabled={saving}
                        aria-pressed={terminado}
                        title={terminado ? `${division} (Terminado - clic para reabrir)` : `${division} (Pendiente - clic para marcar)`}
                      >
                        {terminado ? <CheckCircle2 size={13} className="chip-icon check" /> : <CircleDashed size={13} className="chip-icon" />}
                        <span className="chip-label">{saving ? "Guardando..." : division}</span>
                      </button>
                    );
                  })}
                </div>
                {avanceAutoSave.error && <p className="status-message error" role="alert">{avanceAutoSave.error}</p>}
              </div>
            )}

            {activityCommentPanel}
          </CardContent>
        </Card>
      </div>

      {/* 2. ÁREA CONDICIONAL: Guía de Onboarding si !compradorSeleccionado, o Grilla y Acciones si compradorSeleccionado */}
      {!compradorSeleccionado ? (
        <Card className="promo-empty-guide-card">
          <CardContent>
            <div className="promo-empty-guide-content">
              <div className="promo-empty-icon-box">
                <Users size={32} />
              </div>
              <h3>Seleccione un Comprador para Iniciar la Carga</h3>
              <p>
                Para garantizar la trazabilidad de cada SKU y habilitar la grilla de ofertas, elija su usuario de comprador en el panel superior.
              </p>
              <div className="promo-guide-steps">
                <div className="guide-step">
                  <span className="step-num">1</span>
                  <div>
                    <strong>Seleccionar Comprador</strong>
                    <small>Filtra el catálogo a sus divisiones asignadas</small>
                  </div>
                </div>
                <div className="guide-step">
                  <span className="step-num">2</span>
                  <div>
                    <strong>Elegir Mecánica</strong>
                    <small>{tipoActivo} seleccionado actualmente</small>
                  </div>
                </div>
                <div className="guide-step">
                  <span className="step-num">3</span>
                  <div>
                    <strong>Cargar Promociones</strong>
                    <small>Agregar línea o pegar desde Excel</small>
                  </div>
                </div>
              </div>
              <div style={{ marginTop: "1.25rem", textAlign: "center" }}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCatalogPromosModalOpen(true)}
                  disabled={!currentActivityId}
                  title="Consultar promociones ya existentes en este catálogo"
                >
                  <Eye size={15}/> Consultar promociones del catálogo
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {canEditPromos && (
            <div className="promo-action-bar">
              <div className="promo-action-left">
                <Button variant="outline" onClick={pasteSkus} disabled={!canCreatePromotion}>
                  <ClipboardPaste size={16}/> {tipoActivo === "Umbral" || tipoActivo === "Combo" || tipoActivo === AIRES_PROMO_TYPE || BUY_X_GET_X_PROMO_TYPES.includes(tipoActivo) || tipoActivo === MEGAPACK_PROMO_TYPE ? "Pegar tabla" : "Pegar SKU"}
                </Button>
                <Button variant="outline" onClick={openTemplatePicker} disabled={!canCreatePromotion}>
                  <FileSpreadsheet size={16}/> Plantilla
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setCatalogPromosModalOpen(true)}
                  disabled={!currentActivityId}
                  title="Consultar todas las promociones registradas para este catálogo"
                >
                  <Eye size={16}/> Consultar ofertas
                </Button>
                {segmentMode && (
                  <div className="promo-action-segment-wrap">
                    <span className="promo-action-segment-label">Segmentos:</span>
                    <SegmentMultiSelect
                      options={segmentOptions}
                      selected={selectedSegments}
                      onChange={setSelectedSegments}
                      placeholder="Seleccionar segmento(s)..."
                    />
                    {displayRows.length > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={applySegmentsToGrid}
                        disabled={!selectedSegments.length}
                        title="Aplicar estos segmentos a las ofertas mostradas en grilla"
                      >
                        <Users size={14}/> Aplicar a {displayRows.length} oferta(s)
                      </Button>
                    )}
                    <small className="promo-action-segment-hint">
                      {scopeContext?.legacy_segment_scope && !selectedSegments.length
                        ? `Sin selección se usan los segmentos de la solicitud (${scopeContext.segmento_cliente}). `
                        : ""}
                      Cada SKU puede llevar sus propios segmentos: columna "Segmento" al pegar o la tabla SKU × segmento.
                    </small>
                  </div>
                )}
              </div>
            </div>
          )}

          {canEditPromos && showBulkTools && (
            <div className="bulk-box">
              <p><AlertTriangle size={16}/> {bulkInstructions}</p>
              <label className="field">
                <span>Pegar valores en</span>
                <select value={bulkColumn} onChange={(e) => changeBulkColumn(e.target.value)} disabled={!canCreatePromotion}>
                  {tipoActivo !== AIRES_PROMO_TYPE && <option value="sku">SKU nuevos</option>}
                  {tipoActivo === AIRES_PROMO_TYPE && <option value={BULK_COLUMN_AIRES_TABLE}>Tabla de aires</option>}
                  {tipoActivo === "Umbral" && <option value={BULK_COLUMN_UMBRAL_TABLE}>Tabla de umbrales</option>}
                  {tipoActivo === "Combo" && <option value={BULK_COLUMN_COMBO_TABLE}>Tabla de combos</option>}
                  {BUY_X_GET_X_PROMO_TYPES.includes(tipoActivo) && <option value={BULK_COLUMN_BUY_X_GET_X_TABLE}>Tabla compra X lleva X</option>}
                  {tipoActivo === MEGAPACK_PROMO_TYPE && <option value={BULK_COLUMN_MEGAPACK_TABLE}>Tabla Megapack</option>}
                  {segmentMode && (tipoActivo === "Descuento" || tipoActivo === "Precio fijo") && <option value={BULK_COLUMN_SEGMENT_TABLE}>Tabla SKU × segmento</option>}
                  {tipoActivo !== AIRES_PROMO_TYPE && <option value="precioAhora">Precio ahora c/IVA</option>}
                  {tipoActivo !== AIRES_PROMO_TYPE && <option value="descuento">Descuento</option>}
                  <option value="numPagina">Número de página</option>
                  {tipoActivo !== AIRES_PROMO_TYPE && <option value="cantidadMinima">{"Cantidad mínima"}</option>}
                  <option value="comentario">Comentario adicional</option>
                </select>
              </label>
              <textarea placeholder={bulkPlaceholder} value={bulkText} onChange={(e) => setBulkText(e.target.value)} disabled={!canCreatePromotion} />
              <div className="button-row">
                <Button variant="outline" onClick={buildBulkPreview} disabled={!canCreatePromotion}>
                  <Search size={16}/> Vista previa
                </Button>
                <Button variant="outline" onClick={applyBulkPaste} disabled={!canCreatePromotion || !canApplyBulkPreview}>
                  <ClipboardPaste size={16}/> Aplicar
                </Button>
              </div>
              {bulkPreview.length > 0 && (
                <div className="preview-list">
                  {bulkPreview.map((item) => (
                    <div key={`${item.index}-${item.sku}`} className={item.warning ? "warning" : ""}>
                      <strong>{item.index}. {item.sku}</strong>
                      <span>{item.descripcion}</span>
                      <p>{item.campo}: <s>{String(item.valorActual)}</s> -&gt; <b>{String(item.valorNuevo)}</b></p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {comboBuilder}

          <Card className="grid-card">
            <CardContent>
              <div className="toolbar promo-grid-toolbar">
                <div>
                  <h2>{esCompleja ? "Promociones complejas" : "Promociones simples"}</h2>
                  <p>{esCompleja ? "Cada paquete se configura hacia abajo: principal y recompensas." : "Cada SKU ocupa una fila independiente."}</p>
                </div>
                <div className="toolbar-actions">
                  {showSaveFilter && (
                    <div className="promo-save-filter" role="group" aria-label="Filtrar por estado de guardado">
                      {[
                        ["all", "Todas", "Todas las líneas de este comprador y tipo de promoción"],
                        ["saved", "Guardadas en BD", "Líneas que ya están guardadas en la base de datos"],
                        ["pending", "Pendientes", "Líneas nuevas o modificadas que aún no se guardan"],
                      ].map(([key, label, hint]) => (
                        <button
                          key={key}
                          type="button"
                          className={classNames("promo-save-filter-btn", key, saveFilter === key && "active")}
                          aria-pressed={saveFilter === key}
                          title={hint}
                          onClick={() => setSaveFilter(key)}
                        >
                          {label} <span className="promo-save-filter-count">{saveFilterCounts[key]}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="search">
                    <Search size={16}/>
                    <input placeholder={"Buscar SKU o descripción"} value={search} onChange={(e) => setSearch(e.target.value)} />
                  </div>
                  {canEditPromos && selectedPromoCount > 0 && (
                    <Button variant="danger" onClick={deleteSelectedPromos} disabled={isSyncing}>
                      <Trash2 size={16}/> Anular / quitar seleccionados ({selectedPromoCount})
                    </Button>
                  )}
                  {canEditPromos && (
                    <Button variant="outline" onClick={clearPromosWorkspace}>
                      <X size={16}/> Limpiar
                    </Button>
                  )}
                  {canEditPromos && (
                    <Button variant="outline" onClick={openAddPromoModal} disabled={!canCreatePromotion || isComboActive || tipoActivo === AIRES_PROMO_TYPE} title={tipoActivo === AIRES_PROMO_TYPE ? "Los aires y sus regalías se cargan con la plantilla (pestaña AIRES) o pegando la tabla" : undefined}>
                      <Plus size={16}/> {"Agregar línea"}
                    </Button>
                  )}
                  {canSyncSupabase && (
                    <Button onClick={handleSaveSupabase} disabled={!supabaseReady || isSyncing || masterBusy || isResolvingSku}>
                      <Save size={16}/> {saveSupabaseLabel}
                    </Button>
                  )}
                </div>
              </div>
              {!esCompleja && (
                <div className="promo-integrity-row">
                  <p className={classNames("promo-integrity-note", missingBenefitCount ? "warning" : "ok")}>{benefitStatusText}</p>
                </div>
              )}
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {canEditPromos && (
                        <th className="sticky-action-col">
                          <input ref={selectVisibleCheckboxRef} className="promo-row-checkbox" type="checkbox" checked={allFilteredRowsSelected} onChange={toggleVisiblePromoSelection} disabled={!selectableFilteredRowIds.length} title="Seleccionar visibles" aria-label="Seleccionar promociones visibles" />
                        </th>
                      )}
                      {columnas.map((col) => (
                        <th key={col} className={col === "sku" ? "sticky-sku-col" : ""}>{labels[col]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedRows.map((row, rIdx) => {
                      const warning = hasDiscountWarning(row);
                      return (
                        <tr key={row.id} className={getPromoRowClass(row)}>
                          {canEditPromos && (
                            <td className="sticky-action-col">
                              <div className="promo-row-actions">
                                <input className="promo-row-checkbox" type="checkbox" checked={selectedPromoIds.has(row.id)} onChange={() => togglePromoSelection(row.id)} aria-label={`Seleccionar SKU ${row.sku || ""}`} />
                                <button className="icon-btn" onClick={() => deletePromoRow(row)} title="Anular o quitar línea" aria-label="Anular o quitar línea"><Trash2 size={15}/></button>
                              </div>
                            </td>
                          )}
                          {columnas.map((col, cIdx) => {
                            const cellError = cellErrors.get(`${row.id}::${col}`);
                            const rowSaveStatus = col === "sku" && showSaveFilter ? saveStatusById.get(row.id) : null;
                            return <td key={col} className={col === "sku" ? "sticky-sku-col" : ""}>
                              {renderCell(isAiresRow(row) ? { ...row, precioAire: airesTotals.get(getAiresOfferKey(row)) ?? "" } : row, col, updateRow, warning, segmentOptions, cellError, handleGridKeyDown, rIdx, cIdx)}
                              {rowSaveStatus && rowSaveStatus !== "saved" && (
                                <span className={classNames("promo-save-badge", rowSaveStatus)} title={rowSaveStatus === "new" ? "Línea nueva: aún no está en la base de datos" : "Línea modificada: los cambios aún no se guardan"}>
                                  {rowSaveStatus === "new" ? "Nueva" : "Modificada"}
                                </span>
                              )}
                            </td>;
                          })}
                        </tr>
                      );
                    })}
                    {showSaveFilter && saveFilter !== "all" && displayRows.length === 0 && (
                      <tr>
                        <td className="promo-save-filter-empty" colSpan={columnas.length + (canEditPromos ? 1 : 0)}>
                          {saveFilter === "pending" ? "No hay líneas pendientes: todo está guardado en la base de datos." : "Aún no hay líneas guardadas en la base de datos."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {displayRows.length > PROMO_GRID_PAGE_SIZE && (
                <div className="pagination-bar">
                  <Button variant="outline" onClick={() => setPromoGridPage((page) => Math.max(1, page - 1))} disabled={safePromoGridPage <= 1}>Anterior</Button>
                  <span>Pagina {safePromoGridPage} de {promoGridTotalPages} · {displayRows.length} filas filtradas</span>
                  <Button variant="outline" onClick={() => setPromoGridPage((page) => Math.min(promoGridTotalPages, page + 1))} disabled={safePromoGridPage >= promoGridTotalPages}>Siguiente</Button>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
    {simplePromoModalOpen && <div className="modal-backdrop" role="presentation">
      <form className="modal-card simple-promo-modal" role="dialog" aria-modal="true" aria-labelledby="simple-promo-title" onSubmit={submitSimplePromo}>
        <div className="modal-head">
          <div>
            <h2 id="simple-promo-title">Agregar promocion simple</h2>
            <p>Complete los datos necesarios antes de crear la fila en la grilla.</p>
          </div>
          <button type="button" className="icon-btn" onClick={closeSimplePromoModal} aria-label="Cerrar formulario"><X size={18}/></button>
        </div>
        <div className="modal-body simple-promo-form">
          <label className="field">
            <span>{"Tipo de promoci\u00f3n"}</span>
            <select value={simplePromoDraftType} onChange={(event) => updateSimplePromoDraft("tipoPromo", event.target.value)}>
              {SIMPLE_PROMO_MODAL_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">
            <span>SKU</span>
            <input ref={simplePromoSkuInputRef} value={simplePromoDraft.sku} onChange={(event) => updateSimplePromoDraft("sku", event.target.value)} placeholder="Ej. 147072842" inputMode="numeric" autoComplete="off" />
          </label>
          <label className="field">
            <span>N° Página (opcional)</span>
            <input type="number" min="1" step="1" value={simplePromoDraft.numPagina || ""} onChange={(event) => updateSimplePromoDraft("numPagina", event.target.value)} placeholder="Ej. 1" />
          </label>
          <label className="field">
            <span>{"Tipo de cantidad"}</span>
            <select value={normalizeTipoCantidad(simplePromoDraft.tipoCantidad) || "Exacta"} onChange={(event) => updateSimplePromoDraft("tipoCantidad", event.target.value)}>
              {TIPOS_CANTIDAD.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{"Cantidad m\u00ednima"}</span>
            <input type="number" min="1" step="1" value={simplePromoDraft.cantidadMinima} onChange={(event) => updateSimplePromoDraft("cantidadMinima", event.target.value)} />
          </label>
          <label className="field">
            <span>{simplePromoDraftType === "Precio fijo" ? "Precio ahora c/IVA *" : "Precio ahora c/IVA"}</span>
            <input value={simplePromoDraft.precioAhora} onChange={(event) => updateSimplePromoDraft("precioAhora", event.target.value)} placeholder="Ej. 250.00" inputMode="decimal" />
          </label>
          <label className="field">
            <span>{simplePromoDraftType === "Descuento" ? "Descuento *" : "Descuento"}</span>
            <input value={simplePromoDraft.descuento} onChange={(event) => updateSimplePromoDraft("descuento", event.target.value)} placeholder="Ej. 15%" inputMode="decimal" />
          </label>
          {segmentMode && (
            <div className="field wide">
              <span>Segmentos objetivo (selección múltiple)</span>
              <SegmentMultiSelect
                options={segmentOptions}
                selected={simplePromoDraft.segmentos || []}
                onChange={(next) => updateSimplePromoDraft("segmentos", next)}
                placeholder="Seleccione segmentos..."
              />
              <small className="field-hint">
                Los segmentos seleccionados se registrarán en la celda unidos por " | " (ej. MAYORISTA | CLUB).
              </small>
            </div>
          )}
          <label className="field wide">
            <span>Comentario adicional</span>
            <textarea value={simplePromoDraft.comentario} onChange={(event) => updateSimplePromoDraft("comentario", event.target.value)} placeholder="Detalle interno opcional" />
          </label>
          <p className="modal-note wide"><AlertTriangle size={16}/> Campo requerido para {simplePromoDraftType}: {simplePromoRequiredLabel}.</p>
          {simplePromoSku && <div className={classNames("simple-promo-sku-preview", !simplePromoMaster?.descripcion && "warning")}>
            <strong>{simplePromoSku}</strong>
            <span>{simplePromoMaster?.descripcion || "SKU no encontrado en maestro en la BD; puede guardar y revisar luego."}</span>
            {simplePromoMaster?.precio && <small>Precio actual c/IVA: {simplePromoMaster.precio}</small>}
          </div>}
          {simplePromoDraft.error && <p className="modal-error wide">{simplePromoDraft.error}</p>}
        </div>
        <div className="modal-actions">
          <Button type="button" variant="outline" onClick={closeSimplePromoModal}>Cancelar</Button>
          <Button type="submit"><Save size={16}/> Guardar linea</Button>
        </div>
      </form>
    </div>}
    {saveWarning && <div className="modal-backdrop" role="presentation">
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="promo-save-warning-title">
        <div className="modal-head">
          <div>
            <h2 id="promo-save-warning-title">Revisar ofertas incompletas</h2>
            <p>No se guardo porque hay promociones que necesitan completar informacion.</p>
          </div>
          <button type="button" className="icon-btn" onClick={() => setSaveWarning(null)} aria-label="Cerrar advertencia"><X size={18}/></button>
        </div>
        <div className="modal-body">
          <p className="modal-note"><AlertTriangle size={16}/> Complete las ofertas indicadas y vuelva a presionar Guardar cambios.</p>
          {saveWarning.errors.length > 0 && <div className="validation-list">
            <strong>{saveWarning.errors.length} error(es) bloqueante(s)</strong>
            {saveWarning.errors.slice(0, 8).map((issue, index) => <span key={`${issue.rowId || issue.groupKey || "issue"}-${index}`}>{formatPromotionValidationIssue(issue)}</span>)}
          </div>}
          {saveWarning.warnings?.length > 0 && <div className="validation-list">
            <strong>{saveWarning.warnings.length} advertencia(s)</strong>
            {saveWarning.warnings.slice(0, 5).map((issue, index) => <span key={`${issue.rowId || issue.groupKey || "warning"}-${index}`}>{formatPromotionValidationIssue(issue)}</span>)}
          </div>}
        </div>
        <div className="modal-actions">
          <Button onClick={() => setSaveWarning(null)}>Revisar ofertas</Button>
        </div>
      </div>
    </div>}

    <CatalogPromosModal
      isOpen={catalogPromosModalOpen}
      onClose={() => setCatalogPromosModalOpen(false)}
      catalogName={currentActivityName}
      catalogId={currentActivityId}
      catalogoActivo={catalogoActivo}
      selectedBuyer={comprador}
      rows={rows}
      skuMaster={skuMaster}
      compradores={compradores}
      canEdit={canEditPromos}
      isSyncing={isSyncing}
      onRequestAnulation={deletePromoRow}
    />
  </div>;
}
