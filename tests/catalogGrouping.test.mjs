import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG_CHANNEL_OPTIONS } from "../src/features/catalogSettings/catalogChannels.js";
import { MULTI_FORMAT_LABEL, NO_FORMAT_LABEL, filterCatalogs, groupCatalogsByFormat } from "../src/features/home/catalogGrouping.js";

const catalogos = [
  { id: "c1", nombre: "Catálogo Galerón Junio", canal: "Galerón", estado: "Activo", vigencia: "01 jun 2026 - 30 jun 2026" },
  { id: "c2", nombre: "Comasa Especial", canal: "Comasa", estado: "Borrador", vigencia: "" },
  { id: "c3", nombre: "Catálogo Retail Julio", canal: "Retail", estado: "Activo", vigencia: "01 jul 2026 - 31 jul 2026" },
  { id: "c4", nombre: "Regreso a clases", canal: "Retail, Comasa", estado: "Activo" },
  { id: "c5", nombre: "Feria Mayoreo", canal: "Mayoreo", estado: "Activo" },
  { id: "c6", nombre: "Sin canal", canal: "", estado: "Activo" },
  { id: "c7", nombre: "Catálogo Retail Agosto", canal: "retail", estado: "Activo" },
  { id: "c8", nombre: "Ferrex Navidad", canal: "FERREX", estado: "Activo" },
];
const ids = (list) => list.map((item) => item.id);

test("Sin texto de búsqueda se devuelve la misma lista, sin copiarla", () => {
  assert.equal(filterCatalogs(catalogos, ""), catalogos);
  assert.equal(filterCatalogs(catalogos, "   "), catalogos);
  assert.deepEqual(filterCatalogs(null, "retail"), []);
});

test("La búsqueda ignora acentos y mayúsculas y revisa nombre, formato, estado y vigencia", () => {
  assert.deepEqual(ids(filterCatalogs(catalogos, "galeron")), ["c1"]);
  assert.deepEqual(ids(filterCatalogs(catalogos, "CATÁLOGO")), ["c1", "c3", "c7"]);
  assert.deepEqual(ids(filterCatalogs(catalogos, "borrador")), ["c2"]);
  assert.deepEqual(ids(filterCatalogs(catalogos, "jul 2026")), ["c3"]);
  assert.deepEqual(ids(filterCatalogs(catalogos, "comasa")), ["c2", "c4"]);
});

test("Con varias palabras deben coincidir todas, en cualquier orden", () => {
  assert.deepEqual(ids(filterCatalogs(catalogos, "julio retail")), ["c3"]);
  assert.deepEqual(filterCatalogs(catalogos, "retail galeron"), []);
});

test("Los grupos salen en el orden de formatos: Retail, Comasa, Galerón, Ferrex y luego el resto", () => {
  const groups = groupCatalogsByFormat(catalogos);
  assert.deepEqual(groups.map((group) => group.label), ["Retail", "Comasa", "Galerón", "Ferrex", "Mayoreo", MULTI_FORMAT_LABEL, NO_FORMAT_LABEL]);
});

test("Dentro de cada grupo se respeta el orden original y no se pierde ni se repite ningún catálogo", () => {
  const groups = groupCatalogsByFormat(catalogos);
  assert.deepEqual(ids(groups[0].items), ["c3", "c7"]);
  const all = groups.flatMap((group) => ids(group.items));
  assert.equal(all.length, catalogos.length);
  assert.deepEqual([...all].sort(), ids(catalogos).sort());
});

test("Un catálogo con más de un formato va a Varios formatos; sin canal va a Sin formato", () => {
  const groups = groupCatalogsByFormat(catalogos);
  assert.deepEqual(ids(groups.find((group) => group.label === MULTI_FORMAT_LABEL).items), ["c4"]);
  assert.deepEqual(ids(groups.find((group) => group.label === NO_FORMAT_LABEL).items), ["c6"]);
  // Un mismo formato repetido no cuenta como varios.
  assert.deepEqual(groupCatalogsByFormat([{ id: "x", canal: "Retail; retail" }]).map((group) => group.label), ["Retail"]);
});

test("El orden de los grupos sale de la lista de canales de Ajustes", () => {
  const unoPorCanal = [...CATALOG_CHANNEL_OPTIONS].reverse().map((canal, index) => ({ id: `k${index}`, canal }));
  assert.deepEqual(groupCatalogsByFormat(unoPorCanal).map((group) => group.label), CATALOG_CHANNEL_OPTIONS);
  // Con otra lista (p. ej. un canal nuevo en medio) el orden cambia sin tocar más código.
  const conNuevo = groupCatalogsByFormat(catalogos, ["Retail", "Mayoreo", "Comasa"]).map((group) => group.label);
  assert.deepEqual(conNuevo.slice(0, 3), ["Retail", "Mayoreo", "Comasa"]);
});

test("Las claves de grupo son únicas y una lista vacía no genera grupos", () => {
  const keys = groupCatalogsByFormat(catalogos).map((group) => group.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(groupCatalogsByFormat([]), []);
  assert.deepEqual(groupCatalogsByFormat(null), []);
});
