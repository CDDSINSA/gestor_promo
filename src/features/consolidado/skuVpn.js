// VPN (número de parte) de una línea del Consolidado.
// La fuente es el maestro de artículos (sku_master.num_parte, expuesto como `vpn`
// por loadSkuMasterBySkusFromSupabase). Si el SKU no está en el maestro, se usa el
// num_parte que la línea traiga de la sesión (se copia al crear la promoción).

function cleanText(value) {
  return String(value ?? "").trim();
}

/** SKU únicos (sin vacíos) de una lista de líneas. */
export function getUniqueSkus(rows = []) {
  return [...new Set(rows.map((row) => cleanText(row?.sku)).filter(Boolean))];
}

/** VPN de la línea según el maestro; "" si no hay dato. */
export function getRowVpn(row, skuMaster = {}) {
  const master = skuMaster?.[cleanText(row?.sku)];
  return cleanText(master?.vpn) || cleanText(row?.num_parte) || cleanText(row?.numParte);
}
