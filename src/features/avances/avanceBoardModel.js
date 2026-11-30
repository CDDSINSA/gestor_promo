// Modelo de la vista compacta de Gestión de Avances (nov-2026).
// Funciones puras: clasifican a cada comprador Senior, filtran, ordenan y arman totales por división.

export const AVANCE_STAGES = {
  LISTO: "listo",
  EN_CARGA: "en_carga",
  SIN_INICIAR: "sin_iniciar",
};

export const AVANCE_STAGE_LABELS = {
  [AVANCE_STAGES.LISTO]: "Listo para ORCE",
  [AVANCE_STAGES.EN_CARGA]: "En proceso",
  [AVANCE_STAGES.SIN_INICIAR]: "Sin iniciar",
};

// Estado de una celda comprador × división.
export const CELL_STATES = {
  TERMINADO: "terminado",
  // Terminado con 0 ofertas: el comprador confirmó que no participa en la campaña.
  TERMINADO_VACIO: "terminado_vacio",
  EN_CARGA: "en_carga",
  SIN_CARGA: "sin_carga",
  NO_APLICA: "no_aplica",
};

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export function getCellState(divisionStatus) {
  if (!divisionStatus) return CELL_STATES.NO_APLICA;
  if (divisionStatus.terminado) return divisionStatus.ofertas > 0 ? CELL_STATES.TERMINADO : CELL_STATES.TERMINADO_VACIO;
  return divisionStatus.ofertas > 0 ? CELL_STATES.EN_CARGA : CELL_STATES.SIN_CARGA;
}

// Listo para ORCE: todas sus divisiones terminadas.
// En carga: ya marcó alguna división o ya tiene ofertas. Sin iniciar: nada de lo anterior.
export function getSeniorStage(senior) {
  const divisions = senior?.divisions || [];
  if (divisions.length && divisions.every((division) => division.terminado)) return AVANCE_STAGES.LISTO;
  const started = divisions.some((division) => division.terminado || division.ofertas > 0);
  return started ? AVANCE_STAGES.EN_CARGA : AVANCE_STAGES.SIN_INICIAR;
}

export function getSeniorProgress(senior) {
  const total = senior?.divisions?.length || 0;
  if (!total) return 0;
  const done = senior.divisions.filter((division) => division.terminado).length;
  return Math.round((done / total) * 100);
}

export function countByStage(seniors = []) {
  const counts = { todos: seniors.length };
  Object.values(AVANCE_STAGES).forEach((stage) => { counts[stage] = 0; });
  seniors.forEach((senior) => { counts[getSeniorStage(senior)] += 1; });
  return counts;
}

export function filterSeniors(seniors = [], { stage = "todos", query = "" } = {}) {
  const term = normalizeText(query);
  return seniors.filter((senior) => {
    if (stage !== "todos" && getSeniorStage(senior) !== stage) return false;
    if (!term) return true;
    const haystack = [senior.name, senior.id, ...(senior.juniors || []), ...(senior.divisions || []).map((d) => d.division)]
      .map(normalizeText)
      .join(" ");
    return haystack.includes(term);
  });
}

const STAGE_ORDER = {
  [AVANCE_STAGES.SIN_INICIAR]: 0,
  [AVANCE_STAGES.EN_CARGA]: 1,
  [AVANCE_STAGES.LISTO]: 2,
};

const byName = (left, right) => String(left.name || "").localeCompare(String(right.name || ""), "es", { sensitivity: "base" });

// "atrasados": primero lo que requiere atención (sin iniciar → en carga → listos), luego menor avance.
// "listos": primero los que operaciones ya puede cargar a ORCE.
export function sortSeniors(seniors = [], mode = "atrasados") {
  const list = [...seniors];
  if (mode === "nombre") return list.sort(byName);
  const direction = mode === "listos" ? -1 : 1;
  return list.sort((left, right) => {
    const stageDiff = (STAGE_ORDER[getSeniorStage(left)] - STAGE_ORDER[getSeniorStage(right)]) * direction;
    if (stageDiff) return stageDiff;
    const progressDiff = (getSeniorProgress(left) - getSeniorProgress(right)) * direction;
    if (progressDiff) return progressDiff;
    return byName(left, right);
  });
}

// Columnas de la matriz: divisiones del catálogo que al menos un Senior administra, en el orden del catálogo.
export function getMatrixDivisions(catalogDivisions = [], seniors = [], sameDivision = (a, b) => a === b) {
  return catalogDivisions.filter((division) => seniors.some((senior) =>
    (senior.divisions || []).some((item) => sameDivision(item.division, division))));
}

export function findSeniorDivision(senior, division, sameDivision = (a, b) => a === b) {
  return (senior?.divisions || []).find((item) => sameDivision(item.division, division)) || null;
}

// Totales por columna (pie de la matriz): cuántos responsables terminaron esa división.
export function buildDivisionTotals(divisions = [], seniors = [], sameDivision = (a, b) => a === b) {
  return divisions.map((division) => {
    const cells = seniors.map((senior) => findSeniorDivision(senior, division, sameDivision)).filter(Boolean);
    const terminados = cells.filter((cell) => cell.terminado).length;
    return {
      division,
      responsables: cells.length,
      terminados,
      completa: cells.length > 0 && terminados === cells.length,
      ofertas: cells.reduce((total, cell) => total + (cell.ofertas || 0), 0),
    };
  });
}

// Texto para pegar en un correo o chat: compradores listos para cargar a ORCE.
export function buildReadyForOrceText(catalogName, seniors = []) {
  const ready = sortSeniors(seniors.filter((senior) => getSeniorStage(senior) === AVANCE_STAGES.LISTO), "nombre");
  const header = `Listos para cargar a ORCE - ${catalogName || "Catálogo"}`;
  if (!ready.length) return `${header}\nNingún comprador ha terminado todas sus divisiones.`;
  const lines = ready.map((senior) => `- ${senior.name}: ${senior.divisions.map((d) => d.division).join(", ")} (${senior.ofertas} ofertas, ${senior.skus} SKU)`);
  return [header, ...lines].join("\n");
}

// Por división: lo que Operaciones ya puede cargar aunque el comprador no haya cerrado todo.
export function buildReadyByDivisionText(catalogName, divisions = [], seniors = [], sameDivision = (a, b) => a === b) {
  const header = `Divisiones terminadas para ORCE - ${catalogName || "Catálogo"}`;
  const blocks = divisions.map((division) => {
    const done = sortSeniors(seniors, "nombre")
      .map((senior) => ({ senior, status: findSeniorDivision(senior, division, sameDivision) }))
      .filter(({ status }) => status?.terminado && status.ofertas > 0);
    if (!done.length) return "";
    const items = done.map(({ senior, status }) => {
      const date = formatAvanceDate(status.fechaEstado);
      return `${senior.name} (${status.ofertas} ofertas${date ? `, ${date}` : ""})`;
    });
    return `- ${division}: ${items.join("; ")}`;
  }).filter(Boolean);
  if (!blocks.length) return `${header}\nTodavía no hay divisiones terminadas con ofertas.`;
  return [header, ...blocks].join("\n");
}

// Ofertas que ya están en divisiones terminadas (avance ponderado por volumen).
export function getOfertasTerminadas(seniors = []) {
  return seniors.reduce((total, senior) => total + (senior.divisions || [])
    .filter((division) => division.terminado)
    .reduce((sum, division) => sum + (division.ofertas || 0), 0), 0);
}

// "A quién llamar": compradores sin iniciar y divisiones pendientes sin ofertas.
export function getAttentionList(seniors = []) {
  return sortSeniors(seniors, "atrasados")
    .map((senior) => {
      const sinOfertas = (senior.divisions || []).filter((division) => !division.terminado && !division.ofertas);
      if (getSeniorStage(senior) === AVANCE_STAGES.LISTO || !sinOfertas.length) return null;
      const reason = sinOfertas.length === senior.divisions.length
        ? "sin ofertas cargadas"
        : `${sinOfertas.map((division) => division.division).join(", ")} sin ofertas`;
      return { key: senior.key, name: senior.name, reason, juniors: senior.juniors || [] };
    })
    .filter(Boolean);
}

// Mantiene el orden congelado mientras se edita; los nuevos van al final.
export function applyFrozenOrder(orderKeys, seniors = []) {
  if (!Array.isArray(orderKeys)) return seniors;
  const byKey = new Map(seniors.map((senior) => [senior.key, senior]));
  const ordered = orderKeys.map((key) => byKey.get(key)).filter(Boolean);
  return ordered;
}

export function formatAvanceDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("es-NI", { day: "numeric", month: "short" });
}

export function formatCount(value) {
  return Number(value || 0).toLocaleString("es-NI");
}
