import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { missingCaricatures } from "../report-caricatures.mjs";

const manifest = JSON.parse(readFileSync(new URL("../../data/comedian-caricatures.json", import.meta.url), "utf8"));

test("cada caricatura declarada tiene su archivo", () => {
  for (const entry of manifest.comedians) if (entry.image) assert.ok(existsSync(new URL(`../../public${entry.image.src}`, import.meta.url)), entry.id);
});
test("el informe cuenta solo a quienes no tienen caricatura", () => {
  const events = [{ comedian: "Luis Slimming" }, { comedian: "Nadie" }, { comedian: "Nadie" }];
  assert.deepEqual(missingCaricatures(manifest, events), [{ comedian: "Nadie", performances: 2 }]);
});
