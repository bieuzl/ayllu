# Colaboração do Ayllu · piloto 2.6

## Convite direto pelo Electron

1. Abra **Salas da equipe → Convidar pessoas** ou use o ícone de pessoas do projeto no Atlas. Informe os nomes públicos da sala e do anfitrião.
2. Escolha a conexão e a permissão. **Observador** acompanha a atividade da sala. **Colaborador** também publica os agentes que escolher no próprio computador. Só o responsável pode gerar e revogar convites, alterar permissões ou remover participantes.
3. Clique em **Gerar link de convite → Copiar**. Envie em privado, um link por pessoa. O link dá acesso a quem o usar primeiro. Os nomes são escolhidos pelos participantes e não comprovam identidade. Confira com o destinatário quem entrou antes de publicar. Revogue convites que não serão usados.
4. No outro computador, abra **Salas da equipe → Entrar com link**, cole o convite, informe um nome e entre. O link é para colar no Ayllu. Vale uma vez por até 24 horas, enquanto a sala existir. Quem sair precisa de outro convite.
5. Para mostrar atividade, escolha um projeto e marque agentes em **Meus agentes → Publicar selecionados**. Os membros podem ver os nomes públicos, papéis, presença, histórico da sala e, por agente, função, estado, horário, identificador aleatório e rótulo opcional. Não digite informações sensíveis no rótulo. A publicação de atividade não envia arquivos, prompts, respostas ou comandos. Na [Inspeção](../docs/atlas-e-salas.md#inspeção-de-código), uma ação separada permite ao responsável enviar o conteúdo dos arquivos selecionados.
6. Escolha um projeto em **Ver equipe no mapa**. A prévia mostra até três agentes de outras pessoas, priorizando participantes diferentes. Clique nela para ver a sala. O vínculo vale apenas para a visualização local e não concede acesso ao repositório.

### Repositório do convite

Ao convidar um **Colaborador**, o responsável pode indicar um repositório GitHub do projeto. Cada convite tem sua própria indicação. O link não inclui o nome do repositório, caminhos locais ou credenciais do GitHub. A sugestão aparece para o destinatário depois que ele entra na sala. Antes de clonar, confira o proprietário e o nome do projeto. Para repositórios privados, a conta de quem clona precisa de acesso no GitHub.

Se o anfitrião salvar a sala, o cofre mantém a indicação junto ao acesso de cada colaborador aceito. Remover a pessoa ou passar seu papel para **Observador** apaga a indicação. A mudança de papel não altera permissões no GitHub nem apaga cópias já baixadas.

### Pausa e retomada

- Fechar o painel mantém a sala ativa. **Pausar** interrompe as consultas e a publicação de quem pausou. Se a rede cair, o Ayllu identifica a perda do sinal e tenta se reconectar. **Tentar agora** antecipa a próxima tentativa.
- Antes de gerar o link ou entrar, cada pessoa pode marcar **Lembrar esta sala neste computador**. O perfil guarda um acesso por vez, protegido pelo [safeStorage do Electron](https://www.electronjs.org/docs/latest/api/safe-storage). Sem cofre compatível a opção fica desabilitada. O anfitrião guarda a identidade da sala e os acessos aceitos, com seus papéis. Cada convidado guarda sua própria identidade e o destino da conexão. A chave pública da sala permanece estável entre retomadas.
- Reiniciar o anfitrião interrompe a sala, descarta os eventos e invalida os links pendentes. Se ele guardou o acesso, pode usar **Retomar sala**. Na rede local, o endereço IP e a porta originais precisam continuar disponíveis. Convidados que mantiveram o app aberto tentam se reconectar. Quem também reiniciou precisa ter salvo o próprio acesso para retomar sem convite. Reiniciar o app não reativa a publicação dos seus agentes.
- **Sair da sala** apaga o acesso local do convidado e solicita a remoção ao anfitrião. Se estiver offline ou apenas usar **Esquecer**, o anfitrião pode precisar remover o nome antigo antes de convidar a pessoa novamente. **Encerrar sala** remove o acesso salvo do anfitrião e encerra a sessão para todos. Participantes desconectados podem precisar esquecer o acesso manualmente. Outras pessoas podem ter guardado o que viram.

### Conexões e limites

- **Mesma rede local** usa TCP em uma porta temporária no primeiro endereço IPv4 privado disponível. Aceite o acesso à rede local no sistema operacional se necessário. Redes de convidados, VPNs ou isolamento entre dispositivos podem impedir a conexão.
- **Internet** usa a rede pública [HyperDHT](https://github.com/holepunchto/hyperdht) para descoberta. Outros nós podem observar metadados de conexão como IP e chave pública da sala. A conexão depende da rede, do roteador e da disponibilidade da descoberta. O teste automatizado usa uma rede isolada e não mede a taxa de sucesso em redes públicas.
- Ambos usam [Noise Secret Stream](https://github.com/holepunchto/hyperswarm-secret-stream). O cliente verifica a chave do anfitrião presente no convite antes de transmitir o código. A sala fica em memória com até 24 conexões simultâneas. Em uma interrupção, a sessão tenta se reconectar com a mesma identidade. Se o anfitrião não puder retomar, será preciso criar outra sala.
- O fluxo de convite segue a referência do [Live Share](https://learn.microsoft.com/en-us/visualstudio/liveshare/quickstart/share). Os papéis separam leitura e publicação, como nas [permissões por função do GitHub](https://docs.github.com/en/organizations/managing-user-access-to-your-organizations-repositories/managing-repository-roles/repository-roles-for-an-organization).

## Servidor próprio opcional

Este processo mantém identidades, convites e atividade compartilhada em um banco SQLite próprio. Roda separado do servidor de execução. Um cliente consegue ver apenas as salas das quais participa. Nenhuma operação envia comandos ao terminal ou aos modelos de outro computador.

## Operação local

Use Node 22.13 ou mais recente, com as dependências do repositório instaladas. O banco deve ficar em diretório privado fora do repositório. No macOS ou Linux, execute a partir da raiz do projeto.

```sh
mkdir -m 700 "$HOME/.ayllu-equipes"
db="$HOME/.ayllu-equipes/piloto.sqlite"
node collaboration/server.js criar "$db" gabriel "Gabriel"
node collaboration/server.js criar "$db" ana "Ana"
node collaboration/server.js servir "$db" 8765
```

Cada comando `criar` imprime uma credencial pessoal aleatória uma única vez. Entregue-a em canal privado à pessoa correspondente. Evite terminais gravados ou compartilhados. A credencial não deve aparecer no histórico de comandos, em links ou capturas. Para substituir a de Ana, execute `node collaboration/server.js renovar "$db" ana`. O token anterior deixa de autorizar requisições. A troca conserva as associações da conta.

O serviço escuta em `http://127.0.0.1:8765`. Para usá-lo em dois computadores, configure um único proxy reverso **HTTPS** na máquina do serviço e aponte ambos os clientes para a mesma origem segura. Restrinja o acesso ao grupo de teste, valide o certificado, limite frequência e tamanho das requisições e desative o registro de cabeçalhos e corpos sensíveis. Encaminhe apenas `/v1/` para o piloto. Mantenha o servidor de projetos, portas do Electron e bancos de cada pessoa privados. Esta versão não configura hospedagem ou certificados.

## No Electron

Abra **Mais opções → Salas da equipe** ou **Atlas → Salas da equipe**. Para selecionar um projeto local, use o ícone de pessoas ao lado dele. Abra **Usar servidor próprio** e informe a origem do servidor e a credencial pessoal. Use somente servidores administrados por pessoas de confiança. A credencial fica na memória até desconectar, recarregar ou fechar a janela. Quem ainda não tem pasta pode pular a configuração inicial e entrar pelo Atlas.

O botão **Publicar selecionados** envia a função e o estado de cada agente marcado, o identificador aleatório, a sequência e o rótulo opcional digitado à mão. O servidor atribui autor e horário. O rótulo vale enquanto durar a publicação, inclusive em tarefas seguintes. Para trocar agentes ou rótulos, pause, retome, confira a prévia e publique novamente. Use apenas descrições públicas. A pasta nunca é enviada. Confira o vínculo manualmente pelo nome e pelo caminho local.

O piloto acompanha uma sala por vez. Fechar o painel mantém a publicação indicada na barra superior. **Pausar** encerra a publicação e deixa de consultar a sala. **Salas** também pausa antes de voltar à lista. Uma falha de rede pode atrasar a pausa para os outros membros. Após 45 segundos sem sinal, o participante fica ausente. Um agente ausente pode ter continuado trabalhando. Em caso de interrupção, o cliente mantém apenas o estado mais recente por agente para o reenvio.

## Fluxo de duas pessoas

1. Gabriel entra com sua credencial, cria uma sala de nome público e convida o identificador `ana` com papel de observadora ou colaboradora.
2. Ana entra com sua própria credencial e resgata o código de convite. O código é individual, de uso único e expira em 24 horas. Gerar outro convite para a mesma pessoa na sala invalida o anterior.
3. O responsável e os colaboradores podem publicar estados de seus agentes. O servidor determina o autor pela credencial e separa agentes de pessoas diferentes mesmo que usem o mesmo identificador.
4. O responsável pode mudar o papel em **Quem pode ver** sem novo convite. Rebaixar alguém a observador interrompe a publicação e exclui os eventos dessa pessoa. A remoção exclui os eventos daquele autor na sala e bloqueia novas consultas e publicações. Quem já viu ou copiou dados pode ter guardado uma cópia.

## Contrato para o cliente local

O backend do cliente envia `Authorization: Bearer <credencial>` e, nos POSTs, `Content-Type: application/json`. O serviço rejeita requisições com cabeçalho Origin. Credencial e código de convite têm 43 caracteres base64url. A identidade usa 2 a 40 caracteres entre letras minúsculas ASCII, dígitos, hífen e sublinhado. O apelido e o nome da sala têm até 60 caracteres. Use nomes públicos sem caminhos ou informações confidenciais. O corpo é limitado a 2.048 bytes. Falhas devolvem `{erro}` sem ecoar o conteúdo recebido.

| Método e caminho | Corpo | Resposta |
| --- | --- | --- |
| GET /v1/me | — | `{usuario:{id,nome},salas:[{id,nome,papel,repositorio?}]}` |
| POST /v1/salas | `{nome}` | `{id,nome,papel}` com papel `responsavel` |
| POST /v1/entrar | `{codigo}` | `{id,nome,papel,repositorio?}` |
| GET /v1/salas/:id | — | `{id,nome,papel,repositorio?,membros,convites,eventos}` |
| POST /v1/salas/:id/convites | `{usuario,papel,repositorio?}` | `{id,codigo,expiraEm}` |
| DELETE /v1/salas/:id/convites/:convite | — | `{ok:true}` |
| POST /v1/salas/:id/membros/:usuario | `{papel}` | `{ok:true}` |
| DELETE /v1/salas/:id/membros/:usuario | — | `{ok:true}` |
| POST /v1/salas/:id/eventos | `{agente,funcao,estado,sequencia,rotulo?}` | `{ok:true}` |
| GET /v1/salas/:id/codigo | — | `{itens}` |
| POST /v1/salas/:id/codigo | `{id,repositorio,branch,commit,arquivos,parcial,pr?,funcao?}` | `{ok:true}` |
| DELETE /v1/salas/:id/codigo | — | `{ok:true}` |
| POST /v1/salas/:id/pareceres | `{id,decisao}` | `{ok:true}` |
| GET /v1/salas/:id/reservas | — | `{itens}` |
| POST /v1/salas/:id/reservas | `{id,agente,funcao,repositorio,arquivos}` | `{ok:true}` |
| POST /v1/salas/:id/liberar | `{id}` | `{ok:true}` |
| POST /v1/salas/:id/oferecer | `{agente,funcao,repositorio,disponivel}` | `{ok:true}` |
| POST /v1/salas/:id/retirar | `{agente}` | `{ok:true}` |
| GET /v1/salas/:id/delegacoes | — | `{agentes,itens}` |
| POST /v1/salas/:id/delegacoes | `{id,destino,agente,funcao,repositorio,arquivos,resumo}` | `{ok:true}` |
| POST /v1/salas/:id/decidir | `{id,estado}` | `{ok:true}` |
| GET /v1/salas/:id/inspecao | — | `{atual}` com caminhos e notas ou `null` em `atual` |
| POST /v1/salas/:id/inspecao | `{id,observadores,arquivos:[{caminho,conteudo}]}` | `{ok:true}` |
| POST /v1/salas/:id/renovar-inspecao | `{id}` | `{ok:true}` |
| POST /v1/salas/:id/retirar-inspecao | `{id}` | `{ok:true}` |
| POST /v1/salas/:id/ver-arquivo | `{id,caminho}` | `{caminho,conteudo}` |
| POST /v1/salas/:id/anotar | `{id,caminho,linha,nota,texto}` | `{ok:true}` |
| POST /v1/salas/:id/resolver-nota | `{id,nota}` | `{ok:true}` |
| POST /v1/salas/:id/pausar | `{}` | `{ok:true}`. Com `Prefer: return=representation`, o responsável recebe também `inspecao: {id, notas}` se havia uma cópia ativa. A leitura e a retirada são atômicas. |

- Cada membro retorna `{id,nome,papel,online,vistoEm}`. O papel de convite aceita `observador` ou `colaborador`. Só o responsável lista, gera e revoga convites, muda papéis ou remove participantes. A lista de convites contém `{id,usuario,papel,expiraEm}`.
- O campo opcional `repositorio` do convite aceita apenas `proprietario/repo` em minúsculas com papel `colaborador`. A API devolve essa indicação só ao destinatário. Atualize o servidor e os dois clientes antes de usar o campo.
- Cada evento inclui os campos publicados, o autor validado e o horário `em`. Todos os horários usam milissegundos desde a época Unix. Publique um UUID opaco por agente e uma sequência inteira positiva crescente por sala, autor e agente. Reenviar o último evento idêntico é seguro. Eventos atrasados ou conflitantes recebem 409.
- O rótulo opcional tem até 60 caracteres e segue o formato de nome da sala. Nunca é preenchido a partir de comandos ou pedidos.
- A função aceita `diretor`, `frontend`, `backend`, `qa`, `design`, `prompt`, `integracao`, `release` ou `agente`. Os estados são `disponivel`, `executando`, `aguardando`, `concluido`, `erro` e `pausado`. Campos extras são recusados.
- Consulta da sala e publicação atualizam a presença. Após 45 segundos sem sinal, exiba o participante como ausente. Nenhuma conclusão de tarefa é inferida. Ao pausar, interrompa consultas e envios pendentes e chame `/pausar`. O servidor acrescenta uma pausa com sequência anterior + 1 aos agentes publicados e encerra a presença. A próxima consulta da sala volta a indicar presença.
- Participantes, inclusive os novos, veem até 200 eventos por consulta em ordem cronológica dos últimos sete dias. Eventos antigos ficam indisponíveis na leitura e são limpos ao iniciar o serviço e a cada hora. A presença fica em memória e some ao reiniciar.

### Listas de código

- Veja o [fluxo no Electron](../docs/atlas-e-salas.md#código-em-equipe). O campo `repositorio` é o par proprietário/repositório em minúsculas. Não envie URLs, credenciais ou conteúdo. Os itens de leitura trazem os campos publicados mais `autor`, `em` e `pareceres`. Cada parecer contém `autor`, `em` e `decisao`.
- O responsável e colaboradores podem publicar uma lista por pessoa, renová-la com dados idênticos e o mesmo UUID ou substituí-la com novo UUID. Pareceres de terceiros usam `aprovado` ou `ajustes`. Não há autoaprovação. Trocar ou retirar a lista descarta os pareceres recebidos. Remover um membro ou torná-lo observador também retira os pareceres que ele escreveu.
- A sala aceita 32 listas simultâneas e até 32 pareceres por lista. O transporte direto suporta até 24 conexões. Os nomes selecionados e os pareceres ficam em memória mesmo no servidor com banco persistente. A lista expira após 90 segundos sem renovação. O serviço retém em memória os identificadores de versões por até um dia para rejeitar reenvios atrasados.

### Inspeção

O serviço mantém uma cópia temporária por sala, renovada pelo responsável a cada 30 segundos. Após 90 segundos sem renovação ela deixa de estar disponível. O limite HTTP de 2.048 bytes aumenta para 160 KiB somente na publicação de uma cópia. Confira também o limite do proxy reverso. Cada comentário tem até 500 caracteres e 1.000 bytes em JSON. Cada cópia permite até 64 comentários. O caminho recebido na sala só seleciona um item da cópia publicada, nunca uma leitura no disco do responsável.

### Reservas

- [Coordenação entre computadores](../docs/atlas-e-salas.md#coordenação-entre-computadores) funciona nas salas diretas e hospedadas. Use UUIDs opacos distintos para a reserva e o agente. Um participante com permissão de escrita pode manter um grupo por agente e repositório. Limites de 32 grupos por sala, 12 caminhos por grupo e 1.000 bytes na lista JSON.
- A consulta acrescenta `autor`, `em`, `estado` (`ativa` ou `fila`) e `bloqueios` (IDs anteriores que disputam caminhos). Os caminhos são relativos ao repositório e comparados em NFC e minúsculas, independentemente da branch.
- Se Ana reservar `src/menu` e Bia pedir `src/menu/index.ts`, a segunda reserva aguarda a primeira. O [Git reconhece o conflito entre arquivo e diretório](https://git-scm.com/docs/git-merge-tree). Os caminhos irmãos `src/menu/item.ts` e `src/menu/busca.ts` continuam independentes quando ninguém reservou o próprio `src/menu`.
- A comparação também ignora pontos e espaços finais de cada segmento para evitar colisões com as [regras de nomes do Windows](https://learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file). A aba **Código** distingue nomes idênticos de riscos de conflito. O Ayllu preserva os nomes originais, não altera arquivos e não impede edições por fora da fila. Use a mesma versão nos clientes e no servidor para que todos validem a fila da mesma forma.
- Apenas o autor pode renovar com o mesmo corpo ou liberar pelo ID. Renovar a cada 30 segundos mantém a posição. A fila é temporária e expira individualmente em 90 segundos. Use novo UUID após a liberação ou expiração. O serviço guarda IDs por até um dia para evitar a reativação por mensagens atrasadas.

### Delegações

- [Fluxo entre computadores](../docs/atlas-e-salas.md#delegação-entre-computadores). Somente responsáveis e colaboradores têm acesso. Ofertas usam UUIDs opacos e expiram após 90 segundos sem renovação. O limite é de 32 ofertas por sala. O servidor acrescenta `autor` e `em` e indica indisponibilidade enquanto houver pedido ativo.
- Cada pedido exige uma oferta disponível de outro participante, uma lista com as mesmas restrições das reservas e um resumo de uma linha com 3 a 240 caracteres. O corpo JSON aceita até 2.048 bytes. Os filtros de segredos comuns são preventivos e não garantem sigilo. O serviço processa o conteúdo. Somente os dois participantes envolvidos recebem o item na consulta.
- O estado inicial é `pendente`. O autor pode cancelar antes do aceite. O destinatário pode recusar ou aceitar e depois marcar execução, conclusão, cancelamento ou falha conforme a etapa. O registro é temporário. Pedidos pendentes expiram em 10 minutos e ativos em até 24 horas. Resultados ficam por até uma hora, sujeitos ao limite de itens recentes. Há proteção contra reutilização de IDs por 48 horas e limite de 4.096 pedidos por autor e sala nesse período.
- Retirar uma oferta encerra os pedidos vinculados. Pausa, rebaixamento para observador e remoção retiram as ofertas e os pedidos do participante. Nenhuma dessas rotas executa comandos. A reserva e a execução da entrega são operações separadas, iniciadas no cliente de destino.

## Limites e testes

O piloto usa uma instância com SQLite, consulta periódica e credenciais individuais geridas pelo operador. Não há cadastro público, integração de login, auditoria administrativa, paginação completa de histórico ou garantia de latência em rede externa. Antes da abertura pública, reavalie autorização por dispositivo, retenção, cópias de segurança, volume e monitoração. A prova de integração usa HTTP de loopback, usuários fictícios e banco temporário.

```sh
prune run -- node --test tests/collaboration.test.js tests/codigo-sala.test.js tests/coordenacao-sala.test.js tests/shared-coordination.test.js tests/shared-path-conflicts.test.js tests/inspection.test.js tests/delegacao-sala.test.js tests/delegation-ranking.test.js tests/shared-code.test.js tests/shared-activity.test.js
AYLLU_TEST_DESKTOP=1 prune run -- node --test tests/shared.playwright.mjs
AYLLU_TEST_DESKTOP=1 AYLLU_COORDENACAO=1 prune run -- node --test tests/shared-code.playwright.mjs
AYLLU_TEST_DESKTOP=1 AYLLU_COORDENACAO=1 AYLLU_CODIGO_DIRETO=1 prune run -- node --test tests/shared-code.playwright.mjs
AYLLU_TEST_DESKTOP=1 AYLLU_INSPECAO=1 prune run -- node --test tests/shared-code.playwright.mjs
AYLLU_TEST_DESKTOP=1 AYLLU_INSPECAO=1 AYLLU_CODIGO_DIRETO=1 prune run -- node --test tests/shared-code.playwright.mjs
AYLLU_TEST_DESKTOP=1 AYLLU_DELEGACAO=1 prune run -- node --test tests/shared-code.playwright.mjs
AYLLU_TEST_DESKTOP=1 AYLLU_DELEGACAO=1 AYLLU_CODIGO_DIRETO=1 prune run -- node --test tests/shared-code.playwright.mjs
```

Adicione `AYLLU_CODIGO_DEMO=1` ao teste de coordenação ou delegação para manter as duas janelas de demonstração abertas. O teste cria clones e perfis temporários com comandos GitHub e Codex simulados. Feche uma das janelas para encerrar os dois perfis.

Referências consultadas para [controle por rota e HTTPS da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html), [presença efêmera do Yjs](https://docs.yjs.dev/getting-started/adding-awareness), [permissões do GitHub](https://docs.github.com/en/organizations/managing-user-access-to-your-organizations-repositories/managing-repository-roles/repository-roles-for-an-organization) e [acesso de convidados no Live Share](https://learn.microsoft.com/en-us/visualstudio/liveshare/reference/security).
