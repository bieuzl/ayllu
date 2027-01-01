# Permissões por ferramenta MCP

Este guia vale para a versão em desenvolvimento do Ayllu. A versão 2.4.0 ainda usa a exportação de configurações. Se já usava servidores MCP, leia [Migração](#migração) antes de começar.

O servidor fornece um catálogo de ferramentas. Você escolhe em quais projetos o agente pode vê-las e quais chamadas precisam da sua aprovação. As regras valem para as ferramentas que o Ayllu oferece às **tarefas das CLIs do Codex e do Claude Code**.

## Experimente com duas ferramentas locais

O [servidor de demonstração](../scripts/mcp-demo.mjs) soma números e conta caracteres sem acessar a rede ou pedir credenciais. Você precisa de Node.js no PATH do Ayllu e de uma cópia do script. A descoberta funciona sem uma conta de IA. Executar uma tarefa com um agente pode consumir a cota do provedor.

1. Abra **Configurações → Agentes → Integrações → Servidores MCP → MCP personalizado**.
2. Preencha os campos abaixo. Troque o caminho do exemplo pelo caminho absoluto do arquivo no seu computador.
3. Escolha **Salvar MCP**. Confira o comando e o projeto em **Descobrir ferramentas** e confirme **Listar ferramentas**.
4. Mude `somar` para **Perguntar** e deixe `contar_caracteres` em **Bloquear**. Mantenha o servidor ativo. Aguarde o salvamento automático ou clique em **Salvar alterações** se o modo manual estiver ativo.
5. Inicie uma nova ficha de entrega no mesmo projeto com um agente que use a CLI do Codex ou do Claude Code. Use o pedido abaixo.

| Campo | Valor |
| --- | --- |
| Nome do Servidor | Calculadora local |
| Escopo | Selecione o projeto de teste |
| Transporte | stdio |
| Comando | `node` |
| Argumentos | `["/Users/ana/Meus projetos/ayllu/scripts/mcp-demo.mjs"]` |
| Variáveis de ambiente | Deixe vazio |

No Windows, use por exemplo `["C:/Users/Ana/Projetos/ayllu/scripts/mcp-demo.mjs"]`. A lista JSON preserva espaços no caminho.

> Use a ferramenta somar do servidor ayllu com a = 17 e b = 25. Informe o resultado retornado pela ferramenta. Se a chamada for negada, informe a recusa e pare. Não altere arquivos.

Se o agente solicitar a ferramenta, confira o projeto, o agente, o servidor, a ferramenta e os argumentos. Clique em **Permitir uma vez**. A ferramenta deve retornar `42`. Repita em outra tarefa e escolha **Negar**. Confira os eventos da tarefa para distinguir uma chamada real de uma resposta calculada pelo próprio modelo. O modelo decide se solicita a ferramenta.

Na captura do projeto **Loja**, o agente pede acesso para consultar o prazo de entrega em Recife. Se ele consultar outra cidade, a opção **Perguntar** exige uma nova decisão.

![Autorização para uma única consulta de frete em Recife](images/ayllu-mcp-aprovacao.png)

## Escolha o acesso

| Regra | O que acontece na tarefa |
| --- | --- |
| **Bloquear** | É o padrão. A ferramenta fica fora da lista entregue à CLI e o Ayllu recusa chamadas diretas a ela. |
| **Perguntar** | Cada chamada precisa de uma nova aprovação. **Negar**, Esc ou 45 segundos sem decisão recusam o pedido. |
| **Permitir** | Ayllu executa a chamada sem pedir sua confirmação. Reserve essa opção para ações de baixo risco que você revisou. |

O escopo **Global** vale para todos os projetos do perfil. As regras de uma entrada valem para todos os agentes elegíveis no escopo. Para acessos diferentes por projeto, crie entradas separadas e restrinja as credenciais no serviço de origem. Um pedido agendado também pode expirar enquanto você estiver ausente.

Use **Bloquear todas** para revogar os acessos ou desative o servidor para suspender seu uso. Salve a mudança. A ponte confere a permissão antes de enviar a chamada, inclusive depois de uma aprovação. A revogação não desfaz efeitos de uma chamada já enviada. Para disponibilizar novos acessos, inicie outra tarefa.

## Conecte um servidor real

- **stdio** inicia um processo local. Informe um executável disponível no PATH do app, até 24 argumentos de até 200 caracteres cada e as variáveis exigidas pelo servidor, uma por linha no formato `CHAVE=VALOR`. Argumentos sem espaços podem ser separados por espaços. Para os demais, use uma lista JSON. O Ayllu restringe variáveis que alteram o runtime, como `PATH` e `NODE_OPTIONS`.
- **Streamable HTTP** exige o endereço do endpoint MCP. Use HTTPS para servidores remotos. HTTP simples é aceito em `localhost`, `127.0.0.1` e `[::1]`. Redirecionamentos são recusados. Se houver autenticação Bearer, informe `MCP_BEARER_TOKEN=seu_token` em **Variáveis de ambiente**, sem o prefixo `Bearer`. O app não conduz fluxos interativos de OAuth para essa conexão.

O modelo **GitHub** usa o [servidor oficial](https://github.com/github/github-mcp-server) em `https://api.githubcopilot.com/mcp/`. Use um token com acesso restrito aos repositórios necessários. A conexão MCP é separada da integração GitHub do Ayllu. Valores de chaves reconhecidas como segredo, como `MCP_BEARER_TOKEN`, aparecem como `[REDACTED]` ao reabrir as configurações. Ao mudar o destino ou o escopo, informe novamente a credencial.

**Confirme a origem antes da descoberta.** Ao listar ferramentas, o Ayllu já inicia o executável ou contata o endereço. Os modelos com `npx` podem baixar e executar pacotes. Confira o fornecedor, prefira uma versão específica e use credenciais com os menores privilégios necessários. Evite segredos na URL ou nos argumentos, que podem ficar visíveis a outros programas. [Boas práticas de segurança do MCP](https://modelcontextprotocol.io/docs/2025-11-25/tutorials/security/security_best_practices).

Um processo local tem acesso aos recursos permitidos pela sua conta do sistema. O escopo seleciona projetos no Ayllu e não isola o processo no sistema operacional. A descoberta usa a pasta do projeto selecionado ou, para o escopo global sem projeto atual, uma pasta temporária. Durante a tarefa, o processo usa a pasta de trabalho da execução.

## Alcance e limites

- A ponte local usa uma porta em `127.0.0.1` e uma credencial temporária por execução. A CLI vê um servidor chamado `ayllu`. As ferramentas recebem um sufixo para distinguir nomes iguais entre servidores. A ponte é encerrada no fim da execução.
- Conversas, pareceres, terminais interativos, adaptadores de API e outras CLIs ficam fora deste fluxo. As permissões de MCP não restringem os comandos de shell do agente nem ferramentas que ele acessa por outros meios. Opções extras de perfil ou de MCP na CLI podem conflitar com a ponte.
- A integração oferece [ferramentas MCP](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) por [stdio e Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). Cada chamada abre uma nova sessão com o servidor. Evite depender de estado salvo em memória entre chamadas. O agente pode receber descrições e resultados, inclusive de serviços externos. Trate esse conteúdo como dados de terceiros.
- Cada entrada aceita até 128 ferramentas. A descoberta tem prazo de 30 segundos. O cliente limita a sessão de execução a 60 segundos e a ponte limita o pedido inteiro a 90 segundos, incluindo a aprovação. O modo **Perguntar** recusa argumentos que ultrapassem 16 mil caracteres na apresentação para revisão.
- O resultado textual tem limite de 64 KiB. Se houver somente dados estruturados, o cliente pode convertê-los em texto JSON. Imagens e áudio não são encaminhados.

## Quando algo mudar

Se a conexão, os argumentos, as variáveis ou o escopo mudarem, descubra as ferramentas novamente e revise as regras. Antes de chamar uma ferramenta, o Ayllu confere seu nome, sua descrição registrada e o esquema de entrada. Se a definição divergir, a chamada falha. Use **Atualizar**. Ferramentas modificadas voltam a **Bloquear**. Confira os parâmetros, escolha o novo acesso, salve e inicie outra tarefa. Essa verificação não garante que o servidor mantenha o mesmo comportamento interno.

## Migração

A versão em desenvolvimento deixou de escrever `.ayllu/mcps.json` e de enviar `AYLLU_MCPS_JSON` às CLIs de tarefas. Arquivos antigos permanecem no disco e podem conter credenciais em texto simples. Revise as cópias locais e o histórico do Git antes de compartilhar um repositório. Se um segredo foi exposto, revogue-o no provedor e gere outro.

Confira cada servidor existente, descubra as ferramentas e conceda somente os acessos necessários. Ao restaurar um backup de configuração, os servidores voltam desativados e sem permissões. Confira as credenciais, refaça a descoberta e ative as entradas desejadas.

## Teste opcional para desenvolvimento

Com as duas CLIs instaladas no macOS e o TypeScript compilado, execute `prune run -- node --test tests/mcp-native.mjs`. O teste usa perfis temporários e simula as respostas dos modelos em uma porta local. Cada CLI precisa localizar a ferramenta e concluir uma chamada pelo servidor do Ayllu. O teste da interface em [mcp.playwright.mjs](../tests/mcp.playwright.mjs) usa o Electron e uma CLI de teste para verificar as decisões do usuário.
