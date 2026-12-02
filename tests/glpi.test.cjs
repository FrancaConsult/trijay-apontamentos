const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../core.js');
const {glpiPlan,runGlpi,history,glpiRequest}=require('../automation/glpi.cjs');
function fixture({exists=false,taskOverrides={},timeout=false,previous=false,previousConfirmed=false,dry=false,privateAccess=true,wrongSaved=false}={}) {
 const entries=[{id:'one',projectId:'project-2',date:'2026-11-16',start:'09:00',end:'10:00',nextDay:false,activity:'Chamado GLPI 1234',status:'sent',updatedAt:null},{id:'two',projectId:'project-2',date:'2026-11-16',start:'11:00',end:'11:30',nextDay:false,activity:'GLPI (1234) - testes',status:'sent',updatedAt:null}];
 const document=T.validateBackup({schemaVersion:1,projects:T.seed(),entries}),operations=[],tasks=exists?[{id:1,tickets_id:1234,users_id:281,date:'2026-11-16 08:00:00',content:glpiPlan(document,{from:'2026-11-16',to:'2026-11-16'})[0].notes,actiontime:5400,...taskOverrides}]:[];
 const call=async(base,route,o={})=>{operations.push({route,...o});if(route.includes('get_automation_workspace'))return [{owner_id:'owner',revision:1,document}];if(route.startsWith('/rest/v1/timesheet_workspaces?'))return [{revision:2}];if(route.includes('timesheet_automation_receipts'))return o.method?null:previousConfirmed?[{state:'confirmed'}]:previous?[{state:'uncertain'}]:[];throw Error('Consulta inesperada');};
 const glpiCall=async(route,o={})=>{
  operations.push({route,...o});
  if(route==='/initSession')return {body:{session_token:'test-session'}};
  if(route==='/getMyProfiles')return {body:{myprofiles:[{id:6,name:'Technician'}]}};
  if(route==='/getMyEntities?is_recursive=true')return {body:{myentities:[{id:2},{id:3}]}};
  if(route==='/changeActiveProfile')return {body:true};
  if(route==='/changeActiveEntities')return {body:true};
  if(route==='/getFullSession')return {body:{session:{glpiID:281,glpiname:'valdemir.franca',glpiactiveprofile:{id:6,name:'Technician',task:4096+(privateAccess?8192:0)}}}};
  if(route==='/killSession')return {body:true};
  if(route==='/Ticket/1234')return {body:{id:1234,status:2,is_deleted:0}};
  if(route.startsWith('/Ticket/1234/TicketTask?'))return {body:[...tasks],range:tasks.length?`0-${tasks.length-1}/${tasks.length}`:null};
  if(route==='/TicketTask') {tasks.push({id:20,...o.data.input});if(timeout)throw Error('Falha simulada');return {body:{id:20}};}
  if(route==='/TicketTask/1'&&o.method==='PUT'){Object.assign(tasks[0],o.data.input);return {body:[{id:1}]};}
  if(route==='/TicketTask/1')return {body:tasks[0]};
  if(route==='/TicketTask/20')return {body:{...tasks.at(-1),users_id:281,...(wrongSaved?{actiontime:1}:{})}};
  throw Error('Endpoint inesperado');
 };
 const events=[];
 return {document,operations,events,tasks,options:{env:{SUPABASE_SECRET_KEY:'test-secret',GLPI_TASK_APP_TOKEN:'test-app',GLPI_TASK_USER_TOKEN:'test-user',DRY_RUN:dry?'true':'false',MANUAL_FROM:'2026-11-16'},call,glpiCall,report:e=>events.push(e),log:()=>{}}};
}
test('agrupa por número GLPI e data, soma todas as horas e preserva os textos',()=>{
 const f=fixture(),p=glpiPlan(f.document,{from:'2026-11-16',to:'2026-11-16'});assert.equal(p.length,1);assert.equal(p[0].minutes,90);assert.match(p[0].notes,/Chamado GLPI 1234/);assert.match(p[0].notes,/GLPI \(1234\) - testes/);
 f.document.entries[0].activity='GLPI 1234 e GLPI 5678';assert.throws(()=>glpiPlan(f.document,{from:'2026-11-16',to:'2026-11-16'}),/único número/);
});
test('mesmo chamado, data, autor, texto e duração impede novo cadastro',async()=>{
 const f=fixture({exists:true});await runGlpi(f.options);assert(!f.operations.some(o=>o.method==='POST'&&o.route==='/TicketTask'));assert(f.events.some(e=>e.state==='skipped'));
});
test('tarefas de outro usuário ou com texto, duração ou data diferentes não bloqueiam cadastro',async()=>{
 for(const taskOverrides of [{users_id:999},{content:'Outra atividade'},{actiontime:60},{date:'2026-11-15 09:00:00'}]){
  const f=fixture({exists:true,taskOverrides});await runGlpi(f.options);assert.equal(f.operations.filter(o=>o.method==='POST'&&o.route==='/TicketTask').length,1);assert(f.events.some(e=>e.state==='complete'));
 }
});
test('cria uma tarefa Feito com duração em segundos, sem marcar o Tech Pro',async()=>{
 const f=fixture();await runGlpi(f.options);const writes=f.operations.filter(o=>o.method==='POST'&&o.route==='/TicketTask');assert.equal(writes.length,1);assert.equal(writes[0].data.input.actiontime,5400);assert.equal(writes[0].data.input.state,2);assert.equal(writes[0].data.input.date,'2026-11-16 09:00:00');assert(f.events.some(e=>e.state==='complete'));assert(!f.operations.some(o=>o.route.includes('mark_timesheet_sent')));
});
test('conferência não grava recibos ou tarefas',async()=>{
 const f=fixture({dry:true});await runGlpi(f.options);assert(!f.operations.some(o=>o.method==='POST'&&!o.route.includes('get_automation_workspace')&&!['/changeActiveEntities','/changeActiveProfile'].includes(o.route)));assert(f.operations.findIndex(o=>o.route==='/changeActiveEntities')<f.operations.findIndex(o=>o.route==='/Ticket/1234'));
});
test('falha de resposta ou confirmação incorreta nunca repete nem declara sucesso',async()=>{
 for(const opts of [{timeout:true},{wrongSaved:true}]){const f=fixture(opts);await assert.rejects(runGlpi(f.options),/pendências/);assert.equal(f.operations.filter(o=>o.route==='/TicketTask').length,1);assert(!f.events.some(e=>e.state==='complete'));assert(f.operations.some(o=>o.route==='/killSession'));}
});
test('recibo incerto e histórico privado inacessível bloqueiam criação',async()=>{
 for(const opts of [{previous:true},{privateAccess:false}]){const f=fixture(opts);await assert.rejects(runGlpi(f.options),/pendências|privadas/);assert(!f.operations.some(o=>o.route==='/TicketTask'));}
});
test('leitura paginada não ignora uma tarefa em página posterior',async()=>{
 let calls=0;const rows=await history(1234,async()=>{calls++;return calls===1?{body:[{id:1,tickets_id:1234}],range:'0-0/2'}:{body:[{id:2,tickets_id:1234}],range:'1-1/2'};});assert.equal(rows.length,2);assert.equal(calls,2);
 await assert.rejects(history(1234,async()=>({body:[{id:1,tickets_id:1234}],range:null})),/Paginação/);
});
test('cliente GLPI bloqueia outros endpoints, métodos e escrita no modo leitura',async()=>{
 for(const [route,opts] of [['/Ticket/1234',{method:'POST',allowCreate:true}],['/TicketTask',{method:'POST'}],['/User/1',{}]])await assert.rejects(glpiRequest(route,opts),/fora do escopo/);
});

test('GLPI aguarda TechPro e atualiza status somente após confirmar tarefa',async()=>{const f=fixture();f.document.entries.forEach(e=>e.status='ready');assert.equal(glpiPlan(f.document,{from:'2026-11-16',to:'2026-11-16'}).length,0);const g=fixture();await runGlpi(g.options);const read=g.operations.findIndex(o=>o.route==='/TicketTask/20'),patch=g.operations.findIndex(o=>o.method==='PATCH'&&o.route.startsWith('/rest/v1/timesheet_workspaces?'));assert(patch>read);assert(g.operations[patch].data.document.entries.every(e=>e.status==='glpi'));});

test('complementa tarefa própria confirmada ao incluir novo período na mesma data',async()=>{const f=fixture({exists:true,previousConfirmed:true});f.document.entries[0].status='glpi';const prior=glpiPlan({...f.document,entries:[f.document.entries[0]]},{from:'2026-11-16',to:'2026-11-16'})[0];f.tasks[0].content=prior.notes;f.tasks[0].actiontime=3600;await runGlpi(f.options);assert.equal(f.operations.filter(o=>o.method==='POST'&&o.route==='/TicketTask').length,0);assert.equal(f.operations.filter(o=>o.method==='PUT'&&o.route==='/TicketTask/1').length,1);assert.equal(f.tasks[0].actiontime,5400);assert(f.events.some(e=>e.updatedTask===true));});
