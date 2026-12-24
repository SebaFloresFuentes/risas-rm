const project='stckxqupsgcaifpwpshv',base=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_PUBLISHABLE_KEY;
const principals=[['admin',process.env.SUPABASE_STAGING_ADMIN_EMAIL,process.env.SUPABASE_STAGING_ADMIN_PASSWORD,'authenticated'],['ingest',process.env.SUPABASE_AUTOMATION_EMAIL,process.env.SUPABASE_AUTOMATION_PASSWORD,'radarrisas_automation'],['verifier',process.env.SUPABASE_VERIFIER_EMAIL,process.env.SUPABASE_VERIFIER_PASSWORD,'radarrisas_verifier']];
if(process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || process.env.RADARRISAS_C1_AUTH_TEST!=='true' || base!==`https://${project}.supabase.co` || !key || process.env.SUPABASE_SERVICE_ROLE_KEY || principals.some(([,email,password])=>!email||!password))throw new Error('Destino o identidades inválidas');
async function post(path,body,token){const r=await fetch(base+path,{method:'POST',redirect:'error',headers:{apikey:key,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});return {status:r.status,data:await r.json()};}
const sessions={};
for(const [name,email,password,role] of principals){const r=await post('/auth/v1/token?grant_type=password',{email,password});if(r.status!==200||!r.data.access_token)throw new Error(`Autenticación fallida: ${name}`);const t=r.data.access_token,c=JSON.parse(Buffer.from(t.split('.')[1],'base64url'));if(c.role!==role)throw new Error(`Rol incorrecto: ${name}`);sessions[name]=t;}
const candidate='dedf23e3-a0cf-415b-b840-553ad3b93ec1';
const calls=[['update','radarrisas_admin_update_config_v1',{p_expected_revision:1,p_mode:'MANUAL',p_enabled:false,p_policy_version:'a2-v1',p_sources:{}}],['stop','radarrisas_admin_emergency_stop_v1',{}],['diagnose','radarrisas_admin_diagnose_v1',{p_candidate_id:candidate,p_mode:'HYBRID'}]];
const denied={};
for(const name of ['anon','ingest','verifier'])for(const [label,rpc,body] of calls){const r=await post(`/rest/v1/rpc/${rpc}`,body,sessions[name]);if(r.status<400)throw new Error(`Acceso indebido: ${name}/${label}`);denied[`${name}/${label}`]=r.status;}
const allowed=await post('/rest/v1/rpc/radarrisas_admin_diagnose_v1',{p_candidate_id:candidate,p_mode:'HYBRID'},sessions.admin);
if(allowed.status!==200 || !['blocked','review','eligible'].includes(allowed.data?.evaluation?.classification))throw new Error('Diagnóstico administrativo falló');
const manipulated=await post('/rest/v1/rpc/radarrisas_admin_diagnose_v1',{p_candidate_id:candidate,p_mode:'INVALID'},sessions.admin);
if(manipulated.status<400)throw new Error('Modo inválido aceptado');
console.log(JSON.stringify({project,denied,adminDiagnostic:allowed.data.evaluation.classification,invalidModeRejected:manipulated.status}));
