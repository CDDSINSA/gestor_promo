import useDesignImageUrls from "../features/catalogDesign/useDesignImageUrls";
import DesignImageViewer from "../features/catalogDesign/DesignImageViewer";
import { getDesignCatalogPromotions, getDesignPageOffers, getDesignPromoPage } from "../features/catalogDesign/designPromotions";
import DesignSkuOfferCard from "../features/catalogDesign/DesignSkuOfferCard";
import DesignViewerToolbar from "../features/catalogDesign/DesignViewerToolbar";
import { printDesignArt } from "../features/catalogDesign/printArt";
import { clampRatio, stripDraftCoordinates, buildBoxAnnotation, isUsefulAnnotation, getAnnotationAnchor } from "../features/catalogDesign/annotationGeometry";
import DesignCommentsPanel from "../features/catalogDesign/DesignCommentsPanel";
import DesignProjectSettings from "../features/catalogDesign/DesignProjectSettings";
import DesignPageList from "../features/catalogDesign/DesignPageList";
import DesignPageFilters from "../features/catalogDesign/DesignPageFilters";
import CreateDesignProjectModal from "../features/catalogDesign/CreateDesignProjectModal";
import DesignToast from "../features/catalogDesign/DesignToast";
import UploadConfirmModal from "../features/catalogDesign/UploadConfirmModal";
import BulkUploadModal from "../features/catalogDesign/BulkUploadModal";
import DesignProjectsHub from "../features/catalogDesign/DesignProjectsHub";
import DesignProjectContextBar from "../features/catalogDesign/DesignProjectContextBar";
import DesignConsolidatedView from "../features/catalogDesign/DesignConsolidatedView";
import { getProjectDeleteBlocker, isArchivedProject } from "../features/catalogDesign/designProjectSummary";
import { BUYER_REVIEW_LABELS, attachPageBuyers, buildPageDownloadName, getBuyerNames, getBuyerReview, pageHasBuyer } from "../features/catalogDesign/pageBuyers";
import { ANNOTATION_COLOR, CATEGORY_COLORS, CONFIRM_PAGE_STATES, formatDate, getUserLabel, getBuyerLabel, getCommentStatus, getPageStateLabel, normalizeCommentAnnotations } from "../features/catalogDesign/designPresentation";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenCheck,
  Check,
  ClipboardCheck,
  Copy,
  Download,
  FolderKanban,
  Images,
  MessageSquare,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Search,
  Minimize2,
  ShoppingCart,
  X,
} from "lucide-react";
import { PERMISSIONS, isMarketingRole, normalizeRole, ROLES } from "../constants/permissions";
import { useAuth } from "../hooks/useAuth";
import { usePermissions } from "../hooks/usePermissions";
import { buildDesignNotificationEvent } from "../features/notifications/notificationEvents";
import { deliverNotifications } from "../features/notifications/deliverNotifications";
import {
  createLiveNotification,
  addCatalogDesignPageComment,
  saveCatalogDesignProjectWithPages,
  setCatalogDesignProjectArchived,
  deleteCatalogDesignProject,
  loadCatalogDesignData,
  reviewCatalogDesignPage,
  updateCatalogDesignPageCommentStatus,
  updateCatalogDesignPage,
  setCatalogDesignPageBuyers,
  getCatalogDesignDownloadUrl,
  uploadCatalogDesignPageImage,
  uploadCatalogDesignFinalPdf,
  getPageThumbnailPath,
  isPdfPath,
} from "../services/supabaseService";
import { isCompradorJunior } from "../utils/avanceHelpers";
import { classNames, normalizeValue } from "../utils/common";
import { Button, Card, CardContent, Header } from "./ui";
import { ConfirmModal } from "./AppFeedback";
import { findNextPending, getApprovalState, pageNeedsAttention } from "../features/catalogDesign/designReviewQueue";
import {
  getCatalogoId,
  isCatalogoTrabajable,
  buildPageTitle,
  buildInitialProject,
  getPromoField,
  formatSkuInfoValue,
  ZOOM_STEP,
  clampZoom,
} from "../features/catalogDesign/catalogDesignProject";
import "../styles/pages/catalog-design-export-compartido.page.css";
import "../styles/pages/catalog-design.page.css";
import "../styles/pages/catalog-design-pdf.page.css";

// Callback con identidad estable que siempre llama a la versión más reciente de `fn`.
// Permite memorizar componentes hijos pesados (tira de miniaturas, panel de observaciones).
function useStableCallback(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args) => ref.current?.(...args), []);
}

export default function CatalogDesignPage({ catalogos = [], rows = [], supabaseConnection, supabaseReady, onEnsureCampaigns }) {
  const { appUser, role } = useAuth();
  const { can } = usePermissions();
  const currentRole = normalizeRole(role || appUser?.rol);
  const isAdminOrMark = currentRole === ROLES.ADMIN || isMarketingRole(currentRole);
  const isBuyer = currentRole === ROLES.BUYER;
  const isDesigner = currentRole === ROLES.DESIGNER;
  const canManage = can(PERMISSIONS.MANAGE_CATALOG_DESIGN);
  const canUpload = can(PERMISSIONS.UPLOAD_CATALOG_PAGE);
  const canReview = can(PERMISSIONS.REVIEW_CATALOG_PAGE);
  const currentUserId = appUser?.id || "";
  const currentBuyerId = appUser?.buyer_id || "";
  const catalogosTrabajables = useMemo(() => catalogos.filter(isCatalogoTrabajable), [catalogos]);
  const catalogoById = useMemo(() => Object.fromEntries(catalogosTrabajables.map((catalogo) => [getCatalogoId(catalogo), catalogo])), [catalogosTrabajables]);
  const catalogoIdsTrabajables = useMemo(() => new Set(catalogosTrabajables.map(getCatalogoId)), [catalogosTrabajables]);
  const actionInFlight = useRef(false);
  const imageShellRef = useRef(null);
  const viewerStageRef = useRef(null);
  const filmstripTrackRef = useRef(null);
  const zoomAnchorRef = useRef(null);

  const [projects, setProjects] = useState([]);
  const [pages, setPages] = useState([]);
  const [comments, setComments] = useState([]);
  const [users, setUsers] = useState([]);
  const [buyers, setBuyers] = useState([]);
  const [multiBuyerReady, setMultiBuyerReady] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedPageId, setSelectedPageId] = useState("");
  const [projectForm, setProjectForm] = useState(() => buildInitialProject(catalogos));
  const [filters, setFilters] = useState({ designer: "", buyer: "", state: "" });
  const [commentText, setCommentText] = useState("");
  const [commentCategory, setCommentCategory] = useState("general");
  const [pageVersionsList, setPageVersionsList] = useState([]);
  const [selectedVersionByPage, setSelectedVersionByPage] = useState({});
  const [viewerZoom, setViewerZoom] = useState(100);
  const [pageViewMode, setPageViewMode] = useState("table");
  const [focusMode, setFocusMode] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [activeSideTab, setActiveSideTab] = useState("comments");
  const [isDraftingComment, setIsDraftingComment] = useState(false);
  const [sideRailCollapsed, setSideRailCollapsed] = useState(false);
  const [annotationMode, setAnnotationMode] = useState(false);
  const [annotationsHidden, setAnnotationsHidden] = useState(false);
  const [annotationTool, setAnnotationTool] = useState("rect");
  const [draftAnnotations, setDraftAnnotations] = useState([]);
  const [activeAnnotation, setActiveAnnotation] = useState(null);
  const [activeCommentId, setActiveCommentId] = useState("");
  const [hoveredAnnotation, setHoveredAnnotation] = useState(null);
  const [targetPageCount, setTargetPageCount] = useState("");
  const [isCreateProjectModalOpen, setIsCreateProjectModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsSnapshot, setSettingsSnapshot] = useState(null);
  const [skuQuery, setSkuQuery] = useState("");
  const [skuSearchTerm, setSkuSearchTerm] = useState("");
  const [skuDisplayLimit, setSkuDisplayLimit] = useState(50);
  const [isDraggingOverStage, setIsDraggingOverStage] = useState(false);
  const [commentFilter, setCommentFilter] = useState("all");
  const [copiedSkuText, setCopiedSkuText] = useState("");
  const [status, setStatus] = useState({ type: "idle", message: "" });
  const [pendingUpload, setPendingUpload] = useState(null);
  const [finals, setFinals] = useState([]);
  const [bulkUploadFiles, setBulkUploadFiles] = useState(null);
  // Pestañas del módulo: quien gestiona proyectos entra a la cuadrícula; el resto, directo a revisar.
  const [activeView, setActiveView] = useState(() => (canManage ? "proyectos" : "aprobaciones"));
  // Proyecto abierto en Configurar: puede ser otro distinto al de trabajo (desde la cuadrícula).
  const [settingsProjectId, setSettingsProjectId] = useState("");
  // Confirmación dentro de la app (descartar borrador, aprobar con pendientes, eliminar proyecto):
  // { title, description?, note, confirmLabel, cancelLabel, tone?, requireAck?, proceed }.
  const [confirmRequest, setConfirmRequest] = useState(null);
  // Preferencias del catálogo consolidado: se conservan al cambiar de pestaña.
  const [consolidatedPrefs, setConsolidatedPrefs] = useState({ mode: "hojas", filter: "all", layout: "grid" });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const dismissStatus = useCallback(() => setStatus({ type: "idle", message: "" }), []);

  const scopedProjectIds = useMemo(() => new Set(pages
    .filter((page) => {
      if (isAdminOrMark) return true;
      if (isDesigner) return page.disenador_id === currentUserId;
      if (isBuyer) return pageHasBuyer(page, currentBuyerId);
      return false;
    })
    .map((page) => page.proyecto_id)
    .filter(Boolean)), [pages, isAdminOrMark, isDesigner, isBuyer, currentUserId, currentBuyerId]);
  const visibleProjects = useMemo(() => projects.filter((project) => {
    const catalogoId = String(project.catalogo_id || "").trim();
    if (catalogoIdsTrabajables.has(catalogoId)) return true;
    return !isAdminOrMark && scopedProjectIds.has(project.id);
  }), [projects, catalogoIdsTrabajables, scopedProjectIds, isAdminOrMark]);
  const hiddenProjectCount = isAdminOrMark ? projects.length - visibleProjects.length : 0;
  const canCreateProject = canManage
    && catalogoIdsTrabajables.has(String(projectForm.catalogo_id || "").trim())
    && Boolean(String(projectForm.nombre_proyecto || "").trim())
    && Number(projectForm.cantidad_paginas || 0) > 0;
  const userById = useMemo(() => Object.fromEntries(users.map((user) => [user.id, user])), [users]);
  const buyerById = useMemo(() => Object.fromEntries(buyers.map((buyer) => [buyer.id, buyer])), [buyers]);
  const projectById = useMemo(() => Object.fromEntries(visibleProjects.map((project) => [project.id, project])), [visibleProjects]);
  // Por defecto se abre el primer proyecto no archivado; uno archivado solo se abre a propósito.
  const defaultProject = visibleProjects.find((project) => !isArchivedProject(project)) || null;
  const selectedProject = projectById[selectedProjectId] || defaultProject;
  const selectedPage = pages.find((page) => page.id === selectedPageId) || null;
  const selectedProjectCatalogo = selectedProject ? catalogoById[String(selectedProject.catalogo_id || "").trim()] : null;
  const commentCountByPageId = useMemo(() => {
    return comments.reduce((acc, comment) => {
      acc[comment.pagina_id] = (acc[comment.pagina_id] || 0) + 1;
      return acc;
    }, {});
  }, [comments]);
  const pendingCommentCountByPageId = useMemo(() => {
    return comments.reduce((acc, comment) => {
      if (getCommentStatus(comment) === "abierto") acc[comment.pagina_id] = (acc[comment.pagina_id] || 0) + 1;
      return acc;
    }, {});
  }, [comments]);

  const designerOptions = useMemo(() => {
    const allowedRoles = new Set([ROLES.DESIGNER, ROLES.MARK, ROLES.ADMIN]);
    return users.filter((user) => user.activo !== false && allowedRoles.has(normalizeRole(user.rol)));
  }, [users]);
  const seniorBuyerFilterOptions = useMemo(() => buyers.filter((buyer) => buyer.activo !== false && !isCompradorJunior(buyer)), [buyers]);

  // Hojas del proyecto con los filtros del visor (sin el filtro "Por atender").
  const filteredProjectPages = useMemo(() => {
    return pages.filter((page) => {
      if (page.proyecto_id !== selectedProject?.id) return false;
      if (!isAdminOrMark && isDesigner && page.disenador_id !== currentUserId) return false;
      if (!isAdminOrMark && isBuyer && !pageHasBuyer(page, currentBuyerId)) return false;
      if (filters.designer && page.disenador_id !== filters.designer) return false;
      if (filters.buyer && !pageHasBuyer(page, filters.buyer)) return false;
      if (filters.state && page.estado !== filters.state) return false;
      return true;
    });
  }, [pages, selectedProject, isAdminOrMark, isDesigner, isBuyer, currentUserId, currentBuyerId, filters]);
  const reviewRole = isBuyer ? "buyer" : isAdminOrMark ? "manager" : isDesigner ? "designer" : "";
  const attentionPageIds = useMemo(() => new Set(filteredProjectPages
    .filter((page) => pageNeedsAttention(page, { role: reviewRole, currentUserId, currentBuyerId, openComments: pendingCommentCountByPageId[page.id] || 0 }))
    .map((page) => page.id)), [filteredProjectPages, reviewRole, currentUserId, currentBuyerId, pendingCommentCountByPageId]);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const visiblePages = useMemo(
    () => (attentionOnly ? filteredProjectPages.filter((page) => attentionPageIds.has(page.id)) : filteredProjectPages),
    [attentionOnly, filteredProjectPages, attentionPageIds],
  );

  const selectedProjectPages = useMemo(() => pages.filter((page) => page.proyecto_id === selectedProject?.id), [pages, selectedProject]);

  const chronologicalOrder = useMemo(() => {
    const pageComments = comments.filter((c) => c.pagina_id === selectedPage?.id);
    const sorted = [...pageComments].sort((a, b) => new Date(a.fecha_creacion || 0) - new Date(b.fecha_creacion || 0));
    return new Map(sorted.map((c, idx) => [c.id, idx + 1]));
  }, [comments, selectedPage?.id]);

  const selectedComments = useMemo(() => comments
    .filter((comment) => comment.pagina_id === selectedPage?.id)
    .sort((a, b) => {
      const aResolved = getCommentStatus(a) === "resuelto";
      const bResolved = getCommentStatus(b) === "resuelto";
      if (aResolved !== bResolved) return aResolved ? 1 : -1;
      return new Date(b.fecha_creacion || 0) - new Date(a.fecha_creacion || 0);
    }), [comments, selectedPage]);

  const currentPageVersions = useMemo(() => {
    if (!selectedPage?.id) return [];
    const list = pageVersionsList.filter((v) => v.pagina_id === selectedPage.id);
    const map = new Map();
    list.forEach((v) => {
      const num = Number(v.numero_version);
      if (num > 0) map.set(num, v);
    });
    if (selectedPage.archivo_path) {
      const currentVerNum = Number(selectedPage.version_actual) || (map.size > 0 ? Math.max(...map.keys()) : 1);
      if (!map.has(currentVerNum)) {
        map.set(currentVerNum, {
          pagina_id: selectedPage.id,
          numero_version: currentVerNum,
          archivo_path: selectedPage.archivo_path,
          fecha_creacion: selectedPage.fecha_ultima_carga || selectedPage.fecha_creacion,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => Number(a.numero_version) - Number(b.numero_version));
  }, [selectedPage, pageVersionsList]);

  const latestVersionNumber = useMemo(() => {
    if (!currentPageVersions.length) return Number(selectedPage?.version_actual) || 1;
    return Math.max(...currentPageVersions.map((v) => Number(v.numero_version) || 1));
  }, [currentPageVersions, selectedPage]);

  const activeVersionNumber = useMemo(() => {
    const userSelected = selectedVersionByPage[selectedPage?.id];
    if (userSelected && currentPageVersions.some((v) => Number(v.numero_version) === Number(userSelected))) {
      return Number(userSelected);
    }
    return latestVersionNumber;
  }, [selectedVersionByPage, selectedPage?.id, currentPageVersions, latestVersionNumber]);

  const activeVersionObj = useMemo(() => {
    return currentPageVersions.find((v) => Number(v.numero_version) === activeVersionNumber) || null;
  }, [currentPageVersions, activeVersionNumber]);

  const activeImagePath = activeVersionObj?.archivo_path || selectedPage?.archivo_path || "";
  const isHistoricalVersion = Boolean(currentPageVersions.length > 0 && activeVersionNumber < latestVersionNumber);
  const selectedPageBuyerIds = selectedPage?.comprador_ids || (selectedPage?.comprador_id ? [selectedPage.comprador_id] : []);
  const myBuyerReview = isBuyer ? getBuyerReview(selectedPage, currentBuyerId) : null;

  const pendingCommentsCount = useMemo(() => {
    return selectedComments.filter((c) => getCommentStatus(c) === "abierto").length;
  }, [selectedComments]);

  const resolvedCommentsCount = useMemo(() => {
    return selectedComments.filter((c) => getCommentStatus(c) === "resuelto").length;
  }, [selectedComments]);

  const currentVersionCommentsCount = useMemo(() => {
    return selectedComments.filter((c) => {
      if (c.numero_version) return Number(c.numero_version) === activeVersionNumber;
      return activeVersionNumber === 1;
    }).length;
  }, [selectedComments, activeVersionNumber]);

  const filteredSelectedComments = useMemo(() => {
    if (commentFilter === "pending") {
      return selectedComments.filter((c) => getCommentStatus(c) === "abierto");
    }
    if (commentFilter === "resolved") {
      return selectedComments.filter((c) => getCommentStatus(c) === "resuelto");
    }
    if (commentFilter === "version") {
      return selectedComments.filter((c) => {
        if (c.numero_version) return Number(c.numero_version) === activeVersionNumber;
        return activeVersionNumber === 1;
      });
    }
    return selectedComments;
  }, [selectedComments, commentFilter, activeVersionNumber]);

  const selectedAnnotations = useMemo(() => selectedComments
    .filter((comment) => {
      if (comment.numero_version) {
        return Number(comment.numero_version) === activeVersionNumber;
      }
      return activeVersionNumber === 1 || currentPageVersions.length <= 1;
    })
    .flatMap((comment) => {
      const commentNumber = chronologicalOrder.get(comment.id) || 1;
      const catColor = CATEGORY_COLORS[comment.tipo] || ANNOTATION_COLOR;
      return normalizeCommentAnnotations(comment).map((annotation) => ({
        ...annotation,
        color: annotation.color || catColor,
        commentId: comment.id,
        commentIndex: commentNumber,
        commentType: comment.tipo || "comentario",
        commentText: comment.comentario || "",
        commentUser: getUserLabel(userById[comment.usuario_id]),
        commentDate: formatDate(comment.fecha_creacion),
        versionNumber: comment.numero_version,
      }));
    }), [selectedComments, chronologicalOrder, userById, activeVersionNumber, currentPageVersions.length]);
  // Las miniaturas de un arte PDF usan su imagen PNG (<uuid>.png); el visor abre el PDF.
  // Hojas del proyecto para el catálogo consolidado: todas las que el rol puede ver (sin los filtros del visor).
  const consolidatedPages = useMemo(() => selectedProjectPages.filter((page) => {
    if (isAdminOrMark) return true;
    if (isDesigner) return page.disenador_id === currentUserId;
    if (isBuyer) return pageHasBuyer(page, currentBuyerId);
    return false;
  }), [selectedProjectPages, isAdminOrMark, isDesigner, isBuyer, currentUserId, currentBuyerId]);
  // Diseñador y Comprador ven métricas de sus hojas (lo mismo que pueden abrir).
  const isScopedRole = !isAdminOrMark;
  const scopedPages = useMemo(() => (isAdminOrMark ? pages : pages.filter((page) => {
    if (isDesigner) return page.disenador_id === currentUserId;
    if (isBuyer) return pageHasBuyer(page, currentBuyerId);
    return false;
  })), [pages, isAdminOrMark, isDesigner, isBuyer, currentUserId, currentBuyerId]);
  const scopedComments = useMemo(() => {
    if (isAdminOrMark) return comments;
    const ids = new Set(scopedPages.map((page) => page.id));
    return comments.filter((comment) => ids.has(comment.pagina_id));
  }, [comments, scopedPages, isAdminOrMark]);
  const contextMetrics = useMemo(() => {
    const total = consolidatedPages.length;
    const count = (states) => consolidatedPages.filter((page) => states.includes(page.estado)).length;
    const approved = count(["aprobada", "lista_consolidar"]);
    return {
      total,
      listas: count(["lista_consolidar"]),
      aprobadas: count(["aprobada"]),
      revision: count(["en_revision"]),
      ajustes: count(["ajustes", "rechazada"]),
      enDiseno: count(["en_diseno"]),
      pendientes: consolidatedPages.filter((page) => !page.estado || page.estado === "pendiente").length,
      porcentaje: total ? Math.round((approved / total) * 100) : 0,
    };
  }, [consolidatedPages]);
  const imageUrls = useDesignImageUrls(supabaseConnection, supabaseReady, [
    ...visiblePages.map((page) => getPageThumbnailPath(page.archivo_path)),
    activeImagePath,
    ...(activeView === "consolidado" ? consolidatedPages.map((page) => getPageThumbnailPath(page.archivo_path)) : []),
  ]);
  const signedUrlsByPath = imageUrls.urls;
  const signedUrls = useMemo(() => Object.fromEntries(visiblePages.map((page) => [page.id, signedUrlsByPath[getPageThumbnailPath(page.archivo_path)] || ""])), [visiblePages, signedUrlsByPath]);
  const consolidatedThumbs = useMemo(() => {
    const urls = {};
    const errors = {};
    consolidatedPages.forEach((page) => {
      const path = getPageThumbnailPath(page.archivo_path);
      if (!path) return;
      urls[page.id] = signedUrlsByPath[path] || "";
      errors[page.id] = imageUrls.errors[path] || "";
    });
    return { urls, errors };
  }, [consolidatedPages, signedUrlsByPath, imageUrls.errors]);
  const isPdfArt = isPdfPath(activeImagePath);
  const imageUrlError = imageUrls.errors[activeImagePath] || "";
  const selectedPageIndex = visiblePages.findIndex((page) => page.id === selectedPage?.id);
  const selectedImageUrl = useMemo(() => {
    if (!activeImagePath) return "";
    if (activeImagePath.startsWith("http://") || activeImagePath.startsWith("https://") || activeImagePath.startsWith("blob:") || activeImagePath.startsWith("data:")) {
      return activeImagePath;
    }
    if (signedUrlsByPath[activeImagePath]) return signedUrlsByPath[activeImagePath];
    if (!isPdfPath(activeImagePath) && activeImagePath === selectedPage?.archivo_path && signedUrls[selectedPage?.id]) {
      return signedUrls[selectedPage?.id];
    }
    return "";
  }, [activeImagePath, signedUrlsByPath, selectedPage?.archivo_path, selectedPage?.id, signedUrls]);
  const isImageLoading = Boolean(activeImagePath && !selectedImageUrl && !imageUrlError);
  const selectedProjectCatalogId = selectedProject?.catalogo_id || selectedProjectCatalogo?.id || selectedProjectCatalogo?.catalogo_id || "";
  const selectedProjectPromoRows = useMemo(
    () => getDesignCatalogPromotions(rows || [], selectedProjectCatalogId),
    [rows, selectedProjectCatalogId],
  );
  // Carga por campaña: al abrir un proyecto se cargan las promociones de su catalogo.
  useEffect(() => {
    if (selectedProjectCatalogId) void onEnsureCampaigns?.([selectedProjectCatalogId]);
  }, [selectedProjectCatalogId, onEnsureCampaigns]);

  const pagePromosCount = useMemo(() => {
    if (!selectedPage?.numero_pagina) return 0;
    const p = Number(selectedPage.numero_pagina);
    return selectedProjectPromoRows.filter((r) => getDesignPromoPage(r) === p).length;
  }, [selectedProjectPromoRows, selectedPage?.numero_pagina]);

  // Resultados agrupados por oferta: las promos complejas muestran todas sus líneas en una card.
  const { offers: skuSearchResults, total: skuOffersTotal } = useMemo(() =>
    getDesignPageOffers(selectedProjectPromoRows, selectedPage?.numero_pagina, skuSearchTerm, skuDisplayLimit),
    [selectedProjectPromoRows, selectedPage?.numero_pagina, skuSearchTerm, skuDisplayLimit]
  );

  useEffect(() => {
    setSkuDisplayLimit(50);
  }, [selectedPageId]);

  const submitSkuSearch = (event) => {
    event.preventDefault();
    setSkuSearchTerm(normalizeValue(skuQuery));
  };

  const selectViewerPage = (page, { skipDraftCheck = false } = {}) => {
    if (!page) return;
    const go = () => {
      setSelectedPageId(page.id);
      setViewerZoom(100);
    };
    if (skipDraftCheck || page.id === selectedPage?.id) go();
    else requestDraftDecision(`pasar a la página ${page.numero_pagina}`, go);
  };

  const goToViewerPage = (direction) => {
    if (!visiblePages.length) return;
    const currentIndex = selectedPageIndex >= 0 ? selectedPageIndex : 0;
    const nextIndex = Math.min(visiblePages.length - 1, Math.max(0, currentIndex + direction));
    selectViewerPage(visiblePages[nextIndex]);
  };

  // Zoom que conserva bajo el cursor (o en el centro) el punto que se estaba mirando.
  const zoomTo = (getNextZoom, anchorEvent = null) => {
    const stage = viewerStageRef.current;
    if (stage) {
      const rect = stage.getBoundingClientRect();
      const offsetX = anchorEvent ? anchorEvent.clientX - rect.left : stage.clientWidth / 2;
      const offsetY = anchorEvent ? anchorEvent.clientY - rect.top : stage.clientHeight / 2;
      zoomAnchorRef.current = {
        offsetX,
        offsetY,
        ratioX: (stage.scrollLeft + offsetX) / Math.max(stage.scrollWidth, 1),
        ratioY: (stage.scrollTop + offsetY) / Math.max(stage.scrollHeight, 1),
      };
    }
    setViewerZoom((prev) => clampZoom(typeof getNextZoom === "function" ? getNextZoom(prev) : getNextZoom));
  };

  useLayoutEffect(() => {
    const stage = viewerStageRef.current;
    const anchor = zoomAnchorRef.current;
    zoomAnchorRef.current = null;
    if (!stage || !anchor) return;
    stage.scrollLeft = anchor.ratioX * stage.scrollWidth - anchor.offsetX;
    stage.scrollTop = anchor.ratioY * stage.scrollHeight - anchor.offsetY;
  }, [viewerZoom]);

  // Ajusta el zoom para que la página completa quepa en la altura del visor.
  const fitViewerToHeight = () => {
    const stage = viewerStageRef.current;
    const image = imageShellRef.current?.querySelector("img");
    const canvas = imageShellRef.current?.querySelector("canvas");
    // Un arte PDF se dibuja en un lienzo que guarda su proporción en data-aspect.
    const aspect = image?.naturalWidth && image?.naturalHeight
      ? image.naturalHeight / image.naturalWidth
      : Number(canvas?.dataset?.aspect) || 0;
    if (!stage || !aspect) return;
    const availableHeight = stage.clientHeight - 16;
    zoomAnchorRef.current = null;
    setViewerZoom(clampZoom((availableHeight / (stage.clientWidth * aspect)) * 100));
    stage.scrollTo({ top: 0, left: 0 });
  };

  const isModalOpen = Boolean(pendingUpload || isSettingsOpen || isCreateProjectModalOpen || bulkUploadFiles || confirmRequest);

  // Pantalla completa del visor (estado `focusMode`): el visor y el panel de observaciones cubren la
  // ventana y, si el navegador lo permite, se pide pantalla completa real al documento (así los avisos y
  // las confirmaciones del módulo siguen visibles). Esc o el botón Salir la cierran.
  const fitAfterLayoutRef = useRef(null);
  const goToNextPendingRef = useRef(null);
  fitAfterLayoutRef.current = fitViewerToHeight;
  useEffect(() => {
    if (!focusMode) return undefined;
    const root = document.documentElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!document.fullscreenElement && root.requestFullscreen) {
      root.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    }
    // Al entrar se ajusta la página a la altura disponible para verla completa.
    const fit = () => window.requestAnimationFrame(() => window.requestAnimationFrame(() => fitAfterLayoutRef.current?.()));
    fit();
    window.requestAnimationFrame(() => document.getElementById("design-fullscreen-exit")?.focus());
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) setFocusMode(false);
      else fit();
    };
    // El visor actúa como diálogo: Tab no sale hacia lo que queda detrás.
    const handleTrap = (event) => {
      if (event.key !== "Tab") return;
      const overlay = document.querySelector(".catalog-design-viewer.is-fullscreen");
      if (!overlay || document.querySelector(".modal-backdrop")) return;
      const items = Array.from(overlay.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
        .filter((element) => element.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!overlay.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    // Si cambia el tamaño del visor (ventana, panel lateral) la página se vuelve a ajustar.
    const stage = viewerStageRef.current;
    const observer = typeof ResizeObserver === "function" && stage ? new ResizeObserver(() => fit()) : null;
    observer?.observe(stage);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("keydown", handleTrap);
    return () => {
      observer?.disconnect();
      document.removeEventListener("keydown", handleTrap);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.body.style.overflow = previousOverflow;
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
      window.requestAnimationFrame(() => document.getElementById("design-fullscreen-toggle")?.focus());
    };
  }, [focusMode]);

  // En pantalla completa, cada página (o versión) nueva se muestra completa: se ajusta a la altura
  // cuando el arte termina de cargar.
  useEffect(() => {
    if (!focusMode) return undefined;
    let frame = 0;
    let attempts = 0;
    const tryFit = () => {
      const image = imageShellRef.current?.querySelector("img");
      const canvas = imageShellRef.current?.querySelector("canvas");
      const ready = (image?.complete && image.naturalWidth) || Number(canvas?.dataset?.aspect);
      if (ready) fitAfterLayoutRef.current?.();
      else if (attempts++ < 120) frame = window.requestAnimationFrame(tryFit);
    };
    frame = window.requestAnimationFrame(tryFit);
    return () => window.cancelAnimationFrame(frame);
  }, [focusMode, selectedPage?.id, activeVersionNumber, selectedImageUrl]);

  // Confirmación de borrador: el foco va a "Seguir editando" (la opción segura) y Esc la cierra.
  useEffect(() => {
    if (!confirmRequest) return undefined;
    const opener = document.activeElement;
    window.requestAnimationFrame(() => document.querySelector(".modal-backdrop .modal-actions .btn-outline")?.focus());
    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setConfirmRequest(null);
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      if (opener && document.contains(opener)) opener.focus?.();
    };
  }, [confirmRequest]);

  // Al salir de la pestaña de aprobaciones se cierra la pantalla completa.
  useEffect(() => {
    if (activeView !== "aprobaciones") setFocusMode(false);
  }, [activeView]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      const tag = event.target?.tagName;
      // Los atajos del visor solo aplican en la pestaña de aprobaciones, con el foco en su panel (o sin foco).
      if (activeView !== "aprobaciones" || isModalOpen || ["INPUT", "TEXTAREA", "SELECT"].includes(tag) || event.target?.isContentEditable) {
        return;
      }
      const approvalsPanel = document.getElementById("design-panel-aprobaciones");
      if (event.target !== document.body && !approvalsPanel?.contains(event.target)) return;
      // Espacio y flechas conservan su función normal sobre botones, enlaces y pestañas.
      const isNavKey = event.code === "Space" || event.key === "ArrowLeft" || event.key === "ArrowRight";
      if (isNavKey && event.target?.closest?.('button, a[href], [role="tab"], [role="button"], summary, label')) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomTo((prev) => prev + ZOOM_STEP);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        zoomTo((prev) => prev - ZOOM_STEP);
      } else if (event.key === "0") {
        event.preventDefault();
        zoomTo(100);
      } else if (event.key === "h" || event.key === "H") {
        event.preventDefault();
        fitViewerToHeight();
      } else if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (event.code === "Space" && !event.repeat) {
        event.preventDefault();
        setIsSpacePressed(true);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goToViewerPage(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goToViewerPage(1);
      } else if (event.key === "n" || event.key === "N") {
        event.preventDefault();
        goToNextPendingRef.current?.();
      } else if (event.key === "f" || event.key === "F") {
        if (!selectedPage && !focusMode) return;
        event.preventDefault();
        setFocusMode((prev) => !prev);
      } else if (event.key === "Escape") {
        // Se cierra una capa a la vez: primero la ayuda de atajos, luego la pantalla completa.
        if (shortcutsOpen) setShortcutsOpen(false);
        else setFocusMode(false);
      }
    };

    const handleKeyUp = (event) => {
      if (event.code === "Space") {
        setIsSpacePressed(false);
        setIsPanning(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [visiblePages, selectedPageIndex, focusMode, isModalOpen, activeView, shortcutsOpen, selectedPage]);

  useEffect(() => {
    const stage = viewerStageRef.current;
    if (!stage) return;
    const handleWheel = (event) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const delta = event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
        zoomTo((prev) => prev + delta, event);
      }
    };
    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => stage.removeEventListener("wheel", handleWheel);
  }, []);

  useEffect(() => {
    if (!selectedPage || pageViewMode !== "filmstrip") return;
    const card = document.getElementById(`filmstrip-card-${selectedPage.id}`);
    const track = filmstripTrackRef.current;
    if (card && track) {
      // Solo desplaza la tira horizontalmente; scrollIntoView también movía la página hacia abajo.
      track.scrollTo({ left: card.offsetLeft - track.clientWidth / 2 + card.clientWidth / 2, behavior: "smooth" });
    }
  }, [selectedPage?.id, pageViewMode]);

  const scrollFilmstrip = (direction) => {
    if (!filmstripTrackRef.current) return;
    filmstripTrackRef.current.scrollBy({ left: direction * 360, behavior: "smooth" });
  };

  const handleStagePointerDown = (event) => {
    if (annotationMode && !isSpacePressed) return;
    if (event.button !== 0) return;
    const stage = viewerStageRef.current;
    if (!stage) return;
    if (viewerZoom <= 100 && !isSpacePressed) return;

    setIsPanning(true);
    setPanStart({
      x: event.clientX,
      y: event.clientY,
      scrollLeft: stage.scrollLeft,
      scrollTop: stage.scrollTop,
    });
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {}
  };

  const handleStagePointerMove = (event) => {
    if (!isPanning) return;
    const stage = viewerStageRef.current;
    if (!stage) return;
    const dx = event.clientX - panStart.x;
    const dy = event.clientY - panStart.y;
    stage.scrollLeft = panStart.scrollLeft - dx;
    stage.scrollTop = panStart.scrollTop - dy;
  };

  const handleStagePointerUp = (event) => {
    if (isPanning) {
      setIsPanning(false);
      try {
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      } catch {}
    }
  };

  const refreshData = async () => {
    if (!supabaseReady) {
      setStatus({ type: "error", message: "Configure Supabase antes de usar diseño de catálogos." });
      return;
    }
    setStatus({ type: "loading", message: "Cargando proyectos de diseño..." });
    try {
      const data = await loadCatalogDesignData(supabaseConnection);
      setProjects(data.projects || []);
      setPages(attachPageBuyers(data.pages || [], data.pageBuyers));
      setComments(data.comments || []);
      setUsers(data.users || []);
      setBuyers(data.buyers || []);
      setMultiBuyerReady(Array.isArray(data.pageBuyers));
      setPageVersionsList(data.versions || []);
      setFinals(data.finals || []);
      setStatus({ type: "idle", message: "" });
      return true;
    } catch (error) {
      setStatus({ type: "error", message: error.message || "No se pudo cargar el módulo de diseño." });
      return false;
    }
  };

  useEffect(() => {
    refreshData();
  }, [supabaseReady, supabaseConnection]);

  const handleManualRefresh = async () => {
    if (await refreshData()) setStatus({ type: "ready", message: "Información actualizada." });
  };

  useEffect(() => {
    setSelectedProjectId((current) => visibleProjects.some((project) => project.id === current) ? current : defaultProject?.id || "");
  }, [visibleProjects, defaultProject]);

  useEffect(() => {
    setProjectForm((current) => {
      if (catalogoIdsTrabajables.has(String(current.catalogo_id || "").trim())) return current;
      return buildInitialProject(catalogosTrabajables);
    });
  }, [catalogosTrabajables, catalogoIdsTrabajables]);

  useEffect(() => {
    if (!filters.buyer) return;
    if (seniorBuyerFilterOptions.some((buyer) => buyer.id === filters.buyer)) return;
    setFilters((current) => ({ ...current, buyer: "" }));
  }, [filters.buyer, seniorBuyerFilterOptions]);

  useEffect(() => {
    setSelectedPageId((current) => pages.some((page) => page.id === current && page.proyecto_id === selectedProject?.id) ? current : "");
  }, [selectedProject?.id, pages]);

  useEffect(() => {
    if (isSettingsOpen) return;
    setTargetPageCount(selectedProject ? String(selectedProjectPages.length || "") : "");
  }, [selectedProject?.id, selectedProjectPages.length, isSettingsOpen]);

  useEffect(() => {
    setSelectedPageId((current) => visiblePages.some((page) => page.id === current) ? current : visiblePages[0]?.id || "");
  }, [visiblePages]);

  useEffect(() => {
    setCommentText("");
    setCommentCategory("general");
    setIsDraftingComment(false);
    setAnnotationMode(false);
    setDraftAnnotations([]);
    setActiveAnnotation(null);
    setActiveCommentId("");
    setHoveredAnnotation(null);
  }, [selectedPage?.id, activeVersionNumber]);

  const designEvent = (page, action, details = {}) => buildDesignNotificationEvent({
    page, project: projects.find((project) => project.id === page?.proyecto_id),
    actorRole: currentRole, action, ...details,
  });

  const runAction = async (loadingMessage, action, successMessage, notificationEvent = null) => {
    if (actionInFlight.current) return false;
    actionInFlight.current = true;
    setStatus({ type: "loading", message: loadingMessage });
    try {
      await action();
      const warnings = await deliverNotifications([notificationEvent], (event) => createLiveNotification(supabaseConnection, event));
      if (!await refreshData()) {
        setStatus({ type: "error", message: `${successMessage} El guardado se confirmó, pero no se pudo actualizar la vista. Pulse Actualizar; no repita la operación.` });
        return true;
      }
      setStatus({ type: "ready", message: warnings.length ? `${successMessage} Advertencias de notificación: ${warnings.join(" ")}` : successMessage });
      return true;
    } catch (error) {
      setStatus({ type: "error", message: error.message || "No se pudo completar la acción." });
      return false;
    } finally {
      actionInFlight.current = false;
    }
  };

  const createProject = () => runAction(
    "Creando proyecto...",
    async () => {
      const catalogoId = String(projectForm.catalogo_id || "").trim();
      if (!catalogoIdsTrabajables.has(catalogoId)) {
        throw new Error("El proyecto debe estar ligado a un catalogo creado en Ajustes y visible en Inicio.");
      }
      const pageCount = Number(projectForm.cantidad_paginas);
      if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 120) {
        throw new Error("Defina la cantidad de paginas del catalogo.");
      }
      const catalogo = catalogoById[catalogoId];
      const created = await saveCatalogDesignProjectWithPages(supabaseConnection, projectForm,
        Array.from({ length: pageCount }, (_, index) => buildPageTitle(index + 1, catalogo)), Array.from(catalogoIdsTrabajables));
      setSelectedProjectId(created?.id || "");
      setProjectForm(buildInitialProject(catalogosTrabajables));
      setIsCreateProjectModalOpen(false);
    },
    "Proyecto creado con sus páginas iniciales."
  );

  const openCreateProjectModal = () => {
    setProjectForm(buildInitialProject(catalogosTrabajables));
    setIsCreateProjectModalOpen(true);
  };

  const openSettingsFor = (project) => {
    if (!project) return;
    setSettingsProjectId(project.id);
    setSettingsSnapshot(project);
    setTargetPageCount(String(pages.filter((page) => page.proyecto_id === project.id).length || ""));
    setIsSettingsOpen(true);
  };

  // Hay una observación a medio escribir en el visor (texto o marcas sin guardar).
  const hasReviewDraft = Boolean(commentText.trim() || draftAnnotations.length);
  // Antes de una acción que descarta la observación a medio escribir (cambiar de página, versión o
  // proyecto) se pide confirmación dentro de la app (también funciona en pantalla completa).
  const requestDraftDecision = (action, proceed) => {
    if (!hasReviewDraft) {
      proceed();
      return;
    }
    setConfirmRequest({
      title: "Observación sin guardar",
      note: `Si continúa para ${action}, se descartan el texto y las marcas que aún no guardó.`,
      confirmLabel: "Descartar y continuar",
      cancelLabel: "Seguir editando",
      proceed,
    });
  };
  const selectVersion = (version) => {
    if (!selectedPage || Number(version) === Number(activeVersionNumber)) return;
    requestDraftDecision(`ver la versión v${version}`, () => setSelectedVersionByPage((prev) => ({ ...prev, [selectedPage.id]: version })));
  };

  const focusTab = (view) => window.requestAnimationFrame(() => document.getElementById(`design-tab-${view}`)?.focus());

  const changeWorkingProject = (projectId, then) => {
    if (!projectId || projectId === selectedProject?.id) {
      then?.();
      return;
    }
    requestDraftDecision("cambiar de proyecto", () => {
      setSelectedProjectId(projectId);
      then?.();
    });
  };

  const openProjectIn = (view) => (project) => {
    const open = () => {
      setActiveView(view);
      focusTab(view);
    };
    if (project) changeWorkingProject(project.id, open);
    else open();
  };

  const openSettings = () => {
    if (!selectedProject) return;
    setSettingsProjectId(selectedProject.id);
    setSettingsSnapshot(selectedProject);
    setTargetPageCount(String(selectedProjectPages.length || ""));
    setIsSettingsOpen(true);
  };

  const settingsProject = projectById[settingsProjectId] || selectedProject;
  const settingsProjectCatalogo = settingsProject ? catalogoById[String(settingsProject.catalogo_id || "").trim()] : null;
  const settingsProjectPageCount = settingsProject ? pages.filter((page) => page.proyecto_id === settingsProject.id).length : 0;

  const cancelSettings = () => {
    // Descarta los cambios no guardados devolviendo el proyecto a como estaba al abrir el modal.
    if (settingsSnapshot) {
      setProjects((current) => current.map((project) => project.id === settingsSnapshot.id ? settingsSnapshot : project));
    }
    setSettingsSnapshot(null);
    setIsSettingsOpen(false);
  };

  const saveSelectedProject = async () => {
    if (!settingsProject) return;
    const saved = await runAction("Guardando proyecto...", async () => {
      const nextPageCount = Number(targetPageCount);
      if (!Number.isInteger(nextPageCount) || nextPageCount < 1 || nextPageCount > 120) {
        throw new Error("Defina entre 1 y 120 páginas enteras.");
      }
      await saveCatalogDesignProjectWithPages(supabaseConnection, settingsProject,
        Array.from({ length: nextPageCount }, (_, index) => buildPageTitle(index + 1, settingsProjectCatalogo)));
    }, "Proyecto actualizado.");
    if (saved) {
      setSettingsSnapshot(null);
      setIsSettingsOpen(false);
    }
  };

  // Mantenimiento del proyecto (Configurar y tarjetas de la cuadrícula): archivar/restaurar y eliminar.
  const settingsIsDirty = Boolean(settingsProject && settingsSnapshot) && (
    ["nombre_proyecto", "estado", "fecha_inicio", "fecha_entrega"].some((field) => (settingsProject[field] || "") !== (settingsSnapshot[field] || ""))
    || String(targetPageCount) !== String(settingsProjectPageCount || "")
  );
  const settingsDeleteBlocker = settingsProject
    ? getProjectDeleteBlocker(settingsProject, { pages, comments, finals, versions: pageVersionsList })
    : "";

  const archiveProject = (project, archived) => {
    if (!project) return Promise.resolve(false);
    const name = project.nombre_proyecto || "Proyecto sin nombre";
    return runAction(
      archived ? "Archivando proyecto..." : "Restaurando proyecto...",
      async () => { await setCatalogDesignProjectArchived(supabaseConnection, project.id, archived); },
      archived ? `Proyecto «${name}» archivado. Puede verlo en el filtro Archivados.` : `Proyecto «${name}» restaurado.`,
    );
  };

  const archiveSettingsProject = async (archived) => {
    if (await archiveProject(settingsProject, archived)) {
      setSettingsSnapshot(null);
      setIsSettingsOpen(false);
    }
  };

  const requestDeleteSettingsProject = () => {
    const project = settingsProject;
    if (!project || settingsDeleteBlocker) return;
    const name = project.nombre_proyecto || "Proyecto sin nombre";
    const pageCount = settingsProjectPageCount;
    setSettingsSnapshot(null);
    setIsSettingsOpen(false);
    setConfirmRequest({
      title: `¿Eliminar el proyecto «${name}»?`,
      description: settingsProjectCatalogo?.nombre ? `Catálogo: ${settingsProjectCatalogo.nombre}` : "Proyecto de diseño",
      note: `Se eliminarán el proyecto y sus ${pageCount} hoja${pageCount === 1 ? "" : "s"} vacía${pageCount === 1 ? "" : "s"}. Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar proyecto",
      cancelLabel: "Cancelar",
      tone: "danger",
      requireAck: "Entiendo que el proyecto se elimina de forma permanente.",
      proceed: () => runAction(
        "Eliminando proyecto...",
        async () => { await deleteCatalogDesignProject(supabaseConnection, project.id); },
        `Proyecto «${name}» eliminado.`,
      ),
    });
  };

  const updateProjectField = (field, value) => {
    setProjects((current) => current.map((project) => project.id === settingsProject?.id ? { ...project, [field]: value } : project));
  };

  const updatePageField = (page, field, value) => {
    if (field === "estado" && page.estado !== value && CONFIRM_PAGE_STATES.has(value)) {
      const pageName = page.titulo_pagina || `Página ${page.numero_pagina}`;
      const confirmed = window.confirm(`¿Cambiar "${pageName}" a "${getPageStateLabel(value)}"?\n\nSe registrará la revisión y se notificará a los responsables.`);
      if (!confirmed) return;
    }
    runAction("Actualizando página...", async () => {
      if (field === "estado" && ["aprobada", "ajustes", "rechazada"].includes(value)) {
        await reviewCatalogDesignPage(supabaseConnection, page, value, "", null, currentUserId, [], Number(page.version_actual) || 1);
      } else {
        await updateCatalogDesignPage(supabaseConnection, page.id, { [field]: value, actualizado_por: currentUserId || null });
      }
    }, "Página actualizada.", field === "estado" && page.estado !== value ? designEvent(page, "state", { state: value }) : null);
  };

  // Lista completa de compradores de la página (ADMIN / MARK).
  const updatePageBuyers = (page, buyerIds) => runAction(
    "Actualizando compradores...",
    async () => { await setCatalogDesignPageBuyers(supabaseConnection, page.id, buyerIds, { multiBuyerReady }); },
    buyerIds.length > 1 ? `Página asignada a ${buyerIds.length} compradores.` : "Comprador actualizado."
  );

  // Descarga discreta del arte que se está viendo (comprador).
  const downloadActiveArt = async () => {
    if (!selectedPage || !activeImagePath || isDownloading) return;
    setIsDownloading(true);
    try {
      const fileName = buildPageDownloadName(selectedPage, selectedProject, activeVersionNumber, activeImagePath);
      const url = await getCatalogDesignDownloadUrl(supabaseConnection, activeImagePath, fileName);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      setStatus({ type: "error", message: error.message || "No se pudo descargar el arte." });
    } finally {
      setIsDownloading(false);
    }
  };

  // Imprime solo el arte que se está viendo (versión activa), sin marcas ni paneles.
  const [isPrintingArt, setIsPrintingArt] = useState(false);
  const printActiveArt = async () => {
    if (!selectedPage || !selectedImageUrl || isPrintingArt) return;
    setIsPrintingArt(true);
    try {
      const title = `Página ${selectedPage.numero_pagina}${selectedPage.titulo_pagina ? ` - ${selectedPage.titulo_pagina}` : ""} (v${activeVersionNumber})`;
      await printDesignArt({ url: selectedImageUrl, isPdf: isPdfArt, title });
    } catch (error) {
      setStatus({ type: "error", message: error.message || "No se pudo imprimir el arte." });
    } finally {
      setIsPrintingArt(false);
    }
  };

  const performPageUpload = (page, file, preview = null) => {
    if (!file) return Promise.resolve(false);
    return runAction(
      "Subiendo nueva versión de imagen...",
      async () => {
        const result = await uploadCatalogDesignPageImage(supabaseConnection, page, selectedProject, file, { preview });
        if (result?.newVersionRecord) {
          setPageVersionsList((prev) => [...prev, result.newVersionRecord]);
        }
        if (result?.versionNumber) {
          setSelectedVersionByPage((prev) => ({ ...prev, [page.id]: result.versionNumber }));
        }
        return result?.updatedPage;
      },
      "Nueva versión de imagen cargada exitosamente.",
      designEvent(page, "image", { state: "en_revision" })
    );
  };

  // Todas las entradas de archivo (botones, arrastrar a visor o miniatura) pasan por la vista previa.
  const uploadPageImage = (page, file) => {
    if (!page || !file) return;
    setPendingUpload({ page, file });
  };

  const confirmPendingUpload = async (preview = null) => {
    if (!pendingUpload) return;
    const uploaded = await performPageUpload(pendingUpload.page, pendingUpload.file, preview);
    if (uploaded) setPendingUpload(null);
  };

  // Carga masiva: misma regla de permiso que el botón "Subir" de cada miniatura.
  const canUploadPageInBulk = useCallback(
    (page) => Boolean(page && (isAdminOrMark || (canUpload && page.disenador_id === currentUserId))),
    [isAdminOrMark, canUpload, currentUserId]
  );
  const canBulkUpload = Boolean(selectedProject && selectedProjectPages.some(canUploadPageInBulk));

  const openBulkUpload = (files = []) => {
    if (!canBulkUpload) return;
    setBulkUploadFiles(Array.from(files));
  };

  const uploadBulkItem = async (page, file, preview) => {
    const result = await uploadCatalogDesignPageImage(supabaseConnection, page, selectedProject, file, { preview });
    if (result?.newVersionRecord) setPageVersionsList((prev) => [...prev, result.newVersionRecord]);
    if (result?.versionNumber) setSelectedVersionByPage((prev) => ({ ...prev, [page.id]: result.versionNumber }));
    return result;
  };

  const finishBulkUpload = async (uploaded = []) => {
    if (!uploaded.length) return;
    const warnings = await deliverNotifications(
      uploaded.map(({ page }) => designEvent(page, "image", { state: "en_revision" })),
      (event) => createLiveNotification(supabaseConnection, event)
    );
    const message = `${uploaded.length} arte${uploaded.length === 1 ? "" : "s"} cargado${uploaded.length === 1 ? "" : "s"}.`;
    if (!await refreshData()) {
      setStatus({ type: "error", message: `${message} La carga se confirmó, pero no se pudo actualizar la vista. Pulse Actualizar; no repita la operación.` });
      return;
    }
    // Una advertencia repetida por cada página se muestra una sola vez.
    const uniqueWarnings = [...new Set(warnings)];
    setStatus({ type: "ready", message: uniqueWarnings.length ? `${message} Advertencias de notificación: ${uniqueWarnings.join(" ")}` : message });
  };

  // PDF consolidado del proyecto (tabla catalogo_consolidado_final).
  const selectedFinalRecord = useMemo(
    () => finals.find((record) => record.proyecto_id === selectedProject?.id && record.pdf_path) || null,
    [finals, selectedProject?.id]
  );

  const uploadFinalPdf = (file) => runAction(
    "Subiendo PDF consolidado...",
    async () => { await uploadCatalogDesignFinalPdf(supabaseConnection, selectedProject, file, currentUserId); },
    "PDF consolidado cargado. El proyecto pasó a Consolidado."
  );

  const canOpenPageInViewer = useCallback((page) => {
    if (!page) return false;
    if (isAdminOrMark) return true;
    if (isDesigner) return page.disenador_id === currentUserId;
    if (isBuyer) return pageHasBuyer(page, currentBuyerId);
    return false;
  }, [isAdminOrMark, isDesigner, isBuyer, currentUserId, currentBuyerId]);

  const goToPageFromFinalPdf = (page) => {
    if (!page) return;
    if (page.id !== selectedPage?.id && hasReviewDraft) {
      requestDraftDecision(`abrir la página ${page.numero_pagina}`, () => openPageFromConsolidated(page));
      return;
    }
    openPageFromConsolidated(page);
  };

  const openPageFromConsolidated = (page) => {
    // Si los filtros ocultan la página, se limpian para poder mostrarla en el visor (y se avisa).
    if (!visiblePages.some((visible) => visible.id === page.id)) {
      setFilters({ designer: "", buyer: "", state: "" });
      setStatus({ type: "ready", message: `Se quitaron los filtros del visor para mostrar la página ${page.numero_pagina}.` });
    }
    // Se abre la versión vigente (no una versión antigua que se hubiera consultado antes).
    setSelectedVersionByPage((current) => {
      if (!(page.id in current)) return current;
      const next = { ...current };
      delete next[page.id];
      return next;
    });
    setActiveView("aprobaciones");
    selectViewerPage(page, { skipDraftCheck: true });
    window.requestAnimationFrame(() => document.getElementById("design-viewer-heading")?.focus());
  };

  const getAnnotationPoint = (event) => {
    const rect = imageShellRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect?.height) return null;
    return {
      x: clampRatio((event.clientX - rect.left) / rect.width),
      y: clampRatio((event.clientY - rect.top) / rect.height),
    };
  };

  const beginAnnotation = (event) => {
    if (!annotationMode || !selectedImageUrl) return;
    const point = getAnnotationPoint(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    openReviewPanel();
    const currentColor = CATEGORY_COLORS[commentCategory] || ANNOTATION_COLOR;
    if (annotationTool === "freehand") {
      setActiveAnnotation({ type: "freehand", color: currentColor, points: [point] });
      return;
    }
    setActiveAnnotation(buildBoxAnnotation(annotationTool, { ...point, startX: point.x, startY: point.y }, point, currentColor));
  };

  const moveAnnotation = (event) => {
    if (!annotationMode || !activeAnnotation) return;
    const point = getAnnotationPoint(event);
    if (!point) return;
    event.preventDefault();
    setActiveAnnotation((current) => {
      if (!current) return current;
      if (current.type === "freehand") {
        const lastPoint = current.points[current.points.length - 1];
        if (lastPoint && Math.abs(lastPoint.x - point.x) + Math.abs(lastPoint.y - point.y) < 0.003) return current;
        return { ...current, points: [...current.points, point] };
      }
      return buildBoxAnnotation(current.type, current, point, current.color);
    });
  };

  const endAnnotation = (event) => {
    if (!activeAnnotation) return;
    event.preventDefault();
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    const cleanAnnotation = stripDraftCoordinates(activeAnnotation);
    if (isUsefulAnnotation(cleanAnnotation)) {
      setDraftAnnotations((current) => [...current, cleanAnnotation]);
    }
    setActiveAnnotation(null);
  };

  const resetReviewDraft = () => {
    setCommentText("");
    setCommentCategory("general");
    setDraftAnnotations([]);
    setActiveAnnotation(null);
    setIsDraftingComment(false);
    setAnnotationMode(false);
  };

  const openReviewPanel = () => {
    setActiveSideTab("comments");
    setIsDraftingComment(true);
    setSideRailCollapsed(false);
  };

  const highlightAndScrollComment = (commentId) => {
    if (!commentId) return;
    setActiveCommentId(commentId);
    setActiveSideTab("comments");
    setSideRailCollapsed(false);
    const element = document.getElementById(`catalog-comment-${commentId}`);
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  const undoAnnotation = () => {
    setDraftAnnotations((current) => current.slice(0, -1));
  };

  const addComment = () => {
    if (!selectedPage) return;
    runAction("Guardando comentario...", async () => {
      await addCatalogDesignPageComment(
        supabaseConnection,
        selectedPage.id,
        commentText,
        commentCategory,
        currentUserId,
        draftAnnotations,
        activeVersionNumber,
        activeVersionObj?.id || null
      );
      resetReviewDraft();
    }, "Comentario guardado.", designEvent(selectedPage, "comment"));
  };

  // Cola de revisión: hojas del visor que esperan una acción del usuario actual.
  const isPendingForMe = useCallback((page) => pageNeedsAttention(page, {
    role: reviewRole,
    currentUserId,
    currentBuyerId,
    openComments: pendingCommentCountByPageId[page.id] || 0,
  }), [reviewRole, currentUserId, currentBuyerId, pendingCommentCountByPageId]);
  const pendingForMeCount = visiblePages.filter(isPendingForMe).length;
  const nextPendingPage = findNextPending(visiblePages, selectedPage?.id, isPendingForMe);
  const approvalState = getApprovalState(selectedPage, { isBuyer, currentBuyerId });

  const goToNextPending = () => {
    if (nextPendingPage) selectViewerPage(nextPendingPage);
    else setStatus({ type: "ready", message: "No quedan otras hojas que esperen su acción." });
  };

  goToNextPendingRef.current = goToNextPending;

  // "Solicitar ajustes" de la barra: abre el editor vacío con el foco en el texto.
  const startAdjustRequest = () => {
    openReviewPanel();
    setCommentCategory("ajuste");
    window.requestAnimationFrame(() => document.querySelector(".catalog-design-comment-composer textarea")?.focus());
  };

  // Aprobar pide confirmación si quedan observaciones abiertas o hay texto/marcas sin guardar.
  const approveSelectedPage = () => {
    if (!approvalState.canApprove) {
      if (approvalState.reason) setStatus({ type: "ready", message: approvalState.reason });
      return;
    }
    const warnings = [];
    if (pendingCommentsCount > 0) warnings.push(pendingCommentsCount === 1 ? "Tiene 1 observación pendiente en esta página." : `Tiene ${pendingCommentsCount} observaciones pendientes en esta página.`);
    if (hasReviewDraft) warnings.push("El texto y las marcas del editor se enviarán junto con la aprobación.");
    if (!warnings.length) {
      reviewPage("aprobada", "aprobacion");
      return;
    }
    setConfirmRequest({
      title: "¿Aprobar la página?",
      note: warnings.join(" "),
      confirmLabel: "Aprobar de todos modos",
      cancelLabel: "Revisar primero",
      proceed: () => reviewPage("aprobada", "aprobacion"),
    });
  };

  // Con varios compradores, la aprobación de uno no aprueba la página hasta que aprueben todos.
  const reviewSuccessMessage = (nextStatus) => {
    const sharedWithOthers = isBuyer && (selectedPage?.comprador_ids || []).length > 1;
    if (nextStatus === "aprobada") {
      return sharedWithOthers
        ? "Su aprobación quedó registrada. La página se aprueba cuando todos sus compradores aprueben."
        : "Página aprobada.";
    }
    return "Página enviada a ajustes.";
  };

  const reviewPage = async (nextStatus, type) => {
    if (!selectedPage) return;
    if (isHistoricalVersion) {
      setStatus({ type: "error", message: "Vuelva a la versión vigente para aprobar o solicitar ajustes." });
      return;
    }
    // Después de decidir se abre la siguiente hoja que espera su revisión.
    const reviewedPage = selectedPage;
    const nextAfterReview = findNextPending(visiblePages, reviewedPage.id, isPendingForMe);
    const saved = await runAction("Registrando revisión...", async () => {
      await reviewCatalogDesignPage(
        supabaseConnection,
        selectedPage,
        nextStatus,
        commentText,
        type,
        currentUserId,
        draftAnnotations,
        activeVersionNumber,
        activeVersionObj?.id || null
      );
      resetReviewDraft();
    }, reviewSuccessMessage(nextStatus), designEvent(selectedPage, "review", { state: nextStatus }));
    if (!saved) return;
    const doneMessage = reviewSuccessMessage(nextStatus);
    if (nextAfterReview) {
      selectViewerPage(nextAfterReview, { skipDraftCheck: true });
      setStatus({ type: "ready", message: `${doneMessage} Se abrió la página ${nextAfterReview.numero_pagina}, la siguiente pendiente.` });
    } else if (reviewRole === "buyer" || reviewRole === "manager") {
      setStatus({ type: "ready", message: `${doneMessage} No quedan otras hojas pendientes de revisión.` });
    }
  };

  const updateCommentStatus = (comment, nextStatus) => {
    if (!comment?.id) return;
    runAction(nextStatus === "resuelto" ? "Marcando comentario como resuelto..." : "Reabriendo comentario...", async () => {
      await updateCatalogDesignPageCommentStatus(supabaseConnection, comment.id, nextStatus, currentUserId);
    }, nextStatus === "resuelto" ? "Comentario marcado como resuelto." : "Comentario reabierto.", designEvent(pages.find((page) => page.id === comment.pagina_id), nextStatus === "resuelto" ? "resolved" : "reopened", { commentId: comment.id }));
  };

  const viewPageImage = (page) => {
    selectViewerPage(page);
  };

  const canUploadSelectedPage = selectedPage && (isAdminOrMark || (canUpload && (selectedPage.disenador_id === currentUserId || !selectedPage.disenador_id)) || isDesigner);
  const canReviewSelectedPage = selectedPage && !isHistoricalVersion && (isAdminOrMark || (canReview && pageHasBuyer(selectedPage, currentBuyerId)));
  const canUpdateCommentStatus = Boolean(selectedPage && (isAdminOrMark || canReview || canUpload || isDesigner || isBuyer));
  const canUseAnnotations = Boolean(selectedPage && selectedImageUrl && !isHistoricalVersion);

  const toggleAnnotationMode = () => {
    if (!canUseAnnotations) return;
    if (!annotationMode) {
      setAnnotationsHidden(false);
      openReviewPanel();
    }
    setAnnotationMode(!annotationMode);
  };

  const toggleAnnotationsVisibility = () => {
    if (!canUseAnnotations) return;
    setAnnotationsHidden(!annotationsHidden);
    setHoveredAnnotation(null);
    if (!annotationsHidden) {
      setAnnotationMode(false);
      setActiveAnnotation(null);
    }
  };

  const copyToClipboard = (text, label) => {
    if (!text) return;
    navigator.clipboard?.writeText?.(String(text));
    setCopiedSkuText(label || text);
    setStatus({ type: "ready", message: `Copiado: ${label || text}` });
    setTimeout(() => setCopiedSkuText(""), 2000);
  };

  const handleStageDragOver = (e) => {
    if (!canUploadSelectedPage) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOverStage(true);
  };

  const handleStageDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOverStage(false);
  };

  const handleStageDrop = (e) => {
    if (!canUploadSelectedPage) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOverStage(false);
    const files = e.dataTransfer?.files;
    // Varios archivos a la vez: se abren en la carga masiva (la página sale del nombre).
    if (files?.length > 1 && canBulkUpload) {
      openBulkUpload(files);
      return;
    }
    const file = files?.[0];
    if (file) uploadPageImage(selectedPage, file);
  };

  const pendingAnnotationCount = draftAnnotations.length + (activeAnnotation ? 1 : 0);
  const hoveredAnnotationAnchor = hoveredAnnotation ? getAnnotationAnchor(hoveredAnnotation) : null;

  const stableScrollFilmstrip = useStableCallback(scrollFilmstrip);
  const stableSelectViewerPage = useStableCallback(selectViewerPage);
  const stableUploadPageImage = useStableCallback(uploadPageImage);
  const stableOpenBulkUpload = useStableCallback(openBulkUpload);
  const stableUpdatePageField = useStableCallback(updatePageField);
  const stableUpdatePageBuyers = useStableCallback(updatePageBuyers);
  const stableOpenReviewPanel = useStableCallback(openReviewPanel);
  const stableResetReviewDraft = useStableCallback(resetReviewDraft);
  const stableAddComment = useStableCallback(addComment);
  const stableReviewPage = useStableCallback(reviewPage);
  const stableHighlightComment = useStableCallback(highlightAndScrollComment);
  const stableUpdateCommentStatus = useStableCallback(updateCommentStatus);
  const stableRunAction = useStableCallback(runAction);
  const stableDesignEvent = useStableCallback(designEvent);
  const toggleAttentionOnly = useStableCallback(() => setAttentionOnly((value) => !value));

  const tabs = [
    { id: "proyectos", label: "Gestión de proyectos", Icon: FolderKanban },
    { id: "aprobaciones", label: "Gestión de aprobaciones", Icon: ClipboardCheck },
    { id: "consolidado", label: "Catálogo consolidado", Icon: BookOpenCheck },
  ];
  const contextBarProps = {
    projects: visibleProjects,
    selectedProject,
    catalogName: selectedProjectCatalogo?.nombre,
    metrics: contextMetrics,
    isScoped: isScopedRole,
    canManage,
    onSelectProject: changeWorkingProject,
    onOpenSettings: openSettings,
  };
  // Pestañas ARIA: flechas, Inicio y Fin mueven el foco y activan la pestaña.
  const handleTabsKeyDown = (event) => {
    const index = tabs.findIndex((tab) => tab.id === activeView);
    const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = tabs[(moves[event.key] + tabs.length) % tabs.length].id;
    setActiveView(next);
    focusTab(next);
  };

  return <div className={classNames("catalog-design-page", focusMode && "catalog-design-focus-active")}>
    <Header title="Diseño de Catálogos" subtitle="Proyectos por página, avances de diseño, revisión del comprador y consolidación final." />
    <div className="module-tabs-bar catalog-design-tabs-bar">
      <div className="module-tabs" role="tablist" aria-label="Secciones de diseño de catálogos" onKeyDown={handleTabsKeyDown}>
        {tabs.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`design-tab-${id}`}
            aria-controls={`design-panel-${id}`}
            aria-selected={activeView === id}
            tabIndex={activeView === id ? 0 : -1}
            className={activeView === id ? "selected" : ""}
            onClick={() => setActiveView(id)}
          >
            <Icon size={16} aria-hidden="true"/><span>{label}</span>
          </button>
        ))}
      </div>
      <div className="catalog-design-tabs-end">
        {hiddenProjectCount > 0 && <span className="module-tabs-status" title={`Se ocultaron ${hiddenProjectCount} proyectos sin catálogo trabajable en Inicio.`}>{hiddenProjectCount} proyecto{hiddenProjectCount === 1 ? "" : "s"} oculto{hiddenProjectCount === 1 ? "" : "s"} (sin catálogo trabajable)</span>}
        <Button variant="outline" className="catalog-design-refresh-btn" onClick={handleManualRefresh} disabled={status.type === "loading"}><RefreshCw size={15} className={status.type === "loading" ? "catalog-design-spin" : ""} aria-hidden="true"/> Actualizar</Button>
      </div>
    </div>

    <div role="tabpanel" id="design-panel-proyectos" aria-labelledby="design-tab-proyectos" hidden={activeView !== "proyectos"} className="catalog-design-tab-panel">
      {activeView === "proyectos" && (
        <DesignProjectsHub
          projects={visibleProjects}
          pages={scopedPages}
          comments={scopedComments}
          isScoped={isScopedRole}
          finals={finals}
          catalogoById={catalogoById}
          selectedProjectId={selectedProject?.id}
          canManage={canManage}
          canCreate={catalogosTrabajables.length > 0}
          createDisabledReason="Debe existir al menos un catálogo en Ajustes"
          emptyMessage={isAdminOrMark ? (projects.length ? "No hay proyectos de diseño para catálogos trabajables." : "Cree un proyecto para empezar a asignar páginas.") : "No hay proyectos con páginas asignadas a su usuario."}
          onCreate={openCreateProjectModal}
          onOpenApprovals={openProjectIn("aprobaciones")}
          onOpenConsolidated={openProjectIn("consolidado")}
          onEdit={openSettingsFor}
          onArchive={archiveProject}
        />
      )}
    </div>

    {/* El visor queda montado (oculto) al cambiar de pestaña: conserva zoom, página y borradores. */}
    <div role="tabpanel" id="design-panel-aprobaciones" aria-labelledby="design-tab-aprobaciones" hidden={activeView !== "aprobaciones"} className="catalog-design-tab-panel">
      <DesignProjectContextBar {...contextBarProps}/>
      <Card className="grid-card catalog-design-viewer-card">
        <CardContent>
          <div className="toolbar catalog-design-viewer-toolbar">
            <div className="catalog-design-viewer-header-info">
              <h2 id="design-viewer-heading" tabIndex={-1} className="catalog-design-sr-only">{selectedPage ? `Página ${selectedPage.numero_pagina}${selectedPage.titulo_pagina ? ` · ${selectedPage.titulo_pagina}` : ""}` : selectedProject ? "Seleccione una página" : "Seleccione un proyecto"}</h2>
              {selectedPage && (
                <div className="catalog-design-viewer-current-meta">
                  <>
                    <span title="Diseñador asignado"><Palette size={13} aria-hidden="true"/> {userById[selectedPage.disenador_id]?.nombre || getUserLabel(userById[selectedPage.disenador_id])}</span>
                    <span title={selectedPageBuyerIds.length > 1 ? "Compradores asignados" : "Comprador asignado"}>
                      <ShoppingCart size={13} aria-hidden="true"/> {selectedPageBuyerIds.length > 1 ? getBuyerNames(selectedPage, buyerById) : getBuyerLabel(buyerById[selectedPageBuyerIds[0]])}
                    </span>
                    {selectedPageBuyerIds.length > 1 && (isBuyer ? myBuyerReview : true) && (
                      <span className="catalog-design-buyer-reviews" title="Revisión de cada comprador sobre la versión vigente">
                        {(isBuyer ? [myBuyerReview] : selectedPage.compradores).map((row) => (
                          <span key={row.comprador_id} className={classNames("catalog-design-buyer-review", `is-${row.estado_revision}`)}>
                            {isBuyer ? "Usted" : buyerById[row.comprador_id]?.comprador || "Comprador"}: {BUYER_REVIEW_LABELS[row.estado_revision] || row.estado_revision}
                          </span>
                        ))}
                      </span>
                    )}
                    {isBuyer && activeImagePath && (
                      <button
                        type="button"
                        className="catalog-design-download-link"
                        onClick={downloadActiveArt}
                        disabled={isDownloading}
                        title={`Descargar el arte de esta hoja (v${activeVersionNumber})`}
                        aria-label={`Descargar el arte de la página ${selectedPage.numero_pagina}, versión ${activeVersionNumber}`}
                      >
                        <Download size={12} aria-hidden="true"/> {isDownloading ? "Descargando..." : "Descargar"}
                      </button>
                    )}
                  </>
                </div>
              )}
            </div>
            <div className="toolbar-actions catalog-design-viewer-header-actions">
              <DesignPageFilters
                filters={filters}
                setFilters={setFilters}
                designerOptions={designerOptions}
                buyerOptions={seniorBuyerFilterOptions}
              />
              {canBulkUpload && (
                <button
                  type="button"
                  className="catalog-design-tool-action-btn"
                  onClick={() => openBulkUpload()}
                  title="Subir varios artes a la vez; la página se toma del nombre del archivo (p1, pag_2...)"
                >
                  <Images size={15}/> <span>Carga masiva</span>
                </button>
              )}
            </div>
          </div>

          <div
            className={classNames("catalog-design-viewer", focusMode && "is-fullscreen")}
            role={focusMode ? "dialog" : undefined}
            aria-modal={focusMode ? "true" : undefined}
            aria-label={focusMode ? "Visor en pantalla completa" : undefined}
          >
            {focusMode && (
              <div className="catalog-design-fullscreen-bar">
                <div className="catalog-design-fullscreen-title">
                  <strong>{selectedPage ? `Página ${selectedPage.numero_pagina}${selectedPage.titulo_pagina ? ` · ${selectedPage.titulo_pagina}` : ""}` : "Sin página seleccionada"}</strong>
                  <span>{selectedProject?.nombre_proyecto || ""}</span>
                </div>
                {canReviewSelectedPage && canUseAnnotations && (
                  <p className="catalog-design-fullscreen-hint">Use Señalar para marcar sobre el arte y escriba la observación en el panel.</p>
                )}
                <Button id="design-fullscreen-exit" variant="outline" className="catalog-design-fullscreen-exit" onClick={() => setFocusMode(false)}>
                  <Minimize2 size={15} aria-hidden="true"/> Salir <kbd>Esc</kbd>
                </Button>
              </div>
            )}
            {/* Barra de control unificada del área de trabajo */}
            <DesignViewerToolbar
              goToViewerPage={goToViewerPage}
              selectedPageIndex={selectedPageIndex}
              visiblePages={visiblePages}
              selectedPage={selectedPage}
              canManage={canManage}
              updatePageField={updatePageField}
              zoomTo={zoomTo}
              fitViewerToHeight={fitViewerToHeight}
              viewerZoom={viewerZoom}
              shortcutsOpen={shortcutsOpen}
              setShortcutsOpen={setShortcutsOpen}
              annotationMode={annotationMode}
              toggleAnnotationMode={toggleAnnotationMode}
              annotationsHidden={annotationsHidden}
              toggleAnnotationsVisibility={toggleAnnotationsVisibility}
              canUseAnnotations={canUseAnnotations}
              annotationTool={annotationTool}
              setAnnotationTool={setAnnotationTool}
              undoAnnotation={undoAnnotation}
              draftAnnotations={draftAnnotations}
              focusMode={focusMode}
              setFocusMode={setFocusMode}
              canUploadSelectedPage={canUploadSelectedPage}
              uploadPageImage={uploadPageImage}
              canReviewSelectedPage={canReviewSelectedPage}
              approvalState={approvalState}
              onApprove={approveSelectedPage}
              onRequestAdjust={startAdjustRequest}
              nextPendingPage={nextPendingPage}
              pendingForMeCount={pendingForMeCount}
              onNextPending={goToNextPending}
              pendingLabel={reviewRole === "designer" ? "Por atender" : "Pendientes"}
              currentPageVersions={currentPageVersions}
              activeVersionNumber={activeVersionNumber}
              latestVersionNumber={latestVersionNumber}
              onSelectVersion={selectVersion}
              isHistoricalVersion={isHistoricalVersion}
              canPrintArt={Boolean(selectedPage && selectedImageUrl)}
              isPrintingArt={isPrintingArt}
              onPrintArt={printActiveArt}
            />
            <div className={classNames("catalog-design-review-workspace", sideRailCollapsed && "rail-collapsed")}>
              {/* Visor a la izquierda; observaciones y SKU en el panel derecho */}
              {/* Superficie del Visor con soporte Drag & Drop nativo */}
              <DesignImageViewer
                imageUrlError={imageUrlError}
                retryImageUrl={imageUrls.retry}
                annotationsHidden={annotationsHidden}
                viewerZoom={viewerZoom}
                isSpacePressed={isSpacePressed}
                annotationMode={annotationMode}
                isPanning={isPanning}
                isDraggingOverStage={isDraggingOverStage}
                viewerStageRef={viewerStageRef}
                handleStagePointerDown={handleStagePointerDown}
                handleStagePointerMove={handleStagePointerMove}
                handleStagePointerUp={handleStagePointerUp}
                handleStageDragOver={handleStageDragOver}
                handleStageDragLeave={handleStageDragLeave}
                handleStageDrop={handleStageDrop}
                selectedPage={selectedPage}
                selectedImageUrl={selectedImageUrl}
                activeImagePath={activeImagePath}
                isPdfArt={isPdfArt}
                imageShellRef={imageShellRef}
                beginAnnotation={beginAnnotation}
                moveAnnotation={moveAnnotation}
                endAnnotation={endAnnotation}
                selectedAnnotations={selectedAnnotations}
                activeCommentId={activeCommentId}
                hoveredAnnotation={hoveredAnnotation}
                setHoveredAnnotation={setHoveredAnnotation}
                highlightAndScrollComment={highlightAndScrollComment}
                setActiveCommentId={setActiveCommentId}
                draftAnnotations={draftAnnotations}
                activeAnnotation={activeAnnotation}
                hoveredAnnotationAnchor={hoveredAnnotationAnchor}
                canUploadSelectedPage={canUploadSelectedPage}
                uploadPageImage={uploadPageImage}
                isHistoricalVersion={isHistoricalVersion}
                activeVersionNumber={activeVersionNumber}
                latestVersionNumber={latestVersionNumber}
                onSelectVersion={selectVersion}
                isImageLoading={isImageLoading}
              />
              <aside className={classNames("catalog-design-comment-rail", sideRailCollapsed && "collapsed")}>
                {sideRailCollapsed ? (
                  <div className="catalog-design-rail-collapsed-stack">
                    <button
                      type="button"
                      className="icon-btn catalog-design-rail-toggle-btn"
                      onClick={() => setSideRailCollapsed(false)}
                      title="Expandir panel"
                      aria-label="Expandir panel"
                    >
                      <PanelRightOpen size={16}/>
                    </button>
                    <button
                      type="button"
                      className="icon-btn catalog-design-rail-icon-btn"
                      onClick={() => { setActiveSideTab("comments"); setSideRailCollapsed(false); }}
                      title="Observaciones"
                      aria-label={`Observaciones (${pendingCommentsCount} pendientes)`}
                    >
                      <MessageSquare size={16}/>
                      {pendingCommentsCount > 0 && <span className="catalog-design-tab-badge">{pendingCommentsCount}</span>}
                    </button>
                    <button
                      type="button"
                      className="icon-btn catalog-design-rail-icon-btn"
                      onClick={() => { setActiveSideTab("sku"); setSideRailCollapsed(false); }}
                      title="Catálogo SKU"
                      aria-label="Catálogo SKU"
                    >
                      <Search size={16}/>
                    </button>
                  </div>
                ) : (
                <div className="catalog-design-rail-tabs-bar">
                  <div
                    className="catalog-design-rail-tabs"
                    role="tablist"
                    aria-label="Panel lateral"
                    onKeyDown={(event) => {
                      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                      event.preventDefault();
                      event.stopPropagation();
                      const next = event.key === "Home" ? "comments" : event.key === "End" ? "sku" : activeSideTab === "comments" ? "sku" : "comments";
                      setActiveSideTab(next);
                      window.requestAnimationFrame(() => document.getElementById(`design-rail-tab-${next}`)?.focus());
                    }}
                  >
                    <button
                      type="button"
                      role="tab"
                      id="design-rail-tab-comments"
                      aria-controls="design-rail-panel-comments"
                      tabIndex={activeSideTab === "comments" ? 0 : -1}
                      aria-selected={activeSideTab === "comments"}
                      className={classNames("catalog-design-tab-btn", activeSideTab === "comments" && "active")}
                      onClick={() => setActiveSideTab("comments")}
                    >
                      <MessageSquare size={14}/> Observaciones
                      {pendingCommentsCount > 0 && <span className="catalog-design-tab-badge" title={`${pendingCommentsCount} pendientes`}>{pendingCommentsCount}</span>}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      id="design-rail-tab-sku"
                      aria-controls="design-rail-panel-sku"
                      tabIndex={activeSideTab === "sku" ? 0 : -1}
                      aria-selected={activeSideTab === "sku"}
                      className={classNames("catalog-design-tab-btn", activeSideTab === "sku" && "active")}
                      onClick={() => setActiveSideTab("sku")}
                    >
                      <Search size={14}/> SKU
                    </button>
                  </div>
                  <button
                    type="button"
                    className="icon-btn catalog-design-rail-toggle-btn"
                    onClick={() => setSideRailCollapsed(true)}
                    title="Contraer panel"
                    aria-label="Contraer panel"
                  >
                    <PanelRightClose size={16}/>
                  </button>
                </div>
                )}

                {!sideRailCollapsed && activeSideTab === "comments" && (
                  <DesignCommentsPanel
                    selectedComments={selectedComments}
                    pendingCommentsCount={pendingCommentsCount}
                    resolvedCommentsCount={resolvedCommentsCount}
                    isDraftingComment={isDraftingComment}
                    selectedPage={selectedPage}
                    openReviewPanel={stableOpenReviewPanel}
                    commentFilter={commentFilter}
                    setCommentFilter={setCommentFilter}
                    pendingAnnotationCount={pendingAnnotationCount}
                    commentCategory={commentCategory}
                    setCommentCategory={setCommentCategory}
                    commentText={commentText}
                    setCommentText={setCommentText}
                    annotationMode={annotationMode}
                    resetReviewDraft={stableResetReviewDraft}
                    addComment={stableAddComment}
                    canReviewSelectedPage={canReviewSelectedPage}
                    reviewPage={stableReviewPage}
                    filteredSelectedComments={filteredSelectedComments}
                    chronologicalOrder={chronologicalOrder}
                    activeCommentId={activeCommentId}
                    hoveredAnnotation={hoveredAnnotation}
                    setActiveCommentId={setActiveCommentId}
                    highlightAndScrollComment={stableHighlightComment}
                    canUpdateCommentStatus={canUpdateCommentStatus}
                    updateCommentStatus={stableUpdateCommentStatus}
                    userById={userById}
                    supabaseConnection={supabaseConnection}
                    isAdminOrMark={isAdminOrMark}
                    isDesigner={isDesigner}
                    currentUserId={currentUserId}
                    isBuyer={isBuyer}
                    currentBuyerId={currentBuyerId}
                    runAction={stableRunAction}
                    designEvent={stableDesignEvent}
                    canUploadSelectedPage={Boolean(canUploadSelectedPage)}
                    uploadPageImage={stableUploadPageImage}
                    activeVersionNumber={activeVersionNumber}
                    currentPageVersions={currentPageVersions}
                    currentVersionCommentsCount={currentVersionCommentsCount}
                  />
                )}

                {!sideRailCollapsed && activeSideTab === "sku" && (
                  <div className="catalog-design-rail-content" role="tabpanel" id="design-rail-panel-sku" aria-labelledby="design-rail-tab-sku">
                    <div className="catalog-design-sku-head">
                      <div>
                        <strong>
                          {skuSearchTerm
                            ? "Resultados en el catálogo"
                            : pagePromosCount > 0
                              ? "Promociones de la página"
                              : "Promociones del catálogo"}
                        </strong>
                        <span>
                          {selectedPage
                            ? skuSearchTerm
                              ? `Página ${selectedPage.numero_pagina} · ${skuSearchResults.length} encontrada${skuSearchResults.length === 1 ? "" : "s"} · Primero las de esta página`
                              : pagePromosCount > 0
                                ? `Página ${selectedPage.numero_pagina} · ${pagePromosCount} asociada${pagePromosCount === 1 ? "" : "s"} a esta página + catálogo`
                                : `Página ${selectedPage.numero_pagina} · Sin códigos asociados · Mostrando promociones del catálogo en edición`
                            : "Seleccione una página para consultar sus promociones"}
                        </span>
                      </div>
                    </div>
                    <form className="catalog-design-sku-search" onSubmit={submitSkuSearch}>
                      <input
                        value={skuQuery}
                        onChange={(event) => {
                          const val = event.target.value;
                          setSkuQuery(val);
                          setSkuSearchTerm(normalizeValue(val));
                        }}
                        placeholder="Buscar SKU o descripción en este catálogo..."
                        aria-label="Buscar SKU en este catálogo"
                      />
                    </form>
                    {skuSearchTerm && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setSkuQuery("");
                          setSkuSearchTerm("");
                          setSkuDisplayLimit(50);
                        }}
                      >
                        Ver promociones de esta página y catálogo
                      </Button>
                    )}

                    {/* Lista de resultados de búsqueda o SKUs asociados al proyecto */}
                    <div className="catalog-design-sku-results">
                      {skuSearchTerm && !skuSearchResults.length && (
                        <div className="catalog-design-sku-empty">
                          No se encontró información para "{skuSearchTerm}" en este catálogo.
                        </div>
                      )}
                      {skuSearchResults.map((offer) => (
                        <DesignSkuOfferCard
                          key={offer.key}
                          offer={offer}
                          currentPage={Number(selectedPage?.numero_pagina) || null}
                          copiedSkuText={copiedSkuText}
                          onCopy={copyToClipboard}
                        />
                      ))}
                      {skuOffersTotal > skuSearchResults.length && !skuSearchTerm && (
                        <div className="catalog-design-sku-more">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setSkuDisplayLimit((prev) => prev + 50)}
                          >
                            Mostrar más promociones (+50)
                          </Button>
                        </div>
                      )}
                      {!skuSearchTerm && !skuSearchResults.length && (
                        <div className="catalog-design-sku-empty">
                          {!selectedProjectPromoRows.length ? "No hay promociones disponibles para este catálogo." : !selectedPage ? "Seleccione una página para ver sus promociones." : "No hay promociones disponibles en este catálogo."}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </aside>
            </div>
          </div>

          <DesignPageList
            visiblePages={visiblePages}
            pageViewMode={pageViewMode}
            setPageViewMode={setPageViewMode}
            scrollFilmstrip={stableScrollFilmstrip}
            filmstripTrackRef={filmstripTrackRef}
            selectedPage={selectedPage}
            signedUrls={signedUrls}
            commentCountByPageId={commentCountByPageId}
            pendingCommentCountByPageId={pendingCommentCountByPageId}
            isAdminOrMark={isAdminOrMark}
            canUpload={canUpload}
            currentUserId={currentUserId}
            selectViewerPage={stableSelectViewerPage}
            uploadPageImage={stableUploadPageImage}
            onBulkFiles={canBulkUpload ? stableOpenBulkUpload : null}
            canManage={canManage}
            updatePageField={stableUpdatePageField}
            updatePageBuyers={stableUpdatePageBuyers}
            attentionOnly={attentionOnly}
            attentionCount={attentionPageIds.size}
            attentionLabel={reviewRole === "designer" ? "Por atender" : "Pendientes de revisión"}
            onToggleAttention={reviewRole ? toggleAttentionOnly : null}
            multiBuyerReady={multiBuyerReady}
            designerOptions={designerOptions}
            userById={userById}
            buyers={buyers}
            buyerById={buyerById}
          />
        </CardContent>
      </Card>
    </div>

    <div role="tabpanel" id="design-panel-consolidado" aria-labelledby="design-tab-consolidado" hidden={activeView !== "consolidado"} className="catalog-design-tab-panel">
      {activeView === "consolidado" && <>
        <DesignProjectContextBar {...contextBarProps}/>
        <DesignConsolidatedView
          project={selectedProject}
          pages={consolidatedPages}
          allPages={selectedProjectPages}
          prefs={consolidatedPrefs}
          onPrefsChange={(changes) => setConsolidatedPrefs((current) => ({ ...current, ...changes }))}
          thumbnailUrls={consolidatedThumbs.urls}
          thumbnailErrors={consolidatedThumbs.errors}
          pendingCommentCountByPageId={pendingCommentCountByPageId}
          finalRecord={selectedFinalRecord}
          connection={supabaseConnection}
          canUploadFinal={isAdminOrMark}
          canOpenPage={canOpenPageInViewer}
          onGoToPage={goToPageFromFinalPdf}
          onUploadFinal={uploadFinalPdf}
          userById={userById}
          isScoped={!isAdminOrMark && consolidatedPages.length < selectedProjectPages.length}
        />
      </>}
    </div>

    {pendingUpload && (
      <UploadConfirmModal
        pending={pendingUpload}
        openCommentCount={pendingCommentCountByPageId[pendingUpload.page?.id] || 0}
        onConfirm={confirmPendingUpload}
        onCancel={() => setPendingUpload(null)}
        isUploading={status.type === "loading"}
      />
    )}

    {bulkUploadFiles && selectedProject && (
      <BulkUploadModal
        initialFiles={bulkUploadFiles}
        pages={selectedProjectPages}
        canUploadPage={canUploadPageInBulk}
        onUploadItem={uploadBulkItem}
        openCommentCountByPageId={pendingCommentCountByPageId}
        onFinish={finishBulkUpload}
        onClose={() => setBulkUploadFiles(null)}
      />
    )}

    {confirmRequest && (
      <ConfirmModal
        title={confirmRequest.title}
        description={confirmRequest.description ?? (selectedPage ? `Página ${selectedPage.numero_pagina}${selectedPage.titulo_pagina ? ` · ${selectedPage.titulo_pagina}` : ""}` : "Visor")}
        note={confirmRequest.note}
        tone={confirmRequest.tone}
        requireAck={confirmRequest.requireAck}
        confirmLabel={confirmRequest.confirmLabel}
        cancelLabel={confirmRequest.cancelLabel}
        onConfirm={() => {
          const { proceed } = confirmRequest;
          setConfirmRequest(null);
          proceed();
        }}
        onCancel={() => setConfirmRequest(null)}
      />
    )}

    <DesignToast status={status} onDismiss={dismissStatus}/>

    {isSettingsOpen && settingsProject && (
      <DesignProjectSettings
        onClose={() => { setSettingsSnapshot(null); setIsSettingsOpen(false); }}
        onCancel={cancelSettings}
        selectedProject={settingsProject}
        catalogName={settingsProjectCatalogo?.nombre || settingsProject.catalogo_id}
        selectedProjectPageCount={settingsProjectPageCount}
        canManage={canManage}
        saveSelectedProject={saveSelectedProject}
        updateProjectField={updateProjectField}
        targetPageCount={targetPageCount}
        setTargetPageCount={setTargetPageCount}
        isSaving={status.type === "loading"}
        maintenance={canManage ? {
          isDirty: settingsIsDirty,
          deleteBlocker: settingsDeleteBlocker,
          onArchive: archiveSettingsProject,
          onDelete: requestDeleteSettingsProject,
        } : null}
      />
    )}

    {isCreateProjectModalOpen && (
      <CreateDesignProjectModal
        setIsCreateProjectModalOpen={setIsCreateProjectModalOpen}
        projectForm={projectForm}
        setProjectForm={setProjectForm}
        catalogoById={catalogoById}
        catalogosTrabajables={catalogosTrabajables}
        getCatalogoId={getCatalogoId}
        buildPageTitle={buildPageTitle}
        createProject={createProject}
        canCreateProject={canCreateProject}
        status={status}
      />
    )}
  </div>;
}
