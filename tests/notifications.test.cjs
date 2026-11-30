const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {message,notify}=require('../automation/notify.cjs');
const {execute}=require('../automation/execute.cjs');
const item={id:'test-entry',date:'2026-11-16',project:'Projeto fictício',notes:'Atividade de teste',minutes:60,state:'pending'};
test('relatório distingue concluídos, sábado e pendências sem confirmação',()=>{
 const result={status:'failure',period:{from:'2026-11-16',to:'2026-11-16'},error:'Falha simulada',items:[{...item,state:'complete',saturday:true,targetDate:'2026-11-21',targetNotes:'Atividade de teste - Ref. ao dia 16/11'},{...item,id:'second',state:'unconfirmed'}]};
 const m=message(result);assert.match(m.subject,/Erro/);assert.match(m.textContent,/Concluídos: 1. No sábado: 1. Pendentes: 1/);assert.match(m.textContent,/Ref\. ao dia 16\/11/);assert.match(m.textContent,/Falha simulada/);assert.match(m.textContent,/não repetir sem conferir/);
});
test('falha após conclusão parcial preserva o relatório privado',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'trijay-report-')),file=path.join(dir,'report.json'),before=process.exitCode;
 try{
  const r=await execute({env:{REPORT_FILE:file,TECHPRO_PASSWORD:'test-secret'},worker:async({report})=>{
   report({type:'start',period:{from:'2026-11-16',to:'2026-11-16'},dry:false,items:[{...item}]});
   report({type:'item',id:item.id,state:'complete',saturday:true,targetDate:'2026-11-21'});
   throw Error('Falha simulada test-secret');
  }});
  assert.equal(r.status,'failure');assert.equal(JSON.parse(fs.readFileSync(file)).items[0].state,'complete');assert(!r.error.includes('test-secret'));
 }finally{process.exitCode=before;fs.rmSync(dir,{recursive:true});}
});
test('e-mail é enviado somente ao destinatário autorizado e exige aceite do serviço',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'trijay-mail-')),file=path.join(dir,'report.json');
 fs.writeFileSync(file,JSON.stringify({status:'success',items:[]}));
 const env={BREVO_API_KEY:'test-key',MAIL_FROM:'sender@example.test',REPORT_FILE:file};
 try{
  await notify({env,fetcher:async(url,opts)=>{
   assert.equal(url,'https://api.brevo.com/v3/smtp/email');const body=JSON.parse(opts.body);
   assert.deepEqual(body.to,[{email:'valdemir.franca@trijay.tech'}]);assert(!opts.body.includes('test-key'));
   return {ok:true,json:async()=>({messageId:'test-message'})};
  }});
  await assert.rejects(notify({env,fetcher:async()=>({ok:false,status:401})}),/HTTP 401/);
  await assert.rejects(notify({env:{MAIL_FROM:env.MAIL_FROM}}),/BREVO_API_KEY/);
 }finally{fs.rmSync(dir,{recursive:true});}
});
test('relatório ausente ou conferência não afirma cadastros realizados',()=>{
 const m=message({status:'success',dry:true,items:[item]});assert.match(m.textContent,/Nenhum cadastro foi realizado/);
 const failed=message({status:'failure',items:[]});assert.match(failed.subject,/Erro/);assert.match(failed.textContent,/falhou antes/);
});
