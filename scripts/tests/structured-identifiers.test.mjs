import test from "node:test";
import assert from "node:assert/strict";
import { applySync } from "../lib/apply-sync.mjs";

const plan = { candidateActions: [{ action: "candidate_pending", idempotencyKey: "k", candidate: { original_title: "A 4 ENERO", source_product_id: "77" } }] };
async function run(env, status = "inserted") {
  const calls = [];
  await applySync({ plan, writeEnabled: true, env, deps: {
    callRpc: async (name, body) => { calls.push([name, body]); return { status, id: "id-1" }; },
    candidateRpcPayload: (action) => action.candidate, observationRpcPayload: (o) => o,
  } });
  return calls;
}

test("sin la variable no hay llamadas nuevas", async () => assert.equal((await run({})).length, 1));
test("con la variable completa los identificadores de la candidata nueva", async () => {
  const calls = await run({ RADARRISAS_STRUCTURED_IDS: "true" });
  assert.deepEqual(calls[1], ["radarrisas_set_candidate_identifiers_v1", { p_candidate_id: "id-1", p_fields: { original_title: "A 4 ENERO", source_product_id: "77" } }]);
});
test("una candidata ya existente no se toca", async () => assert.equal((await run({ RADARRISAS_STRUCTURED_IDS: "true" }, "existing_candidate")).length, 1));

test("la sombra solo se evalúa con su variable y nunca llama a publicar", async () => {
  const names = (await run({ RADARRISAS_SHADOW_PUBLISH: "true" })).map(([name]) => name);
  assert.deepEqual(names, ["radarrisas_ingest_candidate_v1", "radarrisas_shadow_evaluate_v1"]);
});
