import { useRef, useState } from "react";
import { buildAvanceKey, toggleAvanceTerminado } from "../../utils/avanceHelpers";

/**
 * Marcar / reabrir una división y guardarla sola en Supabase (mismo flujo que Gestión de Avances).
 * Si el guardado falla, el cambio se deshace en pantalla y queda el mensaje en `error`.
 */
export function useAvanceAutoSave({ avances, setAvanceCatalogos, onSaveAvance, canSync, catalogoId, catalogoNombre }) {
  const [savingKeys, setSavingKeys] = useState(() => new Set());
  const [error, setError] = useState("");
  // En fila: dos clics seguidos llegan a Supabase en orden.
  const queueRef = useRef(Promise.resolve());
  const avancesRef = useRef(avances);
  avancesRef.current = avances;

  const setSaving = (key, saving) => setSavingKeys((current) => {
    const next = new Set(current);
    if (saving) next.add(key); else next.delete(key);
    return next;
  });

  const revert = (key, previousEntry) => setAvanceCatalogos((current) => {
    const next = { ...(current || {}) };
    if (previousEntry) next[key] = previousEntry; else delete next[key];
    return next;
  });

  const toggle = async (division, comprador) => {
    if (!setAvanceCatalogos || !catalogoId || !division || !comprador) return { ok: false };
    const key = buildAvanceKey(catalogoId, division, comprador);
    if (savingKeys.has(key)) return { ok: false };
    const previousEntry = avancesRef.current?.[key];
    const terminado = !previousEntry?.terminado;
    setAvanceCatalogos((current) => toggleAvanceTerminado(current, catalogoId, division, comprador));
    if (!canSync || !onSaveAvance) return { ok: true, local: true };

    setError("");
    setSaving(key, true);
    try {
      const save = () => onSaveAvance({
        ...(previousEntry || {}),
        catalogo_id: catalogoId,
        catalogo: catalogoNombre || previousEntry?.catalogo || "",
        division,
        comprador,
        terminado,
        fecha_estado: new Date().toISOString(),
      });
      const pending = queueRef.current.then(save, save);
      queueRef.current = pending.catch(() => {});
      const result = await pending;
      if (result && result.ok === false) {
        revert(key, previousEntry);
        setError(result.message || `No se pudo guardar el avance de ${division}.`);
      }
      return result || { ok: true };
    } catch (saveError) {
      revert(key, previousEntry);
      setError(`No se pudo guardar el avance de ${division}. ${saveError?.message || ""}`.trim());
      return { ok: false };
    } finally {
      setSaving(key, false);
    }
  };

  return {
    toggle,
    isSaving: (division, comprador) => savingKeys.has(buildAvanceKey(catalogoId, division, comprador)),
    error,
    clearError: () => setError(""),
  };
}
