// Inicio > Campañas Comerciales: búsqueda de catálogos y agrupación por formato de tienda.
// Lógica pura (sin React) para poder probarla en tests/catalogGrouping.test.mjs.

import { CATALOG_CHANNEL_OPTIONS } from "../catalogSettings/catalogChannels.js";

export const MULTI_FORMAT_LABEL = "Varios formatos";
export const NO_FORMAT_LABEL = "Sin formato";

const MULTI_FORMAT_KEY = "__varios__";
const NO_FORMAT_KEY = "__sin_formato__";

// Minúsculas y sin acentos, conservando los espacios: "Galerón Junio" -> "galeron junio".
function fold(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const formatKey = (value) => fold(value).replace(/[^a-z0-9]/g, "");

function splitFormats(value) {
  const seen = new Set();
  return String(value ?? "")
    .split(/[;|,]/)
    .map((item) => item.trim())
    .filter((item) => {
      const key = formatKey(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// Busca por nombre, formato de tienda, estado, vigencia o código del catálogo.
// Varias palabras: deben aparecer todas ("comasa junio"). Sin texto devuelve la lista tal cual.
export function filterCatalogs(catalogos = [], query = "") {
  const list = catalogos || [];
  const terms = fold(query).split(" ").filter(Boolean);
  if (!terms.length) return list;
  return list.filter((cat) => {
    const haystack = fold([cat?.nombre, cat?.canal, cat?.estado, cat?.vigencia, cat?.catalogo_id, cat?.id].filter(Boolean).join(" "));
    return terms.every((term) => haystack.includes(term));
  });
}

// Agrupa los catálogos por formato de tienda, respetando dentro de cada grupo el orden original.
// El orden de los grupos es el de la lista de canales de Ajustes > Catálogos (CATALOG_CHANNEL_OPTIONS);
// un formato que no esté en esa lista se muestra después, en orden alfabético.
// Un catálogo con más de un formato va a "Varios formatos" (no se repite en cada grupo).
export function groupCatalogsByFormat(catalogos = [], order = CATALOG_CHANNEL_OPTIONS) {
  const known = new Map(order.map((label, index) => [formatKey(label), { label, rank: index }]));
  const groups = new Map();
  const ensureGroup = (key, label, rank) => {
    if (!groups.has(key)) groups.set(key, { key, label, rank, items: [] });
    return groups.get(key);
  };

  (catalogos || []).forEach((cat) => {
    const formats = splitFormats(cat?.canal);
    if (!formats.length) {
      ensureGroup(NO_FORMAT_KEY, NO_FORMAT_LABEL, Number.MAX_SAFE_INTEGER).items.push(cat);
      return;
    }
    if (formats.length > 1) {
      ensureGroup(MULTI_FORMAT_KEY, MULTI_FORMAT_LABEL, Number.MAX_SAFE_INTEGER - 1).items.push(cat);
      return;
    }
    const key = formatKey(formats[0]);
    const match = known.get(key);
    // rank = order.length deja a los formatos no configurados después de los conocidos.
    ensureGroup(key, match ? match.label : formats[0], match ? match.rank : order.length).items.push(cat);
  });

  return Array.from(groups.values())
    .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, "es"))
    .map(({ key, label, items }) => ({ key, label, items }));
}
