// Resumen por proyecto para la pestaña "Gestión de proyectos" (sin dependencias de React).

export const APPROVED_PAGE_STATES = new Set(["aprobada", "lista_consolidar"]);
const CLOSED_PROJECT_STATES = new Set(["consolidado", "cancelado"]);
export const DUE_SOON_DAYS = 7;

function parseDateOnly(value) {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isClosedProject(project) {
  return CLOSED_PROJECT_STATES.has(String(project?.estado || "").toLowerCase());
}

// Archivado: oculto de la vista normal y del selector de Aprobaciones; se consulta y restaura
// desde el filtro "Archivados". Solo se archiva un proyecto cerrado (misma regla en la BD).
export function isArchivedProject(project) {
  return project?.archivado === true;
}

export function canArchiveProject(project) {
  return isClosedProject(project) && !isArchivedProject(project);
}

/**
 * Motivo por el que no se puede borrar el proyecto, en minúscula para componer la frase ("" si se puede).
 * Solo se borra un proyecto sin trabajo: misma regla que el trigger
 * catalogo_proyecto_diseno_guard_delete (docs/supabase_g_comercial_diseno_archivar_borrar.sql).
 */
export function getProjectDeleteBlocker(project, { pages = [], comments = [], finals = [], versions = [] } = {}) {
  if (!project?.id) return "el proyecto no está disponible";
  if (finals.some((record) => record.proyecto_id === project.id)) return "ya tiene PDF consolidado";
  const projectPages = pages.filter((page) => page.proyecto_id === project.id);
  if (projectPages.some((page) => String(page.archivo_path || "").trim())) return "ya tiene arte subido";
  const pageIds = new Set(projectPages.map((page) => page.id));
  if (versions.some((version) => pageIds.has(version.pagina_id))) return "ya tiene versiones de arte";
  if (comments.some((comment) => pageIds.has(comment.pagina_id))) return "ya tiene observaciones";
  return "";
}

// Filtro de la cuadrícula: "activos", "todos" (sin archivados), un estado o "archivados".
export function matchesHubStateFilter(project, filter) {
  if (filter === "archivados") return isArchivedProject(project);
  if (isArchivedProject(project)) return false;
  if (filter === "activos") return !isClosedProject(project);
  if (filter === "todos") return true;
  return String(project?.estado || "planificacion").toLowerCase() === filter;
}

/**
 * Estado de la fecha de entrega: "none" | "closed" | "overdue" | "today" | "soon" | "ok".
 * `days` es la diferencia en días calendario (negativa si ya venció).
 */
export function getDeliveryStatus(project, today = new Date()) {
  const due = parseDateOnly(project?.fecha_entrega);
  if (!due) return { status: "none", days: null };
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((due.getTime() - base.getTime()) / 86400000);
  if (isClosedProject(project)) return { status: "closed", days };
  if (days < 0) return { status: "overdue", days };
  if (days === 0) return { status: "today", days };
  if (days <= DUE_SOON_DAYS) return { status: "soon", days };
  return { status: "ok", days };
}

export function getDeliveryLabel({ status, days }) {
  if (status === "overdue") return `Vencido hace ${Math.abs(days)} día${Math.abs(days) === 1 ? "" : "s"}`;
  if (status === "today") return "Vence hoy";
  if (status === "soon") return `Vence en ${days} día${days === 1 ? "" : "s"}`;
  return "";
}

function isOpenComment(comment) {
  return String(comment?.estado || "abierto").toLowerCase() !== "resuelto";
}

export function buildProjectSummary(project, { pages = [], comments = [], finals = [] } = {}, today = new Date()) {
  const projectPages = pages.filter((page) => page.proyecto_id === project.id);
  const pageIds = new Set(projectPages.map((page) => page.id));
  const count = (states) => projectPages.filter((page) => states.includes(page.estado || "pendiente")).length;
  const total = projectPages.length;
  const aprobadas = count(["aprobada"]);
  const listas = count(["lista_consolidar"]);
  const openComments = comments.filter((comment) => pageIds.has(comment.pagina_id) && isOpenComment(comment)).length;
  const withArt = projectPages.filter((page) => page.archivo_path).length;
  return {
    total,
    pendientes: count(["pendiente"]),
    enDiseno: count(["en_diseno"]),
    revision: count(["en_revision"]),
    ajustes: count(["ajustes", "rechazada"]),
    aprobadas,
    listas,
    approvedTotal: aprobadas + listas,
    porcentaje: total ? Math.round(((aprobadas + listas) / total) * 100) : 0,
    withArt,
    openComments,
    hasFinalPdf: finals.some((record) => record.proyecto_id === project.id && record.pdf_path),
    delivery: getDeliveryStatus(project, today),
  };
}

// Orden de la cuadrícula: abiertos primero, por fecha de entrega más próxima; sin fecha al final.
export function sortProjectsForHub(projects, summaries) {
  return [...projects].sort((a, b) => {
    const closedA = isClosedProject(a);
    const closedB = isClosedProject(b);
    if (closedA !== closedB) return closedA ? 1 : -1;
    const dueA = parseDateOnly(a.fecha_entrega)?.getTime() ?? Number.POSITIVE_INFINITY;
    const dueB = parseDateOnly(b.fecha_entrega)?.getTime() ?? Number.POSITIVE_INFINITY;
    if (dueA !== dueB) return dueA - dueB;
    return String(a.nombre_proyecto || "").localeCompare(String(b.nombre_proyecto || ""), "es");
  });
}

export function buildHubTotals(projects, summaries) {
  return projects.reduce((acc, project) => {
    const summary = summaries[project.id];
    if (!summary || isClosedProject(project)) return acc;
    acc.active += 1;
    acc.inReview += summary.revision;
    acc.toApprove += summary.total - summary.approvedTotal;
    acc.openComments += summary.openComments;
    if (["overdue", "today", "soon"].includes(summary.delivery.status)) acc.dueSoon += 1;
    return acc;
  }, { active: 0, inReview: 0, toApprove: 0, openComments: 0, dueSoon: 0 });
}
