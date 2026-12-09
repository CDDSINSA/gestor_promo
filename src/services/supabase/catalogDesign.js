import { assertOk, cleanText, fetchWithTimeout, getHeaders, getSupabaseUrl } from "./config";
import { callRpc, deleteRowsByValues, patchRowById, selectAll, supabaseRequest, upsertRows } from "./http";
import { ensureFreshAppSession } from "./session";

export const CATALOG_DESIGN_WORK_BUCKET = "sns_app_promo";
export const CATALOG_DESIGN_FINAL_BUCKET = "catalogo_final";
export const PAGE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const PAGE_PDF_MAX_BYTES = 50 * 1024 * 1024;
export const FINAL_PDF_MAX_BYTES = 80 * 1024 * 1024;

const PAGE_IMAGE_TYPES = new Set(["image/jpeg", "image/png"]);
const PAGE_PDF_TYPE = "application/pdf";
const PROJECT_STATES = new Set(["planificacion", "en_diseno", "en_revision", "aprobado", "consolidado", "cancelado"]);
const PAGE_STATES = new Set(["pendiente", "en_diseno", "en_revision", "ajustes", "aprobada", "rechazada", "lista_consolidar"]);
const COMMENT_TYPES = new Set(["comentario", "observacion", "aprobacion", "rechazo", "ajuste", "precio", "imagen", "general"]);
const COMMENT_STATES = new Set(["abierto", "resuelto"]);
const ANNOTATION_TYPES = new Set(["rect", "circle", "freehand"]);

async function requireSession(connection = {}) {
  const session = connection.session || connection.appSession || connection.authSession;
  if (!session?.access_token) {
    throw new Error("No hay sesion activa para usar Supabase.");
  }
  return ensureFreshAppSession(connection, session);
}

function storagePath(path) {
  return String(path || "")
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
}

function normalizeState(value, allowed, fallback) {
  const clean = cleanText(value).toLowerCase();
  return allowed.has(clean) ? clean : fallback;
}

// El arte de una página puede ser JPG, PNG o PDF. Del PDF se guarda además una miniatura PNG
// con el mismo nombre (mismo UUID) para la tira de miniaturas: <uuid>.pdf y <uuid>.png.
export function isPdfPath(path) {
  return /\.pdf$/i.test(String(path || "").split("?")[0]);
}

export function getPdfPreviewPath(path) {
  return isPdfPath(path) ? String(path).replace(/\.pdf$/i, ".png") : "";
}

// Ruta de la imagen que se muestra como miniatura: la imagen misma o la miniatura del PDF.
export function getPageThumbnailPath(path) {
  return isPdfPath(path) ? getPdfPreviewPath(path) : String(path || "");
}

export function isPdfFile(file) {
  return file?.type === PAGE_PDF_TYPE || (!file?.type && cleanText(file?.name).toLowerCase().endsWith(".pdf"));
}

function normalizeFileExtension(file) {
  if (isPdfFile(file)) return "pdf";
  const nameExt = cleanText(file?.name).split(".").pop().toLowerCase();
  if (["jpg", "jpeg", "png"].includes(nameExt)) return nameExt === "jpeg" ? "jpg" : nameExt;
  return file?.type === "image/png" ? "png" : "jpg";
}

function getPageStoragePath(page, project, file) {
  if (!page?.id || !project?.catalogo_id) throw new Error("La página debe tener proyecto y catálogo antes de subir imagen.");
  return `catalogos/${project.catalogo_id}/paginas/${page.id}/${crypto.randomUUID()}.${normalizeFileExtension(file)}`;
}

function getFinalPdfPath(project) {
  const catalogoId = cleanText(project?.catalogo_id || project?.catalogoId || project?.id);
  if (!catalogoId) throw new Error("El proyecto debe tener catalogo_id antes de subir PDF final.");
  return `catalogos/${catalogoId}/final/catalogo_final.pdf`;
}

function validatePageImage(file) {
  if (!file) throw new Error("Seleccione una imagen para subir.");
  if (isPdfFile(file)) {
    if (file.size > PAGE_PDF_MAX_BYTES) {
      throw new Error("El PDF supera el tamano maximo recomendado de 50 MB.");
    }
    return;
  }
  if (!PAGE_IMAGE_TYPES.has(file.type)) {
    throw new Error("Solo se permiten imagenes JPG, JPEG o PNG, o un PDF.");
  }
  if (file.size > PAGE_IMAGE_MAX_BYTES) {
    throw new Error("La imagen supera el tamano maximo recomendado de 10 MB.");
  }
}

function validateFinalPdf(file) {
  if (!file) throw new Error("Seleccione un PDF final para subir.");
  if (file.type !== "application/pdf" && !cleanText(file.name).toLowerCase().endsWith(".pdf")) {
    throw new Error("Solo se permite subir el catalogo final en formato PDF.");
  }
  if (file.size > FINAL_PDF_MAX_BYTES) {
    throw new Error("El PDF supera el tamano maximo recomendado de 80 MB.");
  }
}

function clampRatio(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(1, Math.max(0, number));
}

function normalizeAnnotations(annotations = []) {
  if (!Array.isArray(annotations)) return [];
  return annotations
    .map((annotation) => {
      const type = cleanText(annotation?.type).toLowerCase();
      if (!ANNOTATION_TYPES.has(type)) return null;
      const color = cleanText(annotation?.color) || "#E53935";
      if (type === "freehand") {
        const points = Array.isArray(annotation.points)
          ? annotation.points.map((point) => ({ x: clampRatio(point?.x), y: clampRatio(point?.y) }))
          : [];
        if (points.length < 2) return null;
        return { type, color, points };
      }
      const x = clampRatio(annotation?.x);
      const y = clampRatio(annotation?.y);
      const width = clampRatio(annotation?.width);
      const height = clampRatio(annotation?.height);
      if (!width || !height) return null;
      return { type, color, x, y, width, height };
    })
    .filter(Boolean);
}

async function insertRow(connection, table, row) {
  const result = await supabaseRequest(connection, `/rest/v1/${table}`, {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(row),
  });
  return Array.isArray(result) ? result[0] : result;
}

async function uploadStorageObject(connection, bucket, path, file, upsert = false, contentType = "") {
  const session = await requireSession(connection);
  const response = await fetchWithTimeout(`${getSupabaseUrl(connection)}/storage/v1/object/${bucket}/${storagePath(path)}`, {
    method: "POST",
    headers: getHeaders(connection, session.access_token, {
      "Content-Type": contentType || file.type || "application/octet-stream",
      "cache-control": "3600",
      "x-upsert": String(upsert),
    }),
    body: file,
  });
  return assertOk(response, "No se pudo subir el archivo a Supabase Storage.");
}

// URL firmada que el navegador descarga con el nombre indicado (parámetro download de Storage).
export async function getCatalogDesignDownloadUrl(connection, path, fileName, expiresIn = 300) {
  const url = await getCatalogDesignSignedUrl(connection, CATALOG_DESIGN_WORK_BUCKET, path, expiresIn);
  if (!url) throw new Error("No se pudo generar el enlace de descarga.");
  return `${url}${url.includes("?") ? "&" : "?"}download=${encodeURIComponent(fileName || "")}`;
}

export async function getCatalogDesignSignedUrl(connection, bucket, path, expiresIn = 3600) {
  if (!path) return "";
  const result = await supabaseRequest(connection, `/storage/v1/object/sign/${bucket}/${storagePath(path)}`, {
    method: "POST",
    body: JSON.stringify({ expiresIn }),
  });
  const signedUrl = result?.signedURL || result?.signedUrl || "";
  if (!signedUrl) return "";
  return signedUrl.startsWith("http") ? signedUrl : `${getSupabaseUrl(connection)}/storage/v1${signedUrl}`;
}

// RLS solo deja a ADMIN/MARK leer otros usuarios. Este directorio (docs/supabase_catalogo_diseno_directorio_usuarios.sql)
// entrega id, nombre y rol de diseñadores y autores de comentarios para que compradores y diseñadores vean los nombres.
// Si la función aún no está instalada se conserva el comportamiento anterior.
async function loadDesignUserDirectory(connection) {
  try {
    const rows = await callRpc(connection, "catalog_design_user_directory");
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function mergeUsers(users = [], directory = []) {
  const byId = new Map(directory.filter((user) => user?.id).map((user) => [user.id, user]));
  users.forEach((user) => {
    if (user?.id) byId.set(user.id, { ...byId.get(user.id), ...user });
  });
  return Array.from(byId.values());
}

// Compradores por página (docs/supabase_g_comercial_diseno_varios_compradores.sql).
// null si la tabla aún no existe: la app usa entonces la columna comprador_id.
export async function loadCatalogDesignPageBuyers(connection) {
  try {
    const rows = await selectAll(connection, "catalogo_pagina_compradores", { order: "orden.asc" });
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}

export async function loadCatalogDesignData(connection) {
  const [projects, pages, comments, finals, users, buyers, versions, userDirectory, pageBuyers] = await Promise.all([
    selectAll(connection, "catalogo_proyecto_diseno", { order: "fecha_creacion.desc" }),
    selectAll(connection, "catalogo_paginas_diseno", { order: "numero_pagina.asc" }),
    selectAll(connection, "catalogo_pagina_comentarios", { select: "*,respuestas:catalogo_pagina_respuestas(*)", order: "fecha_creacion.desc" }),
    selectAll(connection, "catalogo_consolidado_final", { order: "fecha_creacion.desc" }),
    selectAll(connection, "usuarios_app", { select: "id,auth_user_id,nombre,email,rol,buyer_id,activo", order: "nombre.asc" }),
    selectAll(connection, "compradores", { select: "id,comprador,categoria_comprador,division,correo,activo,senior_id", order: "comprador.asc" }),
    selectAll(connection, "catalogo_pagina_versiones", { order: "numero_version.asc" }),
    loadDesignUserDirectory(connection),
    loadCatalogDesignPageBuyers(connection),
  ]);

  return {
    projects,
    pages,
    // Filas de catalogo_pagina_compradores; null si la tabla aún no existe (ver features/catalogDesign/pageBuyers.js).
    pageBuyers,
    comments,
    finals,
    users: mergeUsers(users, userDirectory),
    buyers,
    versions: Array.isArray(versions) ? versions : [],
  };
}

// Keep an unconfirmed request ID for retries with the same connection and payload.
const pendingDesignOperations = new WeakMap();
async function runDesignOperation(connection, rpc, payload) {
  let pending = pendingDesignOperations.get(connection);
  if (!pending) { pending = new Map(); pendingDesignOperations.set(connection, pending); }
  const key = JSON.stringify([rpc, payload]);
  const wasPending = pending.has(key);
  const operationId = pending.get(key) || crypto.randomUUID();
  pending.set(key, operationId);
  const body = JSON.stringify({ ...payload, p_operation_id: operationId });
  let failure;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await supabaseRequest(connection, `/rest/v1/rpc/${rpc}`, { method: "POST", body });
      pending.delete(key);
      return result;
    } catch (error) {
      failure = error;
      if (error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status)) {
        if (!wasPending && attempt === 0) {
          pending.delete(key);
          throw new Error(`${error.message} No se guardaron cambios.`);
        }
        break;
      }
    }
  }
  throw new Error(`${failure?.message || "Error de guardado."} No se pudo confirmar la operación. Actualice antes de repetirla; si reintenta sin cambiar los datos se conserva su identificador.`);
}

export async function saveCatalogDesignProjectWithPages(connection, project, titles, allowedCatalogIds = null) {
  const catalogoId = cleanText(project.catalogo_id);
  if (!project.id && Array.isArray(allowedCatalogIds) && !allowedCatalogIds.map(cleanText).includes(catalogoId)) {
    throw new Error("El proyecto debe estar ligado a un catálogo disponible en Inicio.");
  }
  if (!cleanText(project.nombre_proyecto) || !Array.isArray(titles) || titles.length < 1 || titles.length > 120) {
    throw new Error("Ingrese nombre y entre 1 y 120 páginas.");
  }
  return runDesignOperation(connection, "save_catalog_design_project", {
    p_project_id: project.id || null,
    p_values: { catalogo_id: catalogoId, nombre_proyecto: cleanText(project.nombre_proyecto),
      estado: normalizeState(project.estado, PROJECT_STATES, "planificacion"),
      fecha_inicio: project.fecha_inicio || null, fecha_entrega: project.fecha_entrega || null },
    p_titles: titles,
    p_expected_updated_at: project.id ? project.fecha_actualizacion : null,
  });
}

export async function createCatalogDesignProject(connection, project, currentUserId, allowedCatalogIds = null) {
  const catalogoId = cleanText(project.catalogo_id);
  if (Array.isArray(allowedCatalogIds) && !allowedCatalogIds.map(cleanText).includes(catalogoId)) {
    throw new Error("El proyecto debe estar ligado a un catalogo creado en Ajustes y visible en Inicio.");
  }
  const row = {
    catalogo_id: catalogoId,
    nombre_proyecto: cleanText(project.nombre_proyecto),
    estado: normalizeState(project.estado, PROJECT_STATES, "planificacion"),
    fecha_inicio: project.fecha_inicio || null,
    fecha_entrega: project.fecha_entrega || null,
    creado_por: currentUserId || null,
  };
  if (!row.catalogo_id || !row.nombre_proyecto) {
    throw new Error("Ingrese catalogo y nombre del proyecto.");
  }
  return insertRow(connection, "catalogo_proyecto_diseno", row);
}

export async function updateCatalogDesignProject(connection, projectId, changes) {
  const row = {
    ...changes,
    fecha_actualizacion: new Date().toISOString(),
  };
  if (row.estado) row.estado = normalizeState(row.estado, PROJECT_STATES, "planificacion");
  return patchRowById(connection, "catalogo_proyecto_diseno", projectId, row);
}

// Archivar / restaurar. La fecha y el usuario los pone la BD; solo se archiva un proyecto
// Consolidado o Cancelado (docs/supabase_g_comercial_diseno_archivar_borrar.sql).
export async function setCatalogDesignProjectArchived(connection, projectId, archived) {
  const row = await updateCatalogDesignProject(connection, projectId, { archivado: Boolean(archived) });
  if (!row) throw new Error("No se pudo actualizar el proyecto. Verifique sus permisos y pulse Actualizar.");
  return row;
}

// Borra un proyecto sin trabajo; la cascada elimina sus hojas vacías. La BD rechaza el borrado
// si tiene arte, versiones, observaciones o PDF consolidado.
export async function deleteCatalogDesignProject(connection, projectId) {
  const id = cleanText(projectId);
  if (!id) throw new Error("Proyecto no válido.");
  const deleted = await supabaseRequest(connection, `/rest/v1/catalogo_proyecto_diseno?id=eq.${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Prefer: "return=representation" },
  });
  if (!Array.isArray(deleted) || !deleted.length) {
    throw new Error("No se eliminó el proyecto: no tiene permiso o ya no existe. Pulse Actualizar.");
  }
  return deleted[0];
}

export async function createCatalogDesignPage(connection, page) {
  const row = {
    proyecto_id: page.proyecto_id,
    numero_pagina: Number(page.numero_pagina),
    titulo_pagina: cleanText(page.titulo_pagina) || null,
    disenador_id: page.disenador_id || null,
    comprador_id: page.comprador_id || null,
    estado: normalizeState(page.estado, PAGE_STATES, "pendiente"),
  };
  if (!row.proyecto_id || !row.numero_pagina) {
    throw new Error("Ingrese proyecto y numero de pagina.");
  }
  return insertRow(connection, "catalogo_paginas_diseno", row);
}

export async function updateCatalogDesignPage(connection, pageId, changes) {
  const row = {
    ...changes,
    fecha_actualizacion: new Date().toISOString(),
  };
  if (row.estado) row.estado = normalizeState(row.estado, PAGE_STATES, "pendiente");
  return patchRowById(connection, "catalogo_paginas_diseno", pageId, row);
}

// Lista completa de compradores de una página (ADMIN / MARK). El primero queda como comprador principal.
// Sin el script SQL de varios compradores solo se admite uno, guardado en comprador_id.
export async function setCatalogDesignPageBuyers(connection, pageId, buyerIds = [], { multiBuyerReady = true } = {}) {
  const ids = Array.from(new Set((buyerIds || []).map(cleanText).filter(Boolean)));
  if (!pageId) throw new Error("Seleccione una página.");
  if (!multiBuyerReady) {
    if (ids.length > 1) {
      throw new Error("Para asignar varios compradores primero debe ejecutarse en Supabase el script supabase_g_comercial_diseno_varios_compradores.sql.");
    }
    return updateCatalogDesignPage(connection, pageId, { comprador_id: ids[0] || null });
  }
  return callRpc(connection, "set_catalog_design_page_buyers", { p_page_id: pageId, p_buyer_ids: ids });
}

export async function deleteCatalogDesignPages(connection, pageIds = []) {
  const ids = pageIds.filter(Boolean);
  if (!ids.length) return;
  await deleteRowsByValues(connection, "catalogo_paginas_diseno", "id", ids);
}

// options.preview: PNG (Blob) de la primera página cuando el arte es PDF. Si la miniatura falla,
// la versión se registra igual y la tira muestra el ícono de PDF.
export async function uploadCatalogDesignPageImage(connection, page, project, file, options = {}) {
  validatePageImage(file);
  const path = getPageStoragePath(page, project, file);
  const isPdf = isPdfFile(file);
  await uploadStorageObject(connection, CATALOG_DESIGN_WORK_BUCKET, path, file, false, isPdf ? PAGE_PDF_TYPE : "");
  if (isPdf && options.preview) {
    try {
      await uploadStorageObject(connection, CATALOG_DESIGN_WORK_BUCKET, getPdfPreviewPath(path), options.preview, false, "image/png");
    } catch {
      // Sin miniatura no se bloquea la carga del PDF.
    }
  }
  let failure;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await supabaseRequest(connection, "/rest/v1/rpc/register_catalog_design_version", {
        method: "POST", body: JSON.stringify({ p_page_id: page.id, p_path: path }),
      });
    } catch (error) { failure = error; }
  }
  // Never delete the uploaded file: the response may have been lost after commit.
  throw new Error(`La imagen se subió, pero no se pudo confirmar su versión. Actualice el módulo antes de reintentar. ${failure?.message || ""}`);
}

export async function addCatalogDesignPageComment(connection, pageId, comment, type, currentUserId, annotations = [], numeroVersion = null, versionId = null) {
  const normalizedAnnotations = normalizeAnnotations(annotations);
  const row = {
    pagina_id: pageId,
    usuario_id: currentUserId || null,
    comentario: cleanText(comment),
    tipo: normalizeState(type, COMMENT_TYPES, "comentario"),
    estado: normalizeState(type, COMMENT_TYPES, "comentario") === "aprobacion" ? "resuelto" : "abierto",
  };
  if (numeroVersion) {
    row.numero_version = Number(numeroVersion);
  }
  if (versionId) {
    row.version_id = versionId;
  }
  if (normalizedAnnotations.length) {
    row.anotaciones = normalizedAnnotations;
  }
  if (!row.pagina_id || !row.comentario) {
    throw new Error("Ingrese un comentario antes de guardar.");
  }
  return insertRow(connection, "catalogo_pagina_comentarios", row);
}

export async function updateCatalogDesignPageCommentStatus(connection, commentId, status, currentUserId) {
  const nextStatus = normalizeState(status, COMMENT_STATES, "abierto");
  return patchRowById(connection, "catalogo_pagina_comentarios", commentId, {
    estado: nextStatus,
    fecha_resolucion: nextStatus === "resuelto" ? new Date().toISOString() : null,
    resuelto_por: nextStatus === "resuelto" ? currentUserId || null : null,
  });
}

export async function reviewCatalogDesignPage(connection, page, status, comment, type, currentUserId, annotations = [], numeroVersion = null, versionId = null) {
  if (!["aprobada", "ajustes", "rechazada"].includes(status)) {
    throw new Error("Seleccione aprobar o solicitar ajustes para registrar la revisión.");
  }
  return runDesignOperation(connection, "review_catalog_design_page", {
    p_page_id: page.id, p_status: status, p_comment: cleanText(comment),
    p_annotations: normalizeAnnotations(annotations), p_version_number: Number(numeroVersion),
    p_version_id: versionId || null, p_image_path: page.archivo_path || null,
  });
}

export async function uploadCatalogDesignFinalPdf(connection, project, file, currentUserId) {
  validateFinalPdf(file);
  const pdfPath = getFinalPdfPath(project);
  await uploadStorageObject(connection, CATALOG_DESIGN_FINAL_BUCKET, pdfPath, file, true, PAGE_PDF_TYPE);
  const rows = await upsertRows(connection, "catalogo_consolidado_final", [{
    proyecto_id: project.id,
    pdf_path: pdfPath,
    pdf_url: null,
    estado: "consolidado",
    consolidado_por: currentUserId || null,
    fecha_consolidacion: new Date().toISOString(),
  }], "proyecto_id");
  await updateCatalogDesignProject(connection, project.id, { estado: "consolidado" });
  return rows[0];
}

export async function loadCatalogDesignComments(connection, pageId) {
  return selectAll(connection, "catalogo_pagina_comentarios", {
    select: "*,respuestas:catalogo_pagina_respuestas(*)",
    pagina_id: `eq.${pageId}`,
    order: "fecha_creacion.desc",
  });
}
