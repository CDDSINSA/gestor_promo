const DAY_MS = 24 * 60 * 60 * 1000;

function hasValue(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function firstFilled(...values) {
  const match = values.find(hasValue);
  return match === undefined ? "" : match;
}

function parseDate(value) {
  if (!hasValue(value)) return null;
  const text = String(value).trim();
  const dateOnly = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const parsed = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(0, 0, 0, 0);
  return parsed;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  next.setHours(0, 0, 0, 0);
  return next;
}

function dayDiff(start, end) {
  return Math.round((end.getTime() - start.getTime()) / DAY_MS);
}

function uniqueValues(values) {
  const seen = new Set();
  return values
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function formatShortDate(date) {
  if (!date) return "Sin fecha";
  return new Intl.DateTimeFormat("es-NI", { day: "2-digit", month: "short" }).format(date);
}

function formatLongDate(date) {
  if (!date) return "Sin fecha";
  return new Intl.DateTimeFormat("es-NI", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function getActivityId(activity) {
  return firstFilled(activity.actividad_id, activity.actividadId, activity.catalogo_id, activity.id);
}

function getRowActivityId(row) {
  return firstFilled(row.actividad_id, row.actividadId, row.catalogo_id, row.catalogoId);
}

function getActivityName(activity, catalogById) {
  const activityId = getActivityId(activity);
  const catalogo = catalogById.get(activityId) || {};
  return firstFilled(
    activity.nombre_actividad,
    activity.nombreActividad,
    activity.nombre,
    catalogo.nombre,
    activityId,
    "Actividad sin nombre"
  );
}

function getActivityType(activity) {
  return firstFilled(activity.tipo_actividad, activity.tipoActividad, "CATALOGO").toUpperCase();
}

function getActivityDates(activity, catalogById) {
  const activityId = getActivityId(activity);
  const catalogo = catalogById.get(activityId) || {};
  const start = parseDate(firstFilled(activity.fecha_inicio, activity.fechaInicio, catalogo.vigencia_inicio, catalogo.fecha_inicio));
  const end = parseDate(firstFilled(activity.fecha_fin, activity.fechaFin, catalogo.vigencia_fin, catalogo.fecha_fin));
  if (start && end && end < start) return { start: end, end: start, hasDates: true };
  return {
    start: start || end,
    end: end || start,
    hasDates: Boolean(start || end),
  };
}

function getRowBuyer(row) {
  return firstFilled(row.comprador, row.comprador_nombre, row.buyer);
}

function getActivityBuyer(activity) {
  return firstFilled(activity.comprador, activity.solicitante);
}

function getSegmentValue(row, activity) {
  const applies = firstFilled(row.aplica_segmento, row.aplicaSegmento, activity.aplica_segmento).toUpperCase();
  const segment = firstFilled(row.segmento_cliente, row.segmentoCliente, row.segmento, activity.segmento_cliente);
  if (applies === "SI" && segment) return segment;
  return segment && String(segment).toLowerCase() !== "todos" ? segment : "";
}

function getStoreValue(row, activity) {
  const scopeType = firstFilled(row.alcance_tipo, row.alcanceTipo, activity.alcance_tipo).toUpperCase();
  const scopeValue = firstFilled(row.alcance_valor, row.alcanceValor, activity.alcance_valor);
  if (["TIENDA", "TIENDAS", "SUCURSAL"].includes(scopeType)) return scopeValue;
  return "";
}

function buildFallbackActivities(catalogos = []) {
  return catalogos.map((catalogo) => ({
    ...catalogo,
    actividad_id: firstFilled(catalogo.id, catalogo.catalogo_id),
    nombre_actividad: catalogo.nombre,
    tipo_actividad: "CATALOGO",
    fecha_inicio: catalogo.vigencia_inicio,
    fecha_fin: catalogo.vigencia_fin,
  }));
}

// Totales calculados en Supabase (v_seguimiento_resumen) para las actividades cuyas
// promociones no estan cargadas en la app (carga por campaña).
function buildResumenByActivity(resumen = []) {
  const map = new Map();
  (resumen || []).forEach((item) => {
    const id = String(item?.actividad_id || item?.actividadId || "").trim();
    if (id) map.set(id, item);
  });
  return map;
}

function asList(value) {
  return Array.isArray(value) ? value : [];
}

export function buildSeguimientoItems({ actividades = [], rows = [], catalogos = [], resumen = [] }) {
  const resumenByActivity = buildResumenByActivity(resumen);
  const catalogById = new Map(catalogos.map((catalogo) => [firstFilled(catalogo.id, catalogo.catalogo_id), catalogo]));
  const sourceActivities = actividades.length ? actividades : buildFallbackActivities(catalogos);
  const rowsByActivity = new Map();

  rows.forEach((row) => {
    const activityId = getRowActivityId(row);
    if (!activityId) return;
    if (!rowsByActivity.has(activityId)) rowsByActivity.set(activityId, []);
    rowsByActivity.get(activityId).push(row);
  });

  return sourceActivities
    .filter((activity) => !String(getActivityId(activity)).trim().toUpperCase().startsWith("FID-")
      && String(activity.subtipo || "").trim().toUpperCase() !== "FIDELIZACION")
    .map((activity, index) => {
      const activityId = getActivityId(activity);
      const activityRows = rowsByActivity.get(activityId) || [];
      const dates = getActivityDates(activity, catalogById);
      const summary = !activityRows.length ? resumenByActivity.get(String(activityId).trim()) : null;
      const compradores = uniqueValues([getActivityBuyer(activity), ...(summary ? asList(summary.compradores) : activityRows.map(getRowBuyer))]);
      const tiposPromo = uniqueValues(summary ? asList(summary.tipos_promo) : activityRows.map((row) => firstFilled(row.tipoPromo, row.tipo_promo)));
      const tiendas = uniqueValues(summary ? asList(summary.tiendas) : activityRows.map((row) => getStoreValue(row, activity)));
      const segmentos = uniqueValues(summary ? asList(summary.segmentos) : activityRows.map((row) => getSegmentValue(row, activity)));
      const skus = summary ? null : uniqueValues(activityRows.map((row) => firstFilled(row.sku, row.SKU)));
      const ofertas = summary ? null : uniqueValues(activityRows.map((row) => firstFilled(row.ofertaId, row.oferta_id, row.grupoOferta, row.grupo_oferta)));

      return {
        id: activityId || `actividad-${index}`,
        name: getActivityName(activity, catalogById),
        type: getActivityType(activity),
        channel: firstFilled(activity.canal, catalogById.get(activityId)?.canal),
        status: firstFilled(activity.estado, "Borrador"),
        buyerLabel: compradores.length ? compradores.join(", ") : "Sin comprador",
        compradores,
        tiposPromo,
        tiendas,
        segmentos,
        skuCount: summary ? Number(summary.skus_count) || 0 : skus.length,
        offerCount: summary ? Number(summary.ofertas_count) || 0 : ofertas.length,
        rowCount: summary ? Number(summary.promociones_count) || 0 : activityRows.length,
        start: dates.start,
        end: dates.end,
        hasDates: dates.hasDates,
      };
    })
    .sort((a, b) => {
      const aTime = a.start?.getTime() || Number.MAX_SAFE_INTEGER;
      const bTime = b.start?.getTime() || Number.MAX_SAFE_INTEGER;
      return aTime - bTime || a.name.localeCompare(b.name);
    });
}

export function buildTimelineModel(items = [], today = new Date()) {
  const datedItems = items.filter((item) => item.start && item.end);
  const todayDate = parseDate(today) || new Date();
  let minDate = datedItems.reduce((min, item) => !min || item.start < min ? item.start : min, null);
  let maxDate = datedItems.reduce((max, item) => !max || item.end > max ? item.end : max, null);

  if (!minDate || !maxDate) {
    minDate = addDays(todayDate, -7);
    maxDate = addDays(todayDate, 21);
  }

  minDate = addDays(minDate, -2);
  maxDate = addDays(maxDate, 2);
  const totalDays = Math.max(1, dayDiff(minDate, maxDate) + 1);
  const step = totalDays > 95 ? 7 : totalDays > 55 ? 3 : 1;
  const ticks = [];

  // Cada etiqueta ocupa solo la columna de su día. Antes abarcaba `step` días y quedaba
  // centrada sobre el día siguiente: una barra que inicia el 01 parecía iniciar el 30.
  // El día 1 de cada mes siempre lleva etiqueta.
  for (let offset = 0; offset < totalDays; offset += 1) {
    const date = addDays(minDate, offset);
    const isMonthStart = date.getDate() === 1;
    if (offset % step !== 0 && !isMonthStart) continue;
    ticks.push({
      key: date.toISOString(),
      label: String(date.getDate()).padStart(2, "0"),
      month: new Intl.DateTimeFormat("es-NI", { month: "short" }).format(date),
      isMonthStart: isMonthStart || offset === 0,
      gridColumn: `${offset + 1} / span 1`,
    });
  }

  const todayOffset = dayDiff(minDate, todayDate);

  return {
    start: minDate,
    end: maxDate,
    totalDays,
    ticks,
    todayOffset: todayOffset >= 0 && todayOffset < totalDays ? todayOffset : null,
    minWidth: Math.max(760, totalDays * 40),
  };
}

export function getItemGridPosition(item, timeline) {
  if (!item.start || !item.end) return { gridColumn: "1 / span 1", startIndex: 0, span: 1, missing: true };
  const start = Math.max(0, dayDiff(timeline.start, item.start));
  const end = Math.min(timeline.totalDays - 1, dayDiff(timeline.start, item.end));
  const span = Math.max(1, end - start + 1);
  return {
    gridColumn: `${start + 1} / span ${span}`,
    startIndex: start,
    span,
    missing: false,
  };
}

// Aproximación del ancho de la etiqueta de fechas (0.7rem) para decidir si cabe en la barra.
const BAR_LABEL_CHAR_PX = 6.4;
const BAR_LABEL_PADDING_PX = 24;
const BAR_MIN_WIDTH_PX = 36;

// La fecha debe verse siempre completa: dentro de la barra si cabe; si la barra es corta,
// junto a ella (a la derecha, o a la izquierda si no queda espacio al final del calendario).
export function getBarLabelPlacement(position, timeline, label) {
  const dayWidth = timeline.minWidth / timeline.totalDays;
  const labelWidth = String(label).length * BAR_LABEL_CHAR_PX + BAR_LABEL_PADDING_PX;
  const barWidth = Math.max(position.span * dayWidth, BAR_MIN_WIDTH_PX);
  if (barWidth >= labelWidth) return { side: "inside" };
  const afterIndex = position.startIndex + position.span;
  if ((timeline.totalDays - afterIndex) * dayWidth >= labelWidth) {
    return { side: "after", gridColumn: `${afterIndex + 1} / -1` };
  }
  if (position.startIndex * dayWidth >= labelWidth) {
    return { side: "before", gridColumn: `1 / ${position.startIndex + 1}` };
  }
  return { side: "inside" };
}

export function formatSeguimientoDateRange(item) {
  if (!item.hasDates) return "Sin fechas configuradas";
  return `${formatLongDate(item.start)} - ${formatLongDate(item.end)}`;
}

export function formatTimelineRange(timeline) {
  return `${formatShortDate(timeline.start)} - ${formatShortDate(timeline.end)}`;
}

export function getUniqueBuyers(items = []) {
  return uniqueValues(items.flatMap((item) => item.compradores));
}

export function getUniqueTypes(items = []) {
  return uniqueValues(items.map((item) => item.type));
}
