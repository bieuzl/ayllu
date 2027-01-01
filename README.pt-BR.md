<p align="center">
  <img src="docs/ayllu-mark.png" width="96" height="96" alt="Logo do Ayllu">
</p>

<h1 align="center">Ayllu</h1>

[Notas da versão 3.0.0 e relatório de validação](docs/versao-unica.md)

[Contas, perfis `@handle`, espaços de equipe e convites](docs/contas-e-equipes.md)

<p align="center"><strong>Cada projeto no seu lugar.</strong><br>Abra uma pasta local, escolha um agente e acompanhe o trabalho do terminal até a verificação da entrega.</p>

<p align="center"><a href="README.md">English</a> | <strong>Português (BR)</strong></p>

<p align="center">
  <a href="https://github.com/bieuzl/ayllu/releases/tag/v3.1.1"><img src="https://img.shields.io/badge/Release-v3.1.1-blue" alt="Release v3.1.1"></a>
  <a href="https://github.com/bieuzl/ayllu/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/bieuzl/ayllu/ci.yml?branch=main&amp;label=CI" alt="Status do CI na main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/bieuzl/ayllu?label=License" alt="Licença MIT"></a>
  <a href="#macos"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v3.1.1/Ayllu-3.1.1-mac-arm64.dmg?label=macOS%20arm64" alt="Downloads do DMG macOS arm64"></a>
  <a href="#windows"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v3.1.1/Ayllu-Setup-3.1.1-win-x64.exe?label=Windows%20x64" alt="Downloads do instalador Windows x64"></a>
  <a href="https://github.com/bieuzl/ayllu/releases"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/total?label=Downloads" alt="Total de downloads das releases no GitHub"></a>
</p>

<p align="center">
  <a href="#instalação">Baixar</a> · <a href="#primeiros-passos">Primeiros passos</a> · <a href="https://bieuzl.github.io/ayllu/">Documentação</a> · <a href="https://github.com/bieuzl/ayllu/issues">Issues</a>
</p>

<p align="center">
  <img src="docs/images/archipelago.png" width="1440" alt="Panorâmica do Ayllu com sedes em ilhas ligadas por pontes, contagem de agentes e uma ilha para o próximo projeto">
</p>

## Índice

- [Visão geral e por que usar o Ayllu](#visão-geral-e-por-que-usar-o-ayllu)
- [Instalação](#instalação)
  - [Requisitos do sistema](#requisitos-do-sistema)
  - [macOS](#macos) · [Windows](#windows) · [Verificar SHA-256](#verificar-sha-256) · [Atualizar](#atualizar-o-app-desktop)
- [Primeiros passos](#primeiros-passos)
- [Conceitos e recursos](#conceitos-e-recursos)
  - [Contas, perfis `@handle`, espaços de equipe e notificações](#contas-perfis-handle-espaços-de-equipe-e-notificações)
  - [Ilhas, Atlas, Modo foco e salas dos projetos](#ilhas-atlas-modo-foco-e-salas-dos-projetos)
  - [Terminais, anexo de imagens e comunicação da equipe](#terminais-anexo-de-imagens-e-comunicação-da-equipe)
  - [Plano do Diretor e fichas de entrega](#plano-do-diretor-e-fichas-de-entrega)
  - [Histórico de consumo, cotas e Prune](#histórico-de-consumo-cotas-e-prune)
  - [Chat, Tarefa e Auto](#chat-tarefa-e-auto)
  - [Ferramentas do projeto](#ferramentas-do-projeto)
  - [Matriz de provedores](#matriz-de-provedores)
  - [Auditoria dos agentes](#auditoria-dos-agentes)
  - [MCP e Skills](#mcp-e-skills)
  - [Serviço em segundo plano e monitor SSH](#serviço-em-segundo-plano-e-monitor-ssh)
  - [Armazenamento local e privacidade](#armazenamento-local-e-privacidade)
  - [Atalhos de teclado](#atalhos-de-teclado)
- [Tour visual](#tour-visual)
- [Arquitetura e tecnologias](#arquitetura-e-tecnologias)
  - [Estrutura do projeto](#estrutura-do-projeto)
- [Desenvolvimento e build a partir do código-fonte](#desenvolvimento-e-build-a-partir-do-código-fonte)
  - [Executar localmente](#executar-localmente) · [Checagem de tipos e testes](#checagem-de-tipos-e-testes) · [Scripts do pacote](#scripts-do-pacote) · [Empacotar instaladores localmente](#empacotar-instaladores-localmente)
- [Solução de problemas e perguntas frequentes](#solução-de-problemas-e-perguntas-frequentes)
- [Roadmap](#roadmap)
  - [Já entregue até a v3.1.1](#já-entregue-até-a-v311) · [Propostas futuras](#propostas-futuras)
- [Contribuição, segurança e licença](#contribuição-segurança-e-licença)

## Visão geral e por que usar o Ayllu

Quando você executa vários agentes em abas de terminal, dá trabalho lembrar qual pasta cada sessão usa, qual modelo recebeu um pedido e se uma execução ainda está ativa, espera aprovação ou já terminou. Adicionar uma API remota ou um modelo local cria mais um lugar para acompanhar credenciais, configurações e resultados.

Cada pasta de projeto ganha uma ilha no Ayllu. Clique no prédio para ver a equipe organizada por função. Selecione um agente para trabalhar no terminal dele ou peça ao Diretor que delegue a tarefa. Cada projeto tem diretório de trabalho, equipe e fila próprios.

Um projeto pode usar motores diferentes por agente. A interface, a orquestração e o armazenamento rodam na sua máquina. Uma CLI instalada pode recorrer ao próprio serviço remoto, uma conexão por API envia pedidos ao endpoint configurado e uma instância local do Ollama pode fazer a inferência na própria máquina.

| Quando você precisa… | Por onde começar |
| --- | --- |
| Encontrar a execução que pede sua atenção | Escolha o edifício na **Panorâmica** e veja o minimapa e o painel **Atividade**. Abra o prompt pendente pelo indicador de revisão se a tarefa estiver em revisão. |
| Passar de uma pergunta para o trabalho no projeto | Pergunte em **Conversar**, mude para **Delegar tarefa** no campo de envio e escolha o roteamento automático, uma sala ou um desenvolvedor. |
| Ver o que o agente executou | Clique no agente na lateral ou no mapa. A tarefa delegada tem uma aba própria no terminal. |
| Acompanhar o consumo | Abra **Prune** para comparar a saída dos comandos antes e depois da compactação. Consulte as cotas dos provedores em **Uso**. |

Na panorâmica acima, clique no nome de um projeto para entrar no prédio. Selecione **+ Projeto** na ilha livre para vincular outra pasta.

## Instalação

| Plataforma | Download da v3.1.1 | Para que serve |
| --- | --- | --- |
| macOS Apple Silicon (arm64) | [DMG](https://github.com/bieuzl/ayllu/releases/download/v3.1.1/Ayllu-3.1.1-mac-arm64.dmg) | Arrastar o Ayllu da imagem de disco para Aplicativos. |
| macOS Apple Silicon (arm64) | [ZIP](https://github.com/bieuzl/ayllu/releases/download/v3.1.1/Ayllu-3.1.1-mac-arm64.zip) | Extrair o pacote do aplicativo a partir de um arquivo compactado. |
| Windows (x64) | [Instalador NSIS](https://github.com/bieuzl/ayllu/releases/download/v3.1.1/Ayllu-Setup-3.1.1-win-x64.exe) | Escolher a pasta de instalação e criar um atalho na área de trabalho. |
| Windows (x64) | [EXE portátil](https://github.com/bieuzl/ayllu/releases/download/v3.1.1/Ayllu-3.1.1-win-x64-portable.exe) | Abrir diretamente, sem executar um instalador. |
| Ambas as plataformas | [SHA256SUMS.txt](https://github.com/bieuzl/ayllu/releases/download/v3.1.1/SHA256SUMS.txt) | Comparar o hash SHA-256 do download com o valor publicado. |

Use o pacote desktop do seu sistema operacional. Ele inclui o Electron e o servidor embarcado. Baixe um pacote para sua plataforma e o arquivo de checksums da mesma release.

### Requisitos do sistema

| Item | Requisito |
| --- | --- |
| macOS | macOS 13 ou posterior em Apple Silicon (arm64). |
| Windows | Windows de 64 bits (x64). A configuração de empacotamento não especifica uma versão mínima do Windows. |
| Disco e RAM | Reserve espaço para o app extraído, o histórico local, os logs e os arquivos do projeto. O pacote do app macOS gerado localmente ocupa cerca de 266 MiB. O projeto não publica mínimos fixos de RAM ou disco. O espaço para os pesos e a memória de inferência do Ollama variam conforme o modelo. |
| Motor de IA | Para a primeira execução, tenha uma chave de API, uma CLI instalada e autenticada ou um servidor Ollama acessível com um modelo já baixado. O app desktop inclui seu próprio runtime. |
| Ferramentas opcionais | Git para consultar o estado do repositório e usar checkpoints. Para CLIs ou servidores MCP, use o gerenciador de pacotes e o runtime exigidos pela ferramenta escolhida. |

### macOS

1. Baixe o **DMG** ou o **ZIP** arm64 e o arquivo de checksums. [Verifique o download](#verificar-sha-256).
2. Abra o DMG e arraste o **Ayllu** para **Aplicativos**, ou extraia o ZIP e mova o **Ayllu.app** para **Aplicativos**.
3. Abra o **Ayllu**. Esta versão não tem assinatura de desenvolvedor nem notarização da Apple. Se o Gatekeeper bloquear a abertura, vá a **Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim** e confirme.
4. Se o alerta indicar que o app está danificado, siga as instruções para o pacote em [Solução de problemas e perguntas frequentes](#solução-de-problemas-e-perguntas-frequentes). Consulte também o [guia de instalação em docs](docs/index.html#downloads) ou a [versão publicada](https://bieuzl.github.io/ayllu/#downloads).

### Windows

1. Baixe o **Instalador NSIS** ou o **EXE portátil** x64 e o arquivo de checksums. [Verifique o download](#verificar-sha-256).
2. Com o **NSIS**, execute o instalador, escolha uma pasta de instalação e abra o Ayllu pelo atalho na área de trabalho. Com o **Portátil**, guarde o EXE na pasta de sua escolha e execute-o diretamente.
3. O Windows pode exibir um alerta do SmartScreen para a versão sem assinatura. Se o Windows oferecer a opção e o hash corresponder, selecione **Mais informações → Executar assim mesmo**.
4. As duas versões gravam os dados no [diretório de dados do app](#armazenamento-local-e-privacidade), inclusive ao executar o EXE portátil de outra pasta.

### Verificar SHA-256

<details>
<summary>Comandos para Terminal e PowerShell</summary>

Abra um terminal na pasta do download. Use o comando correspondente ao arquivo baixado e compare o hash com a linha do mesmo nome em `SHA256SUMS.txt`.

**macOS**

```bash
shasum -a 256 Ayllu-3.1.1-mac-arm64.dmg
# Ou, se você baixou o ZIP
shasum -a 256 Ayllu-3.1.1-mac-arm64.zip
```

**Windows**

```powershell
Get-FileHash -Algorithm SHA256 .\Ayllu-Setup-3.1.1-win-x64.exe
# Ou, se você baixou a versão portátil
Get-FileHash -Algorithm SHA256 .\Ayllu-3.1.1-win-x64-portable.exe
```

Prossiga se os hashes coincidirem. Se forem diferentes, baixe o arquivo novamente da página da release.

</details>

### Atualizar o app desktop

O Ayllu verifica novas versões no GitHub Releases automaticamente quando ativado e envia o aviso para a **Central de notificações** na barra superior e para **Configurações → Atualizações**. Clique em **Verificar atualizações** a qualquer momento; se houver uma versão mais recente, escolha **Baixar atualização**, verifique o arquivo, encerre o Ayllu e repita a instalação para sua plataforma. Na versão portátil, substitua o EXE. O Ayllu guarda o cadastro dos projetos e o histórico local em uma pasta separada da instalação.

## Primeiros passos

Você pode abrir uma pasta e explorar o projeto antes de conectar uma IA. O Ayllu trabalha nos arquivos originais e guarda dados locais no diretório `.ayllu` dentro do projeto.

1. **Abra a pasta.** Use **Escolher pasta…**, confira o nome sugerido e clique em **Continuar**. Ao escolher uma pasta já cadastrada, o Ayllu reabre o projeto.
2. **Conecte uma IA quando quiser.** Escolha uma CLI instalada e use **Testar e conectar** ou clique em **Continuar sem IA**. Para configurar uma API ou o Ollama depois, abra **Configurações → Agentes → Conectar IA**.
3. **Abra um terminal.** Clique em **Abrir projeto**. No app desktop, selecione um agente à esquerda e clique no nome ou ícone de uma CLI conectada, como **OpenAI Codex**. Use **Retomar** para escolher uma conversa anterior do Codex ou do Claude Code.
4. **Trabalhe com a equipe.** Peça ao Diretor no terminal que delegue uma tarefa. Clique no especialista para acompanhar o trabalho e volte ao Diretor para continuar a conversa.
5. **Alterne entre projetos.** Clique no nome da pasta para ver os recentes ou em **+** para adicionar outra. Cada projeto mantém seu rascunho e seu terminal enquanto a janela estiver aberta. Ao reiniciar, o Ayllu tenta selecionar o último projeto usado.

| Conexão | O que fazer |
| --- | --- |
| CLI instalada | Faça login ou configure as credenciais no terminal do sistema. No onboarding, escolha uma CLI detectada e clique em **Testar e conectar**. Nas configurações, escolha uma CLI em **CLI instalada**. Depois de instalar uma CLI, use **Buscar de novo** no onboarding ou **Re-escanear** nas configurações. |
| API remota | Em **Chave de API**, escolha o provedor, confira o modelo e a URL base e informe uma chave ou o nome da variável de ambiente disponível ao processo do app. Clique em **Conectar**. |
| Ollama local | Inicie o Ollama e disponibilize um modelo, por exemplo com `ollama pull qwen2.5-coder:7b`. Em **Chave de API**, escolha **Ollama Local**, use `http://localhost:11434` como URL base para uma instância local, informe a tag exata do modelo instalado e clique em **Conectar**. |

<details>
<summary>Confira cada parte da primeira execução</summary>

- Confira o nome do agente, a CLI e o caminho da pasta no terminal antes de enviar um pedido.
- O avatar ativo e a mensagem **Executando no projeto** mostram que um desenvolvedor assumiu a Tarefa. Se o Diretor estiver aguardando aprovação, conclua a revisão do prompt primeiro.
- A resposta do desenvolvedor e o evento final de entrega mostram como a Tarefa volta ao Diretor. Com o arquivamento ativo, o Ayllu também salva a resposta do desenvolvedor em Markdown no projeto.

</details>

## Conceitos e recursos

### Contas, perfis `@handle`, espaços de equipe e notificações

- **Tela inicial ao amanhecer e login.** Na primeira abertura no desktop, o Ayllu apresenta a tela de entrada em pixel art (respeitando `prefers-reduced-motion`) para entrar com **GitHub** ou **Google** via OAuth PKCE. Após o primeiro login online, o app cifra o token de renovação e um cache local de sessão com o `safeStorage` do Electron. Em aberturas futuras sem internet, o perfil é restaurado offline para que **projetos locais** e **salas diretas na rede local** continuem funcionando normalmente.
- **Configurações → Perfil (`@handle`).** Em **Configurações → Perfil**, escolha um `@handle` único (3 a 24 caracteres minúsculos: `a-z`, `0-9`, `.`, `_`, `-`), ajuste seu nome de exibição e confira o status do provedor conectado (GitHub ou Google).
- **Espaços de equipe e convites por `@handle`.** Proprietários e administradores organizam espaços compartilhados, exceções de acesso por projeto e presença sem enviar pastas nem terminais. Convide colegas diretamente pelo **`@handle`** — entregue na Central de notificações do destinatário com **Aceitar** ou **Recusar** — ou gere um link de uso único `ayllu://espaco/...` válido por sete dias. Veja papéis, limites de privacidade e configuração do Supabase em [contas, perfis e espaços de equipe](docs/contas-e-equipes.md).
- **Central de notificações persistente.** O sino na barra superior exibe o contador de itens não lidos e combina toasts efêmeros com uma caixa salva para convites de equipe por `@handle` (**Aceitar** / **Recusar**) e avisos de novas releases no GitHub.

### Ilhas, Atlas, Modo foco e salas dos projetos

| No mapa | Durante a execução |
| --- | --- |
| Cidades e prédios | **Panorâmica** enquadra uma cidade por vez. Use as setas para viajar e **Atlas** para buscar em todas as cidades. Cada cidade recebe até seis prédios, e a próxima pode ser criada a qualquer momento. |
| Organização | Em **Atlas**, clique na estrela para favoritar e nos controles da linha para mudar a cidade ou arquivar. Renomeie uma cidade na barra lateral. O arquivamento preserva a pasta e o histórico. Restaure o projeto em **Arquivados**. |
| Modo foco | Abra **Mais opções → Modo foco** em janelas com pelo menos 860 px para dedicar a tela ao terminal e à lista de agentes mantendo a Panorâmica acessível. |
| Salas e avatares | As salas agrupam funções como engenharia de prompt, core, UI e QA. Cada avatar tem motor, papel e estado. A lista de agentes permite buscar por agente, setor ou conta e filtrar por atividade. |
| Minimapa | Alterne entre **Salas** e **Cidade** para localizar uma sala ou outro projeto. Altere o estilo do prédio em **Configurações → Projetos → Editar → Detalhes**. |
| Iluminação | O controle ao lado do zoom alterna entre **Auto**, **Manhã**, **Tarde** e **Noite**. Auto acompanha o relógio local. A iluminação só afeta o mapa. |

No Electron, cada agente trabalha em seu terminal e pode chamar os colegas com `ayllu-equipe`. A janela de comunicação mostra as mensagens entre agentes para consulta.

**Versão web.** Cada projeto tem sua própria fila de pedidos e seu próprio diretório de trabalho. Você pode usar roteamento automático, escolher uma sala ou indicar um agente específico. O roteamento automático usa a primeira regra configurada que corresponda ao pedido e adota a engenharia de core como sala padrão. Um desenvolvedor elegível da sala de destino tem prioridade. Se ninguém estiver disponível naquela sala, a preferência de fallback entre salas determina se o roteamento pode buscar em outro setor. **Parar** cancela a execução ativa e esvazia a fila do projeto.

No navegador, abra **Mais opções → Fila de pedidos**. Durante uma execução, envie outro pedido e clique no contador **na fila**. Use as setas para alterar a ordem ou a lixeira para cancelar só aquele pedido. O item em execução continua. Se outra janela mudar a ordem, confira a fila atualizada antes de tentar novamente.

O Ayllu cifra os pedidos pendentes do chat web no SQLite local e retoma a fila ao reiniciar. Pedidos já iniciados exigem revisão após interrupção. Comandos digitados diretamente em terminais e fichas agendadas têm controles próprios. A prévia da fila mostra até 180 caracteres e oculta textos com sinais de credenciais. Evite incluir segredos nos pedidos, pois o histórico do chat é separado.

O porte do projeto define a planta. **Estúdio** reúne engenharia e QA em uma sala de trabalho, **Agência** separa produto, engenharia e QA, e **Sede** acrescenta salas dedicadas a prompt, dados, entrega e infraestrutura. No editor de equipes, você pode atribuir a sala, definir o papel e as instruções de um agente e selecionar sua conta.

A energia de um agente representa a parcela restante do teto de tokens configurado. Conforme as preferências, o agente pode entrar em descanso ao atingir o teto ou receber uma resposta de limite do provedor. Nesse segundo caso, o roteamento pode passar a tarefa para outro desenvolvedor elegível. A passagem de bastão pode incluir `.ayllu/estado.md` e um resumo do Git.

<details>
<summary>Contexto, arquivos e Git no projeto</summary>

- Tarefas podem incluir `AGENTS.md`, `CLAUDE.md` e texto de arquivos do projeto de acordo com as preferências e os limites de tamanho do contexto.
- Agentes CLI rodam no diretório de trabalho do projeto. Com Gemini, endpoints compatíveis com OpenAI e Ollama, o fluxo de Tarefa também pode gravar blocos de arquivo identificados nas respostas, dentro do projeto, se a escrita por API estiver permitida em **Segurança**.
- O workspace dá acesso aos arquivos, às notas Markdown e às entregas salvas. O painel de Git pode mostrar a branch atual, arquivos alterados e commits recentes. A criação de checkpoints é configurável em projetos Git.

</details>

### Execução em segundo plano

Fechar a janela do Electron mantém agentes, terminais e salas em execução por padrão. Use **Sair do Ayllu** no menu do sistema para encerrar. Em **Configurações → Geral → Comportamento**, ajuste a inicialização e o repouso na tomada. Configure rotinas em **Execução de tarefas** e limites diários em **Agentes → Limites**. Confira [a retomada de tarefas e o serviço Linux opcional](docs/segundo-plano.md). As automações ficam armazenadas no cofre local cifrado.

### Terminais, anexo de imagens e comunicação da equipe

**Anexo universal de imagens no terminal integrado.** Funciona com qualquer CLI de IA (Claude Code, Codex, Gemini CLI e outras): cole uma captura (`Cmd/Ctrl+V`), arraste e solte uma imagem no terminal ou clique no botão de anexar imagem. O Ayllu salva o arquivo em uma pasta temporária isolada por sessão e insere o caminho entre aspas na entrada do terminal para leitura direta pela CLI ativa.

**Convites pelo Electron.** Abra **Equipes** na barra superior, **Mais opções → Salas da equipe** ou o ícone de pessoas do Atlas. Escolha **Convidar pessoas**. Informe os nomes da sala e do anfitrião, escolha o acesso e gere um link de uso único. Envie em privado. A outra pessoa abre **Entrar com link** no Ayllu. O convite vale por até 24 horas e a sala dura enquanto o anfitrião a mantiver aberta. O modo padrão usa a mesma rede local e funciona offline após o primeiro login. **Internet** é experimental, usa descoberta pública e pode falhar em redes restritas.

**Clonar pelo convite.** Em **Equipes**, escolha **Colaborador** e selecione um projeto do GitHub. Quem entrar pode escolher a pasta, clonar e abrir a cópia no Ayllu. Repositórios públicos dispensam login. Para os privados, use sua conta pelo GitHub CLI ou um token com acesso de leitura. As permissões do GitHub continuam independentes da sala. [Passo a passo e teste entre duas redes](docs/atlas-e-salas.md#clonar-pelo-convite).

**Inspeção de código.** Em [Salas da equipe → Inspeção](docs/atlas-e-salas.md#inspeção-de-código), o responsável escolhe e confere os arquivos antes de publicar uma cópia somente para leitura. Colaboradores podem comentar em linhas específicas. Para observadores, o responsável habilita comentários por publicação. As pendências aparecem em **Arquivos** e em novas fichas de **Entregas**.

**Colaboração no código.** Em **Salas da equipe → Código**, escolha a pasta principal ou uma tarefa isolada e confira os nomes dos arquivos antes de compartilhar. O Ayllu destaca caminhos em comum no mesmo repositório. O parecer da sala vale para a lista e o commit. **Consultar GitHub** mostra os PRs abertos mais recentes em uma consulta privada, sem publicar mudanças. [Veja o fluxo e os limites](docs/atlas-e-salas.md#código-em-equipe).

**Coordenação entre computadores.** Em [Salas da equipe → Coordenação](docs/atlas-e-salas.md#coordenação-entre-computadores), reserve arquivos para um agente, veja dependências locais e acompanhe a fila. Quando chegar sua vez, confirme o início de uma tarefa isolada.

**Delegação.** Em [Salas da equipe → Delegação](docs/atlas-e-salas.md#delegação-entre-computadores), ofereça agentes de desenvolvimento ou envie um pedido a outro participante. O Diretor sugere um agente conforme a especialidade e a carga visível. O destinatário revisa e autoriza cada execução local.

Para voltar após reiniciar, marque **Lembrar esta sala neste computador** ao criar ou entrar. O anfitrião precisa ter salvo a sala para reabri-la em **Retomar sala**. Cada um escolhe quais agentes publicar. Use **Ver equipe no mapa** para acompanhar a equipe no projeto local. Observadores acompanham a atividade. Colaboradores também podem publicar. Os terminais ficam no computador de origem. Cada envio de código para inspeção exige uma seleção explícita. [Como usar os convites e o servidor opcional](collaboration/README.md). Faça backup do perfil antes de atualizar de versões 2.x, pois a 3.0.0 atualiza o banco local para o esquema 8. [Veja as mudanças e os cuidados de migração](docs/atlas-e-salas.md).

Ao criar um projeto com equipe, escolha a **IA do Diretor**. A escolha vale para o Diretor. Cada especialista sem conta usa automaticamente a única IA pronta. Se houver várias, o Ayllu aguarda até dois minutos pela sua escolha e salva a preferência para o agente naquele projeto. Cancele para interromper o pedido. Com nenhuma IA pronta, abra **Agentes** para conectar uma. Uma CLI instalada ainda pode pedir login.

No terminal do Diretor, peça “Delegue ao Eng. Frontend a revisão do cabeçalho em header.ts”. Em uma equipe com um único especialista Frontend, clique no nome dele ou no boneco. A aba de tarefa mostra a execução e o resultado separadamente do terminal interativo. Uma escolha explícita de desenvolvedor impede que o pedido passe para outro sem aviso.

A busca local compara os termos do pedido com nomes e caminhos, prioriza referências explícitas e reconhece alguns termos equivalentes em português e inglês. A seleção examina até 100 mil candidatos e considera até 256 para leitura, com limite de 32 KiB por arquivo. O orçamento padrão dos anexos é 24 KiB. Instruções de raiz têm limite separado. Os filtros de nomes, conteúdo, links e exclusões do Git reduzem o risco de anexar segredos. Revise as permissões de cada CLI, pois ela pode ler a pasta diretamente. Delegações, fichas e pareceres respeitam a injeção de memória do projeto.

Ao reabrir, o Ayllu executa até três fichas agendadas vencidas em paralelo. Pedidos comuns interrompidos aparecem no histórico para revisão manual. Checkpoints automáticos exigem uma base limpa e pulam alterações suspeitas ou grandes. Para reproduzir os testes de escala locais, rode `npm run build:ts`, `node scripts/bench-contexto.mjs` e `node scripts/bench-agentes.mjs`. Esses testes usam arquivos sintéticos e comunicação local entre agentes simulados.

No app desktop, selecione um agente para voltar à sessão aberta. Para iniciar uma sessão, clique no nome do provedor, no ícone ou em **Iniciar terminal**. A opção **Terminal** abre o shell do sistema na pasta do projeto. Confira o caminho acima do terminal antes de executar comandos.

O Diretor pode delegar em segundo plano pelo `ayllu-equipe`. Os agentes também podem trocar mensagens e consultar especialistas no decorrer do projeto, mesmo sem uma ficha de entrega. Abra **Comunicação da equipe**, ao lado de **Entregas**, para ler cada pergunta junto das respostas. Busque por texto, filtre por participante ou use **Sem resposta** para ver quem ainda precisa responder.

### Plano do Diretor e fichas de entrega

Abra **Entregas → Nova ficha → Plano do Diretor** para planejar uma entrega estruturada antes de acionar um modelo:

- **Simulação local.** Compara especialidade, disponibilidade, conta associada e saldo conhecido sem chamar nenhum modelo de IA. A sugestão só entra em vigor quando você aplica.
- **Worktrees Git isoladas.** Executa a tarefa em uma branch e worktree próprias para comparar diffs, detectar edições sobrepostas e comentar linha a linha antes de integrar.
- **Verificação automática, correção limitada e revisor opcional.** Quando a configuração de segurança permitir, habilita a verificação automática pós-execução, autoriza no máximo uma tentativa de correção após saída não zero com nova verificação (revalidando agente e cota) e permite parecer opcional de um revisor. O aceite final permanece manual.
- **Recuperação após queda e memória do projeto.** Fichas interrompidas conferem a assinatura do diff ao reabrir, preservam o índice Git parcialmente preparado e conflitos de merge para revisão manual e não repetem comandos aprovados antes da queda. Após o aceite, **Preparar memória do projeto** monta um rascunho a partir do pedido e dos critérios para revisão antes de salvar.

### Histórico de consumo, cotas e Prune

- **Uso** mostra o consumo da sessão e, quando o provedor conectado informa esses dados, o saldo da cota e o tempo até a renovação.
- **Histórico de consumo e projeção de orçamento.** Em **Uso** ou **Prune**, abra **Histórico de consumo** para consultar totais de hoje, 7 ou 30 dias agrupados por projeto, agente ou conta (sem armazenar o texto dos pedidos). A projeção estima a duração do saldo com base no orçamento local e na média dos dias anteriores com consumo (exigindo ao menos dois dias anteriores e excluindo hoje).
- Na barra superior, **Uso** destaca o menor saldo conhecido das contas conectadas, incluindo o orçamento local quando configurado. Verde acima de 50%, amarelo acima de 20% até 50%, vermelho até 20%. Sem percentual ou teto conhecido, o indicador fica neutro. O aplicativo avisa quando a reserva fica baixa ou esgota.
- Com descanso automático ativo, uma cota esgotada em Codex, Antigravity ou Kimi leva os agentes afetados aos beliches, inclusive o diretor. O limite pode ser específico de um grupo de modelos. Ao renovar ou trocar para uma IA disponível, o agente volta ao posto. O descanso manual continua independente.
- O interruptor **Prune** vale para todos os projetos, inclusive os novos. Clique no nome para comparar o tamanho das saídas em bytes ou abra os detalhes de um agente para ver a economia atribuída a ele. A estimativa de tokens poupados vem da redução na saída das ferramentas (aproximada em 4 bytes por token). Consulte o provedor para conferir a cobrança real.
- Em **Configurações → Prune**, comece com **Econômico** e use **Testar compactação**. A amostra fica fora das métricas. **Forte** e **Super forte** podem ocultar detalhes úteis para diagnosticar erros.
- O motor completo exige Python 3.10+. O proxy local opcional atende requisições compatíveis das APIs da OpenAI e da Anthropic. As CLIs usam hooks próprios. **Aplicar em todos** grava os hooks nas pastas atuais. Repita para novas pastas e abra uma nova sessão da CLI.

### Chat, Tarefa e Auto

Estes modos são exclusivos da versão web. No Electron, use os terminais dos agentes.

| Modo | O que acontece |
| --- | --- |
| **Chat** | O Diretor ou um agente alternativo responde diretamente na conversa. O Chat usa a conta do agente e pede uma escolha se houver mais de uma IA pronta e nenhuma conta definida. Usa um prompt curto de conversa e pula o fluxo de tarefa. O Codex usa o modo somente leitura para Chat. |
| **Tarefa** | A fila do projeto distribui o pedido pela equipe. A revisão do prompt, as passagens de bastão, as verificações pós-entrega e o QA dependem da configuração. O estado da execução fica no histórico local. |
| **Auto** | Uma heurística analisa a formulação do pedido e se há um agente escolhido. Trabalho no projeto pode cair em Tarefa, enquanto perguntas e exemplos avulsos geralmente caem em Chat. Selecione o modo explicitamente para controlar o fluxo. |

Na aba **Equipe**, a conversa pode usar até duas trocas recentes da mesma pasta, conta e modelo. Esse contexto fica em memória e é descartado ao iniciar uma tarefa ou encerrar o servidor. Os registros técnicos das execuções ficam em **Detalhes**, acessíveis pelo andamento ou pela resposta correspondente em **Equipe**. O **Terminal** interativo usa a autenticação e as permissões da própria CLI. O terminal em **Ferramentas** executa comandos avulsos.

<details>
<summary>O que acontece do despacho à entrega</summary>

1. Tanto Chat quanto Tarefa entram na fila do projeto selecionado. Cada projeto processa um pedido por vez. Você pode trocar de edifício enquanto um pedido continua em outro projeto.
2. Uma Tarefa cria um registro de execução. Se a revisão estiver ativa, um engenheiro de prompt disponível pode refinar o escopo antes de o Diretor apresentar o prompt para aprovação, edição ou descarte.
3. O desenvolvedor recebe o prompt aprovado ou original junto com o contexto de projeto configurado. O Ayllu pode arquivar a resposta em Markdown em `.ayllu/artefatos/`.
4. O comando pós-entrega configurado é executado ou pede aprovação, conforme os controles de segurança. Se o QA estiver ativo e houver revisor disponível, ele recebe um trecho da resposta do desenvolvedor para inspeção.
5. Ao concluir, o Diretor recebe a entrega e o Ayllu atualiza o registro da execução e `.ayllu/estado.md`. Checkpoints dependem de um repositório Git e da preferência correspondente.

</details>

### Ferramentas do projeto

| Área | O que você pode fazer |
| --- | --- |
| **Projetos** | Conferir a pasta vinculada ou alterar o nome, a pasta, a cor e o comando pós-entrega de um edifício. |
| **Tarefa isolada** | Na abertura do terminal ou no modo de envio, crie uma [tarefa em uma branch própria](docs/atlas-e-salas.md#revisao-local). Em **Entregas**, compare os arquivos, veja edições em paralelo e clique no número da linha para comentar ou pedir ajuste. |
| **Entregas → Nova ficha** | Preencha o pedido, os critérios de aceite, o agente e o comando de verificação. Inicie agora ou agende um horário. Se o Ayllu estiver fechado na hora marcada, a ficha começa na próxima abertura. |
| **Comparar com PRs abertos** | Com o remoto GitHub e a CLI `gh`, compare os caminhos locais com os PRs abertos para a mesma base. O botão faz uma consulta de leitura e mostra os arquivos em comum. |
| **Entregas → Executar verificação** | Revise os arquivos alterados e execute o comando de verificação. A ficha registra a saída e o código de saída do comando. |
| **Git** | Inspecionar a branch, as alterações e os commits recentes. Com checkpoints automáticos ativos, uma Tarefa concluída pode colocar alterações na área de stage e criar um commit local. |
| **Workspace Flutuante** | Abrir abas de terminal, criar e visualizar notas Markdown, abrir notas existentes ou abrir uma aba de navegador. O terminal flutuante executa comandos no projeto ativo com as verificações e o fluxo de aprovação do app. |

### Matriz de provedores

| Provedor ou preset | Tipo | Autenticação | Endpoint ou modelo padrão |
| --- | --- | --- | --- |
| Google Gemini | API | Chave de API ou `GEMINI_API_KEY` | `generateContent` do Gemini, preset `gemini-2.5-flash`. |
| OpenAI | API | Chave de API ou `OPENAI_API_KEY` | Chat Completions da OpenAI, preset `gpt-4o-mini`. |
| Anthropic Claude | API | Chave de API ou `ANTHROPIC_API_KEY` | Messages da Anthropic, preset `claude-sonnet-4-20250514`. |
| OpenRouter / endpoint compatível | API | Chave de API ou variável configurada, como `OPENROUTER_API_KEY` | `/chat/completions` compatível com OpenAI. O preset usa OpenRouter e `openai/gpt-4o-mini`. Para outros endpoints compatíveis, ajuste a URL base e o modelo. |
| Ollama Local | Local | O preset dispensa chave de API | Servidor Ollama acessível, por padrão em `http://localhost:11434`. O preset é `qwen2.5-coder:7b`. Use uma tag instalada no servidor. |

<details>
<summary>Todos os 27 perfis de CLI incluídos</summary>

Uma conexão por CLI exige o executável no `PATH` do app ou um caminho absoluto configurado. A autenticação fica a cargo da ferramenta. A coluna de instalação mostra o gerenciador de pacotes configurado no catálogo do Ayllu. Para instalar pelo catálogo, ele deve estar disponível na máquina. Você também pode instalar por conta própria um executável compatível com a plataforma. A presença no catálogo indica que o Ayllu detecta e invoca a ferramenta. A disponibilidade e o login de cada CLI variam por plataforma.

| Perfil | Tipo | Executável | Autenticação | Instalação pelo catálogo |
| --- | --- | --- | --- | --- |
| Antigravity | CLI | `agy` | Pela própria CLI | Aplicativo Antigravity, habilite `agy` |
| Claude Code | CLI | `claude` | Pela própria CLI | `npm` |
| OpenAI Codex | CLI | `codex` | Pela própria CLI | `npm` |
| Gemini CLI | CLI | `gemini` | Pela própria CLI | `npm` |
| GitHub Copilot | CLI | `copilot` | Pela própria CLI | `brew` |
| Kimi | CLI | `kimi` | Pela própria CLI | `brew` |
| Cursor CLI | CLI | `cursor-agent`, `agent` | Pela própria CLI | `npm` |
| [Grok CLI · Superagent](https://github.com/superagent-ai/grok-cli) | CLI | `grok` | Chave de API da xAI | `bun` ou download com SHA-256 em Macs Apple Silicon sem Bun |
| Qwen Code | CLI | `qwen` | Pela própria CLI | `npm` |
| Mistral Vibe | CLI | `vibe` | Pela própria CLI | `pip` |
| Aider | CLI | `aider` | Pela própria CLI | `pip` |
| Cline | CLI | `cline` | Pela própria CLI | `npm` |
| OpenCode | CLI | `opencode` | Pela própria CLI | `npm` |
| Amp | CLI | `amp` | Pela própria CLI | `npm` |
| Factory Droid | CLI | `droid` | Pela própria CLI | `npm` |
| Kiro | CLI | `kiro-cli`, `kiro` | Pela própria CLI | `brew` |
| Hermes | CLI | `hermes` | Pela própria CLI | `pip` |
| MiMo Code | CLI | `mimo` | Pela própria CLI | `npm` |
| Goose | CLI | `goose` | Pela própria CLI | `brew` |
| Ollama | Local via catálogo | `ollama` | Modelo local e serviço ativo | `brew` |
| Continue | CLI | `cn` | Pela própria CLI | `npm` |
| Qoder CLI | CLI | `qodercli` | Pela própria CLI | `npm` |
| Kilo | CLI | `kilo` | Pela própria CLI | `npm` |
| Trae | CLI | `trae` | Pela própria CLI | `pip` |
| CodeBuff | CLI | `codebuff` | Pela própria CLI | `npm` |
| Roo Code | CLI | `roo` | Pela própria CLI | `npm` |
| DeepSeek | CLI | `deepseek` | Pela própria CLI | `npm` |

O teste de conexão verifica o executável e sua versão. Uma CLI detectada ainda pode exigir login, uma chave de provedor ou a configuração de um modelo local. Ferramentas como `git`, `gh` e `glab` dão suporte aos fluxos de projeto e ficam fora da seleção de motores de IA. Consulte as [definições dos perfis](src/config/agent-profiles.ts) para ver aliases e opções de execução.

</details>

Detectar `ollama` no catálogo de CLIs oferece outro caminho para adicionar uma conta. Ativar essa entrada cria uma conexão HTTP **Ollama Local** com o serviço local. Para usar outro host ou outra porta, informe a URL base diretamente em **Conectar IA**.

| Conexão | O que o servidor verifica ao receber um pedido de teste de conta |
| --- | --- |
| CLI instalada | Localiza o executável e roda `--version`. Para conferir o login, envie um pedido pela CLI que pretende usar. |
| API remota | Envia um pedido curto de geração pelo adaptador selecionado. A credencial, a URL base e o modelo precisam funcionar juntos. |
| Ollama | Consulta `/api/tags` e informa quantos modelos o serviço lista. Confira se a tag selecionada no Ayllu consta na lista. |

Para cada CLI, **Agentes** permite configurar o executável, argumentos adicionais e variáveis de ambiente. As opções de modelo e esforço dependem do perfil cadastrado. O Codex usa execução somente leitura no Chat e escrita no workspace em Tarefa. O Antigravity usa o modo de planejamento no Chat.

### Auditoria dos agentes

Abra **Mais opções → Auditoria dos agentes**, clique no escudo de **Atividade** ou busque “Auditoria” com ⌘K ou Ctrl+K. Selecione uma execução para ver duração, consumo de tokens, decisões MCP e arquivos observados. Filtre por agente, estado ou evento. Quando há uma passagem entre agentes, a execução mostra quem encaminhou o trabalho e o motivo. A busca também encontra a origem, o motivo, nomes de ferramentas e caminhos de arquivos. Execuções antigas sem essa informação permanecem sem origem.

![Execução da loja de teste com uma consulta aprovada, outra negada e um arquivo alterado](docs/images/ayllu-auditoria.png)

A lista mostra as 100 execuções mais recentes do projeto, a partir da instalação desta versão. Os dados ficam no SQLite local. A seção de auditoria não guarda prompts, respostas, argumentos MCP ou conteúdo dos arquivos. Excluir um projeto remove o histórico dele. Limpar o painel de atividade só limpa o registro visual.

As tarefas de CLI comparam metadados antes e depois na raiz Git ou na worktree. Mudanças simultâneas podem ter outras origens. Uma comparação parcial pode omitir caminhos protegidos ou excedentes. Para gravações feitas pelo próprio Ayllu nas respostas de API, aparecem os arquivos salvos. O painel distingue estimativas de contagens informadas e sinaliza quando o consumo está indisponível. A trilha MCP cobre as ferramentas intermediadas pelo Ayllu. Comandos em terminais livres ficam fora dessa trilha.

### MCP e Skills

Abra **Configurações → Agentes → Integrações → Servidores MCP**. Escolha um modelo ou **MCP personalizado** e selecione o projeto. O escopo global vale para todos os projetos. Comece com o [exemplo local sem credenciais](docs/mcp.md).

| Modelo do catálogo | O que preencher |
| --- | --- |
| Context7, Playwright | O preset fornece o comando e os argumentos. Ambos precisam de `npx` no PATH do app. |
| GitHub | Um token do GitHub em `MCP_BEARER_TOKEN`. |
| Filesystem | A pasta a que o servidor deve ter acesso. |
| Supabase | Um token de acesso em `SUPABASE_ACCESS_TOKEN`. |

Os modelos locais usam `npx`, que pode baixar e executar código. Confira a origem e os argumentos antes de confirmar **Descobrir ferramentas → Listar ferramentas**. A descoberta inicia o processo local (stdio) ou acessa o endereço configurado (Streamable HTTP). Use HTTPS para servidores remotos.

Cada ferramenta começa em **Bloquear**. Escolha **Perguntar** para conferir os argumentos e autorizar uma chamada por vez, ou **Permitir** para dispensar a confirmação do Ayllu. Ative o servidor, salve e inicie uma nova tarefa com a CLI do Codex ou do Claude Code. Essas regras cobrem as ferramentas fornecidas pelo Ayllu nessas tarefas. Conversas, pareceres e terminais interativos ficam fora desse fluxo.

**Skills** são instruções de texto reutilizáveis incorporadas ao prompt da tarefa. Use **Configurações → Skills** para gerenciar instruções nativas ou personalizadas, ativar uma Skill globalmente ou atribuí-la a agentes individuais. Uma tarefa pode combinar Skills globais, Skills do agente e diretrizes da sala. Exemplos incluem planejar antes de editar, investigar a causa raiz de um erro e manter mudanças pontuais.

Use **Atalhos de Prompt**, em **Skills**, para guardar pedidos reutilizáveis para o campo de envio do projeto. Esses atalhos preenchem o texto do pedido e podem selecionar uma sala. No navegador, revise o pedido e envie pela aba **Equipe**.

Em **Agentes → Integrações**, a aba **Provedores de código** gerencia conexões com serviços separadamente dos motores de IA e de MCP. Aceita GitHub e GitLab por CLI ou token, Bitbucket por token de acesso ou e-mail e token de API, Azure DevOps por organização e PAT, e Linear por chave de API.

### Serviço em segundo plano e monitor SSH

- **Serviço systemd no Linux.** Execute o servidor independente em segundo plano com usuário sem privilégios usando `npm run start:service` (`node server.js --servico`), `AYLLU_DATA_DIR` e `AYLLU_SOCKET_DIR`, a partir da unidade de exemplo em [`deploy/ayllu.service`](deploy/ayllu.service). Veja [execução em segundo plano e regras de retomada](docs/segundo-plano.md).
- **Monitor opcional somente leitura via socket Unix e SSH.** Desligado por padrão. Definir `AYLLU_MONITOR_DIR` para uma pasta privada (`chmod 700`, separada das pastas de dados e de controle) expõe um socket Unix somente leitura com totais por projeto numerado (sem nomes, caminhos, comandos ou ações de controle). Encaminhe a porta localmente por SSH (`ssh -N -L 127.0.0.1:14761:/caminho/para/ayllu.sock usuario@servidor`) para acompanhar o estado em outro dispositivo. Veja [configuração do monitor em Unix](docs/versao-unica.md#monitor-opcional-em-unix).

### Armazenamento local e privacidade

| Local | Conteúdo |
| --- | --- |
| `~/Library/Application Support/Ayllu/` no macOS | Diretório padrão de dados do app. |
| `%APPDATA%\Ayllu\` no Windows | Diretório padrão de dados das duas versões. |
| `ayllu.db` no diretório de dados | SQLite com configurações, projetos, equipes, integrações, mensagens e execuções de tarefas. O modo WAL pode criar `ayllu.db-wal` e `ayllu.db-shm` na mesma pasta. |
| `logs/ayllu.log` e `logs/electron.log` | Logs rotativos do servidor e do app desktop. |
| `vault.key.enc` ou `vault.key` | Chave mestra protegida pelo `safeStorage` do Electron quando disponível, com alternativa em arquivo local. |
| `.ayllu/` na pasta do projeto | Estado (`estado.md`), entregas salvas (`artefatos/`) e notas Markdown (`notas/`). |

O Ayllu protege os segredos das configurações locais com AES-256-GCM. O servidor local valida o token de sessão e a origem em requisições HTTP e WebSocket protegidas. O Ayllu verifica os limites das pastas nas operações de arquivo do próprio app. Uma CLI roda como processo local, com as permissões definidas pela ferramenta e pelo perfil selecionado.

No desktop, o primeiro login autentica via GitHub ou Google usando OAuth PKCE e armazena um cache de sessão cifrado pelo `safeStorage`, permitindo trabalhar offline em projetos locais e salas diretas na rede local nas aberturas seguintes, sem telemetria obrigatória. Requisições a APIs hospedadas e logins em CLIs seguem as práticas do provedor configurado. A consulta de atualizações acessa o GitHub, e clientes MCP configurados podem acessar os próprios endpoints. O Ayllu 3.0.0 não exporta `.ayllu/mcps.json`; [confira arquivos antigos](docs/mcp.md#migração) de versões anteriores, que podem conter tokens. Em **Geral → Atalhos & Backup**, você pode exportar as configurações com segredos mascarados ou gerar um diagnóstico sanitizado. O backup de configuração abrange as preferências, enquanto o histórico de conversas e tarefas fica no SQLite.

<details>
<summary>Transferência de configuração e diagnóstico</summary>

- **A exportação de configuração** inclui definições de projetos, equipes, ajustes de provedores e outras preferências. Ela mascara credenciais salvas. Ao restaurar em um perfil novo, informe as credenciais que o perfil de destino precisar.
- **Os arquivos dos projetos** ficam nas pastas vinculadas ao Ayllu. A exportação de configuração registra seus caminhos. Se mover um projeto, atualize a pasta em **Projetos**.
- **A exportação de diagnóstico** inclui as versões do app e do runtime, metadados do banco, algumas preferências e registros recentes sanitizados. Os logs do servidor e do Electron são rotacionados ao atingir 5 MiB, com até três arquivos anteriores por log. [Implementação dos logs](src/logging/logger.ts)

</details>

### Atalhos de teclado

`Mod` é **⌘** no macOS e **Ctrl** no Windows. `Alt` é **Option** no macOS.

| Atalho | Ação |
| --- | --- |
| `Mod+/` ou `?` | Abrir ou fechar a ajuda de atalhos. |
| `Mod+Alt+P` | Alternar a panorâmica. |
| `Mod+Alt+A` | Focar a busca de agentes. |
| `Mod+Alt+M` | Focar o terminal do agente ativo no Electron ou o campo do Diretor no navegador. |
| `Mod+Alt+O` | Focar o seletor de projetos. |
| `Mod+Enter` | No navegador, enviar pelo campo do primeiro pedido no onboarding ou pelo campo do Diretor. |
| `Enter` / `Shift+Enter` | No navegador, enviar / inserir uma quebra de linha no campo do Diretor. |
| `Mod+K` | Abrir a paleta de comandos. |
| `Mod+F` | Buscar nas configurações. |
| `Esc` | Fechar um modal ou voltar ao mapa. |

<details>
<summary>Atalhos do workspace flutuante</summary>

Estes atalhos funcionam com o workspace flutuante aberto e o foco fora de um campo editável.

| Atalho | Ação |
| --- | --- |
| `Mod+T` | Abrir uma aba de terminal. |
| `Mod+M` | Criar uma aba Markdown. |
| `Mod+O` | Abrir o seletor de arquivos Markdown. |
| `Mod+B` | Abrir uma aba de navegador. |
| `Mod+W` | Fechar o workspace flutuante. |

</details>

## Tour visual

### De uma resposta no Chat a uma Tarefa

![Painel do Diretor no Atlas Studio com uma resposta de Chat e uma Tarefa em execução pelo Codex](docs/images/ayllu-chat.png)

Na versão web, a resposta do Diretor aparece com o rótulo **OpenAI Codex**. Abaixo, o pedido seguinte já está em **Tarefa**, encaminhado ao **Dev Alfa** na sala de engenharia core. A lista de agentes e o minimapa mostram onde o trabalho acontece enquanto o pedido continua visível. Abra **Detalhes** pelo andamento ou pela resposta correspondente em **Equipe** para inspecionar a saída da execução via CLI.

### Conectar um motor

![Janela Conectar IA com Ollama Local, tag do modelo e URL de loopback](docs/images/ayllu-providers.png)

Em **Agentes**, o diálogo **Conectar IA** tem as abas **CLI instalada** e **Chave de API**. A captura mostra o preset do Ollama na segunda aba, com uma tag de modelo e uma URL base de loopback. São os campos a ajustar quando seu serviço Ollama usa outro endereço ou tem um modelo diferente instalado.

### Navegar pelo catálogo MCP

![Servidor Logística com consulta de frete sujeita à aprovação e alteração bloqueada](docs/images/ayllu-mcp.png)

No projeto **Loja**, a equipe pode consultar o frete com sua aprovação. A ferramenta de alteração fica bloqueada. Confira [a tela de aprovação e o exemplo local](docs/mcp.md).

Você pode abrir essas mesmas áreas em qualquer projeto local pelo **Diretor Geral**, por **Agentes** e por **Provedores & CLIs**. As capturas mostram a interface desktop em português e usam **Atlas Studio** e **Loja** como projetos de exemplo.

## Arquitetura e tecnologias

O Electron inicia o servidor HTTP e WebSocket no processo principal. O renderer carrega a interface desse servidor por loopback. Um preload em TypeScript expõe o seletor nativo de pastas e o token de sessão por IPC. Em desenvolvimento, o servidor independente serve o mesmo renderer e fornece o token no HTML de mesma origem.

```mermaid
flowchart LR
    subgraph Desktop["Aplicativo desktop Electron"]
        Main["Processo principal<br/>Janela, seletor de pasta, safeStorage"]
        UI["Renderer<br/>Cidade em Canvas 2D, painéis DOM, onboarding"]
        Node["Servidor Node.js embutido<br/>Rotas HTTP e handlers WebSocket"]
        Core["Serviços TypeScript<br/>Filas, roteamento e execução"]
        Main -->|"Inicia em uma porta local"| Node
        Main -->|"Token de sessão e seletor via IPC do preload"| UI
        UI <-->|"HTTP em loopback e WebSocket autenticado"| Node
        Node <--> Core
    end
    Core <-->|"Configuração, chat, histórico de tarefas"| DB[("SQLite em modo WAL")]
    Core <-->|"Arquivos, estado Git e entregas Markdown"| Workspace["Pasta local do projeto"]
    CLI -->|"Executa no diretório de trabalho do projeto"| Workspace
    Core <-->|"Requisições e respostas HTTP"| API["APIs Gemini, compatíveis com OpenAI e Anthropic"]
    Core <-->|"Geração por HTTP"| Ollama["Serviço Ollama"]
    Core <-->|"Processo filho, stdout e stderr"| CLI["CLI de IA instalada"]
    Core -->|"Escopo do projeto e permissões por ferramenta"| MCP["Ponte MCP temporária por tarefa"]
    CLI <-->|"Tarefas do Codex e Claude Code"| MCP
    MCP <-->|"Aprovação por chamada quando exigida"| UI
    MCP <-->|"stdio ou Streamable HTTP"| Tools["Servidores MCP configurados"]
```

| Camada | Tecnologia | Papel no Ayllu |
| --- | --- | --- |
| Aplicativo desktop | Electron, Chromium, IPC pelo preload | Abre a janela e o seletor de pastas nativo e fornece o token de sessão ao renderer. |
| Interface | HTML, CSS, JavaScript, Canvas 2D | Desenha o mapa e o minimapa e apresenta os painéis de configurações, chat e terminal. |
| Transporte | HTTP do Node.js e `ws` | Serve arquivos estáticos e rotas locais. Troca pedidos, estados dos projetos e eventos de execução por WebSocket. |
| Orquestração | Serviços TypeScript | Definem o modo do pedido, organizam filas, selecionam agentes, executam adaptadores e registram resultados. |
| Persistência | `node:sqlite`, WAL, Zod | Armazena e migra o banco local, valida entradas e grava configurações. |
| Motores e ferramentas | Adaptadores HTTP, processos filhos, cliente e ponte MCP | Conecta provedores de inferência, gerencia a saída de CLIs e verifica o acesso a cada ferramenta MCP da tarefa. |
| Empacotamento e release | Electron Builder e GitHub Actions | Gera os pacotes macOS arm64 e Windows x64 e publica os checksums com a release. |

<details>
<summary>Rotas HTTP locais e eventos WebSocket</summary>

| Rota HTTP | Finalidade |
| --- | --- |
| `GET /api/health` | Verificar a saúde do servidor local sem token de sessão. |
| `GET /api/db/info` | Consultar caminho, estatísticas do banco e execuções recentes. |
| `GET /api/backup/export` | Exportar o JSON de configurações com segredos mascarados. |
| `POST /api/backup/import` | Validar e restaurar configurações. |
| `GET /api/diagnostics/export` | Exportar logs sanitizados e metadados do runtime. |
| `GET /api/updates/status` | Retornar o estado em cache de atualizações e a preferência de verificação automática. |
| `GET /api/updates/check`, `POST /api/updates/check` | Consultar o GitHub Releases e comparar a versão disponível. |
| `PATCH /api/updates/preferences` | Atualizar a preferência de verificação automática de releases. |
| `POST /api/updates/dismiss`, `POST /api/updates/link` | Dispensar um aviso de release ou resolver o link de download da atualização. |

As rotas HTTP protegidas usam o cabeçalho de sessão `x-ayllu-token`. As conexões WebSocket também validam a sessão e a origem. O renderer e o servidor trocam mensagens identificadas pelo campo `t`.

| Mensagem WebSocket | Direção | Finalidade |
| --- | --- | --- |
| `comando` | Renderer → servidor | Enfileira um pedido com projeto, modo, preferência de revisão e destino do roteamento. |
| `revisar` | Servidor → renderer | Apresenta o prompt pendente para revisão. |
| `aprovar`, `descartar`, `parar` | Renderer → servidor | Resolve a revisão pendente ou interrompe a execução do projeto. |
| `execucaoIa` | Servidor → renderer | Informa motor, ID da execução, etapa, saída e estado final. Para CLIs, os eventos de saída incluem `stdout` e `stderr`. |
| `passagem`, `log`, `snap` | Servidor → renderer | Informa uma passagem de bastão, acrescenta atividade ou atualiza o mapa e os agentes. |
| `executarTerminal`, `terminalSaida` | Renderer → servidor, servidor → renderer | Executa um comando no terminal integrado do projeto e devolve saída ou código de saída. |
| `pruneEstado` | Servidor → renderer | Envia o estado atual do motor Prune, nível ativo e contadores de bytes economizados. |
| `historicoUso` | Bidirecional | Consulta e devolve o histórico diário agregado de consumo e projeções de orçamento. |
| `auditoriaAgentes` | Bidirecional | Consulta e devolve o histórico de auditoria por projeto, passagens de bastão, decisões MCP e arquivos alterados. |
| `inspecaoLocal` | Bidirecional | Lê snapshots de arquivos autorizados do projeto para inspeção local e em equipe. |

Essas interfaces atendem ao renderer local. Consulte as [rotas HTTP](src/routes/index.ts), os [handlers WebSocket](src/ws/handlers.ts) e o [orquestrador](src/services/orchestrator.ts).

</details>

### Estrutura do projeto

```text
ayllu/
├── electron/          Entrada do app desktop, conta/cache offline, terminal e preload em TypeScript
├── public/            HTML, CSS, renderização do mapa, interface, notificações e onboarding
├── collaboration/     Estado de salas diretas, inspeção de código, coordenação, delegação e relay
├── deploy/            Unidade systemd de exemplo para Linux (ayllu.service)
├── supabase/          Migrações PostgreSQL (espaços, @handles, notificações) e testes SQL
├── src/
│   ├── config/        Configurações, armazenamento, perfis, skills e presets
│   ├── db/            Migrações SQLite, consultas e gravação de configurações
│   ├── logging/       Logs rotativos e tratamento de erros fatais
│   ├── routes/        Endpoints HTTP locais
│   ├── security/      Autenticação de sessão, proteção de caminhos e cofre
│   ├── server/        Conexão entre configurações e serviços do servidor
│   ├── services/      Filas por projeto, orquestração, adaptadores, Prune e integrações
│   └── ws/            Conexões WebSocket e handlers de mensagens
├── scripts/           Scripts de build, release, carga, Playwright e verificação
├── tests/             Testes automatizados Node.js, suítes Playwright (Chrome/Electron) e fixtures SQLite
├── docs/              Site do GitHub Pages, guias, relatórios de validação e capturas de tela
├── build/             Ícones para empacotamento
├── .github/workflows/ Workflows de CI, release desktop e Pages
├── server.js          Entrada do servidor HTTP, WebSocket e monitor em socket Unix
└── package.json       Dependências, scripts e alvos de empacotamento desktop
```

Para mudanças na interface, comece por `public/index.html` e `public/app.js`. Veja `public/archipelago.js` para as ilhas e pontes, `public/world.js` para os prédios, `public/cli.js` para os terminais e `public/onboarding.js` para o primeiro acesso. Para mudanças de roteamento ou execução, siga os handlers em `src/ws/` até `src/services/`.

## Desenvolvimento e build a partir do código-fonte

Use **Node.js 22**, a versão configurada no CI e nos workflows de release, com npm e Git. O servidor usa o módulo nativo `node:sqlite`. Gere instaladores no ambiente correspondente ao da release (macOS em Apple Silicon ou Windows x64).

```bash
git clone https://github.com/bieuzl/ayllu.git
cd ayllu
npm install
```

### Executar localmente

Use a entrada do Electron para abrir a janela desktop e usar o seletor nativo de pastas.

```bash
npm run electron:dev
```

Para trabalhar no renderer e no servidor pelo navegador, use a entrada independente.

```bash
npm start
```

Abra `http://127.0.0.1:4760` ou o endereço local impresso ao iniciar. O servidor independente grava os dados na raiz do repositório quando ela permite escrita. Defina `AYLLU_DATA_DIR` no ambiente do processo para testar com um perfil separado.

### Checagem de tipos e testes

```bash
npm run typecheck
npm test
```

A suíte automatizada soma **439+ testes** cobrindo autenticação, contas e espaços PostgreSQL (perfis `@handle`, convites e notificações), validação de caminhos e comandos, cofre, migrações SQLite e recuperação após queda, adaptadores de IA, Plano do Diretor, Prune, histórico de consumo, permissões MCP, salas de colaboração, onboarding, logs, serviços de projeto e acompanhamento de processos. Suítes ponta a ponta em Playwright exercitam a interface no Chrome (`npm run test:ui`) e o aplicativo Electron (`npm run test:electron`). O CI roda a checagem de tipos e os testes no macOS, Windows e Linux.

O CI instala as dependências do lockfile com `npm ci`. O job no Linux também audita as dependências de produção. Os testes de migração usam uma fixture SQLite versionada em `tests/fixtures/`. [Workflow de CI](.github/workflows/ci.yml)

### Scripts do pacote

| Script do pacote | O que faz |
| --- | --- |
| `npm start` | Compila TypeScript e inicia o servidor independente. |
| `npm run start:service` | Inicia o servidor independente em modo serviço systemd sem privilégios (`--servico`). |
| `npm run electron:dev` | Compila e executa o Electron. |
| `npm run typecheck` | Verifica os tipos do servidor e do preload sem gerar arquivos. |
| `npm run build:ts` | Compila o servidor e o preload em `build-ts/`. |
| `npm test` | Compila e roda os 439+ testes automatizados em `tests/*.test.js` com o executor do Node. |
| `npm run test:ui` | Compila e executa a suíte Playwright de interface no navegador. |
| `npm run test:electron` | Compila e executa a suíte Playwright do app desktop Electron. |
| `npm run test:carga` | Executa o teste sintético de carga do orquestrador com múltiplos projetos. |
| `npm run test:carga:desktop` | Executa os testes de carga no runtime desktop Electron. |
| `npm run test:mcp-local` | Executa as verificações nativas da ponte MCP local e permissões por ferramenta. |
| `npm run supabase:verificar` | Verifica a configuração pública do Supabase, provedores OAuth ativos e recusa de RPC anônima (aceita `-- --salvar`). |
| `npm run app:reinstall` | No macOS Apple Silicon, recompila e substitui `/Applications/Ayllu.app` com rollback em caso de falha na partida. |
| `npm run release:bump` | Atualiza a versão em `package.json` / `package-lock.json` (`patch`, `minor`, `major`, explícita ou `current`) e imprime os passos da tag. |
| `npm run build:mac` | Gera o DMG e o ZIP do macOS arm64 em `dist/`. |
| `npm run build:win` | Gera os EXEs NSIS e portátil do Windows x64 em `dist/`. |

### Empacotar instaladores localmente

No macOS com Apple Silicon, gere o DMG e o ZIP.

```bash
npm run build:mac
```

No Windows x64, gere o instalador NSIS e o EXE portátil.

```powershell
npm run build:win
```

Os pacotes ficam em `dist/`. Os comandos locais usam `--publish never`. O workflow de release define `CSC_IDENTITY_AUTO_DISCOVERY=false` nos dois builds. Em seguida, um job separado gera `SHA256SUMS.txt` a partir dos quatro pacotes. [Workflow de release desktop](.github/workflows/release-desktop.yml)

Use `npm run app:reinstall` no Mac Apple Silicon para aplicar o código local. O comando fecha o Ayllu, roda a checagem TypeScript, gera DMG e ZIP em `dist/`, substitui `/Applications/Ayllu.app` e reabre o app. Ele confirma a versão do pacote e a resposta do servidor da nova instância. O perfil em `~/Library/Application Support/Ayllu` continua em uso. Se a nova instalação falhar ao iniciar, o comando restaura o pacote anterior quando disponível.

Use `npm run release:bump -- patch` para preparar a próxima release estável. Também é possível passar `minor`, `major`, uma versão explícita ou `current` para publicar a versão atual. O comando atualiza `package.json` e `package-lock.json` quando há mudança de versão e imprime os comandos para fazer o commit da versão, criar a tag e enviar somente a tag a `origin`. Faça commit do código que deve entrar na release antes de criar a tag. O GitHub Actions publica DMG, ZIP, EXEs e checksums a partir do commit marcado. O Ayllu detecta a release estável mais recente ao abrir com a verificação automática habilitada ou ao verificar manualmente em **Configurações → Atualizações**.

<details>
<summary>Variáveis de ambiente e configuração do runtime</summary>

| Variável ou configuração | Efeito |
| --- | --- |
| `AYLLU_DATA_DIR` | Define outro diretório para o SQLite, as entradas de configuração, o cofre e os logs. Permite isolar um perfil de desenvolvimento. |
| `AYLLU_PORT` | Define a porta do servidor independente. Na ausência da variável, ele usa a `porta` configurada ou `4760`. O Electron seleciona sua própria porta. |
| `AYLLU_HOST` | Altera o endereço de escuta, cujo padrão é `127.0.0.1`. As verificações de host e origem do app esperam acesso local. |
| `AYLLU_SESSION_TOKEN` | Define um token de sessão de pelo menos 32 caracteres no modo independente. O servidor gera um por padrão e o Electron fornece um próprio. |
| `AYLLU_VAULT_KEY` | Fornece ao servidor independente uma chave mestra de 32 bytes em 64 caracteres hexadecimais. O Electron gerencia a chave da própria sessão. |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` | Nomes de variável usados nos presets. Para ler uma chave do ambiente, a conexão deve referenciar seu nome em `chaveEnv`, e a variável deve existir no processo do app. |
| `AYLLU_SMOKE_TEST=1` | Inicia o app desktop, encerra o servidor e sai após a inicialização para verificações de empacotamento. |
| `AYLLU_MONITOR_DIR` | Ativa o monitor opcional somente leitura via socket Unix nesta pasta privada (`chmod 700`). |
| `AYLLU_SOCKET_DIR` | Diretório privado de socket exigido junto a `AYLLU_DATA_DIR` ao executar `npm run start:service`. |
| `AYLLU_SUPABASE_URL` | Origem HTTPS (sem barra final) do projeto Supabase usado para contas, perfis `@handle` e espaços de equipe. |
| `AYLLU_SUPABASE_PUBLISHABLE_KEY` | Chave pública publicável do Supabase (`sb_publishable_…`) pareada com `AYLLU_SUPABASE_URL`. |
| `AYLLU_PRUNE_BUNDLE` | Sobrescreve o caminho da pasta empacotada do motor Prune (padrão: `vendor/prune/` ou recursos do pacote). |
| `AYLLU_TEST_DESKTOP=1` | Habilita as suítes de teste no Electron (definida automaticamente por `npm run test:electron`). |
| `AYLLU_PLAYWRIGHT_CHANNEL` | Canal de navegador repassado ao Playwright (por exemplo, `chrome`) nas suítes de interface. |
| PATH extra | Adiciona diretórios à busca de executáveis. Separe as entradas com `:` no macOS ou `;` no Windows. |
| `config.json` e SQLite | O JSON pode inicializar um banco vazio ou fornecer configurações legadas. Use as configurações e os controles de backup do app para alterar um banco já inicializado. |

`AYLLU_PACKAGED` e `AYLLU_ELECTRON_IMPORT` são flags internas da inicialização. A ponte MCP gera `AYLLU_MCP_URL` e `AYLLU_MCP_TOKEN` temporários para a tarefa. Mantenha esses valores fora de scripts e logs. Consulte a [configuração de armazenamento](src/config/storage.ts), a [entrada do servidor](server.js) e a [entrada do app desktop](electron/main.js).

</details>

## Solução de problemas e perguntas frequentes

| Sintoma ou dúvida | O que verificar |
| --- | --- |
| Por que o Prune ainda não mostra economia? | [Confira a integração do seu provedor](#histórico-de-consumo-cotas-e-prune). Execute um comando com saída repetitiva em uma sessão configurada. A amostra de diagnóstico fica fora das métricas. |
| Como ativar o proxy? | Ligue **Proxy local de API** e o Prune com uma API OpenAI ou Anthropic configurada e Python 3.10+ disponível. O Ayllu inicia o proxy local automaticamente. A economia depende de saídas de ferramentas compatíveis. |
| Como automatizar as CLIs? | Em **Hooks CLI**, escolha a CLI e use **Aplicar em todos**. Isso grava arquivos nas pastas atuais. Repita para pastas adicionadas depois. Inicie uma nova sessão e autorize o hook no Codex. |
| O GitHub está conectado, mas não consigo abrir um PR | Entregas usa o GitHub CLI. Verifique `gh auth status --hostname github.com` e o remoto `origin` do projeto. O token da API é verificado separadamente. |
| Como localizar quem deve responder? | Em **Comunicação da equipe**, use **Sem resposta** e clique no nome do destinatário para centralizar o mapa. |
| O macOS diz que o desenvolvedor não pôde ser verificado | Tente abrir uma vez e use **Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim** após verificar o SHA-256. |
| O macOS diz que o Ayllu está danificado | Baixe a versão 2.2.1 ou posterior e confira o SHA-256. A versão 2.2.0 tinha uma assinatura incompleta. Se o alerta persistir, não abra o pacote e informe o problema. |
| O Windows exibe o SmartScreen | Verifique o EXE e use **Mais informações → Executar assim mesmo** se a opção aparecer. Se a política do dispositivo bloquear a execução, consulte o administrador. |
| O Ollama não aparece ou não conecta | Confira se o serviço está ativo e se `http://localhost:11434/api/tags` lista o modelo desejado. Use a URL base do serviço no Ayllu e a tag exata do modelo. A conexão ao servidor Ollama funciona independentemente da detecção de CLIs. |
| Uma CLI aparece como instalada, mas a execução falha | Confirme que ela funciona no terminal do sistema e confira o login ou a chave do provedor. A consulta à versão só testa a detecção. Se o Ayllu mostrar `ENOENT`, faça uma nova varredura, configure o PATH extra ou o caminho absoluto do executável e reabra o Ayllu se tiver alterado o ambiente. |
| Uma Tarefa está aguardando revisão | Abra a revisão de prompt no Diretor Geral para aprovar, editar ou descartar. Se você queria uma resposta curta, use **Chat** no próximo pedido. |
| A porta `4760` está ocupada | O app desktop procura entre as portas `4760` e `4820` no endereço de loopback. No modo independente, defina uma porta livre em `AYLLU_PORT` e abra o endereço impresso ao iniciar. |
| Onde ficam os logs e o banco? | Abra o [diretório de dados do app](#armazenamento-local-e-privacidade) para encontrar `ayllu.db` e `logs/`. Para compartilhar um relatório, use **Configurações → Geral → Atalhos & Backup → Exportar diagnóstico sanitizado** e revise o arquivo antes de anexá-lo. |
| Posso usar o Ayllu sem internet? | Após o primeiro login online no desktop, o cache local cifrado mantém projetos locais, mapa, configurações, histórico e salas diretas na rede local funcionando offline. A inferência pode rodar offline com Ollama local e um modelo já baixado. Endpoints hospedados, login OAuth inicial, sincronização de espaços em nuvem, consulta de releases e ferramentas MCP remotas exigem rede. |

<details>
<summary>Diagnosticar falhas de motor ou uso de outra conta</summary>

| O que aparece | Onde conferir |
| --- | --- |
| O Chat usou um motor diferente | Confira o rótulo do motor na resposta e as conexões prontas em **Agentes**. Confira a conta do Diretor em **Equipes**. Para Tarefa, confira o desenvolvedor de destino e a conta em **Equipes**. |
| A CLI funciona no terminal, mas o Ayllu mostra `ENOENT` | Em **Agentes**, confira **Diretórios extras no PATH** ou informe o caminho absoluto do binário. Faça uma nova varredura depois de salvar. No macOS, um app aberto pela interface gráfica pode receber um PATH diferente do terminal interativo. |
| Uma API remota retorna erro de credencial ou modelo | Confira a URL base e o modelo do adaptador e verifique se o processo do app tem acesso à variável de ambiente informada. Tente novamente com um Chat curto e confira qual motor respondeu. |
| Um agente vai para o Dormitório | Confira o uso da conta e do agente em **Agentes → Limites & Proteção**. Atingir um limite do provedor ou esgotar um orçamento pode colocar o agente em descanso e fazer outro desenvolvedor assumir a tarefa. |
| Descobri as ferramentas MCP, mas o agente não as vê | Confira o escopo, ative o servidor e salve **Perguntar** ou **Permitir** para a ferramenta desejada. Inicie uma nova tarefa com a CLI do Codex ou do Claude Code. Se a ferramenta mudou, use **Atualizar** e revise as permissões. |

</details>

## Roadmap

### Já entregue até a v3.1.1

A versão 3.1.1 traz mais opções de perfil, busca de colegas por @, transparência independente para agentes e terminal, além de novo menu da conta e tela de entrada.

A versão 3.0.0 reúne o fluxo completo de desktop e colaboração sobre o workspace visual multicidades:

- **Contas, perfis `@handle` e espaços de equipe**: tela inicial ao amanhecer com login OAuth PKCE via GitHub e Google, cache local cifrado para projetos locais e salas diretas em rede local após o primeiro login, **Configurações → Perfil**, convites por `@handle` e links de uso único `ayllu://espaco/...`.
- **Central de notificações persistente**: sino na barra superior com contador de não lidas, toasts efêmeros e caixa salva para convites de equipe por `@handle` (Aceitar/Recusar) e alertas de novas releases no GitHub.
- **Anexo universal de imagens no terminal integrado**: colar (`Cmd/Ctrl+V`), arrastar e soltar ou botão de anexo entregando arquivos temporários isolados por sessão para qualquer CLI de IA.
- **Plano do Diretor e fichas de entrega**: simulação local do plano, worktrees Git isoladas, verificação automática opcional, correção automática limitada, revisor opcional, recuperação após queda e rascunho de memória do projeto após aceite.
- **Atlas multicidades, Modo foco, Histórico de consumo e projeção de orçamento**: cidades de até seis prédios, favoritos e arquivamento, Modo foco para janelas largas, histórico de 30 dias com projeção de saldo, controles globais do Prune com estimativas por agente, permissões MCP por ferramenta, auditoria dos agentes, retomada cifrada de filas pendentes, serviço `systemd` no Linux e monitor somente leitura por socket Unix via SSH.
- **Pacotes multiplataforma**: instaladores para macOS Apple Silicon (DMG/ZIP) e Windows x64 (NSIS/Portátil) com checksums SHA-256 publicados.

### Propostas futuras

- Assinatura Developer ID e notarização no macOS, além de assinatura de código no Windows.
- Registro de protocolo no sistema operacional para links `ayllu://`.

## Contribuição, segurança e licença

- **Relate bugs e proponha mudanças.** Abra uma issue com a versão do Ayllu, o sistema, a arquitetura e os passos para reproduzir. Em falhas de motor, inclua o tipo do provedor ou a versão da CLI e logs sanitizados. [Issues do projeto](https://github.com/bieuzl/ayllu/issues)
- **Envie um pull request.** Descreva a mudança e as verificações feitas. Rode `npm run typecheck` e `npm test` e, para mudanças na interface, teste o fluxo afetado no Electron. [Guia de contribuição](CONTRIBUTING.md) · [Código de conduta](CODE_OF_CONDUCT.md)
- **Reporte falhas de segurança em privado.** Use **Report a vulnerability** no GitHub e informe a versão afetada, os passos para reprodução e o impacto. [Política de segurança](SECURITY.md) · [GitHub Security](https://github.com/bieuzl/ayllu/security)
- **Consulte a documentação e a licença.** O projeto publica o guia de instalação desktop no GitHub Pages e distribui o código sob a licença MIT. [Documentação](https://bieuzl.github.io/ayllu/) · [Licença MIT](LICENSE)
