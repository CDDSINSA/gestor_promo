function normalizeKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/z/g, "s");
}

export function getCatalogoAvanceId(catalogo) {
  return catalogo?.id || catalogo?.catalogo_id || catalogo?.actividad_id || catalogo?.actividadId || "";
}

export function getCompradorNombre(comprador) {
  return comprador?.comprador || comprador?.nombre || "";
}

export function getCompradorJunior(comprador) {
  return comprador?.compradorJunior || comprador?.comprador_junior || comprador?.junior || "";
}

export function getCompradorId(comprador) {
  return String(comprador?.comprador_id || comprador?.compradorId || comprador?.id || "").trim();
}

export function getCompradorIdentityKeys(comprador) {
  const values = [
    comprador?.comprador_id,
    comprador?.compradorId,
    comprador?.id,
    comprador?.comprador,
    comprador?.nombre,
    comprador?.correo,
  ];
  const seen = new Set();
  return values
    .map(normalizeKey)
    .filter(Boolean)
    .filter((key) => {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function getAppUserBuyerProfile(appUser) {
  return Array.isArray(appUser?.compradores) ? appUser.compradores[0] : appUser?.compradores;
}

export function findCompradorForAppUser(appUser, compradores = []) {
  const buyerProfile = getAppUserBuyerProfile(appUser) || {};
  const userKeys = [
    appUser?.buyer_id,
    appUser?.buyerId,
    appUser?.comprador_id,
    appUser?.compradorId,
    appUser?.comprador,
    appUser?.nombre,
    appUser?.email,
    buyerProfile?.id,
    buyerProfile?.comprador_id,
    buyerProfile?.compradorId,
    buyerProfile?.comprador,
    buyerProfile?.nombre,
    buyerProfile?.correo,
  ].map(normalizeKey).filter(Boolean);

  if (!userKeys.length) return null;
  return (compradores || []).find((comprador) => {
    const buyerKeys = getCompradorIdentityKeys(comprador);
    return userKeys.some((key) => buyerKeys.includes(key));
  }) || null;
}

export function getAuthorizedCompradoresForBuyer(currentBuyer, compradores = []) {
  if (!currentBuyer) return [];
  const activeBuyers = (compradores || []).filter((buyer) => buyer?.activo !== false);
  const currentKeys = getCompradorIdentityKeys(currentBuyer);

  return activeBuyers.filter((buyer) => {
    const isCurrentBuyer = getCompradorIdentityKeys(buyer).some((key) => currentKeys.includes(key));
    return isCurrentBuyer
      || compradorReferencesSenior(currentBuyer, buyer)
      || compradorReferencesSenior(buyer, currentBuyer);
  });
}

export function getAuthorizedCompradoresForAppUser(appUser, compradores = [], restrictToBuyerScope = false) {
  const activeBuyers = (compradores || []).filter((buyer) => buyer?.activo !== false);
  if (!restrictToBuyerScope) return activeBuyers;
  const currentBuyer = findCompradorForAppUser(appUser, activeBuyers);
  return getAuthorizedCompradoresForBuyer(currentBuyer, activeBuyers);
}

export function getAuthorizedCompradorNamesForAppUser(appUser, compradores = [], restrictToBuyerScope = false) {
  return getAuthorizedCompradoresForAppUser(appUser, compradores, restrictToBuyerScope)
    .map(getCompradorNombre)
    .filter(Boolean);
}

export function getSeniorIds(comprador) {
  return String(comprador?.senior_id || comprador?.seniorId || comprador?.senior || "")
    .split(/[;|,]/)
    .map((id) => id.trim())
    .filter(Boolean);
}

export function getCompradorCategoria(comprador) {
  return comprador?.categoria_comprador || comprador?.categoriaComprador || comprador?.categoria || "";
}

export function isCompradorJunior(comprador) {
  const categoria = normalizeKey(getCompradorCategoria(comprador));
  return categoria === "junior" || categoria === "jr" || categoria.includes("junior");
}

export function compradorReferencesSenior(junior, senior) {
  const seniorRefs = getSeniorIds(junior).map(normalizeKey).filter(Boolean);
  if (!seniorRefs.length) return false;
  const seniorKeys = getCompradorIdentityKeys(senior);
  return seniorRefs.some((ref) => seniorKeys.includes(ref));
}

export function getJuniorsForSenior(senior, juniors = [], division = "") {
  const directMatches = juniors.filter((junior) => compradorReferencesSenior(junior, senior));
  const matches = directMatches.length
    ? directMatches
    : juniors.filter((junior) => !getSeniorIds(junior).length && getCompradorDivisiones(junior).some((buyerDivision) => sameDivision(buyerDivision, division)));
  return matches.map(getCompradorNombre).filter(Boolean);
}

export function getCompradorDivisiones(comprador) {
  const divisiones = Array.isArray(comprador?.divisiones) && comprador.divisiones.length
    ? comprador.divisiones
    : String(comprador?.divisiones || comprador?.division || "").split(/[;|,]/);
  const seen = new Set();
  return divisiones
    .map((division) => String(division || "").trim())
    .filter(Boolean)
    .filter((division) => {
      const key = normalizeKey(division);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function sameDivision(left, right) {
  return normalizeKey(left) === normalizeKey(right);
}

export function getDivisionOptionsFromCompradores(compradores = [], fallback = []) {
  const seen = new Set();
  const divisiones = [];
  compradores
    .filter((comprador) => comprador?.activo !== false)
    .flatMap(getCompradorDivisiones)
    .forEach((division) => {
      const key = normalizeKey(division);
      if (!key || seen.has(key)) return;
      seen.add(key);
      divisiones.push(division);
    });
  return divisiones.length ? divisiones : fallback;
}

// Debe coincidir con getAvanceCatalogoKey (promoHelpers), que arma la clave al cargar desde Supabase.
// Por eso no usa normalizeKey: su cambio z -> s hacia que "Gonzalez" o "Cruz" no encontraran su avance.
function normalizeAvanceKeyPart(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function buildAvanceKey(catalogoId, division, comprador) {
  return [catalogoId, normalizeAvanceKeyPart(division), normalizeAvanceKeyPart(comprador)].join("__");
}

export function isAvanceTerminado(avances, catalogoId, division, comprador) {
  return Boolean(avances?.[buildAvanceKey(catalogoId, division, comprador)]?.terminado);
}

export function toggleAvanceTerminado(avances, catalogoId, division, comprador) {
  const key = buildAvanceKey(catalogoId, division, comprador);
  const next = { ...(avances || {}) };
  if (next[key]?.terminado) {
    delete next[key];
  } else {
    next[key] = {
      catalogo_id: catalogoId,
      division,
      comprador,
      terminado: true,
      fecha: new Date().toISOString(),
    };
  }
  return next;
}

// Dueño del avance: Gestión de Avances registra todo a nombre del Senior.
// Si se elige un Junior que apoya a un Senior, el avance es el de ese Senior.
export function findAvanceOwner(buyer, compradores = []) {
  if (!buyer) return null;
  if (!isCompradorJunior(buyer)) return buyer;
  const seniors = (compradores || []).filter((item) => item?.activo !== false && !isCompradorJunior(item));
  return seniors.find((senior) => compradorReferencesSenior(buyer, senior)) || buyer;
}

// Divisiones del avance de un Senior: las suyas y las de sus Junior, limitadas a las del catálogo
// (mismo criterio que Gestión de Avances).
export function getAvanceDivisionsForOwner(owner, compradores = [], catalogDivisions = []) {
  if (!owner) return [];
  const juniors = (compradores || []).filter((item) => item?.activo !== false && isCompradorJunior(item) && compradorReferencesSenior(item, owner));
  const result = [];
  [getCompradorDivisiones(owner), ...juniors.map(getCompradorDivisiones)].flat().forEach((division) => {
    if (result.some((item) => sameDivision(item, division))) return;
    if (catalogDivisions.length && !catalogDivisions.some((item) => sameDivision(item, division))) return;
    result.push(division);
  });
  return result;
}
