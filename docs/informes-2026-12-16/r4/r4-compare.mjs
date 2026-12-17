// R4: compara la línea base (antes) con los controles posteriores. Solo lee dos archivos de texto «clave|valor».
//   node r4-compare.mjs baseline-pre-r4.txt post-r4.txt   → sale 1 si algún criterio de DETENCIÓN falla.
// Los cambios de identidad legítimos de E1 (columnas de identidad de candidatas pendientes) NO se rechazan: las huellas de
// decididas y eventos se comparan con y sin columnas de identidad; las pendientes solo se vigilan por invariantes.
import { readFileSync } from 'node:fs';
const load = (p) => Object.fromEntries(readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => { const i = l.indexOf('|'); return [l.slice(0, i), l.slice(i + 1)]; }));
const [a, b] = [load(process.argv[2]), load(process.argv[3])]; const stops = []; const warns = []; const rows = [];
const n = (s) => Number((s ?? '').split('|')[0].replace(/\D/g, '')) || 0;
const same = (k, why) => { if (a[k] !== b[k]) stops.push(`${k}: ${a[k]} → ${b[k]} (${why})`); };
const zero = (k, why) => { if (b[k] !== '0') stops.push(`${k} = ${b[k]} (${why})`); };
// Criterios de detención (invariantes)
same('a_engine', 'el motor debe seguir MANUAL|false|{} y sin cambio de revisión'); same('a_decisions', 'sin decisiones ni publicaciones automáticas nuevas'); same('a_events', 'sin eventos nuevos');
same('i_fp_events', 'eventos publicados sin modificar'); same('i_fp_decided_candidates', 'candidatas decididas (con identidad) sin modificar'); same('i_fp_decided_candidates_nonidentity', 'candidatas decididas (editorial) sin modificar');
same('i_b3_defs', 'guardia B.3 intacta'); same('i_e1_guards', 'guardias de E1 intactas y habilitadas'); same('i_allowlist', 'lista de B.3 vacía');
for (const k of ['c_cross_function_links', 'c_orphan_evidence_links', 'c_revoked_identity_accepted', 'c_revoked_links_with_active_sync', 'h_duplicate_identities', 'h_dup_source_id_active_links', 'b_active_links_pending_unsynced']) zero(k, k.startsWith('c_cross') ? 'sin asociaciones cruzadas entre funciones' : k.startsWith('c_orphan') ? 'sin evidencias huérfanas' : k.includes('revoked') ? 'sin identidades revocadas aceptadas como vigentes' : k.startsWith('h_') ? 'sin identidades duplicadas' : 'todo vínculo activo de una pendiente debe estar sincronizado');
const st = (s) => Object.fromEntries((s ?? '').split(',').map((x) => x.split('=')));
for (const s of ['approved', 'rejected']) if (st(a.a_status)[s] !== st(b.a_status)[s]) stops.push(`a_status ${s}: ${st(a.a_status)[s]} → ${st(b.a_status)[s]} (sin decisiones editoriales nuevas)`);
const [ta] = (a.b_links_total_active_revoked ?? '').split('|').map(Number); const [tb, , rb] = (b.b_links_total_active_revoked ?? '').split('|').map(Number);
if (rb !== 0) stops.push(`vínculos revocados = ${rb}`); if (tb < ta) stops.push('desaparecieron vínculos');
if (n(b.b_links_new_since_t0) !== tb - ta) stops.push(`vínculos nuevos inconsistentes (${b.b_links_new_since_t0} vs ${tb - ta})`);
if (n(b.b_syncs_new_since_t0_trigger) > n(b.b_links_new_since_t0)) stops.push('más sincronizaciones por disparador que vínculos nuevos');
if (n(b.e_verifications_total_verified_valid) < n(a.e_verifications_total_verified_valid)) stops.push('desaparecieron verificaciones');
if (n(b.c_evidence_links_by_relation?.split('=')[1]) < n(a.c_evidence_links_by_relation?.split('=')[1])) stops.push('desaparecieron enlaces de evidencia');
if (!/^same_source_record=\d+$/.test(b.c_evidence_links_by_relation ?? '')) warns.push(`relaciones de evidencia distintas de same_source_record: ${b.c_evidence_links_by_relation}`);
if (n(b.h_dup_pending_performance) > n(a.h_dup_pending_performance)) stops.push(`grupos de funciones pendientes duplicadas ${a.h_dup_pending_performance} → ${b.h_dup_pending_performance} (criterio histórico de d5-activation-check)`);
if (b.i_fp_links_immutable_cols === a.i_fp_links_immutable_cols && tb !== ta) warns.push('huella de vínculos igual pese a vínculos nuevos');
// Resultados (informativos): se comparan, no se fuerzan
for (const k of Object.keys(b).sort()) rows.push(`${a[k] === b[k] ? '  =' : '  Δ'} ${k}: ${a[k] ?? '∅'}  →  ${b[k]}`);
console.log(rows.join('\n')); console.log(`\nAvisos: ${warns.length ? '\n- ' + warns.join('\n- ') : 'ninguno'}`);
if (stops.length) { console.error(`\nDETENER (${stops.length}):\n- ${stops.join('\n- ')}`); process.exit(1); } console.log('\nSin criterios de detención.');
