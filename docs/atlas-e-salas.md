# Atlas e salas de equipe

Estas mudanças estão no código em desenvolvimento. Os instaladores da versão 2.4.0 não incluem o Atlas nem as salas.

## Antes de atualizar

O primeiro uso desta versão migra o SQLite do esquema 7 para o 8 para manter o estado de arquivamento. Feche o Ayllu e guarde uma cópia do perfil inteiro antes de usar uma base real. Uma versão antiga pode recusar o novo banco. Para testar sem migrar a base, use `AYLLU_DATA_DIR` e `--user-data-dir` em pastas de teste separadas.

## 2.5 · Projetos e cidades

- Clique em **Novo projeto** e indique a pasta. O servidor reserva o próximo lote disponível e verifica o caminho físico para evitar duplicatas. Escolha **Cidade no mapa** para definir onde o prédio aparece. Se a cidade estiver cheia, o formulário sugere outra com vaga ou uma nova.
- Abra **Atlas** e busque pelo nome, pela pasta ou pela cidade. A tecla Enter abre o primeiro resultado. A estrela fixa os favoritos acima dos projetos recentes. Use **Precisam de mim** para localizar revisões e **Em execução** para ver projetos com agentes trabalhando.
- Selecione uma cidade na lateral do Atlas. Use **Renomear** para organizar por cliente ou contexto e **Ver cidade** para viajar. Em **Panorâmica**, as setas percorrem as cidades ocupadas e o nome abre a lista correspondente. A navegação seleciona um projeto da cidade de destino. Confira o projeto na barra superior antes de enviar comandos.
- O botão **Organizar** da linha permite trocar a cidade do prédio sem mover a pasta. Nomes, posições e favoritos são preferências do perfil local. O endereço salvo no banco permanece estável.
- Para arquivar, encerre os terminais, resolva revisões e tarefas e pause automações. Cancele ou aguarde as entregas agendadas. O projeto sai da cidade e preserva a pasta, os agentes e o histórico. Em **Arquivados**, clique em **Restaurar**. A pasta precisa estar acessível.

A Baía do Sol tem ilhas e canais. A Vila do Cobre tem praças, feira e bonde. A Serra dos Cedros tem trilhas, rio e pontes. Os três ambientes se alternam com variações. O mapa desenha uma região por vez e o cliente pede dados detalhados dos projetos selecionados. Os demais mantêm status e execução no servidor.

O ensaio em um Mac Apple M2 usa pastas temporárias, nove agentes cadastrados por projeto, sem consumo de modelos reais. A busca mede o tempo entre o evento de entrada e o cálculo do layout, com 40 amostras por tamanho. A memória é a soma aproximada dos conjuntos de trabalho dos processos Electron. O tempo de abertura inclui a animação inicial. São indicadores locais, não limites garantidos para repositórios grandes.

| Pastas temporárias | Cidades | Abertura | Memória aproximada | Busca local, p95 |
| ---: | ---: | ---: | ---: | ---: |
| 6 | 1 | 3,72 s | 391 MiB | 1,9 ms |
| 30 | 5 | 4,00 s | 447 MiB | 5,2 ms |
| 100 | 17 | 4,69 s | 417 MiB | 12,7 ms |

Cada linha é uma inicialização independente. A contagem de agentes representa o cadastro e não indica quantos processos de IA o computador suporta simultaneamente. Os testes de interface também verificam a criação do sétimo projeto, persistência, favoritos, movimentação, arquivamento, restauração e a largura do Atlas em 1024, 1366 e 1920 pixels.

## 2.6 · Piloto entre pessoas

No Electron, uma sala temporária permite convidar pessoas sem configurar um servidor. Para manter uma sala independente do computador anfitrião, consulte a [opção de servidor próprio](../collaboration/README.md).

1. Abra **Equipes** na barra superior ou use o ícone de pessoas de um projeto no **Atlas**. Dê um nome público à sala e escolha seu nome. Use **Mesma rede local** para computadores na mesma rede ou **Internet** experimental para redes diferentes. Mantenha o Ayllu do anfitrião aberto e conectado. A conexão pela Internet depende dos roteadores e da descoberta pública via HyperDHT.
2. Escolha **Observador** para acompanhar ou **Colaborador** para também publicar agentes. Clique em **Gerar link de convite** e copie o link. Envie-o em privado. Quem recebe abre o Ayllu e escolhe **Entrar com link**. Gere um link para cada pessoa. Ele funciona uma vez e expira em até 24 horas ou quando a sala é encerrada.
3. Para [clonar pelo convite](#clonar-pelo-convite), inclua o projeto no convite de **Colaborador**. Quem já tem a pasta pode usar **Adicionar pasta…** ou **Escolher projeto local**. A aba **Inspeção** funciona sem baixar o projeto.
4. Confira o projeto local e marque os agentes. Verifique o que sairá da máquina. Digite um rótulo público opcional por agente e clique em **Publicar selecionados**. O rótulo é manual e continua visível em tarefas seguintes até mudar a publicação. Nunca escreva segredos nele.
5. Em **Ver equipe no mapa**, escolha o projeto correspondente neste computador. O mapa mostra até três agentes remotos e abre a sala ao clicar na prévia. Clique no agente da sala para ver o histórico publicado. Cada linha identifica o dono. Uma ausência significa que o sinal ficou desatualizado. Os terminais e as permissões de execução seguem locais.
6. Ao fechar o painel, a sessão continua. Use **Equipes → Pausar** para interromper. Ao retomar, marque os agentes novamente. Em **Quem pode ver**, o responsável troca permissões sem outro convite. Tornar alguém observador apaga os eventos dessa pessoa. Remover um membro elimina as publicações dele e impede novas consultas. As pessoas podem ter guardado cópias do que já viram.

Para voltar após reiniciar, marque **Lembrar esta sala neste computador** ao criar ou aceitar o convite. Cada pessoa decide separadamente. O anfitrião precisa guardar o acesso e usar **Retomar sala** para reabrir a mesma sala após reiniciar. Convites pendentes e o histórico da sala direta não sobrevivem ao reinício do anfitrião. Consulte os [limites de retomada e rede](../collaboration/README.md#pausa-e-retomada).

Neste piloto há uma sala ativa por janela, consulta aproximadamente a cada 1,4 segundo com rede estável e até 200 eventos dos últimos sete dias. Os filtros **Privados** e **Compartilhados** refletem a publicação ativa da sessão. O vínculo com a cópia local é conferido pela pessoa. A aba **Código** compara os remotos Git das listas publicadas. A sala não executa comandos remotos nem sincroniza arquivos. Os IDs de agente são opacos e específicos da sessão. Uma reconexão de rede mantém esses IDs, mas sair e fazer login novamente inicia outra sessão.

### Clonar pelo convite

1. Use a mesma versão do Ayllu nos dois computadores, com Git instalado. No computador do anfitrião, abra **Equipes → Convidar pessoas → Colaborador**. Em **Projeto do GitHub**, selecione o projeto e confira o endereço antes de gerar o link. O Ayllu lê o remoto `origin` do GitHub. A opção **Sem repositório** continua disponível.
2. Envie o link em privado. O nome do repositório aparece para o convidado depois que ele entra. O convite concede acesso à sala. Pedidos de acesso a repositórios privados devem ser resolvidos separadamente no GitHub.
3. No outro computador, acesse **Equipes → Entrar com link**. Na aba **Atividade**, confira o repositório. Para código público, use **Público · sem login**. Para código privado, clique em **Conectar GitHub** e autorize a própria conta em [github.com/login/device](https://github.com/login/device). Se já houver uma sessão ou token salvo, selecione-o na lista. Sem o GitHub CLI, use **Usar token uma vez** com leitura de conteúdo para esse repositório. Não envie o código nem o token a outra pessoa.
4. Clique em **Escolher pasta e clonar…**. Escolha a pasta que vai conter a nova subpasta. O Ayllu clona a partir do GitHub, preserva pastas existentes e cadastra a cópia. Selecione **Abrir projeto**. A publicação dos agentes continua manual.

A cópia corresponde ao ramo padrão publicado no GitHub. Alterações locais do anfitrião, submódulos e conteúdo de arquivos Git LFS ficam de fora. Revogar a participação interrompe a oferta na sala. Cópias já baixadas continuam no computador do colaborador. Para retirar acesso ao GitHub, ajuste as permissões no próprio repositório.

**Teste em duas casas**

- Use duas conexões independentes, por exemplo banda larga em uma casa e dados móveis na outra. Escolha **Internet · experimental**, mantenha o anfitrião conectado e comece com um repositório público de teste.
- Se houver também alguém no mesmo roteador do anfitrião, a opção **Aceitar também conexões no mesmo Wi-Fi** permite uma rota local na sala de Internet. Vem desmarcada. Ao ativá-la, quem tem a chave da sala pode ver IPs locais do anfitrião durante a conexão. Para testar entre casas, deixe-a desmarcada.
- Confirme que ambos veem **2 / 2 online**. Compare o nome do repositório, abra a cópia e confira um arquivo conhecido. Quem clonou pode publicar um agente de teste e verificar se o outro computador vê a atividade.
- Remova o convidado e confira se ele perdeu a sala e se o link antigo é recusado. Se a conexão falhar, registre a mensagem, versão e sistema dos dois lados sem compartilhar links ou credenciais. Algumas redes bloqueiam a descoberta ou o tráfego UDP. O teste com dois perfis na mesma máquina não comprova a conexão entre roteadores distintos.

O [login do GitHub CLI](https://cli.github.com/manual/gh_auth_login) pode salvar a credencial em arquivo de texto quando o cofre do sistema não estiver disponível. Consulte também [clonagem pelo GitHub](https://docs.github.com/en/repositories/creating-and-managing-repositories/cloning-a-repository) e [conectividade HyperDHT](https://github.com/holepunchto/hyperdht).

### Inspeção de código

A **Inspeção** funciona mesmo quando o convidado não tem uma cópia do projeto. Use uma sala com pessoas de confiança. Todos os seus membros, inclusive quem entrar durante a inspeção, podem ler os arquivos selecionados.

| Ação | Responsável | Colaborador | Observador |
| --- | --- | --- | --- |
| Escolher, conferir e compartilhar a cópia | Sim | Não | Não |
| Navegar nas pastas compartilhadas e ler comentários | Sim | Sim | Sim |
| Comentar em uma linha | Sim | Sim | Se o responsável permitir nesta cópia |
| Resolver um comentário na sala ou encerrar a inspeção | Sim | Não | Não |
| Alterar arquivos pelo visor | Não | Não | Não |

1. No Atlas, abra a sala e confira **Quem pode ver**. Em **Inspeção**, escolha o projeto local. Expanda pastas ou busque o caminho. Marque os arquivos que deseja mostrar. Não há seleção automática da pasta inteira.
2. Clique em **Conferir seleção**. Verifique cada arquivo, inclusive comentários no código e dados pessoais. Os filtros tentam excluir arquivos privados, ignorados, links, binários e segredos comuns. A detecção pode falhar. A árvore privada considera até 4.096 candidatos. A cópia aceita até 32 arquivos de texto de até 64 KiB cada e 160 KiB no total com os metadados.
3. Para permitir que observadores deixem notas, marque **Permitir comentários de observadores**. Clique em **Compartilhar**. A aplicação envia os caminhos e o conteúdo da prévia ao servidor da sala ou ao anfitrião. Mudanças posteriores na pasta ficam fora da cópia. Encerre e publique outra para atualizar.
4. O convidado abre **Inspeção** e clica no número de uma linha. Escreve o comentário e clica em **Comentar**. A nota fica visível na sala. **Próxima nota** percorre as linhas com pendências. Se uma linha tiver vários comentários, todos aparecem juntos na mesma parada. **Resolver** encerra a pendência para todos.
5. Após a sincronização, o responsável pode consultar as notas abertas em **Arquivos** e ao criar uma ficha em **Entregas**. O banco local guarda autor, texto, caminho, número da linha, identificadores e assinatura da versão. Não guarda o código da inspeção. Se o conteúdo mudar, a nota aparece como **Versão anterior** sem marcar a linha atual. **Resolver localmente** só remove a pendência no seu perfil. O limite local de mil notas por projeto se aplica somente às resolvidas. As pendentes ficam salvas até a resolução ou limpeza dos dados. A aplicação não inclui os comentários automaticamente nos pedidos à IA.
6. **Encerrar inspeção** ou **Pausar** retira a cópia da sala. Fechar apenas o painel continua compartilhando. A cópia expira em 90 segundos sem renovação. Os convidados podem ter guardado o conteúdo que já viram. Ao pausar, o responsável salva as últimas notas confirmadas na mesma operação que retira a cópia. Em servidores antigos, espere a sincronização ou use **Encerrar inspeção** antes de pausar.

A leitura com permissões distintas segue a referência do [Live Share](https://learn.microsoft.com/en-us/visualstudio/liveshare/reference/security). O comentário associado ao número de linha segue a referência da [revisão de código no GitHub](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/commenting-on-a-pull-request).

### Código em equipe

1. Em **Salas da equipe → Código**, escolha um projeto na raiz de um repositório Git com uma branch, pelo menos um commit e um remoto `origin` do github.com em HTTPS sem credenciais ou SSH. Escolha a pasta principal ou uma tarefa isolada preparada. **Criar tarefa isolada** abre o formulário de Entregas do projeto ativo.
2. Confira a prévia. Na pasta principal ela considera o índice, as modificações locais e arquivos novos que o Git não ignora. Na tarefa isolada também inclui a diferença entre o commit de partida e o commit atual. Uma tarefa pode identificar a função do agente e o PR da revisão. Edições da pasta principal não são atribuídas a um agente específico.
3. Desmarque nomes que devam permanecer privados e clique em **Compartilhar lista**. A equipe vê usuário, repositório, branch, commit, nomes relativos selecionados e, quando disponíveis, função e número do PR. Os filtros omitem nomes potencialmente sensíveis. Ainda assim, confira se os nomes contam algo privado. A prévia tem até 32 caminhos e 1.200 bytes na lista em JSON. **Lista parcial** indica que a comparação pode estar incompleta.
4. Em **Revisão da equipe**, confira **Mesmo repositório** e os caminhos em comum. O Ayllu normaliza o nome do proprietário e do repositório informado pelo Git local e compara os caminhos exatos. Dois nomes iguais podem corresponder a mudanças em linhas diferentes. Os dados publicados são declarados pelos participantes, sem comprovação de titularidade no GitHub.
5. Use **Aprovar lista** ou **Pedir ajustes** para registrar um parecer sobre a lista de outra pessoa no mesmo repositório. O parecer não aprova um diff, não altera o PR e não permite fazer merge. Observadores podem acompanhar. Para revisar as linhas, abra o PR no GitHub ou a ficha da tarefa local.
6. **Atualizar** relê o Git e a equipe. A publicação continua fixa mesmo com o painel fechado. Use **Retirar da sala** e compartilhe novamente para substituir a seleção. A nova lista começa sem pareceres. As listas ficam em memória e expiram após 90 segundos sem renovação. A sessão ativa renova a mesma lista a cada 30 segundos, sem incluir novos arquivos. Ao pausar, a publicação é retirada.

**Consultar GitHub** faz uma leitura privada sob demanda. Usa o token selecionado em **Configurações → Integrações → GitHub** ou o GitHub CLI autenticado. A consulta pede até 20 PRs abertos com atualização mais recente no `origin` local, desconsidera forks e mostra branch, destino e decisão de revisão. O Ayllu avisa quando o commit do PR diverge da lista. Para atualizar esse resultado, consulte novamente. A resposta não é publicada na sala.

### Coordenação entre computadores

Cada pessoa trabalha na própria cópia do mesmo repositório GitHub. Os computadores precisam estar na mesma sala, direta ou hospedada, com versões que suportem a fila. Não é necessário publicar a lista de código para reservar arquivos.

1. Em **Salas da equipe → Código**, confira o projeto. Em **Coordenação**, escolha o agente local e marque arquivos da prévia ou adicione caminhos relativos, como `src/catalogo.ts`. Confira se os nomes podem ser compartilhados antes de clicar em **Reservar arquivos**.
2. Se Gabriel já reservou `src/catalogo.ts`, Ana pode **Entrar na fila** ou usar **Selecionar só os livres** para adiantar outros arquivos. Cada grupo entra inteiro, por ordem de chegada nos caminhos em comum, inclusive entre branches diferentes. A fila exibe quem aguarda quem. Observadores podem acompanhar.
3. Ao chegar a vez de Ana, o Ayllu avisa e habilita **Criar tarefa isolada** no computador dela. Com o projeto ativo, ela descreve a tarefa e confirma o início. A reserva é conferida novamente antes de chamar a IA. Nada é executado por ordem de outro computador.
4. Aceitar ou cancelar a entrega vinculada libera os arquivos. Para desistir antes, use **Liberar arquivos** ou **Sair da fila**. Pausar a participação ou perder permissão de escrita também libera a vez. A janela da sala pode ficar fechada. O app renova a reserva a cada 30 segundos e a sala a descarta depois de 90 segundos sem renovação.

**Avisos locais.** Se `src/filtros.ts` importar `src/catalogo.ts`, a tela sinaliza quem reservou o catálogo. Essa leitura considera importações relativas diretas por literais em até 16 arquivos JS/TS da prévia, com limite de 32 KiB por arquivo e até 32 relações. Aliases, caminhos calculados e dependências indiretas podem passar despercebidos. A análise não executa módulos. A reserva compartilha identificadores, função, repositório e caminhos selecionados. Código, relações de importação e texto do pedido ficam fora da fila.

**Limites.** A ficha imediata de um projeto associado também confere caminhos relativos citados explicitamente no pedido e nos critérios. Uma reserva organiza o trabalho na sala, sem travar o Git, o editor, os terminais ou fichas agendadas. Não impõe quais arquivos o agente pode editar. A expiração não interrompe processos. Antes de retomar após desconexão, confira a fila e sincronize as alterações pelo Git.

A implementação adapta as [reservas de arquivo do Git LFS](https://github.com/git-lfs/git-lfs/blob/main/docs/api/locking.md), a [renovação de Leases do Kubernetes](https://kubernetes.io/docs/concepts/architecture/leases/) e a [visualização de dependências do GitHub](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-issue-dependencies).

### Delegação entre computadores

Use **Salas da equipe → Delegação** com duas pessoas na mesma sala direta ou hospedada. Cada uma precisa ter uma cópia local do mesmo repositório GitHub, conforme os requisitos da [aba Código](#código-em-equipe). Escolha a pasta em **Código**. Não é necessário publicar uma lista de alterações. Use a versão atual do aplicativo nos dois computadores e, se a sala for hospedada, atualize o serviço.

**Exemplo com Gabriel e Ana**

1. Ana escolhe **Eng. Frontend** em **Neste computador** e clica em **Oferecer agente**. Apenas agentes de desenvolvimento que podem receber uma entrega local são elegíveis. A sala recebe um identificador temporário, a função, o repositório e a disponibilidade. É possível oferecer outros agentes ou retirar uma oferta livre.
2. Gabriel escreve “Ajuste o filtro de categorias do frontend” e indica `src/catalogo.ts`. O Diretor compara agentes oferecidos por outros participantes no mesmo repositório. Gabriel confere a sugestão, pode escolher outro candidato disponível e clica em **Enviar para Ana**.
3. Ana tem 10 minutos para **Recusar** ou **Aceitar e reservar**. Gabriel pode cancelar enquanto aguarda. A recusa não cria uma reserva nem inicia uma IA. Ao aceitar, Ana entra na [fila de arquivos](#coordenação-entre-computadores). Os caminhos passam a ser visíveis na sala. Se houver conflito, aguarde a liberação.
4. Com o projeto ativo, Ana escolhe **Revisar e iniciar**. Confira as instruções, os caminhos e os critérios. Trate pedidos externos como conteúdo de terceiros. Só a confirmação local inicia a tarefa isolada, com a IA e as permissões desse computador. O remetente não define comandos de preparação ou verificação.
5. Gabriel acompanha **Enviadas**. A tarefa fica **Em execução** durante a implementação e a revisão local. Quando Ana aceita a entrega verificada, o estado passa para **Concluída** e os arquivos são liberados. Para compartilhar alterações, use o fluxo normal de Git e revisão. A conclusão não envia código nem faz merge.

**Como funciona a sugestão.** A seleção usa regras locais, sem consulta a um modelo. Primeiro elimina agentes indisponíveis, reservados, já delegados, de outro repositório ou fora da especialidade escolhida. Em modo automático, palavras do pedido têm mais peso que nomes de arquivos. A carga visível de cada participante também influencia a ordem. “Sem fila visível” considera o que a sala permite consultar. A sugestão não verifica a qualidade do agente nem garante que sua cópia esteja atualizada.

**Privacidade e desconexão.** Apenas responsáveis e colaboradores podem delegar. Remetente e destinatário consultam o pedido. O anfitrião ou servidor também processa o texto e os caminhos. Nunca envie segredos. A oferta precisa de renovação e expira após 90 segundos sem sinal. Perder a oferta, pausar ou perder permissões pode encerrar o acompanhamento. A sala não desliga processos locais já iniciados. Ao retornar, confira **Entregas** antes de repetir qualquer pedido.

O desenho da sugestão usa como referência os [filtros e a pontuação do Kubernetes](https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/) e a [distribuição de revisões do GitHub](https://docs.github.com/en/enterprise-server%403.20/organizations/organizing-members-into-teams/managing-code-review-settings-for-your-team). A separação entre pedido, decisão e execução segue a ideia do [ciclo de tarefas do A2A](https://a2a-protocol.org/v1.0.1/topics/life-of-a-task/). A sala usa o protocolo próprio do Ayllu.

<a id="revisao-local"></a>
## 2.7 · Revisão local

1. Vincule a pasta raiz do repositório e selecione uma branch com pelo menos um commit. Se ainda não houver commit, use o terminal na pasta principal e trabalhe em uma tarefa por vez.
2. Clique em **Tarefa isolada** na abertura do terminal ou selecione esse modo no campo de pedidos. Confira o agente, o pedido, os critérios e o comando antes de iniciar. O atalho sugere o comando do projeto ou `git diff --check HEAD`. Esse último procura erros de espaços e marcadores de conflito em arquivos rastreados. Substitua pelo comando de testes adequado para verificar o comportamento.
3. A ficha parte do último commit em uma branch própria. Rascunhos locais, dependências e arquivos ignorados ficam na pasta original. Copiar um arquivo ignorado ou executar um comando de preparação depende de uma escolha na ficha. Cada worktree ocupa espaço em disco e compartilha o repositório Git. O agente continua com as permissões da sua CLI e do sistema operacional.
4. Abra a ficha em **Entregas**. Se um arquivo também mudou na pasta principal ou em outra ficha ativa deste projeto, o aviso mostra a origem. Clique no nome da outra tarefa para abri-la. Isso indica uma possível sobreposição por arquivo, inclusive em linhas diferentes. Use **Atualizar comparação** para conferir mudanças externas.
5. Clique no número da linha e salve o comentário. A nota fica no banco local. **Pedir ajuste ao agente** envia a nota ao responsável pela última tentativa, usando a IA configurada e a mesma pasta. O Ayllu recusa um ajuste se a assinatura da revisão mudou. Notas anteriores continuam no histórico. Uma alteração exige nova verificação para aceitar a entrega.
6. Aceitar registra a decisão na ficha. O código continua na branch da tarefa. A publicação e a integração exigem ações separadas. A sala de equipe não recebe o conteúdo das comparações ou comentários.

A comparação examina até 48 caminhos, a pasta principal e até 12 outras fichas ativas. A prévia limita cada arquivo a 128 KiB e o conjunto de alterações a 64 KiB ou 1.500 linhas, o que vier primeiro. A interface avisa quando a cobertura é parcial. Revise também pelo Git antes de integrar alterações grandes ou que envolvam arquivos protegidos. O piloto local não compara automaticamente as cópias de outros computadores.

### Comparar com pull requests

Quando o remoto de leitura `origin` aponta para github.com e há alterações, a ficha em revisão oferece **Comparar com PRs abertos**. Confira o repositório e a branch de destino indicados. É preciso ter a [CLI gh](https://cli.github.com/manual/gh_api) instalada e acesso de leitura ao repositório com a conta ativa na CLI.

A consulta manual traz os metadados de até dez PRs abertos mais recentemente atualizados para a mesma base, incluindo até cem caminhos por PR. O Ayllu desconsidera a própria branch e compara os nomes no computador. O GitHub recebe o repositório e a branch base como parâmetros, sem o pedido, a lista de arquivos locais ou o comentário. A comparação pode deixar de identificar um arquivo renomeado. Um aviso indica cobertura parcial quando há resultados além dos limites.

O resultado mostra o horário da consulta e um link para cada PR com arquivos em comum. Clique em **Atualizar PRs** para consultar novamente. A consulta não faz push, não posta comentários e não altera o código. Os resultados são temporários. Uma falha de conexão deixa a revisão local disponível.

## Verificação

Use as dependências do repositório, Playwright e o navegador de testes. Execute a partir da raiz do pacote.

```sh
prune run -- npm run typecheck
prune run -- npm --silent test
AYLLU_TEST_DESKTOP=1 prune run -- node --test --test-concurrency=1 tests/atlas.playwright.mjs tests/shared.playwright.mjs tests/room-resume.playwright.mjs tests/shared-code.playwright.mjs tests/delivery-review.playwright.mjs
AYLLU_TEST_DESKTOP=1 AYLLU_CODIGO_DIRETO=1 prune run -- node --test tests/shared-code.playwright.mjs
```

Para testar convites de GitHub no Mac, execute `AYLLU_TEST_DESKTOP=1 prune run -- node --test tests/github-invite.playwright.mjs`. Por padrão, a autenticação e o repositório são locais e simulados. Com `AYLLU_GITHUB_PUBLICO=1`, o teste clona o repositório público `octocat/hello-world` pelo GitHub. Com `AYLLU_GITHUB_INTERNET=1`, ele usa a descoberta pública HyperDHT e habilita a rota local para os dois perfis do mesmo Mac. Essa opção expõe o IP e a chave pública da sala à rede de descoberta. Para testar o pacote, defina `AYLLU_GITHUB_APP` com o caminho do executável dentro de Ayllu.app.

O teste das salas usa duas instâncias Electron com perfis descartáveis e credenciais independentes. Uma CLI de teste simula a implementação. A delegação, a atualização de estado, a publicação e a revogação percorrem o fluxo real. O teste local não cobre redes externas, assinatura dos instaladores ou Windows.

O teste de Código cria dois clones descartáveis com remotos de exemplo em SSH e HTTPS. Uma resposta simulada do GitHub CLI permite verificar o estado dos PRs sem publicar código. A variação direta usa a rede local. Para abrir a demonstração de loopback, execute `AYLLU_TEST_DESKTOP=1 AYLLU_CODIGO_DEMO=1 node --test tests/shared-code.playwright.mjs` e feche a janela do anfitrião para terminar.

O teste de revisão cria um repositório temporário, mantém uma edição na pasta principal e usa duas tarefas com uma CLI simulada. Ele confere o aviso, a persistência da nota depois de recarregar a janela e o ajuste na pasta correta. O GitHub é simulado pela CLI de teste, incluindo falha e recuperação de conexão.

## Referências de projeto

- O [controle de código do VS Code](https://code.visualstudio.com/docs/sourcecontrol/overview) orientou a separação entre a lista local e a revisão. As [decisões de revisão do GitHub](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/about-pull-request-reviews), os [conflitos de merge](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/addressing-merge-conflicts/about-merge-conflicts) e a [consulta via GitHub CLI](https://cli.github.com/manual/gh_api) orientaram a comparação.

- A [documentação do Git](https://git-scm.com/docs/git-worktree) e as [worktrees do Orca](https://orca.dev/docs/model/worktrees) orientaram o isolamento. Os [comentários de revisão do GitHub](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/commenting-on-a-pull-request) orientaram as notas por linha.

- [Octopath Traveler II](https://www.nintendo.com/us/store/products/octopath-traveler-ii-switch/), [Sea of Stars](https://www.nintendo.com/us/store/products/sea-of-stars-switch/) e [Eastward](https://eastwardgame.com/) inspiraram a diferenciação dos ambientes e as rotas. O desenho é original, gerado em código.
- As [visões de projetos do Linear](https://linear.app/docs/projects) e as [pastas do VS Code](https://code.visualstudio.com/docs/editing/workspaces/workspaces) orientaram a busca e a separação entre pasta e posição no mapa.
- O [guia de segurança do Electron](https://www.electronjs.org/docs/latest/tutorial/security), as [permissões do Live Share](https://learn.microsoft.com/en-us/visualstudio/liveshare/reference/security) e a [presença no Yjs](https://docs.yjs.dev/getting-started/adding-awareness) orientaram a validação da origem, a separação de papéis e a distinção entre presença e histórico.
