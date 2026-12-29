import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { assessDiscovery } from './lib/discovery-health.mjs';
import { artifactDigest, newRun, recordReceipt } from './lib/pipeline-run.mjs';
import { c2SyntheticMode } from './lib/c2-synthetic.mjs';

const realSources = [
  ['Ticketplus', 'discover-ticketplus.mjs', 'ticketplus-discovered.json'],
  ['PuntoTicket', 'discover-multisource.mjs', 'multisource-discovered.json'],
  ['Comedy Pass', 'discover-comedypass.mjs', 'comedypass-discovered.json'],
  ['Club San Miguel', 'discover-club-san-miguel.mjs', 'club-san-miguel-discovered.json'],
  ['Ticketealo', 'discover-ticketealo.mjs', 'ticketealo-discovered.json'],
  ['Palermo Teatro Bar', 'discover-palermo.mjs', 'palermo-discovered.json'],
];
// Explicit staging-only mode: the synthetic extractor replaces every real
// source, so a synthetic run can never ingest the public listing.
const sources = c2SyntheticMode() ? [['Club San Miguel', 'discover-c2-synthetic.mjs', 'club-san-miguel-discovered.json']] : realSources;
const base = new URL('../data/', import.meta.url);
const startedAt = new Date().toISOString();
let pipelineRun = newRun(new Date(startedAt));
const results = [];
for (const [name, script, file] of sources) {
  const start = Date.now();
  const extractorVersion = `sha256-${createHash('sha256').update(await readFile(new URL(script, import.meta.url))).digest('hex')}`;
  let previous = null;
  try { previous = (await stat(new URL(file, base))).mtimeMs; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  console.log(`\n=== ${name} ===`);
  const attempt = async (extraEnv) => {
    const startedAttempt = Date.now();
    const result = await new Promise(resolve => {
      const child = spawn(process.execPath, [new URL(script, import.meta.url).pathname], { stdio: 'inherit', env: { ...process.env, ...extraEnv } });
      let timeout = false;
      let killTimer;
      const timer = setTimeout(() => { timeout = true; child.kill('SIGTERM'); killTimer = setTimeout(() => child.kill('SIGKILL'), 3000); }, 240000);
      child.on('error', () => { clearTimeout(timer); clearTimeout(killTimer); resolve({ code: null, timeout }); });
      child.on('close', code => { clearTimeout(timer); clearTimeout(killTimer); resolve({ code, timeout }); });
    });
    let report = null;
    try {
      const info = await stat(new URL(file, base));
      if (info.mtimeMs !== previous && info.mtimeMs >= startedAttempt - 1000) report = JSON.parse(await readFile(new URL(file, base), 'utf8'));
    } catch { /* Error o salida ausente: nunca reutilizar un archivo anterior. */ }
    return { result, report };
  };
  let { result, report } = await attempt({});
  let recovered = false;
  // Quedaron fichas sin tiempo: se continúa una vez desde el punto de control de esta misma corrida.
  if (name === 'Comedy Pass' && report?.coverage?.pendingByBudget > 0) {
    console.log(`Recuperando ${report.coverage.pendingByBudget} fichas pendientes`);
    previous = (await stat(new URL(file, base))).mtimeMs;
    const second = await attempt({ COMEDYPASS_RESUME: 'true' });
    // Si la recuperación falla se conserva el resultado parcial anterior.
    if (second.report && second.result.code === 0 && !second.result.timeout) ({ result, report } = second);
    recovered = true;
  }
  const scoped = name === 'PuntoTicket' && report ? { ...report, events: report.events?.filter(event => event.sourceId === 'puntoticket'), failures: (report.failures ?? []).filter(error => error.source === 'puntoticket') } : report;
  const assessment = assessDiscovery({ exitCode: result.code, timedOut: result.timeout, fresh: report !== null, report: scoped });
  if (report !== null) {
    const digest = artifactDigest(await readFile(new URL(file, base)));
    pipelineRun = recordReceipt(pipelineRun, { runId: pipelineRun.runId, source: name, stage: 'discovery', status: assessment.status === 'success' && assessment.usable ? 'success' : 'partial', digest });
  }
  const resumed = recovered || (name === 'Comedy Pass' && process.env.COMEDYPASS_RESUME === 'true') || (name === 'Ticketealo' && process.env.TICKETEALO_RESUME === 'true');
  results.push({ name, file, ...assessment, resumed, extractorVersion, durationMs: Date.now() - start, exitCode: result.code, timeout: result.timeout, found: scoped?.events?.length ?? null });
}
const manifest = { startedAt, finishedAt: new Date().toISOString(), sources: results, pipelineRun };
await writeFile(new URL('discovery-source-manifest.json', base), JSON.stringify(manifest, null, 2) + '\n');
console.table(results.map(({ name, status, found, errors, durationMs }) => ({ name, status, found, errors, durationMs })));
