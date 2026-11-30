// Estado de la división (Abierta / Cerrada) de cada línea del Consolidado, con el mismo criterio
// que Gestión de Avances: el avance es del Senior y la división de la línea sale de la jerarquía
// (dep_id), de la propia línea o de la única división del comprador.
import {
  findAvanceOwner,
  getAvanceDivisionsForOwner,
  getCompradorDivisiones,
  getCompradorNombre,
  isAvanceTerminado,
  sameDivision,
} from "../../utils/avanceHelpers.js";

export const DIVISION_STATUS = {
  CERRADA: "Cerrada",
  ABIERTA: "Abierta",
  SIN_DIVISION: "Sin división",
  NO_APLICA: "No aplica",
};

const key = (value) => String(value || "")
  .normalize("NFD")
  .replace(/[̀-ͯ]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]/g, "");

export function buildDivisionStatusResolver({ avances = {}, compradores = [], jerarquiaCategorias = [] } = {}) {
  const hierarchyByDepId = new Map((jerarquiaCategorias || [])
    .filter((item) => item?.activo !== false && item?.dep_id)
    .map((item) => [key(item.dep_id), item]));
  const buyerByName = new Map((compradores || [])
    .filter((buyer) => buyer?.activo !== false)
    .map((buyer) => [key(getCompradorNombre(buyer)), buyer]));
  const ownerCache = new Map();

  const getOwnerInfo = (buyerName) => {
    const cacheKey = key(buyerName);
    if (!ownerCache.has(cacheKey)) {
      const buyer = buyerByName.get(cacheKey) || null;
      const owner = findAvanceOwner(buyer, compradores);
      ownerCache.set(cacheKey, {
        buyer,
        ownerName: getCompradorNombre(owner) || buyerName || "",
        divisions: owner ? getAvanceDivisionsForOwner(owner, compradores) : [],
      });
    }
    return ownerCache.get(cacheKey);
  };

  const getRowDivision = (row, buyer) => {
    const hierarchyDivision = hierarchyByDepId.get(key(row?.dep_id || row?.depId || row?.dept))?.division;
    if (hierarchyDivision) return hierarchyDivision;
    const rowDivisions = getCompradorDivisiones({ division: row?.division });
    if (rowDivisions.length === 1) return rowDivisions[0];
    const buyerDivisions = buyer ? getCompradorDivisiones(buyer) : [];
    return buyerDivisions.length === 1 ? buyerDivisions[0] : "";
  };

  /**
   * @param row línea de promoción
   * @param catalogoId id del catálogo (actividad) de la línea
   * @param isCatalog false para solicitudes especiales: no llevan avance por división
   */
  return (row, catalogoId, isCatalog = true) => {
    if (!isCatalog || !catalogoId) return DIVISION_STATUS.NO_APLICA;
    const { buyer, ownerName, divisions } = getOwnerInfo(row?.comprador);
    const rowDivision = getRowDivision(row, buyer);
    if (!rowDivision || !ownerName) return DIVISION_STATUS.SIN_DIVISION;
    // Se usa el nombre de la división tal como la tiene el Senior (así se guardó el avance).
    const division = divisions.find((item) => sameDivision(item, rowDivision)) || rowDivision;
    return isAvanceTerminado(avances, catalogoId, division, ownerName) ? DIVISION_STATUS.CERRADA : DIVISION_STATUS.ABIERTA;
  };
}
