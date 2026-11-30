import { getAvanceCatalogoKey, toExcelAvanceCatalogo } from "../../utils/promoHelpers";
import { AVANCE_SYNC_FIELDS, buildKeyedSyncState, getAvanceSyncId } from "./syncOptions";

const EMPTY_KEYED_SYNC = { changed_ids: [], deleted_ids: [] };

/**
 * Fila de avance tal como la espera save_catalog_transactional.
 * `terminado: false` se envia como estado "Pendiente" (Reabrir), asi la base deja de verla terminada.
 */
export function buildAvanceSaveRow(avance = {}, catalogos = [], compradores = []) {
  const row = toExcelAvanceCatalogo(avance, catalogos, compradores);
  return {
    ...row,
    avance_id: row.avance_id || getAvanceCatalogoKey(row.catalogo_id, row.division, row.comprador),
    estado: avance.terminado ? "Terminado" : "Pendiente",
  };
}

/**
 * Payload minimo para guardar SOLO un avance. Todas las demas secciones van vacias y en modo delta,
 * de modo que el RPC no toca promociones, comentarios ni ajustes pendientes del usuario.
 */
export function buildAvanceOnlyPayload(row, operation = {}) {
  const id = getAvanceSyncId(row);
  return {
    operation_id: operation.operationId || "",
    operation_type: operation.operationType || "avance",
    client_started_at: operation.startedAt || new Date().toISOString(),
    logs: [],
    avances_catalogo: [row],
    sync_options: {
      return_mode: "delta",
      avances_catalogo: { changed_ids: id ? [id] : [], deleted_ids: [] },
      promociones: { changed_row_ids: [], deleted_row_ids: [], expected_versions: {}, validation_row_ids: [], touched_context_keys: [] },
      compradores: EMPTY_KEYED_SYNC,
      actividades: EMPTY_KEYED_SYNC,
      comentarios: EMPTY_KEYED_SYNC,
      responsables_solicitudes: EMPTY_KEYED_SYNC,
      jerarquia_categorias: EMPTY_KEYED_SYNC,
      segmentos_clientes: EMPTY_KEYED_SYNC,
      notificaciones: EMPTY_KEYED_SYNC,
    },
  };
}

/**
 * Deja el estado sincronizado igual a lo que el guardado general calcularia, para que
 * "Guardar cambios" no vuelva a enviar el avance ya guardado.
 * El guardado general solo incluye avances terminados; uno reabierto se quita del estado.
 */
export function rememberSavedAvance(syncedState, row) {
  const id = getAvanceSyncId(row);
  if (!syncedState || !id) return;
  if (row.estado === "Terminado") {
    buildKeyedSyncState([row], getAvanceSyncId, AVANCE_SYNC_FIELDS).forEach((signature, key) => syncedState.set(key, signature));
  } else {
    syncedState.delete(id);
  }
}
