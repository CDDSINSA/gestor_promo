import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAvanceKey, isAvanceTerminado } from "../src/utils/avanceHelpers.js";

// Misma clave que getAvanceCatalogoKey (promoHelpers) al cargar avances desde Supabase.
test("La clave de avance conserva la z (Gonzalez, Cruz) igual que la carga desde Supabase", () => {
  assert.equal(buildAvanceKey("CAT-1", "Ferretería", "Carlos Gonzalez"), "CAT-1__ferreteria__carlosgonzalez");
  assert.equal(buildAvanceKey("CAT-1", "Hogar", "Hazel Cruz"), "CAT-1__hogar__hazelcruz");
  const avances = { "CAT-1__hogar__hazelcruz": { terminado: true } };
  assert.equal(isAvanceTerminado(avances, "CAT-1", "Hogar", "Hazel Cruz"), true);
});
