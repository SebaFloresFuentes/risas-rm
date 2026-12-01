import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// Read a protected, pre-test pg_dump COPY section; never print candidate data.
const backup=process.argv[2];
if (!backup || !backup.includes('/RadarRisas/Staging Backups/') || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!=='stckxqupsgcaifpwpshv') throw new Error('Se requiere respaldo privado y destino staging explícito');
const fields=['id','comedian','show','event_date','event_time','venue','venue_address','comuna','price_from','ticket_provider','ticket_url','source_url','review_status','editorial_notes','published_event_id'];
const source=readFileSync(backup,'utf8');
const match=source.match(/COPY "public"\."event_candidates" \(([^\n]+)\) FROM stdin;\n([\s\S]*?)\n\\\./);
if (!match) throw new Error('Respaldo sin sección de candidatos');
const columns=[...match[1].matchAll(/"([^"]+)"/g)].map(x=>x[1]);
const unescapeCopy=s=>s==='\\N'?null:s.replace(/\\([\\btnrfv])/g,(_,c)=>({'\\':'\\',b:'\b',t:'\t',n:'\n',r:'\r',f:'\f',v:'\v'})[c]);
const all=match[2].split('\n').map(line=>Object.fromEntries(line.split('\t').map((v,i)=>[columns[i],unescapeCopy(v)])));
const providers=new Set(['Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar','Ticketplus','PuntoTicket']);
const cohort=all.filter(x=>x.review_status==='pending' && providers.has(x.ticket_provider) && x.created_at<'2026-11-29 23:19:13');
if(cohort.length!==178) throw new Error(`Cohorte histórica inesperada: ${cohort.length}`);
const ids=cohort.map(x=>`'${x.id}'`).join(',');
const select=fields.map(f=>`${f}::text as ${f}`).join(',');
const sql=`select ${select} from public.event_candidates where id in (${ids}) order by id`;
const output=execFileSync('supabase',['db','query','--remote=stckxqupsgcaifpwpshv','--read-only',sql],{encoding:'utf8',maxBuffer:4*1024*1024});
const current=JSON.parse(output.slice(output.indexOf('{'))).rows;
const byId=new Map(current.map(x=>[x.id,x]));
const changed={};let missing=0;
for(const previous of cohort){const now=byId.get(previous.id);if(!now){missing++;continue;}for(const field of fields){if(previous[field]!==now[field])changed[field]=(changed[field]??0)+1;}}
const canonical=cohort.map(x=>byId.get(x.id)).filter(Boolean).map(x=>fields.map(k=>x[k])).sort((a,b)=>a[0].localeCompare(b[0]));
const fingerprint=createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
console.log(JSON.stringify({historical:cohort.length,current:current.length,missing,changedFields:changed,currentEditorialSha256:fingerprint,fields}));
