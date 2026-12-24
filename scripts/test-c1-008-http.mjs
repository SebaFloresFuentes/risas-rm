import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const project='stckxqupsgcaifpwpshv',base=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_PUBLISHABLE_KEY,email=process.env.SUPABASE_STAGING_ADMIN_EMAIL,password=process.env.SUPABASE_STAGING_ADMIN_PASSWORD,artifact=process.env.RADARRISAS_C1_HTTP_ARTIFACT;
if(process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || process.env.RADARRISAS_C1_HTTP_TEST!=='true' || base!==`https://${project}.supabase.co` || !key || !email || !password || process.env.SUPABASE_SERVICE_ROLE_KEY || !/^\/Users\/[^/]+\/Library\/Application Support\/RadarRisas\/Staging Backups\/c1-008-before-[A-Za-z0-9]+\/http-results\.json$/.test(artifact??''))throw new Error('Destino o credenciales inválidos');
async function request(path,{token,body,signal}={}){const start=Date.now();const r=await fetch(base+path,{method:body?'POST':'GET',redirect:'error',headers:{apikey:key,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:signal??AbortSignal.timeout(15000)});return {status:r.status,body:await r.json(),durationMs:Date.now()-start};}
async function login(){const r=await request('/auth/v1/token?grant_type=password',{body:{email,password}});if(r.status!==200||!r.body.access_token)throw new Error('Autenticación rechazada');const token=r.body.access_token,claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));if(claims.role!=='authenticated'||!claims.session_id)throw new Error('Rol no administrativo');return {token,sessionId:claims.session_id};}
const a=await login(),b=await login();if(a.sessionId===b.sessionId)throw new Error('Las sesiones no son independientes');
async function config(token){const r=await request('/rest/v1/automatic_publishing_config?select=mode,enabled,authorized_sources,revision,policy_version&singleton=eq.true',{token});const c=r.body?.[0];if(r.status!==200||!c||c.mode!=='MANUAL'||c.enabled!==false||Object.keys(c.authorized_sources??{}).length!==0||c.policy_version!=='a2-v1')throw new Error('Configuración insegura o ilegible');return c;}
const payload=revision=>({p_expected_revision:revision,p_mode:'MANUAL',p_enabled:false,p_policy_version:'a2-v1',p_sources:{}});
const update=(token,revision,signal)=>request('/rest/v1/rpc/radarrisas_admin_update_config_v1',{token,body:payload(revision),signal});
const report={project,sessionsIndependent:true,startedAt:new Date().toISOString(),tests:[]};
async function save(){await writeFile(artifact,JSON.stringify(report,null,2)+'\n',{mode:0o600});}
await save();
let c=await config(a.token);const first=await update(a.token,c.revision);if(first.status!==200||Number(first.body)!==c.revision+1)throw new Error('Actualización vigente falló');let after=await config(b.token);if(after.revision!==c.revision+1)throw new Error('Revisión no confirmada');report.tests.push({scenario:'current',before:c.revision,response:first,after:after.revision});await save();
const stale=await update(b.token,c.revision);if(stale.status!==409||stale.body?.code!=='PT409'||(await config(a.token)).revision!==after.revision)throw new Error('Conflicto HTTP inesperado');report.tests.push({scenario:'stale',before:c.revision,response:stale,after:after.revision});await save();
for(let i=0;i<3;i++){
 c=await config(a.token);const [left,right]=await Promise.all([update(a.token,c.revision),update(b.token,c.revision)]);after=await config(a.token);
 if([left,right].filter(x=>x.status===200).length!==1||[left,right].filter(x=>x.status===409&&x.body?.code==='PT409').length!==1||after.revision!==c.revision+1)throw new Error('Carrera HTTP incorrecta');
 report.tests.push({scenario:'concurrent',iteration:i+1,before:c.revision,responses:[left,right],after:after.revision});await save();
}
c=await config(a.token);const winner=await update(b.token,c.revision);if(winner.status!==200)throw new Error('No se pudo simular cambio entre lectura y guardado');const late=await update(a.token,c.revision);after=await config(a.token);if(late.status!==409||late.body?.code!=='PT409'||after.revision!==c.revision+1)throw new Error('Carrera posterior a lectura no rechazada');report.tests.push({scenario:'after_precheck',before:c.revision,winner,late,after:after.revision});await save();
const stop=await request('/rest/v1/rpc/radarrisas_admin_emergency_stop_v1',{token:a.token,body:{}});const stopped=await config(b.token);if(stop.status!==200||stopped.revision!==after.revision+1)throw new Error('Apagado no confirmado');report.tests.push({scenario:'emergency_stale_view',staleRevision:c.revision,response:stop,after:stopped.revision});await save();
// An interrupted HTTP response is not proof of cancellation. Do not repeat it.
c=await config(a.token);const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30);let interrupted;
try{interrupted={kind:'response',response:await update(a.token,c.revision,controller.signal)};}catch(error){if(error.name!=='AbortError')throw error;interrupted={kind:'client_abort'};}finally{clearTimeout(timer);}
await delay(1500);const observed=await config(b.token);await delay(500);const confirmed=await config(b.token);
if(observed.revision!==confirmed.revision || ![c.revision,c.revision+1].includes(confirmed.revision))throw new Error('Resultado interrumpido no estabilizado');
report.tests.push({scenario:'interrupted',before:c.revision,interrupted,firstRead:observed.revision,confirmedRead:confirmed.revision,repeated:false});report.finishedAt=new Date().toISOString();await save();
console.log(JSON.stringify({project,tests:report.tests.length,concurrentRuns:3,interruption:interrupted.kind,finalRevision:confirmed.revision,artifact}));
