import test from "node:test";
import assert from "node:assert/strict";
import { classifyBeforeIngest } from "../lib/history-gate.mjs";

test("fallo de clasificación impide llegar a la ingesta", async () => {
  let writes = 0;
  const workflow = async () => {
    await classifyBeforeIngest({}, async () => { throw new Error("auth failed"); });
    writes++;
  };
  await assert.rejects(workflow(), /auth failed/);
  assert.equal(writes, 0);
});
test("clasificación dudosa conserva advertencia de revisión", async () => {
  const result = await classifyBeforeIngest({ editorial_notes: "año inferido" }, async () => ({ status: "possible_match" }));
  assert.match(result.editorial_notes, /año inferido.*Posible coincidencia histórica/);
  await assert.rejects(classifyBeforeIngest({}, async () => ({ status: "unexpected" })), /no reconocida/);
});
