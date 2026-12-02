'use strict';
const T=require('../core.js');
const crypto=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {request}=require('./run.cjs');
const {resolvePeriod}=require('./logic.cjs');
const BASE='https://www.trijay.com.br/helpdesk/apirest.php';
const SB='https://ibakqnucwpdmzbwuaczz.supabase.co';
const escape=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function plain(value) {
 let s=String(value||'');
 for(let i=0;i<5;i++)s=s.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&nbsp;/g,' ').replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(+n));
 return s.replace(/\s+/g,' ').trim();
}
function glpiPlan(document,period) {
 const db=T.validateBackup(document),groups=new Map();
 for(const e of db.entries.filter(e=>e.date>=period.from&&e.date<=period.to&&['sent','glpi'].includes(e.status)).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)||a.id.localeCompare(b.id))){
  if(!/\bGLPI\b/i.test(e.activity))continue;
  const ids=[...e.activity.matchAll(/\bGLPI\s*[-:#(]?\s*(\d+)\b/gi)].map(m=>Number(m[1]));
  if(!ids.length||new Set(ids).size!==1||!Number.isSafeInteger(ids[0])||ids[0]<=0)throw Error('Há título GLPI sem um único número válido. Revise o aplicativo.');
  const id=`glpi:${ids[0]}:${e.date}`,p=db.projects.find(p=>p.id===e.projectId);
  if(!groups.has(id))groups.set(id,{id,ticketId:ids[0],date:e.date,start:e.start,project:`GLPI ${ids[0]}`,entries:[],texts:[],minutes:0});
  const g=groups.get(id);g.entries.push(e);g.texts.push(T.description(e,p));g.minutes+=T.duration(e.start,e.end,e.nextDay);
 }
 return [...groups.values()].map(g=>({...g,notes:g.texts.join('\n'),fingerprint:crypto.createHash('sha256').update(JSON.stringify([g.ticketId,g.date,g.entries])).digest('hex')}));
}
function matchingTask(task,group,author) {
 return Number(task.tickets_id)===group.ticketId&&String(task.date).slice(0,10)===group.date&&Number(task.users_id)===author&&Number(task.actiontime)===group.minutes*60&&plain(task.content)===plain(group.texts.map(escape).join('<br>'));
}
async function glpiRequest(route,{headers={},method='GET',data,allowCreate=false}={}) {
 const reads=/^\/(?:initSession|killSession|getFullSession|getMyProfiles|getMyEntities\?is_recursive=true|getActiveEntities|Ticket\/\d+(?:\/TicketTask\?range=\d+-\d+)?|TicketTask\/\d+)$/;
 const context=method==='POST'&&((route==='/changeActiveEntities'&&Object.keys(data||{}).length===2&&data.is_recursive===true&&(data.entities_id==='all'||(Number.isSafeInteger(data.entities_id)&&data.entities_id>=0)))||(route==='/changeActiveProfile'&&Number.isSafeInteger(data?.profiles_id)&&data.profiles_id>0&&Object.keys(data).length===1));
 const update=method==='PUT'&&/^\/TicketTask\/\d+$/.test(route)&&allowCreate&&Number(route.split('/').pop())===data?.input?.id;
 if(!(method==='GET'&&reads.test(route))&&!context&&!update&&!(method==='POST'&&route==='/TicketTask'&&allowCreate))throw Error('Operação GLPI fora do escopo autorizado.');
 let response;
 try{response=await fetch(BASE+route,{method,headers:{Accept:'application/json','Content-Type':'application/json',...headers},body:data?JSON.stringify(data):undefined,redirect:'error',signal:AbortSignal.timeout(45000)});}catch{throw Error('Falha de conexão com o GLPI; confira a tarefa antes de repetir.');}
 if(!response.ok){
  let code='';try{const problem=await response.json();if(Array.isArray(problem)&&/^ERROR_[A-Z0-9_]{1,80}$/.test(problem[0]))code=problem[0];}catch{}
  // Only a GLPI error identifier, never response text or credentials, goes to public logs.
  if(code)console.error('Código de recusa GLPI: '+code);
  throw Error(`GLPI recusou a operação (HTTP ${response.status})${code?' - '+code:''}.`);
 }
 let body;try{body=await response.json();}catch{throw Error('Resposta GLPI inválida.');}
 return {body,range:response.headers.get('content-range')};
}
async function history(ticketId,api) {
 const all=[],seen=new Set();let offset=0;
 for(let page=0;page<100;page++){
  const {body,range}=await api(`/Ticket/${ticketId}/TicketTask?range=${offset}-${offset+199}`);
  if(!Array.isArray(body))throw Error('Histórico GLPI não pôde ser confirmado.');
  for(const task of body){if(!Number.isInteger(task.id)||seen.has(task.id)||Number(task.tickets_id)!==ticketId)throw Error('Histórico GLPI incompleto ou inconsistente.');seen.add(task.id);all.push(task);}
  if(!body.length)return all;
  const match=/^(\d+)-(\d+)\/(\d+)$/.exec(range||'');
  if(!match||Number(match[1])!==offset||Number(match[2])-offset+1!==body.length)throw Error('Paginação do histórico GLPI sem confirmação.');
  offset=Number(match[2])+1;if(offset>=Number(match[3]))return all;
 }
 throw Error('Histórico GLPI excede o limite de leitura segura.');
}
async function runGlpi({env=process.env,now=new Date(),call=request,glpiCall=glpiRequest,report=()=>{},log=console.log}={}) {
 const secret=env.SUPABASE_SECRET_KEY?.trim(),app=env.GLPI_TASK_APP_TOKEN?.trim(),user=env.GLPI_TASK_USER_TOKEN?.trim();
 if(!secret||!user)throw Error('Cadastre SUPABASE_SECRET_KEY e um token pessoal GLPI válido no GitHub.');
 const dry=env.DRY_RUN!=='false',period=resolvePeriod(env,now);
 const authHeaders={apikey:secret,...(secret.startsWith('eyJ')?{Authorization:'Bearer '+secret}:{})};
 const sb=(r,o={})=>call(SB,'/rest/v1/'+r,{...o,headers:{...authHeaders,...o.headers}});
 const work=await sb('rpc/get_automation_workspace',{method:'POST',data:{p_email:'valdemir.franca@trijay.tech'}});
 if(!Array.isArray(work)||work.length!==1)throw Error('Não foi possível localizar uma única conta no aplicativo.');
 const workspace=work[0],plan=glpiPlan(workspace.document,period);
 const markGlpi=async group=>{
  const rows=await sb('rpc/get_automation_workspace',{method:'POST',data:{p_email:'valdemir.franca@trijay.tech'}}),current=rows?.[0];
  if(!current||!Number.isSafeInteger(Number(current.revision))||!isDeepStrictEqual(current.document.projects,workspace.document.projects))throw Error('Os dados mudaram antes da atualização do status GLPI.');
  for(const expected of group.entries){const entry=current.document.entries.find(e=>e.id===expected.id);if(!isDeepStrictEqual(entry,expected))throw Error('O apontamento mudou antes da atualização do status GLPI.');}
  if(group.entries.every(e=>e.status==='glpi'))return;
  const ids=new Set(group.entries.map(e=>e.id)),document={...current.document,entries:current.document.entries.map(e=>ids.has(e.id)?{...e,status:'glpi',updatedAt:new Date().toISOString()}:e)};
  const changed=await sb(`timesheet_workspaces?owner_id=eq.${workspace.owner_id}&revision=eq.${current.revision}&select=revision`,{method:'PATCH',headers:{Prefer:'return=representation'},data:{document,revision:Number(current.revision)+1,updated_at:new Date().toISOString()}});
  if(!Array.isArray(changed)||changed.length!==1)throw Error('GLPI confirmado, mas o status mudou em outra sessão. Atualize o aplicativo.');
 };
 report({type:'start',period,dry,items:plan.map(g=>({id:g.id,date:g.date,project:g.project,notes:g.notes,minutes:g.minutes,state:'pending'}))});
 log(`Grupos GLPI no período: ${plan.length}. Modo: ${dry?'conferência':'cadastro'}.`);
 if(!plan.length)return;
 let session;
 const headers=app?{'App-Token':app}:{};
 try {
  const login=await glpiCall('/initSession',{headers:{...headers,Authorization:'user_token '+user}});session=login.body?.session_token;
  if(typeof session!=='string'||!session)throw Error('Não foi possível abrir sessão no GLPI.');
  const api=async(route,o={})=>{try{return await glpiCall(route,{...o,headers:{...headers,'Session-Token':session},allowCreate:!dry});}catch(e){log('Etapa GLPI recusada: '+(o.method||'GET')+' '+route);throw e;}};
  const profiles=(await api('/getMyProfiles')).body?.myprofiles;
  const technician=Array.isArray(profiles)?profiles.filter(p=>p.name==='Technician'):[];
  if(technician.length!==1||!Number.isSafeInteger(Number(technician[0].id)))throw Error('Não foi possível localizar um único perfil Technician já autorizado para sua conta.');
  await api('/changeActiveProfile',{method:'POST',data:{profiles_id:Number(technician[0].id)}});
  const authorized=(await api('/getMyEntities?is_recursive=true')).body?.myentities;
  if(!Array.isArray(authorized)||!authorized.length)throw Error('Não foi possível confirmar as entidades autorizadas para sua conta.');
  const entityIds=[...new Set(authorized.map(e=>Number(e.id)))];
  if(entityIds.some(id=>!Number.isSafeInteger(id)||id<0)||entityIds.length>100)throw Error('Lista de entidades autorizadas inválida.');
  log('Entidades autorizadas no perfil Technician: '+entityIds.join(', '));
  // Select only entities already granted to this account, within this API session.
  await api('/changeActiveEntities',{method:'POST',data:{entities_id:'all',is_recursive:true}});
  const profile=(await api('/getFullSession')).body?.session;
  const author=Number(profile?.glpiID);
  if(!Number.isSafeInteger(author)||author<=0)throw Error('Não foi possível confirmar o usuário autor da sessão GLPI.');
  if(profile?.glpiname!=='valdemir.franca')throw Error('O token não pertence ao usuário valdemir.franca; nenhuma tarefa será criada.');
  if(profile?.glpiactiveprofile?.name!=='Technician')throw Error('A sessão GLPI não confirmou o perfil Technician.');
  log('Conta GLPI confirmada: valdemir.franca; perfil Technician.');
  log('Contexto GLPI: '+JSON.stringify({profileId:profile.glpiactiveprofile.id,ticket:profile.glpiactiveprofile.ticket,task:profile.glpiactiveprofile.task,entities:profile.glpiactiveentities}));
  if(!(Number(profile?.glpiactiveprofile?.task)&8192))throw Error('O perfil GLPI não permite conferir todo o histórico, incluindo tarefas privadas.');
  if(!dry&&!(Number(profile?.glpiactiveprofile?.task)&4096))throw Error('O perfil GLPI não permite criar tarefas neste fluxo.');
  let failed=0;
  for(const group of plan){
   try {
    let ticket,accessError;
    for(const entityId of entityIds){
     await api('/changeActiveEntities',{method:'POST',data:{entities_id:entityId,is_recursive:true}});
     try{ticket=(await api(`/Ticket/${group.ticketId}`)).body;break;}catch(e){if(!e.message.includes('ERROR_RIGHT_MISSING'))throw e;accessError=e;}
    }
    if(!ticket)throw accessError||Error('Chamado não acessível nas entidades autorizadas.');
    if(Number(ticket?.id)!==group.ticketId||ticket.is_deleted)throw Error('Chamado GLPI não localizado ou excluído.');
    let tasks=await history(group.ticketId,api);
    const sameDay=tasks.filter(t=>String(t.date).slice(0,10)===group.date);
    report({type:'item',id:group.id,history:sameDay.map(t=>({taskId:t.id,ownAuthor:Number(t.users_id)===author,minutes:Number(t.actiontime)/60,sameText:plain(t.content)===plain(group.texts.map(escape).join('<br>')),matches:matchingTask(t,group,author)}))});
    const existing=tasks.filter(t=>matchingTask(t,group,author));
    if(existing.length){if(!dry)await markGlpi(group);report({type:'item',id:group.id,state:'skipped',taskIds:existing.map(t=>t.id)});continue;}
    const receipts=await sb(`timesheet_automation_receipts?owner_id=eq.${workspace.owner_id}&entry_id=eq.${encodeURIComponent(group.id)}&select=entry_id,fingerprint,state`);
    if(!Array.isArray(receipts))throw Error('Não foi possível conferir as tentativas anteriores.');
    // Only extend our previously confirmed task when its exact old content and
    // duration still match entries already marked GLPI, preserving other tasks.
    const prior={...group,entries:group.entries.filter(e=>e.status==='glpi'),texts:group.texts.filter((_,i)=>group.entries[i].status==='glpi')};
    prior.minutes=prior.entries.reduce((sum,e)=>sum+T.duration(e.start,e.end,e.nextDay),0);
    const candidates=prior.entries.length?tasks.filter(t=>matchingTask(t,prior,author)):[];
    const extending=receipts.length===1&&receipts[0].state==='confirmed'&&prior.entries.length>0&&prior.entries.length<group.entries.length&&candidates.length===1;
    if(receipts.length&&!extending)throw Error('Há tentativa GLPI anterior sem correspondência exata; revisão manual necessária.');
    if(prior.entries.length&&!extending)throw Error('Não foi possível confirmar uma única tarefa anterior para complementar.');
    if(dry)continue;
    if(Number(ticket.status)===6)throw Error('Chamado fechado: tarefa não cadastrada.');
    const fresh=await sb('rpc/get_automation_workspace',{method:'POST',data:{p_email:'valdemir.franca@trijay.tech'}});
    const current=glpiPlan(fresh[0]?.document,period).find(g=>g.id===group.id);
    if(!isDeepStrictEqual(current,group))throw Error('O apontamento mudou durante a execução.');
    tasks=await history(group.ticketId,api);
    if(tasks.some(t=>matchingTask(t,group,author))){await markGlpi(group);report({type:'item',id:group.id,state:'skipped'});continue;}
    if(extending&&!tasks.some(t=>t.id===candidates[0].id&&matchingTask(t,prior,author)))throw Error('A tarefa anterior mudou antes da complementação.');
    if(extending)await sb(`timesheet_automation_receipts?owner_id=eq.${workspace.owner_id}&entry_id=eq.${encodeURIComponent(group.id)}`,{method:'PATCH',data:{fingerprint:group.fingerprint,state:'uncertain'}});
    else await sb('timesheet_automation_receipts',{method:'POST',data:{owner_id:workspace.owner_id,entry_id:group.id,fingerprint:group.fingerprint,state:'uncertain'}});
    report({type:'item',id:group.id,state:'unconfirmed'});
    const input={tickets_id:group.ticketId,content:'<p>'+group.texts.map(escape).join('<br>')+'</p>',actiontime:group.minutes*60,date:group.date+' '+group.start+':00',state:2,is_private:0};
    let taskId;
    if(extending){taskId=candidates[0].id;await api(`/TicketTask/${taskId}`,{method:'PUT',data:{input:{id:taskId,...input}}});}
    else {const added=await api('/TicketTask',{method:'POST',data:{input}});taskId=added.body?.id;if(!Number.isInteger(taskId))throw Error('GLPI não confirmou o identificador da tarefa criada.');}
    const saved=(await api(`/TicketTask/${taskId}`)).body;
    if(Number(saved?.users_id)!==author||Number(saved?.tickets_id)!==group.ticketId||String(saved.date).slice(0,10)!==group.date||Number(saved.actiontime)!==group.minutes*60||Number(saved.state)!==2||plain(saved.content)!==plain(group.texts.map(escape).join('<br>')))throw Error('A tarefa GLPI não foi confirmada com autor, data, texto e duração esperados.');
    report({type:'item',id:group.id,state:'confirmed'});
    await markGlpi(group);
    await sb(`timesheet_automation_receipts?owner_id=eq.${workspace.owner_id}&entry_id=eq.${encodeURIComponent(group.id)}`,{method:'PATCH',data:{state:'confirmed'}});
    report({type:'item',id:group.id,state:'complete',taskId,updatedTask:extending});
   }catch(e){failed++;report({type:'item',id:group.id,error:e.message});}
  }
  if(failed)throw Error(`${failed} grupo(s) GLPI com pendências. Consulte os detalhes do relatório.`);
  log('Conferência GLPI concluída; resultados detalhados no relatório privado.');
 }finally{if(session)await glpiCall('/killSession',{headers:{...headers,'Session-Token':session}}).catch(()=>log('A sessão GLPI não confirmou o encerramento.'));}
}
module.exports={runGlpi,glpiPlan,history,glpiRequest,plain,matchingTask};
if(require.main===module)require('./execute.cjs').execute({worker:runGlpi});
