// Ensayo del borrador supabase/drafts/inferred_year_publication_rule.sql
// (sustitución de la retención 013 por la regla permanente del año inferido).
// PostgreSQL 17 en Docker SIN RED; nunca conecta con Supabase.
//   node scripts/dev/test-inferred-year-engine.mjs
// 1. Base productiva + cadena de staging (hasta 014) en local.
// 2. Antes del borrador: un caso inferido válido solo falla por 013.
// 3. Borrador aplicado: HYBRID y EXTENDED publican el año inferido de próxima
//    ocurrencia (también a más de 180 días), y quedan en revisión o bloqueo
//    los casos que la regla no permite. Confirmados sin regresión.
// 4. El borrador rechaza una base distinta y no se reaplica.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const production = JSON.parse(read('supabase/production-migrations.json')).applied
  .filter((f) => f !== '202611240000_production_public_schema.sql');
const branch = readdirSync(new URL('supabase/migrations/', root)).filter((f) => f.endsWith('.sql') && f > production.at(-1)).sort();
const draft = read('supabase/drafts/inferred_year_publication_rule.sql');
const ENGINE = "'public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure";

const name = `radarrisas-inferred-engine-${randomUUID().slice(0, 8)}`;
const docker = (args, input) => spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
const psqlRaw = (sql) => docker(['exec', '-i', name, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'postgres'], sql);
const psql = (sql) => { const r = psqlRaw(sql); if (r.status) throw new Error(r.stderr.slice(0, 3000)); return r.stdout.trim(); };

const VERIFIER = '99999999-0000-4000-8000-000000000001';
let seq = 0;
const uuid = () => `99999999-0000-4000-8${String(++seq).padStart(3, '0')}-${String(seq).padStart(12, '0')}`;

// Un caso = ficha + observación + vínculo + verificación + enlace, por los RPC reales.
function setupCase(c) {
  const id = uuid(), obsRun = uuid(), verRun = uuid();
  const url = `https://ticketplus.cl/events/case-${c.key}`;
  const comedian = `Caso ${c.key}`, show = `Show ${c.key}`;
  const date = `((now() at time zone 'America/Santiago')::date + ${c.offset})`;
  const eventDate = c.eventDate ?? date;
  const time = c.time ?? '20:00';
  const original = c.original ?? `jsonb_build_object('day',extract(day from ${date})::int,'month',extract(month from ${date})::int)`;
  const fields = `jsonb_build_object(
    'title',jsonb_build_object('value','${comedian} - ${show}','status','confirmed','provenance','fixture'),
    'comedy',jsonb_build_object('value','Stand Up','status','confirmed','provenance','fixture'),
    'venue',jsonb_build_object('value','Palermo Teatro Bar','status','confirmed','provenance','fixture'),
    'original_date',jsonb_build_object('value',(${original})::text,'status','${c.originalStatus ?? 'confirmed'}','provenance','fixture'),
    'original_time',jsonb_build_object('value','${c.originalTime ?? time}','status','confirmed','provenance','fixture')
    ${c.upcoming === false ? '' : `,'active_upcoming_listing',jsonb_build_object('value','specific_upcoming_performance','status','confirmed','evidence','cartelera oficial vigente','provenance','fixture')`})`;
  psql(`
    insert into public.event_candidates(id,comedian,show,event_date,event_time,venue,comuna,ticket_provider,source_url,ticket_url,source_namespace,source_record_id,source_event_date,source_event_time)
    values('${id}','${comedian}','${show}',${eventDate},'${time}','Palermo Teatro Bar','Providencia','Ticketplus','${url}','${url}','ticketplus','rec-${c.key}',${eventDate},'${time}');
    ${c.history ? `insert into public.events(slug,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,featured,sold_out,verified,availability_status)
      values('hist-${c.key}','${comedian}','${show} anterior',${eventDate} - interval '1 year','${time}','Palermo Teatro Bar','Providencia','Ticketplus','${url}-old','${url}-old',false,false,false,'unknown');` : ''}
    select set_config('request.jwt.claims','{"role":"radarrisas_automation"}',false);
    set role radarrisas_automation;
    select set_config('t.obs',(public.radarrisas_record_event_evidence_v1(jsonb_build_object('run_id','${obsRun}','observed_at',now(),'extractor_version','test-v1','source','Ticketplus','source_record_id','rec-${c.key}','origin_key','origin:v1:'||md5('${c.key}')||md5('${c.key}'),'source_url','${url}','ticket_url','${url}','normalized_date',(${eventDate})::text,'normalized_time','${time}','date_status','${c.status ?? 'inferred'}','year_inference_method','next_occurrence','evidence',jsonb_build_object('fields',${fields},'conflicts','[]'::jsonb)))->>'id'),false);
    select public.radarrisas_link_source_observation_v1(current_setting('t.obs')::uuid,'${id}');
    reset role;
    select set_config('request.jwt.claims','{"sub":"${VERIFIER}","role":"radarrisas_verifier"}',false);
    set role radarrisas_verifier;
    select set_config('t.ver',(public.radarrisas_record_source_verification_v1(jsonb_build_object('observation_id',current_setting('t.obs'),'run_id','${verRun}','checked_at',now(),'requested_url','${url}','fetched_url','${url}','verifier_version','test-v1','result','verified','attributes',jsonb_build_object('title','${comedian} - ${show}','venue','Palermo Teatro Bar','category','Stand Up','commune','Providencia','region','rm','event_date',(${eventDate})::text,'event_time','${time}','source_record_id','rec-${c.key}'),'conflicts','[]'::jsonb))->>'id'),false);
    select public.radarrisas_record_verified_ticket_link_v1(current_setting('t.ver')::uuid,'${url}');
    reset role;
    ${c.verifiedTime ? `update public.event_source_verifications set attributes=attributes||'{"event_time":"${c.verifiedTime}"}'::jsonb where id=current_setting('t.ver')::uuid;` : ''}
  `);
  return id;
}
const setMode = (mode) => psql(`update public.automatic_publishing_config set mode='${mode}',enabled=${mode !== 'MANUAL'},authorized_sources='${mode === 'MANUAL' ? '{}' : '{"Ticketplus":true}'}'::jsonb where singleton;`);
const closeEngine = () => setMode('MANUAL');
const publish = (id) => JSON.parse(psql(`select set_config('request.jwt.claims','{"sub":"${VERIFIER}","role":"radarrisas_verifier"}',false);
  set role radarrisas_verifier; select public.radarrisas_publish_verified_candidate_v1('${id}','${uuid()}')::text;`).split('\n').at(-1));

const results = [];
function expect(label, r, status, reason) {
  const ok = r.status === status && (!reason || r.reasons.includes(reason));
  results.push({ label, status: r.status, reasons: r.reasons, ok });
  if (!ok) throw new Error(`${label}: esperado ${status}${reason ? ` con ${reason}` : ''}, obtenido ${JSON.stringify(r)}`);
}

if (docker(['run', '-d', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'TZ=UTC', 'postgres:17-alpine']).status !== 0) throw new Error('docker');
try {
  for (let i = 0, ok = 0; ok < 3; i += 1) { if (i > 60) throw new Error('sin PostgreSQL'); ok = docker(['exec', name, 'pg_isready', '-U', 'postgres']).status === 0 ? ok + 1 : 0; spawnSync('sleep', ['0.5']); }
  psql(read('supabase/tests/fixtures/production-base.sql'));
  for (const f of [...production, ...branch]) psql(read(`supabase/migrations/${f}`));
  psql(`insert into auth.users(id) values('${VERIFIER}'); insert into private.radarrisas_verifier_principals(user_id,label) values('${VERIFIER}','synthetic');`);
  const baseMd5 = psql(`select md5(pg_get_functiondef(${ENGINE}))`);
  if (!draft.includes(`'${baseMd5}'`)) throw new Error(`el borrador no fija la base validada (${baseMd5})`);

  // 2. Antes del borrador: 013 es el único bloqueo de un inferido válido.
  const before = setupCase({ key: 'antes', offset: 10 });
  setMode('HYBRID');
  const r0 = publish(before);
  closeEngine();
  if (r0.status !== 'review' || JSON.stringify(r0.reasons) !== '["mvp_date_not_confirmed","informational_review"]' && JSON.stringify(r0.reasons) !== '["mvp_date_not_confirmed"]') throw new Error(`base: ${JSON.stringify(r0)}`);
  results.push({ label: 'base 013: inferido válido retenido', status: r0.status, reasons: r0.reasons, ok: true });

  // 3. Borrador: se niega con el motor abierto y se aplica cerrado.
  setMode('HYBRID');
  if (psqlRaw(draft).status === 0) throw new Error('el borrador se aplicó con el motor abierto');
  closeEngine();
  psql(draft);
  if (psqlRaw(draft).status === 0) throw new Error('el borrador se reaplicó sobre sí mismo');
  const acl = psql(`select has_function_privilege('anon',${ENGINE},'execute')::text||has_function_privilege('authenticated',${ENGINE},'execute')::text||has_function_privilege('radarrisas_automation',${ENGINE},'execute')::text||has_function_privilege('radarrisas_verifier',${ENGINE},'execute')::text||has_function_privilege('anon','public.radarrisas_next_occurrence_date_v1(integer,integer,timestamptz)','execute')::text`);
  if (acl !== 'falsefalsefalsetruefalse') throw new Error(`ACL: ${acl}`);
  if (psql("select mode||enabled::text||authorized_sources::text from public.automatic_publishing_config") !== 'MANUALfalse{}') throw new Error('configuración alterada');

  const cases = {
    hybrid: setupCase({ key: 'hybrid', offset: 11 }),
    extended: setupCase({ key: 'extended', offset: 12 }),
    far: setupCase({ key: 'far', offset: 250 }),
    confirmed: setupCase({ key: 'confirmed', offset: 13, status: 'confirmed' }),
    wrongYear: setupCase({ key: 'wrongyear', offset: 14, eventDate: `((now() at time zone 'America/Santiago')::date + 14 + interval '1 year')::date` }),
    withYear: setupCase({ key: 'withyear', offset: 15, original: `jsonb_build_object('day',extract(day from ((now() at time zone 'America/Santiago')::date + 15))::int,'month',extract(month from ((now() at time zone 'America/Santiago')::date + 15))::int,'year',2026)` }),
    unconfirmed: setupCase({ key: 'unconfirmed', offset: 16, originalStatus: 'inferred' }),
    timeConflict: setupCase({ key: 'timeconflict', offset: 17, originalTime: '21:00' }),
    verifiedTime: setupCase({ key: 'verifiedtime', offset: 18, verifiedTime: '22:00' }),
    history: setupCase({ key: 'history', offset: 19, history: true }),
    noUpcoming: setupCase({ key: 'noupcoming', offset: 20, upcoming: false }),
    manual: setupCase({ key: 'manual', offset: 21 }),
  };
  expect('motor cerrado (MANUAL, deshabilitado) bloquea', publish(cases.manual), 'blocked', 'disabled');
  setMode('HYBRID');
  expect('HYBRID publica año inferido', publish(cases.hybrid), 'published');
  expect('HYBRID publica año inferido a 250 días (sin horizonte 180)', publish(cases.far), 'published');
  expect('HYBRID publica fecha confirmada (sin regresión)', publish(cases.confirmed), 'published');
  expect('año distinto de la próxima ocurrencia', publish(cases.wrongYear), 'review', 'inferred_date_not_next_occurrence');
  expect('fecha original con año declarada inferida', publish(cases.withYear), 'review', 'inferred_date_not_next_occurrence');
  expect('día/mes original no confirmado', publish(cases.unconfirmed), 'review', 'inferred_date_not_next_occurrence');
  expect('hora original contradictoria', publish(cases.timeConflict), 'review', 'inferred_date_not_next_occurrence');
  expect('verificación con otra hora', publish(cases.verifiedTime), 'review', 'verified_day_month_time_unconfirmed');
  expect('protección histórica del año inferido', publish(cases.history), 'review', 'source_history_ambiguous');
  expect('sin evidencia de función anunciada (botón genérico)', publish(cases.noUpcoming), 'review', 'informational_review');
  setMode('EXTENDED');
  expect('EXTENDED publica año inferido sin evidencia del año', publish(cases.extended), 'published');
  closeEngine();
  if (psql("select count(*) from public.events where comedian in ('Caso hybrid','Caso far','Caso confirmed','Caso extended') and verified and availability_status='unknown'") !== '4') throw new Error('publicaciones inesperadas');
  if (psql("select count(*) from public.events where comedian like 'Caso %' and verified") !== '4') throw new Error('se publicó un caso no permitido');
  console.log(JSON.stringify({ network: 'none', baseMd5, migrations: production.length + branch.length, cases: results.length, results: results.map(({ label, status, reasons }) => ({ label, status, reasons })) }, null, 1));
} finally {
  docker(['rm', '-f', name]);
}
