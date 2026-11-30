'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {run}=require('./run.cjs');
async function execute({env=process.env,worker=run}={}) {
  const file=env.REPORT_FILE||path.join(env.RUNNER_TEMP||require('node:os').tmpdir(),'trijay-run-report.json');
  const result={startedAt:new Date().toISOString(),status:'running',items:[]};
  const save=()=>fs.writeFileSync(file,JSON.stringify(result),{mode:0o600});
  save();
  try {
    await worker({env,report:event=>{
      if(event.type==='start')Object.assign(result,{period:event.period,dry:event.dry,items:event.items});
      if(event.type==='item'){const item=result.items.find(i=>i.id===event.id);if(item)Object.assign(item,event);}
      save();
    }});
    result.status='success';
  } catch(e) {
    result.status='failure';
    // Internal worker messages never include response bodies or credentials.
    result.error=String(e.message||'Falha na execução.');
    for(const secret of [env.TECHPRO_PASSWORD,env.SUPABASE_SECRET_KEY,env.BREVO_API_KEY,env.GLPI_TASK_APP_TOKEN,env.GLPI_TASK_USER_TOKEN])if(secret)result.error=result.error.split(secret).join('[oculto]');
    process.exitCode=1;
    console.error('A execução encontrou um erro. Consulte o relatório privado por e-mail.');
  } finally {result.finishedAt=new Date().toISOString();save();}
  return result;
}
module.exports={execute};
if(require.main===module)execute().catch(()=>{console.error('Não foi possível salvar o relatório da execução.');process.exitCode=1;});
