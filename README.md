# Trijay Apontamentos

Aplicativo privado de projetos, apontamentos diários e resumo de horas, publicado no [GitHub Pages](https://francaconsult.github.io/trijay-apontamentos/). Os registros ficam no Supabase com acesso restrito a valdemir.franca@trijay.tech. O código é público; os registros e credenciais não são publicados no repositório.

## Primeiro acesso

1. A conta autorizada no Supabase é valdemir.franca@trijay.tech. No aplicativo, clique em **Enviar link de acesso** e abra o link recebido por e-mail. Não há senha para digitar ou redefinir no aplicativo. O envio não cria novas contas. Links expirados ou já usados exigem um novo envio.
2. Após entrar pelo link, escolha **Importar dados deste navegador**, usando o Chrome onde estão os registros anteriores. A importação é única e preserva IDs e status. Se estiver em outro navegador, restaure seu backup JSON.
3. Em Projetos, confira o nome exato do projeto Tech Pro. Em Apontamentos, revise data, horários e atividade; marque como **Pronto para cadastro**. A duração vem dos horários, inclusive na virada do dia. A descrição segue a coluna H.
4. A opção Atualizar dados busca mudanças feitas pela rotina ou por outro dispositivo. Gravações simultâneas são recusadas para evitar sobrescrita. Faça backups regularmente.

## Envio dos links de acesso

O Supabase precisa de um serviço SMTP configurado para enviar os links ao e-mail autorizado. A opção escolhida foi o Brevo gratuito. A configuração real do envio ainda depende da ativação da conta Brevo e do cadastro das credenciais no Supabase.

Em Supabase → Authentication → Emails → SMTP Settings, use o remetente validado no Brevo, nome Trijay Apontamentos, host smtp-relay.brevo.com, porta 465 e o SMTP login exibido pelo Brevo. No campo Password, cadastre uma **chave SMTP**, não a senha do Brevo nem uma chave de API. O próprio usuário deve criar e cadastrar essa credencial, sem enviá-la pelo chat ou incluí-la no repositório.

Depois de salvar e testar o envio, o login por link mantém as mesmas regras privadas do banco. Não habilite leitura ou escrita anônima nas tabelas. O destinatário é fixo no código e também é verificado pelo banco.

## Rotina diária

O workflow **Apontamentos diários Tech Pro** roda todos os dias às 21h05 de São Paulo (00h05 UTC do dia seguinte), inclusive fins de semana. O GitHub pode atrasar o início do agendamento. Busca apenas os apontamentos do dia com status Pronto para cadastro. Se a execução noturna atrasar e começar depois da meia-noite, mantém a data do último disparo de 21h05, até o próximo horário diário. Rascunhos não são enviados.

O workflow usa três GitHub Actions repository secrets:

- TECHPRO_USERNAME
- TECHPRO_PASSWORD
- SUPABASE_SECRET_KEY: chave secreta de backend do projeto Supabase. Nunca use essa chave no navegador, em arquivos ou em mensagens. A chave publicável em config.js é própria para uso público; RLS e funções autenticadas restringem os dados.

Execute primeiro Actions → Apontamentos diários Tech Pro → Run workflow com Somente conferir marcado. Depois de conferir o resultado, a execução manual com a opção desmarcada realiza cadastros. O agendamento realiza cadastros. Confira falhas em Actions e habilite notificações do GitHub para workflows.

Para cadastrar outro dia ou período específico, use os campos opcionais Data inicial e Data final no Run workflow, em formato AAAA-MM-DD. A data final vazia usa a mesma data inicial. Na execução manual sem datas, usa o dia atual em São Paulo. O agendamento ignora esses campos manuais. Confira primeiro com Somente conferir marcado; desmarque para realizar o cadastro.

Cada gravação é verificada consultando os registros persistidos no Tech Pro antes de marcar Cadastrado. Registros existentes são conciliados por data, projeto, duração e descrição, preservando a quantidade de períodos idênticos. Uma tentativa sem confirmação bloqueia nova criação até revisão manual; o recibo correspondente em timesheet_automation_receipts permite investigar. Nunca remova um recibo sem conferir o destino. O aplicativo não edita nem exclui registros do Tech Pro automaticamente. Alterações após cadastro exigem ajuste no destino.

Chamados GLPI/GPLI usam AMS do cliente; GLPI 7014 de Taurus Helmets usa Integração GoDeep Hub. CBC Interno Teste ZHYP usa Interno. Não são alteradas datas ou projetos para contornar limites.

## Banco e segurança

O arquivo supabase/schema.sql cria duas tabelas privadas e funções com permissões mínimas. O navegador só lê o próprio documento e salva com revisão otimista. Recibos e funções da rotina são exclusivos do serviço. A chave secreta de backend tem acesso privilegiado ao projeto: limite o acesso ao repositório e rotacione-a se houver exposição.

Nenhum registro de produção deve ser incluído em commits, testes, logs ou artefatos públicos. O workflow mostra somente período e contagens, sem descrições, senhas ou tokens. Não há garantia de disponibilidade contínua dos planos gratuitos.

## Validação

Execute node --test tests/*.cjs. Cobertura: horários, datas, coluna H, exportação, backup, dia em São Paulo e atraso após meia-noite, AMS e exceções, multiplicidade e conciliação. A integração real requer usuário, dados importados e os três segredos.

### Horas excedentes no sábado

A automação usa o limite confirmado de 8 horas por dia e projeto (configurável por DAILY_PROJECT_LIMIT_MINUTES). Se um apontamento inteiro ultrapassar esse total, cadastra suas horas no sábado da mesma semana, no mesmo projeto, acrescentando `- Ref. ao dia DD/MM` à descrição original. A data e os horários originais permanecem no aplicativo; o status muda para Cadastrado somente após a confirmação no Tech Pro.

O cálculo considera todos os registros ativos do projeto no destino, inclusive os criados manualmente. O sábado também deve estar liberado e comportar o registro dentro do limite. Não divide atividades, não tenta outro projeto e não transforma falhas genéricas em novas tentativas. Se sábado não estiver liberado, estiver lotado ou houver tentativa sem confirmação, a execução sinaliza a pendência para revisão. Uma nova execução reconhece tanto o lançamento original quanto o lançamento de sábado com referência, evitando duplicidades. A rotina diária permanece às 21h05 de São Paulo.

### Relatório de cada execução por e-mail

O fluxo prepara um relatório privado com os cadastros confirmados, os lançamentos no sábado e suas referências, as tentativas sem confirmação e os erros. O destinatário é fixo: valdemir.franca@trijay.tech. O relatório fica apenas no diretório temporário do executor, não é publicado como artefato nem gravado no repositório ou nos logs públicos.

Para ativar o envio pelo Brevo, valide um remetente no serviço e cadastre dois segredos em GitHub → Settings → Secrets and variables → Actions: BREVO_API_KEY (chave de API de envio, não chave SMTP) e MAIL_FROM (e-mail do remetente validado). Não envie a chave pelo chat. Sem esses segredos, os cadastros continuam sendo processados, mas a etapa de e-mail sinaliza falha e nenhum envio pode ser confirmado.

O envio ocorre ao final da execução, também quando a etapa de cadastro ou seus testes falham. Aceite pela API significa recebimento pelo serviço para envio; a entrega final depende do serviço e da caixa postal. Falhas de envio não repetem cadastros e não geram uma nova tentativa automática do e-mail sem confirmação. Interrupções forçadas do executor podem impedir a etapa final.

### Workflow separado: tarefas GLPI

Em Actions → Tarefas dos chamados GLPI, informe o período e execute inicialmente com Somente conferir marcado. Este fluxo é manual e independente da rotina Tech Pro; não altera o status Tech Pro dos apontamentos e não possui agendamento próprio.

Seleciona atividades cujo título contenha GLPI seguido de um único número, entre os registros Pronto e Cadastrado. Agrupa pelo chamado e pela data original, soma as durações e reúne as descrições da coluna H em uma tarefa. Consulta o chamado pelo ID e percorre todas as páginas das tarefas. Se qualquer tarefa já existir naquela data, pula o grupo inteiro, conforme a regra solicitada, independentemente do autor ou texto. Para datas sem tarefa, cria TicketTask com estado Feito, texto preservado e duração em segundos; relê a tarefa pelo ID retornado para confirmar data, texto e duração. Não modifica o chamado nem cria acompanhamento/comentário.

Cadastre GLPI_TASK_APP_TOKEN e GLPI_TASK_USER_TOKEN em Settings → Secrets and variables → Actions. O perfil deve ter permissão para ler todo o histórico, inclusive tarefas privadas, e criar tarefas. O código não amplia permissões e não modifica o cliente de triagem de somente leitura. As credenciais locais de leitura existentes retornaram HTTP 401 na validação de 30/11/2026; nenhuma tarefa real foi criada no teste inicial.

Usa o controle privado existente do Supabase, com identificadores glpi:CHAMADO:DATA separados dos apontamentos Tech Pro. Reserva a tentativa antes de enviar; falhas sem confirmação exigem revisão e não disparam outra criação. Cada execução envia um relatório por e-mail com criados, ignorados e pendências. Chamados fechados, histórico incompleto, título ambíguo ou dados alterados durante a execução impedem a gravação do grupo. A validação em ambiente real depende dos dois segredos GLPI válidos; testes automatizados não substituem essa conferência.

Validação real em 30/11: o segredo GLPI_PERSONAL_TOKEN existente é aceito como alternativa de configuração ao GLPI_TASK_USER_TOKEN. O servidor exige também GLPI_TASK_APP_TOKEN: uma consulta de autenticação sem App-Token retornou ERROR_APP_TOKEN_PARAMETERS_MISSING (HTTP 400). A conferência do período 23–27/11 identificou 9 grupos, mas ainda não leu o histórico nem gravou tarefas; falta cadastrar um App-Token válido e repetir a validação.
