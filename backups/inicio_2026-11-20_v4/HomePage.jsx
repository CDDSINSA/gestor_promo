import React, { useMemo, useState } from "react";
import {
  Bell,
  BellOff,
  CalendarDays,
  History,
  LayoutDashboard,
  ListChecks,
  Plus,
  Settings,
  MessageSquareWarning,
  Percent,
  Search,
  ShoppingBag,
  X,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
} from "lucide-react";
import { hasSupabaseConnection } from "../services/supabaseService";
import { PERMISSIONS, ROLES, normalizeRole } from "../constants/permissions";
import { SIDEBAR_NAV_ITEMS } from "../constants";
import { filterCatalogs, groupCatalogsByFormat } from "../features/home/catalogGrouping";
import { HOME_PROCESS_MODULE_IDS, getFirstName, getGreeting, getHomeModules, getRoleIntro, getSpecialRequestTiles } from "../features/home/homeModules";
import { useAuth } from "../hooks/useAuth";
import { usePermissions } from "../hooks/usePermissions";
import { classNames, formatVigenciaRange } from "../utils/common";
import {
  getAuthorizedCompradoresForAppUser,
  getCompradorNombre,
} from "../utils/avanceHelpers";
import { isActivityComment, isLineComment, normalizeActividad, normalizeCanal } from "../utils/promoHelpers";
import { Button, Card, CardContent, Header, Metric } from "./ui";
import CatalogCountdown from "../features/catalogSchedule/CatalogCountdown";
import { useCatalogToday } from "../features/catalogSchedule/useCatalogToday";
import { getCatalogSchedules } from "../features/catalogSchedule/catalogSchedule";
import "../styles/pages/home.page.css";

// Preferencia por navegador: recordar si el usuario ve los catálogos agrupados por formato de tienda.
const GROUP_BY_FORMAT_KEY = "sinsaPromo.homeGroupByFormat";

function readGroupByFormat() {
  try {
    return globalThis.localStorage?.getItem(GROUP_BY_FORMAT_KEY) === "on";
  } catch {
    return false;
  }
}

export default function HomePage({ catalogos, rows = [], actividades = [], comentarios = [], compradores = [], jerarquiaCategorias = [], catalogoResumen = [], comentariosActividadAbiertos = [], loadedCampaignIds = null, rowsCount, logsCount, setActive, setCatalogoActivo, onOpenAvances, onLoadSupabase, onSaveSupabase, supabaseSettings, supabaseReady: domainSupabaseReady, supabaseStatus, isSyncing }) {
  const { appUser } = useAuth();
  const catalogToday = useCatalogToday();
  const { can } = usePermissions();
  // Las tarjetas de procesos (Fidelización, Campañas, Solicitudes) son para quien trabaja catálogos (Admin y Comprador).
  // El resto de roles ve sus módulos como sección principal y no necesita los cálculos de catálogos.
  // El Jefe de Mercadeo (view:process_tiles) ve Campañas y Solicitudes especiales solo para consultar: sin entrar a trabajar.
  const canWorkPromos = can(PERMISSIONS.VIEW_PROMOS);
  const showProcessHub = canWorkPromos || can(PERMISSIONS.VIEW_PROCESS_TILES);
  const catalogosVisibles = useMemo(() => (catalogos || []).filter((c) => String(c.estado).toLowerCase() !== "cerrado"), [catalogos]);
  const activos = catalogosVisibles.filter((c) => c.estado === "Activo").length;
  const supabaseReady = domainSupabaseReady ?? hasSupabaseConnection(supabaseSettings);
  const statusType = supabaseStatus?.type || (supabaseReady ? "ready" : "idle");
  const statusMessage = supabaseStatus?.message || (supabaseReady ? "Conexión lista para actualizarse." : "Configure Supabase en Ajustes.");
  const currentRole = normalizeRole(appUser?.rol || appUser?.role);
  const buyerProfile = Array.isArray(appUser?.compradores) ? appUser.compradores[0] : appUser?.compradores;
  const currentBuyerName = buyerProfile?.comprador || appUser?.comprador || appUser?.nombre || "";
  const catalogStats = useMemo(() => {
    if (!showProcessHub) return new Map();
    const stats = new Map(catalogosVisibles.map((cat) => [cat.id, { compradores: new Set(), divisiones: new Set(), skus: new Set(), skusCount: null }]));
    const byKey = new Map();
    catalogosVisibles.forEach((cat) => [cat.id, cat.catalogo_id].filter(Boolean).forEach((key) => byKey.set(String(key), cat.id)));
    (catalogoResumen || []).forEach((item) => {
      const catalogId = byKey.get(String(item.actividad_id || item.actividadId || item.catalogo_id || ""));
      if (!catalogId || !stats.has(catalogId)) return;
      const stat = stats.get(catalogId);
      if (item.comprador) stat.compradores.add(item.comprador);
      if (item.division) stat.divisiones.add(item.division);
      stat.skusCount = (stat.skusCount || 0) + (Number(item.skus_count || item.skusCount || item.skus || 0) || 0);
    });
    rows.forEach((row) => {
      const rowCatalogKey = row.actividad_id || row.actividadId || row.catalogo_id || row.catalogoId;
      const catalogId = byKey.get(String(rowCatalogKey || ""));
      if (!catalogId || !stats.has(catalogId)) return;
      const stat = stats.get(catalogId);
      if (row.comprador) stat.compradores.add(row.comprador);
      if (row.division) stat.divisiones.add(row.division);
      if (row.sku) stat.skus.add(row.sku);
    });
    return stats;
  }, [catalogosVisibles, catalogoResumen, rows, showProcessHub]);
  const visibleRowsCount = useMemo(() => {
    if (!showProcessHub) return 0;
    if ((catalogoResumen || []).length) {
      return catalogoResumen.reduce((total, item) => total + (Number(item.promociones_count || item.promocionesCount || item.promociones || 0) || 0), 0);
    }
    const catalogKeys = new Set();
    catalogosVisibles.forEach((cat) => {
      [cat.id, cat.catalogo_id].filter(Boolean).forEach((key) => catalogKeys.add(String(key)));
    });
    return rows.filter((row) => {
      const rowCatalogKey = row.actividad_id || row.actividadId || row.catalogo_id || row.catalogoId;
      return catalogKeys.has(String(rowCatalogKey || ""));
    }).length;
  }, [catalogosVisibles, catalogoResumen, rows, showProcessHub]);
  const buyerOpenComments = useMemo(() => {
    if (currentRole !== ROLES.BUYER || !currentBuyerName) return 0;
    const authorizedBuyerNames = new Set(
      getAuthorizedCompradoresForAppUser(appUser, compradores, true)
        .map(getCompradorNombre)
        .map(normalizeCanal)
        .filter(Boolean)
    );
    if (!authorizedBuyerNames.size) authorizedBuyerNames.add(normalizeCanal(currentBuyerName));
    const rowBelongsToBuyer = (row, activity = {}) => {
      const rowBuyer = row.comprador || activity.comprador || activity.solicitante || "";
      return authorizedBuyerNames.has(normalizeCanal(rowBuyer));
    };
    const activityById = new Map((actividades || []).map((item) => {
      const activity = normalizeActividad(item);
      return [activity.actividad_id, activity];
    }));
    const buyerRowIds = new Set();
    const buyerActivityIds = new Set();

    rows.forEach((row) => {
      const activityId = row.actividadId || row.actividad_id || row.catalogo_id || row.catalogoId || "";
      const activity = activityById.get(activityId) || {};
      if (!rowBelongsToBuyer(row, activity)) return;
      if (row.id || row.row_id || row.rowId) buyerRowIds.add(row.id || row.row_id || row.rowId);
      if (activityId) buyerActivityIds.add(activityId);
    });

    const localOpen = comentarios.filter((comment) => {
      if (String(comment.estado || "").toLowerCase() !== "abierto") return false;
      const rowId = comment.rowId || comment.row_id || "";
      const activityId = comment.actividadId || comment.actividad_id || "";
      if (isLineComment(comment)) return buyerRowIds.has(rowId);
      if (isActivityComment(comment)) return buyerActivityIds.has(activityId);
      return buyerRowIds.has(rowId) || buyerActivityIds.has(activityId);
    }).length;
    if (!(loadedCampaignIds instanceof Set)) return localOpen;

    // Carga por campaña: las campañas no cargadas se cuentan con los resumenes del servidor.
    const remoteActivityIds = new Set();
    let remoteOpen = 0;
    (catalogoResumen || []).forEach((item) => {
      const activityId = String(item.actividad_id || item.actividadId || "").trim();
      if (!activityId || loadedCampaignIds.has(activityId)) return;
      if (!authorizedBuyerNames.has(normalizeCanal(item.comprador || ""))) return;
      if (!(Number(item.promociones_count) > 0)) return;
      remoteActivityIds.add(activityId);
      remoteOpen += Number(item.comentarios_abiertos_count) || 0;
    });
    (comentariosActividadAbiertos || []).forEach((item) => {
      const activityId = String(item.actividad_id || item.actividadId || "").trim();
      if (remoteActivityIds.has(activityId)) remoteOpen += Number(item.abiertos) || 0;
    });
    return localOpen + remoteOpen;
  }, [actividades, appUser, catalogoResumen, comentarios, comentariosActividadAbiertos, compradores, currentBuyerName, currentRole, loadedCampaignIds, rows]);
  const showBuyerCommentAlert = currentRole === ROLES.BUYER;
  const buyerCommentAlertCopy = buyerOpenComments
    ? `Tienes ${buyerOpenComments} comentario${buyerOpenComments === 1 ? "" : "s"} abierto${buyerOpenComments === 1 ? "" : "s"} de Mercadeo por revisar.`
    : "No tienes comentarios abiertos de Mercadeo.";

  // "Para hoy": lo que pide acción pronto (hitos ≤5 días, comentarios abiertos, solicitudes nuevas).
  const todayItems = useMemo(() => {
    const items = [];
    // Los roles sin tarjetas de procesos van al calendario (si lo tienen) al tocar un hito.
    const milestoneModule = showProcessHub ? null : can(PERMISSIONS.VIEW_SEGUIMIENTO) ? "seguimiento" : can(PERMISSIONS.VIEW_CATALOG_DESIGN) ? "catalogDesign" : null;
    catalogosVisibles.forEach((cat) => {
      getCatalogSchedules(cat, catalogToday).forEach((schedule) => {
        const next = schedule.next;
        if (!next || next.days > 5) return;
        items.push({ key: `${cat.id}-${schedule.profile?.label || ""}-${next.label}`, tone: next.days <= 2 ? "urgent" : "soon", days: next.days,
          text: `${next.label} · ${cat.nombre}`, detail: next.days === 0 ? "Hoy" : `Falta${next.days === 1 ? "" : "n"} ${next.days} día${next.days === 1 ? "" : "s"}`, target: showProcessHub ? "estrategia" : null, module: milestoneModule });
      });
    });
    items.sort((a, b) => a.days - b.days);
    if (currentRole === ROLES.BUYER && buyerOpenComments > 0) {
      items.unshift({ key: "comentarios", tone: "soon", text: `${buyerOpenComments} comentario${buyerOpenComments === 1 ? "" : "s"} de Mercadeo por revisar`, detail: "Ver campañas", target: "estrategia" });
    }
    if (can(PERMISSIONS.VIEW_SOLICITUDES)) {
      const especiales = (actividades || []).map(normalizeActividad).filter((a) => a.tipo_actividad === "ESPECIAL");
      const nuevas = especiales.filter((a) => a.estado === "Nuevo").length;
      if (nuevas) items.push({ key: "solicitudes", tone: "neutral", text: `${nuevas} solicitud${nuevas === 1 ? "" : "es"} especial${nuevas === 1 ? "" : "es"} nueva${nuevas === 1 ? "" : "s"}`, detail: "Abrir solicitudes", module: "solicitudes" });
      // Ejecutor: lo que tiene asignado en trabajo y lo aprobado que espera responsable.
      if (currentRole === ROLES.OPER) {
        const myName = normalizeCanal(appUser?.nombre || "");
        const mine = especiales.filter((a) => a.estado === "En trabajo" && myName && normalizeCanal(a.responsable) === myName).length;
        const sinResponsable = especiales.filter((a) => a.estado === "Aprobado" && !a.responsable).length;
        if (mine) items.unshift({ key: "mis-solicitudes", tone: "soon", text: `${mine} solicitud${mine === 1 ? "" : "es"} en trabajo asignada${mine === 1 ? "" : "s"} a ti`, detail: "Atender", module: "solicitudes" });
        if (sinResponsable) items.push({ key: "sin-responsable", tone: "neutral", text: `${sinResponsable} aprobada${sinResponsable === 1 ? "" : "s"} sin responsable`, detail: "Ver", module: "solicitudes" });
      }
    }
    // Mercadeo y Jefe de Mercadeo: comentarios abiertos del consolidado.
    if ((currentRole === ROLES.MARK || currentRole === ROLES.MARKETING_LEAD) && can(PERMISSIONS.VIEW_CONSOLIDADO)) {
      const abiertos = (comentarios || []).filter((c) => String(c.estado || "").toLowerCase() === "abierto").length;
      if (abiertos) items.push({ key: "comentarios-merc", tone: "soon", text: `${abiertos} comentario${abiertos === 1 ? "" : "s"} abierto${abiertos === 1 ? "" : "s"} en promociones`, detail: "Ver consolidado", module: "consolidado" });
    }
    // Diseño de catálogos (diseñador, mercadeo): acceso directo a revisar páginas.
    if (can(PERMISSIONS.VIEW_CATALOG_DESIGN) && (currentRole === ROLES.DESIGNER || currentRole === ROLES.MARK)) {
      items.push({ key: "diseno", tone: "neutral", text: currentRole === ROLES.DESIGNER ? "Tus páginas con observaciones o por subir" : "Páginas de catálogo en revisión", detail: "Abrir Diseño", module: "catalogDesign" });
    }
    // Auditor: cambios registrados.
    if (currentRole === ROLES.AUD && can(PERMISSIONS.VIEW_LOGS) && Number(logsCount) > 0) {
      items.push({ key: "logs", tone: "neutral", text: `${logsCount} cambios registrados`, detail: "Ver historial", module: "logs" });
    }
    return items.slice(0, 6);
  }, [showProcessHub, catalogosVisibles, catalogToday, currentRole, buyerOpenComments, actividades, comentarios, logsCount, appUser, can]);

  // Urgencia de cada catálogo: próximo hito y fechas que ya pasaron antes del inicio de vigencia.
  const catalogUrgency = useMemo(() => new Map(catalogosVisibles.map((cat) => {
    const schedules = getCatalogSchedules(cat, catalogToday);
    const next = schedules.map((item) => item.next).filter(Boolean).sort((a, b) => a.days - b.days)[0] || null;
    const startsIn = schedules[0]?.milestones?.[schedules[0].milestones.length - 1]?.days;
    const overdue = startsIn > 0 ? new Set(schedules.flatMap((item) => item.milestones.filter((m) => m.days < 0).map((m) => m.label))).size : 0;
    return [cat.id, { next, overdue }];
  })), [catalogosVisibles, catalogToday]);
  const [catalogFilter, setCatalogFilter] = useState("todos");

  const [selectedSection, setSelectedSection] = useState("hub"); // "hub" | "estrategia" | "especiales"
  // Campañas Comerciales: búsqueda y agrupación por formato de tienda. Solo cambian qué baldosas se ven
  // y cómo se ordenan; las métricas de arriba siguen contando todos los catálogos.
  const [catalogQuery, setCatalogQuery] = useState("");
  const [groupByFormat, setGroupByFormat] = useState(readGroupByFormat);
  const toggleGroupByFormat = (checked) => {
    setGroupByFormat(checked);
    try {
      globalThis.localStorage?.setItem(GROUP_BY_FORMAT_KEY, checked ? "on" : "off");
    } catch {
      // Sin almacenamiento disponible (modo privado): la preferencia dura solo esta visita.
    }
  };
  const catalogosFiltrados = useMemo(() => {
    const daysOf = (cat) => catalogUrgency.get(cat.id)?.next?.days ?? Number.POSITIVE_INFINITY;
    return filterCatalogs(catalogosVisibles, catalogQuery)
      .filter((cat) => {
        if (catalogFilter === "todos") return true;
        if (catalogFilter === "semana") return daysOf(cat) <= 7;
        return String(cat.estado || "").toLowerCase() === catalogFilter;
      })
      // Lo que vence primero va arriba; sin hitos próximos, al final.
      .sort((a, b) => daysOf(a) - daysOf(b));
  }, [catalogosVisibles, catalogQuery, catalogFilter, catalogUrgency]);
  const catalogGroups = useMemo(() => (groupByFormat ? groupCatalogsByFormat(catalogosFiltrados) : []), [catalogosFiltrados, groupByFormat]);
  const isSearchingCatalogs = Boolean(catalogQuery.trim());
  // Solicitudes especiales: quien puede crear entra al formulario; quien solo da seguimiento entra a la lista.
  const canCreateSpecial = can(PERMISSIONS.CREATE_SPECIAL_PROMO);
  const specialTarget = canCreateSpecial ? "especial" : can(PERMISSIONS.VIEW_SOLICITUDES) ? "solicitudes" : null;
  // Sin acceso al módulo Solicitudes, la baldosa abre una lista de solo lectura dentro de Inicio.
  const showSpecialTile = Boolean(specialTarget) || can(PERMISSIONS.VIEW_PROCESS_TILES);
  const openSpecial = () => (specialTarget ? setActive(specialTarget) : setSelectedSection("especiales"));
  const specialTiles = useMemo(
    () => (specialTarget || !showSpecialTile ? [] : getSpecialRequestTiles(actividades)),
    [actividades, showSpecialTile, specialTarget]
  );
  const homeModules = useMemo(
    () => getHomeModules(SIDEBAR_NAV_ITEMS, can, { excludeIds: showProcessHub ? HOME_PROCESS_MODULE_IDS : [] }),
    [can, showProcessHub]
  );
  const firstName = getFirstName(appUser);
  const greeting = `${getGreeting()}${firstName ? `, ${firstName}` : ""}.`;
  const hubSubtitle = <><strong className="home-greeting">{greeting}</strong> {getRoleIntro(currentRole)}</>;
  const renderModuleCards = (variant) => <div className={classNames("home-modules-grid", variant)}>
    {homeModules.map((item) => {
      const Icon = item.icon;
      return <button key={item.id} type="button" className={classNames("home-module-card", variant)} onClick={() => setActive(item.id)}>
        <span className="home-module-banner">
          <span className="home-module-icon"><Icon size={variant === "primary" ? 20 : 17}/></span>
          <span className="home-module-title">{item.label}</span>
          <ArrowRight size={16} className="home-module-arrow" aria-hidden="true"/>
        </span>
        {item.description && <span className="home-module-desc">{item.description}</span>}
      </button>;
    })}
  </div>;

  const renderToday = () => (
    <section className="home-today" aria-labelledby="home-today-title">
      <h2 id="home-today-title">{showProcessHub ? "Para hoy" : "Mi trabajo"}</h2>
      {todayItems.length ? (
        <ul>
          {todayItems.map((item) => {
            const go = item.module ? () => setActive(item.module) : item.target ? () => setSelectedSection(item.target) : null;
            return (
              <li key={item.key}>
                <button type="button" className={classNames("home-today-item", `is-${item.tone}`)} onClick={go || undefined} disabled={!go}>
                  <span className="home-today-text">{item.text}</span>
                  <span className="home-today-detail">{item.detail} {go && <ArrowRight size={13} aria-hidden="true"/>}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className="home-today-empty">Sin vencimientos en los próximos 5 días ni pendientes nuevos.</p>}
    </section>
  );

  const renderCatalogCard = (cat) => {
    const urgency = catalogUrgency.get(cat.id) || {};
    const stats = catalogStats.get(cat.id) || { compradores: new Set(), divisiones: new Set(), skus: new Set() };
    return <Card key={cat.id} className="catalog-card">
        <div className={classNames("color-strip", cat.color)}></div>
        <CardContent>
          <div className="catalog-head">
            <div>
              <h3>{cat.nombre}</h3>
              <p className="catalog-note">{stats.compradores.size} compradores - {stats.divisiones.size} divisiones - {stats.skusCount ?? stats.skus.size} SKU</p>
              <p className="catalog-meta-row"><span>{cat.canal}</span><span><CalendarDays size={14}/>{cat.vigencia}</span></p>
            </div>
            <div className="catalog-status">
              {urgency.next && <span className={classNames("catalog-urgency", urgency.next.days <= 2 ? "is-urgent" : urgency.next.days <= 5 ? "is-soon" : "")} title="Próximo hito del calendario">
                {urgency.next.label} · {urgency.next.days === 0 ? "Hoy" : `${urgency.next.days} d`}
              </span>}
              {urgency.overdue > 0 && <span className="catalog-overdue" title="Fechas del calendario que ya pasaron antes del inicio de vigencia. Confirme que se cumplieron.">{urgency.overdue} hito{urgency.overdue === 1 ? "" : "s"} vencido{urgency.overdue === 1 ? "" : "s"}</span>}
              <span className={cat.estado === "Activo" ? "pill green" : "pill"}>{cat.estado}</span>
              <span className={cat.notificacionesEnvivo !== false ? "notification-dot active" : "notification-dot inactive"} title={cat.notificacionesEnvivo !== false ? "Notificaciones en vivo activas" : "Notificaciones en vivo apagadas"} aria-label={cat.notificacionesEnvivo !== false ? "Notificaciones en vivo activas" : "Notificaciones en vivo apagadas"}>
                {cat.notificacionesEnvivo !== false ? <Bell size={15}/> : <BellOff size={15}/>}
              </span>
            </div>
          </div>
          <div className="catalog-actions">
            {can(PERMISSIONS.VIEW_PROMOS) && <Button className="full" onClick={() => { setCatalogoActivo(cat); setActive("promos"); }}>Trabajar catalogo</Button>}
            {can(PERMISSIONS.VIEW_AVANCES) && <Button className="full btn-avances" variant="outline" onClick={() => onOpenAvances?.(cat)}><ListChecks size={16}/> Avances</Button>}
          </div>
          <CatalogCountdown catalog={cat} today={catalogToday}/>
        </CardContent>
      </Card>;
  };

  return <div>
    <div className="home-topbar">
      <Header
        title={selectedSection === "hub" ? "Portal de Gestión Comercial" : selectedSection === "especiales" ? "Solicitudes Especiales" : "Estrategia Comercial: Catálogos"}
        subtitle={selectedSection === "hub"
          ? hubSubtitle
          : selectedSection === "especiales"
            ? "Consulta de las solicitudes especiales fuera de catálogo y su estado."
            : canWorkPromos
              ? "Panel para administrar catálogos activos, promociones y exportaciones."
              : "Consulta de los catálogos comerciales, su vigencia y su estado."}
      />
    </div>

    {selectedSection === "hub" && !showProcessHub ? (
      <div className="home-hub-container">
        {renderToday()}
        <div className="home-hub-canvas">
          <div className="home-hub-glow-emerald" aria-hidden="true" />
          <div className="home-hub-glow-cyan" aria-hidden="true" />
          <div className="home-hub-intro">
            <h2 className="home-hub-title">Seleccione un Módulo</h2>
          </div>
          {homeModules.length
            ? renderModuleCards("primary")
            : <p className="home-modules-empty">Tu usuario todavía no tiene módulos asignados. Consulta con el administrador del sistema.</p>}
        </div>
      </div>
    ) : selectedSection === "hub" ? (
      <>
      {renderToday()}
      <div className="home-hub-container">
        <div className="home-hub-canvas">
          <div className="home-hub-glow-emerald" aria-hidden="true" />
          <div className="home-hub-glow-cyan" aria-hidden="true" />
          
          <div className="home-hub-intro">
            <h2 className="home-hub-title">Seleccione el Proceso Comercial</h2>
          </div>

          <div className="home-hub-cards-grid">
            {/* Tarjeta 1: Fidelización de Clientes */}
            {can(PERMISSIONS.VIEW_FIDELIZACION) && <div
              className="hub-tile hub-tile-fidelizacion"
              onClick={() => setActive("fidelizacion")}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setActive("fidelizacion");
                }
              }}
            >
              <div className="hub-tile-banner emerald">
                <div className="hub-tile-icon-box">
                  <Percent size={26} />
                </div>
                <div className="hub-tile-heading">
                  <h3 className="hub-tile-title">Fidelización de Clientes</h3>
                  <p className="hub-tile-meta">Canastos Permanentes · Fidelización</p>
                </div>
              </div>

              <div className="hub-tile-body">
                <p className="hub-tile-desc">
                  Gestión de canastos de artículos y descuentos permanentes por segmento de clientes para <strong>Comasa</strong> y <strong>Retail</strong>. Consulta por división y solicitudes de actualización con análisis de deltas.
                </p>

                <div className="hub-tile-features">
                  <div className="hub-feature-item">
                    <CheckCircle2 size={15} className="hub-feature-check emerald" />
                    <span>Segmentos Comasa & Retail</span>
                  </div>
                  <div className="hub-feature-item">
                    <CheckCircle2 size={15} className="hub-feature-check emerald" />
                    <span>Canastos permanentes</span>
                  </div>
                  <div className="hub-feature-item">
                    <CheckCircle2 size={15} className="hub-feature-check emerald" />
                    <span>Análisis de deltas & aprobaciones</span>
                  </div>
                </div>
              </div>

              <div className="hub-tile-footer">
                <button
                  type="button"
                  className="hub-cta-button emerald"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActive("fidelizacion");
                  }}
                >
                  <span>Ingresar a Fidelización</span>
                  <ArrowRight size={17} className="hub-cta-arrow" />
                </button>
              </div>
            </div>}

            {/* Tarjeta 2: Campañas Comerciales */}
            <div
              className="hub-tile hub-tile-estrategia"
              onClick={() => setSelectedSection("estrategia")}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedSection("estrategia");
                }
              }}
            >
              <div className="hub-tile-banner cyan">
                <div className="hub-tile-icon-box">
                  <ShoppingBag size={26} />
                </div>
                <div className="hub-tile-heading">
                  <h3 className="hub-tile-title">Campañas Comerciales</h3>
                  <p className="hub-tile-meta">{activos} catálogo{activos === 1 ? "" : "s"} activo{activos === 1 ? "" : "s"} · {catalogosVisibles.length} abiertos</p>
                </div>
              </div>

              <div className="hub-tile-body">
                <p className="hub-tile-desc">
                  Planificación y administración de catálogos comerciales bimensuales, promociones masivas, combos, escalas y promociones especiales para tiendas y canales corporativos.
                </p>

                <div className="hub-tile-features">
                  <div className="hub-feature-item">
                    <CheckCircle2 size={15} className="hub-feature-check cyan" />
                    <span>Catálogos comerciales bimensuales</span>
                  </div>
                  <div className="hub-feature-item">
                    <CheckCircle2 size={15} className="hub-feature-check cyan" />
                    <span>Combos, escalas y ofertas masivas</span>
                  </div>
                  <div className="hub-feature-item">
                    <CheckCircle2 size={15} className="hub-feature-check cyan" />
                    <span>Canales tiendas y corporativo</span>
                  </div>
                </div>
              </div>

              <div className="hub-tile-footer">
                <button
                  type="button"
                  className="hub-cta-button cyan"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedSection("estrategia");
                  }}
                >
                  <span>Explorar Catálogos Activos</span>
                  <ArrowRight size={17} className="hub-cta-arrow" />
                </button>
              </div>
            </div>

            {/* Tarjeta 3: Solicitudes Especiales */}
            {showSpecialTile && <div
              className="hub-tile hub-tile-especiales"
              onClick={openSpecial}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openSpecial();
                }
              }}
            >
              <div className="hub-tile-banner violet">
                <div className="hub-tile-icon-box">
                  <ClipboardList size={26} />
                </div>
                <div className="hub-tile-heading">
                  <h3 className="hub-tile-title">Solicitudes Especiales</h3>
                  <p className="hub-tile-meta">Fuera de catálogo · Solicitudes</p>
                </div>
              </div>

              <div className="hub-tile-body">
                <p className="hub-tile-desc">
                  Creación y seguimiento de promociones especiales fuera del catálogo, con responsable asignado y su propio flujo de aprobación y ejecución.
                </p>

                <div className="hub-tile-features">
                  <div className="hub-feature-item">
                    <CheckCircle2 size={15} className="hub-feature-check violet" />
                    <span>Promociones fuera de catálogo</span>
                  </div>
                  <div className="hub-feature-item">
                    <CheckCircle2 size={15} className="hub-feature-check violet" />
                    <span>Responsable y estado por solicitud</span>
                  </div>
                  <div className="hub-feature-item">
                    <CheckCircle2 size={15} className="hub-feature-check violet" />
                    <span>Seguimiento hasta su ejecución</span>
                  </div>
                </div>
              </div>

              <div className="hub-tile-footer">
                <button
                  type="button"
                  className="hub-cta-button violet"
                  onClick={(e) => {
                    e.stopPropagation();
                    openSpecial();
                  }}
                >
                  <span>{canCreateSpecial ? "Crear Solicitud Especial" : "Ver Solicitudes Especiales"}</span>
                  <ArrowRight size={17} className="hub-cta-arrow" />
                </button>
              </div>
            </div>}
          </div>
        </div>
      </div>
      {homeModules.length > 0 && <section className="home-modules-section" aria-label="Accesos directos">
        <div className="home-modules-head">
          <h2>Accesos directos</h2>
          <p>Otros módulos disponibles para tu usuario.</p>
        </div>
        {renderModuleCards("secondary")}
      </section>}
      </>
    ) : selectedSection === "especiales" ? (
      <div className="home-estrategia-section">
        <div style={{ marginBottom: "1rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Button variant="outline" className="btn-sm" onClick={() => setSelectedSection("hub")}>
            <ArrowLeft size={15} /> Volver al menú principal
          </Button>
        </div>
        <div className="toolbar home-catalog-toolbar">
          <div className="home-catalog-title">
            <h2>Solicitudes especiales</h2>
            <p className="home-readonly-note">{specialTiles.length} solicitud{specialTiles.length === 1 ? "" : "es"} · Solo consulta</p>
          </div>
        </div>
        {specialTiles.length ? <div className="catalog-grid">
          {specialTiles.map((item) => <Card key={item.id} className="catalog-card special-tile-card">
            <div className="color-strip special-tile-strip"></div>
            <CardContent>
              <div className="catalog-head">
                <div>
                  <h3>{item.nombre || item.id}</h3>
                  <p className="catalog-note">{item.id}{item.solicitante ? ` - ${item.solicitante}` : ""}</p>
                  <p className="catalog-meta-row">
                    {item.canal && <span>{item.canal}</span>}
                    {(item.fechaInicio || item.fechaFin) && <span><CalendarDays size={14}/>{formatVigenciaRange(item.fechaInicio, item.fechaFin)}</span>}
                  </p>
                </div>
                <div className="catalog-status">
                  <span className={item.estado === "Finalizado" ? "pill green" : "pill"}>{item.estado}</span>
                </div>
              </div>
              <p className="special-tile-owner">Responsable: {item.responsable || "Sin asignar"}</p>
            </CardContent>
          </Card>)}
        </div> : <div className="empty-state">No hay solicitudes especiales para mostrar.</div>}
      </div>
    ) : (
      <div className="home-estrategia-section">
        <div className="home-catalog-tools">
          <Button variant="outline" className="btn-sm" onClick={() => setSelectedSection("hub")}>
            <ArrowLeft size={15} /> Volver al menú principal
          </Button>
          <div className="home-catalog-tools-filters" role="search" aria-label="Buscar y ordenar catálogos">
            <div className="search home-catalog-search">
              <Search size={16} aria-hidden="true"/>
              <input
                type="text"
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape" && catalogQuery) { e.preventDefault(); setCatalogQuery(""); } }}
                placeholder="Buscar catálogo..."
                aria-label="Buscar catálogo por nombre, formato de tienda o estado"
                autoComplete="off"
                spellCheck={false}
              />
              {catalogQuery && <button type="button" className="home-catalog-search-clear" onClick={() => setCatalogQuery("")} aria-label="Limpiar búsqueda" title="Limpiar búsqueda">
                <X size={14} aria-hidden="true"/>
              </button>}
            </div>
            <div className="home-catalog-chips" role="group" aria-label="Filtrar catálogos">
              {[["todos", "Todos"], ["semana", "Vence esta semana"], ["activo", "Activo"], ["preliminar", "Preliminar"], ["borrador", "Borrador"]].map(([id, label]) => (
                <button key={id} type="button" className="home-catalog-chip" aria-pressed={catalogFilter === id} onClick={() => setCatalogFilter(id)}>{label}</button>
              ))}
            </div>
            <label className="home-group-toggle">
              <input type="checkbox" checked={groupByFormat} onChange={(e) => toggleGroupByFormat(e.target.checked)}/>
              <span>Agrupar por formato de tienda</span>
            </label>
          </div>
        </div>

        <div className="metrics">
          <Metric title="Catalogos activos" value={activos} icon={LayoutDashboard}/>
          <Metric title="Promos registradas" value={visibleRowsCount} icon={ListChecks}/>
          <Metric title="Cambios recientes" value={logsCount} icon={History}/>
          <Metric title="Conexion Supabase" value={supabaseReady ? "ON" : "OFF"} icon={Bell}/>
        </div>

        <div id="catalogos-section" className="toolbar home-catalog-toolbar">
          <div className="home-catalog-title">
            <h2>Catalogos disponibles</h2>
            <p className="home-catalog-count" role="status">{isSearchingCatalogs ? `${catalogosFiltrados.length} de ${catalogosVisibles.length}` : ""}</p>
            {!canWorkPromos && <p className="home-readonly-note">Solo consulta</p>}
            {showBuyerCommentAlert && (
              <div className={classNames("buyer-comment-alert", buyerOpenComments ? "has-open" : "clear")}>
                <div className="buyer-comment-alert-icon"><MessageSquareWarning size={18}/></div>
                <div>
                  <strong>{buyerOpenComments ? "Comentarios abiertos" : "Sin pendientes"}</strong>
                  <span>{buyerCommentAlertCopy}</span>
                </div>
              </div>
            )}
          </div>
          <div className="toolbar-actions">
            {can(PERMISSIONS.CREATE_SPECIAL_PROMO) && <Button onClick={() => setActive("especial")}><Plus size={16}/> Nueva promocion especial</Button>}
            {can(PERMISSIONS.VIEW_SETTINGS) && <Button variant="outline" onClick={() => setActive("ajustes")}><Settings size={16}/> Ajustes</Button>}
          </div>
        </div>

        {!catalogosFiltrados.length && isSearchingCatalogs ? (
          <div className="empty-state home-catalog-empty" role="status">
            <span>Ningún catálogo coincide con «{catalogQuery.trim()}». Revise el texto o busque por formato de tienda o estado.</span>
            <Button variant="outline" onClick={() => setCatalogQuery("")}>Limpiar búsqueda</Button>
          </div>
        ) : groupByFormat ? (
          catalogGroups.map((group) => <section key={group.key} className="home-catalog-group" aria-labelledby={`home-catalog-group-${group.key}`}>
            <div className="home-catalog-group-head">
              <h3 id={`home-catalog-group-${group.key}`}>{group.label}</h3>
              <span className="home-catalog-group-count">{group.items.length} catálogo{group.items.length === 1 ? "" : "s"}</span>
              <span className="home-catalog-group-line" aria-hidden="true"/>
            </div>
            <div className="catalog-grid">{group.items.map(renderCatalogCard)}</div>
          </section>)
        ) : (
          <div className="catalog-grid">{catalogosFiltrados.map(renderCatalogCard)}</div>
        )}
      </div>
    )}
  </div>;
}
