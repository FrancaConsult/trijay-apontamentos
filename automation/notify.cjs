'use strict';
const fs=require('node:fs');
const path=require('node:path');
const TO='valdemir.franca@trijay.tech';
const br=date=>/^\d{4}-\d{2}-\d{2}$/.test(date||'')?date.slice(8,10)+'/'+date.slice(5,7)+'/'+date.slice(0,4):'não definido';
function message(result,env={}) {
  const items=result.items||[],done=items.filter(i=>i.state==='complete'),sat=done.filter(i=>i.saturday);
  const confirmed=items.filter(i=>i.state==='confirmed'),uncertain=items.filter(i=>i.state==='unconfirmed'),pending=items.filter(i=>i.state==='pending'),skipped=items.filter(i=>i.state==='skipped');
  const service=env.REPORT_SERVICE==='GLPI'?'GLPI':'Tech Pro';
  const ok=result.status==='success'&&env.WORKER_OUTCOME!=='failure';
  const period=result.period?`${br(result.period.from)} a ${br(result.period.to)}`:'Período não apurado';
  const line=i=>`- ${i.project} | ${i.minutes} min | ${br(i.targetDate||i.date)} | ${i.targetNotes||i.notes}${i.taskId?' | Tarefa '+(i.updatedTask?'atualizada':'criada')+': '+i.taskId:''}${i.error?' | Pendência: '+i.error:''}`;
  const section=(title,rows)=>title+'\n'+(rows.length?rows.map(line).join('\n'):'Nenhum.');
  const runUrl=env.GITHUB_REPOSITORY&&env.GITHUB_RUN_ID?`https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`:'';
  return {subject:`[Trijay] ${ok?'Concluído':'Erro ou pendência'} - ${period}`,textContent:[
    'Resultado da automação '+service,period,
    `Modo: ${result.dry?'somente conferência, sem cadastros':'cadastro'}.`,
    `Concluídos: ${done.length}. No sábado: ${sat.length}. Pendentes: ${pending.length+confirmed.length+uncertain.length}.`,
    section('Cadastros concluídos:',done),section('Lançados no sábado, com referência ao dia original:',sat),
    section('Ignorados: já existe tarefa com mesmo chamado, data, autor, texto e duração:',skipped),
    service==='GLPI'?'Conferência das tarefas existentes na data:\n'+items.map(i=>`${i.project} | ${br(i.date)}: `+(i.history?.length?i.history.map(t=>`tarefa ${t.taskId}; autor ${t.ownAuthor?'valdemir.franca':'outro usuário'}; ${t.minutes} min; texto ${t.sameText?'igual':'diferente'}; ${t.matches?'duplicidade confirmada':'não corresponde ao apontamento'}`).join(' / '):'nenhuma tarefa anterior.')).join('\n'):'',
    section('Confirmados no '+service+', mas sem atualização concluída do controle:',confirmed),
    section('Tentativas sem confirmação (não repetir sem conferir):',uncertain),section('Não processados:',pending),
    'Erros: '+(result.error||(ok?'Nenhum.':'A execução falhou antes de gerar o relatório. Consulte o histórico.')),
    runUrl?'Histórico da execução: '+runUrl:'',
    result.dry?'Esta execução foi apenas uma conferência. Nenhum cadastro foi realizado.':''
  ].filter(Boolean).join('\n\n')};
}
async function notify({env=process.env,fetcher=fetch}={}) {
  if(!env.BREVO_API_KEY?.trim())throw Error('Cadastre BREVO_API_KEY no GitHub para habilitar os relatórios por e-mail.');
  const sender=env.MAIL_FROM?.trim();
  if(!sender||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender))throw Error('Cadastre MAIL_FROM com o remetente validado no Brevo.');
  const file=env.REPORT_FILE||path.join(env.RUNNER_TEMP||require('node:os').tmpdir(),'trijay-run-report.json');
  let result;
  try{result=JSON.parse(fs.readFileSync(file,'utf8'));}catch{result={status:'failure',items:[],error:'Não foi gerado relatório. A validação ou a preparação da execução pode ter falhado.'};}
  const response=await fetcher('https://api.brevo.com/v3/smtp/email',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{'api-key':env.BREVO_API_KEY.trim(),Accept:'application/json','Content-Type':'application/json'},
    body:JSON.stringify({sender:{email:sender,name:'Trijay Apontamentos'},to:[{email:TO}],...message(result,env)})
  });
  if(!response.ok)throw Error(`O serviço de e-mail recusou o envio (HTTP ${response.status}). Confira a chave e o remetente.`);
  const answer=await response.json();
  if(!answer.messageId)throw Error('O serviço não confirmou o recebimento do e-mail.');
  console.log('Relatório aceito pelo serviço de e-mail para envio ao destinatário autorizado.');
}
module.exports={message,notify};
if(require.main===module)notify().catch(e=>{console.error(e.name==='TimeoutError'?'Envio sem confirmação; confira o Brevo antes de repetir.':e.message==='fetch failed'?'Falha de conexão com o serviço de e-mail.':e.message);process.exitCode=1;});
