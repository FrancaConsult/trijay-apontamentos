const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../core.js');
const L=require('../automation/logic.cjs');
test('usa a opção exata do Tech Pro, com ou sem segundos, sem ampliar datas ou durações',()=>{
  const configs=[{userAppointmentConfig:{dates:[{date:'2026-11-24'}],interval:['00:30:00','01:00','01:30:00','02h30']}}];
  assert.equal(L.allowedDuration(configs,'2026-11-24',90),'01:30:00');
  assert.equal(L.allowedDuration(configs,'2026-11-24',60),'01:00');
  assert.equal(L.allowedDuration(configs,'2026-11-25',90),null);
  assert.equal(L.allowedDuration(configs,'2026-11-24',150),'02h30');
  assert.equal(L.allowedDuration(configs,'2026-11-24',180),null);
});
test('execução manual usa o dia atual ou a data explicitamente solicitada',()=>{
  assert.deepEqual(L.resolvePeriod({MANUAL_FROM:'2026-11-24'}),{from:'2026-11-24',to:'2026-11-24'});
  assert.deepEqual(L.resolvePeriod({},new Date('2026-11-23T11:00:00Z')),{from:'2026-11-23',to:'2026-11-23'});
});
test('período manual recusa datas inválidas, invertidas ou extensas',()=>{
  for(const env of [{MANUAL_FROM:'2026-02-30'},{MANUAL_TO:'2026-11-24'},{MANUAL_FROM:'2026-11-24',MANUAL_TO:'2026-11-23'},{MANUAL_FROM:'2026-01-01',MANUAL_TO:'2026-12-31'}])assert.throws(()=>L.resolvePeriod(env));
});
test('disparo às 00:05 UTC processa o dia às 21:05 de São Paulo',()=>{
  assert.deepEqual(L.resolvePeriod({TRIGGER_KIND:'schedule'},new Date('2026-11-25T00:05:00Z')),{from:'2026-11-24',to:'2026-11-24'});
  assert.deepEqual(L.resolvePeriod({TRIGGER_KIND:'schedule'},new Date('2026-11-23T00:05:00Z')),{from:'2026-11-22',to:'2026-11-22'});
});
test('atraso do disparo noturno após meia-noite mantém a data dos apontamentos',()=>{
  assert.deepEqual(L.resolvePeriod({TRIGGER_KIND:'schedule'},new Date('2026-11-25T05:00:00Z')),{from:'2026-11-24',to:'2026-11-24'});
  assert.deepEqual(L.resolvePeriod({TRIGGER_KIND:'workflow_dispatch'},new Date('2026-11-25T05:00:00Z')),{from:'2026-11-25',to:'2026-11-25'});
});
const entry=(extra={})=>({id:'a',projectId:'project-4',date:'2026-11-16',start:'09:00',end:'10:00',nextDay:false,activity:'Chamado GLPI 6950',status:'ready',updatedAt:null,...extra});
test('GLPI resolve AMS sem alterar a descrição da coluna H',()=>{
  const [item]=L.makePlan({schemaVersion:1,projects:T.seed(),entries:[entry()]},{from:'2026-11-16',to:'2026-11-22'});
  assert.equal(item.project.id,'project-3'); assert.equal(item.notes,'16/11/2026 - [CBC] Chamado GLPI 6950 - 1h');
});
test('exceções GoDeep e CBC interno são respeitadas',()=>{
  for(const ticket of [7014,7044,7045]) assert.equal(L.projectFor(entry({projectId:'project-9',activity:'GLPI '+ticket}),T.seed()).id,'project-9');
  assert.equal(L.projectFor(entry({projectId:'project-8',activity:'GLPI 7044'}),T.seed()).id,'project-8');
  assert.equal(L.projectFor(entry({activity:'Interno Teste ZHYP'}),T.seed()).id,'project-1');
});
test('rascunhos e dados antigos ficam fora; duplicados de períodos diferentes permanecem',()=>{
  const plan=L.makePlan({schemaVersion:1,projects:T.seed(),entries:[entry(),entry({id:'b',start:'13:00',end:'14:00'}),entry({id:'old',date:'2026-11-09'}),entry({id:'draft',status:'draft'})]},{from:'2026-11-16',to:'2026-11-22'});
  assert.equal(plan.length,2);assert.equal(plan[0].fingerprint,plan[1].fingerprint);
});
test('conciliação exige data, projeto, duração e descrição e ignora excluídos',()=>{
  const [item]=L.makePlan({schemaVersion:1,projects:T.seed(),entries:[entry()]},{from:'2026-11-16',to:'2026-11-22'});
  const row={project:42,appointDate:'2026-11-16T00:00:00',appointmentTime:'01:00',notes:item.notes,deleted:false};
  assert.equal(L.matching(row,item,42),true);assert.equal(L.matching({...row,project:43},item,42),false);assert.equal(L.matching({...row,appointmentTime:'00:30'},item,42),false);assert.equal(L.matching({...row,deleted:true},item,42),false);
  assert.equal(L.matching({...row,appointmentTime:'01h00'},item,42),true);
});
