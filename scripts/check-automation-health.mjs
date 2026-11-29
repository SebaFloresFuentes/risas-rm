import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyRun, classifyWindow } from './lib/automation-health.mjs';

// Diagnóstico de solo lectura: created_at no identifica inequívocamente el cron
// que originó una ejecución tardía. Una ventana vacía es indicio, no prueba.
const definitions = [
  { name: 'RadarRisas - Descubrimiento de eventos', minute: 17, hours: [12], toleranceMinutes: 60 },
  { name: 'RadarRisas - Verificación comercial', minute: 13, hours: Array.from({ length: 24 }, (_, i) => i), toleranceMinutes: 45 },
  { name: 'RadarRisas - Verificación comercial', minute: 41, hours: [0,3,6,9,12,15,18,21], toleranceMinutes: 45 },
];
const raw = execFileSync('gh', ['run', 'list', '--limit', '300', '--json', 'databaseId,workflowName,event,status,conclusion,createdAt'], { encoding: 'utf8', timeout: 30000 });
const runs = JSON.parse(raw).filter(r => r.event === 'schedule');
function reportFor(run) {
  if (!process.env.RADARRISAS_HEALTH_REPORT_DIR || !Number.isSafeInteger(run.databaseId)) return null;
  try { return JSON.parse(readFileSync(join(process.env.RADARRISAS_HEALTH_REPORT_DIR, `${run.databaseId}.json`), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
const end = Date.now() - 60 * 60 * 1000;
const start = end - 24 * 60 * 60 * 1000;
const windows = [];
for (let t = Math.ceil(start / 3600000) * 3600000; t <= end; t += 3600000) {
  const hour = new Date(t).getUTCHours();
  for (const d of definitions.filter(x => x.hours.includes(hour))) {
    const expected = t + d.minute * 60000;
    if (expected > end) continue;
    const matches = runs.filter(r => r.workflowName === d.name && Date.parse(r.createdAt) >= expected && Date.parse(r.createdAt) <= expected + d.toleranceMinutes * 60000);
    if (!matches.length) {
      const later = runs.filter(r => r.workflowName === d.name && Date.parse(r.createdAt) > expected && Date.parse(r.createdAt) <= expected + 3 * 3600000);
      windows.push({ workflow: d.name, expectedUtc: new Date(expected).toISOString(), status: classifyWindow(new Date(expected).toISOString(), later, d.toleranceMinutes * 60000) });
    }
  }
}
console.log(JSON.stringify({ checkedAt: new Date().toISOString(), warning: 'Las ejecuciones retrasadas, los cron solapados y la retención limitada impiden atribuir una ausencia con certeza. No detecta interrupciones mientras no se ejecute este control. La cobertura permanece desconocida sin inspeccionar el artefacto de cada ejecución.', runs: runs.map(run => ({ id: run.databaseId, workflow: run.workflowName, createdAt: run.createdAt, classification: classifyRun(run, reportFor(run)) })), suspectWindows: windows }, null, 2));
