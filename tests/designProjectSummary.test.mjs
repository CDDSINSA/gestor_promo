import test from "node:test";
import assert from "node:assert/strict";
import { buildHubTotals, buildProjectSummary, canArchiveProject, getDeliveryLabel, getDeliveryStatus, getProjectDeleteBlocker, isArchivedProject, matchesHubStateFilter, sortProjectsForHub } from "../src/features/catalogDesign/designProjectSummary.js";

const today = new Date(2026, 10, 19);
const pages = [
  { id: "p1", proyecto_id: "A", estado: "aprobada", archivo_path: "a.png" },
  { id: "p2", proyecto_id: "A", estado: "lista_consolidar", archivo_path: "b.pdf" },
  { id: "p3", proyecto_id: "A", estado: "en_revision", archivo_path: "c.png" },
  { id: "p4", proyecto_id: "A", estado: "rechazada" },
  { id: "p5", proyecto_id: "B" },
];
const comments = [
  { pagina_id: "p3", estado: "abierto" },
  { pagina_id: "p3", estado: "resuelto" },
  { pagina_id: "p4" },
  { pagina_id: "p5", estado: "abierto" },
];

test("resume estados, avance y comentarios abiertos del proyecto", () => {
  const summary = buildProjectSummary({ id: "A", fecha_entrega: "2026-11-22" }, { pages, comments, finals: [{ proyecto_id: "A", pdf_path: "x.pdf" }] }, today);
  assert.equal(summary.total, 4);
  assert.equal(summary.approvedTotal, 2);
  assert.equal(summary.porcentaje, 50);
  assert.equal(summary.revision, 1);
  assert.equal(summary.ajustes, 1);
  assert.equal(summary.openComments, 2);
  assert.equal(summary.withArt, 3);
  assert.equal(summary.hasFinalPdf, true);
  assert.deepEqual(summary.delivery, { status: "soon", days: 3 });
});

test("una página sin estado cuenta como pendiente", () => {
  const summary = buildProjectSummary({ id: "B" }, { pages, comments }, today);
  assert.equal(summary.pendientes, 1);
  assert.equal(summary.porcentaje, 0);
});

test("estado de entrega", () => {
  assert.equal(getDeliveryStatus({ fecha_entrega: "2026-11-18" }, today).status, "overdue");
  assert.equal(getDeliveryStatus({ fecha_entrega: "2026-11-19" }, today).status, "today");
  assert.equal(getDeliveryStatus({ fecha_entrega: "2026-12-30" }, today).status, "ok");
  assert.equal(getDeliveryStatus({ fecha_entrega: "2026-11-01", estado: "consolidado" }, today).status, "closed");
  assert.equal(getDeliveryStatus({}, today).status, "none");
  assert.equal(getDeliveryLabel({ status: "overdue", days: -1 }), "Vencido hace 1 día");
  assert.equal(getDeliveryLabel({ status: "soon", days: 3 }), "Vence en 3 días");
});

test("orden: abiertos por entrega más próxima, cerrados al final", () => {
  const projects = [
    { id: "1", nombre_proyecto: "Cerrado", estado: "consolidado", fecha_entrega: "2026-11-01" },
    { id: "2", nombre_proyecto: "Sin fecha", estado: "en_diseno" },
    { id: "3", nombre_proyecto: "Pronto", estado: "en_diseno", fecha_entrega: "2026-11-20" },
  ];
  assert.deepEqual(sortProjectsForHub(projects).map((p) => p.id), ["3", "2", "1"]);
});

test("totales del tablero ignoran proyectos cerrados", () => {
  const projects = [{ id: "A", fecha_entrega: "2026-11-22" }, { id: "B", estado: "cancelado" }];
  const summaries = Object.fromEntries(projects.map((p) => [p.id, buildProjectSummary(p, { pages, comments }, today)]));
  assert.deepEqual(buildHubTotals(projects, summaries), { active: 1, inReview: 1, toApprove: 2, openComments: 2, dueSoon: 1 });
});

test("solo se archiva un proyecto consolidado o cancelado que no esté archivado", () => {
  assert.equal(canArchiveProject({ estado: "consolidado" }), true);
  assert.equal(canArchiveProject({ estado: "cancelado" }), true);
  assert.equal(canArchiveProject({ estado: "en_revision" }), false);
  assert.equal(canArchiveProject({ estado: "consolidado", archivado: true }), false);
  assert.equal(isArchivedProject({ archivado: true }), true);
  assert.equal(isArchivedProject({}), false);
});

test("el filtro de la cuadrícula separa los archivados", () => {
  const abierto = { estado: "en_diseno" };
  const cerrado = { estado: "consolidado" };
  const archivado = { estado: "consolidado", archivado: true };
  assert.deepEqual([abierto, cerrado, archivado].map((p) => matchesHubStateFilter(p, "activos")), [true, false, false]);
  assert.deepEqual([abierto, cerrado, archivado].map((p) => matchesHubStateFilter(p, "todos")), [true, true, false]);
  assert.deepEqual([abierto, cerrado, archivado].map((p) => matchesHubStateFilter(p, "consolidado")), [false, true, false]);
  assert.deepEqual([abierto, cerrado, archivado].map((p) => matchesHubStateFilter(p, "archivados")), [false, false, true]);
});

test("solo se borra un proyecto sin trabajo", () => {
  const vacio = { id: "V" };
  const data = {
    pages: [{ id: "v1", proyecto_id: "V" }, { id: "v2", proyecto_id: "V", archivo_path: "" }, ...pages],
    comments, finals: [], versions: [],
  };
  assert.equal(getProjectDeleteBlocker(vacio, data), "");
  assert.equal(getProjectDeleteBlocker({ id: "A" }, data), "ya tiene arte subido");
  assert.equal(getProjectDeleteBlocker({ id: "B" }, data), "ya tiene observaciones");
  assert.equal(getProjectDeleteBlocker(vacio, { ...data, versions: [{ pagina_id: "v1" }] }), "ya tiene versiones de arte");
  assert.equal(getProjectDeleteBlocker(vacio, { ...data, finals: [{ proyecto_id: "V" }] }), "ya tiene PDF consolidado");
  assert.equal(getProjectDeleteBlocker(null, data), "el proyecto no está disponible");
});
