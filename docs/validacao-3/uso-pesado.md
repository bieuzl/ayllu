# Ayllu 3.0 · Estabilidade em uso pesado

## O que mudou no aplicativo

- **Terminal.** O processo do Electron acompanha quantos bytes o xterm já processou em cada sessão. Quando há pelo menos 256 KiB pendentes, o terminal pausa a leitura até restarem no máximo 64 KiB. Uma sessão lenta não pausa as outras. A interface encontra a sessão por ID sem percorrer todas as abas. Como as leituras chegam em blocos, o último bloco pode fazer o total ultrapassar um pouco o limiar.
- **Mapa.** As atualizações completas repetidas pelo orquestrador são agrupadas em janelas de 40 ms. A primeira atualização após inatividade é imediata. Sem janelas conectadas, o servidor continua acompanhando as cotas e evita montar o mapa para envio.
- **Janelas lentas.** O servidor serializa a mesma atualização uma única vez para todas as janelas. Quando uma conexão acumula 512 KiB de dados pendentes, guarda o estado completo mais recente do mapa para ela. O canal continua enviando eventos individuais. Como proteção final, se a fila de saída de uma conexão já atingir 8 MiB, o servidor encerra essa conexão para que o cliente volte a sincronizar. Eventos transitórios podem ser perdidos nessa reconexão. A proteção não cancela as filas de trabalho do servidor.

## Medições locais de 31/12/2026

Mac com Apple Silicon. Os números abaixo são amostras de execuções específicas. A primeira coluna mede o código anterior às correções, com os testes de carga novos. A segunda mede o código corrigido no mesmo repositório.

| Medida | Antes | Depois |
|---|---:|---:|
| Pico de dados pendentes no WebSocket lento | 25.057.838 bytes | 526.404 bytes |
| Maior volume enviado por terminal antes da confirmação | 1.589.403 bytes | 263.114 bytes |
| Eventos individuais conferidos por janela | 35 | 35 |
| Volume total conferido nos seis terminais | 9.536.418 bytes | 9.536.418 bytes |

O teste usou dois clientes WebSocket locais, com a leitura de um deles pausada. Foram enviadas 1.378 versões do estado com conteúdo real da árvore Git como carga de dados. O segundo cliente recebeu a última versão sem esperar o primeiro. Depois da retomada, o cliente lento também recebeu a última versão e a mesma sequência de eventos individuais. Os bytes pendentes são do buffer do WebSocket. O valor não mede a memória total do aplicativo.

Os seis pseudoterminais nativos executaram leituras Git com confirmação de consumo retardada. O texto integral de cada sessão foi comparado à saída direta do Git. Na regressão Linux, a primeira comparação falhou. A repetição com paginação e cores do Git desativadas e terminal em modo bruto passou. A comparação permaneceu integral.

## Fila e retomada

Foram usados 20 diretórios Git isolados e mil solicitações de leitura de objetos reais, 50 por projeto. O teste fechou o SQLite depois de gravar as filas cifradas e o reabriu antes de iniciar o consumo. Chamou o processador duas vezes por projeto para conferir que os mesmos pedidos não executavam em duplicidade. O pico foi de 20 filas ativas. Cada projeto preservou a ordem, o banco registrou mil conclusões e a nova reabertura confirmou zero pendências e integridade válida.

A fase medida de armazenamento, consumo e conferência local levou 2.421 ms em uma execução e 4.844 ms com outras validações em andamento. O percentil 95 do atraso do loop durante o consumo foi de 22 ms e 87 ms respectivamente. São operações de Git e SQLite. Não estimam o tempo de resposta de provedores de IA.

## Como repetir

Com as dependências instaladas, use `npm run test:carga` para filas e conexões. O ensaio dos seis pseudoterminais dessa suíte usa shell Unix. O Windows tem uma verificação nativa separada com ConPTY. Use `npm run test:carga:desktop` em uma sessão gráfica para abrir 20 projetos em um perfil descartável. O teste de interface usa cinco agentes cadastrados por projeto e um terminal ativo. Não envia conteúdo aos modelos.

Para conferir os registros das oito horas, execute `node scripts/relatorio-estabilidade.mjs <pasta-da-tentativa>`. A pasta contém `git-sqlite-8h.jsonl` e `estado-8h.txt`. É possível informar várias pastas. O relatório exibe uma linha por execução e sinaliza cada intervalo a partir de 90 segundos. O código de saída considera a tentativa mais recente, com 0 para aprovação, 2 para medição em andamento sem intervalo excedido e 1 para falha.

## Execuções independentes

A [matriz nativa de validação](https://github.com/bieuzl/ayllu/actions/runs/52922751877) utilizou o mesmo código de execução da revisão c025d32. A revisão a724e5a alterou apenas a configuração do teste de terminal. O repositório remoto tem mais arquivos que a revisão de referência local. Por isso, os volumes exatos de cada leitura diferem.

| Ambiente | Regressão | Clone HTTPS | Filas ativas | Pedidos concluídos | Tempo da fase de filas | Fila do cliente lento |
|---|---|---|---:|---:|---:|---:|
| macOS | 420 passaram | Passou | 20 | 1.000 | 6,795 s | 548.720 bytes |
| Linux | 420 passaram | Passou | 20 | 1.000 | 2,376 s | 548.669 bytes |
| Windows | 400 passaram, 20 ignorados | Passou | 20 | 1.000 | 10,640 s | 548.665 bytes |

Nenhuma falha ou cancelamento foi registrado na repetição. O teste de seis terminais passou no macOS e no Linux. Em ambos foram conferidos 9.613.602 bytes. Esse caso Unix foi ignorado no Windows, onde o console nativo executou o teste de entrada, saída e redimensionamento.

## Alcance das medições

Os testes são executados em perfis descartáveis. A regressão automatizada contém casos controlados. As medições de carga acima utilizaram processos de terminal, Git, WebSocket e SQLite reais. O teste de oito horas, separado, começou antes das alterações de fluxo. Ele avalia Git local e SQLite e não testa esses novos limites de terminal e mapa durante oito horas. O Ayllu não foi qualificado para cem inferências simultâneas. A capacidade de cada IA continua dependendo da conta, da cota, do modelo, da rede e da máquina.

## Cliente paralisado e retomada do mapa

No segundo ensaio de rede, duas conexões WebSocket locais receberam 1.500 eventos individuais com saídas reais de Git, 27.403.500 bytes de conteúdo antes do encapsulamento. Uma parou de ler. O servidor encerrou somente essa conexão ao enviar o evento 491, após observar o pico de 8.391.475 bytes na fila. O outro cliente recebeu todos os 1.500 eventos na ordem e com conteúdo idêntico. Uma nova conexão recebeu o mapa atualizado. Essa verificação cobre o canal de dados e a conexão nova, sem garantir a recuperação do histórico de eventos transitórios.

## Interface sob carga

O teste usa vinte cópias Git isoladas do repositório, sem checkout, cinco agentes por projeto e uma sessão de shell. Cada ciclo imprime cerca de 3 MiB da árvore Git. O teste confere uma marca de ciclo e o hash de HEAD no xterm, encerra a sessão e troca para o projeto número 20. A conferência de cada byte pertence ao teste separado de seis terminais. A interface mede os intervalos entre disparos de um temporizador de 25 ms. O valor inclui os 25 ms esperados. Não mede diretamente o tempo de um clique.

- Na primeira compilação de validação c025d32 para Mac, digitar automaticamente cada caractere de 32 comandos com o Playwright resultou em 17,084 s para 101.137.184 bytes, p95 de 329 ms e máximo de 387 ms. Inserir o mesmo comando de uma vez em cada ciclo resultou em 6,584 s, p95 de 33 ms e máximo de 72 ms. Mantivemos os dois modos porque o envio acelerado de eventos de teclado afeta a medição.
- No Electron de desenvolvimento, 100 ciclos com inserção integral do comando movimentaram 316.053.700 bytes em 39,269 s. De 1.567 intervalos, o p95 foi de 29 ms e o máximo de 110 ms. As amostras de memória dos renderizadores atingiram 316 MiB e encerraram em 230 MiB. Uma medição curta não descarta vazamento lento.
- Para reproduzir no macOS, use `AYLLU_CARGA_CICLOS=100 npm run test:carga:desktop`. Acrescente `AYLLU_CARGA_DIGITAR=1` para o ensaio de digitação. O padrão é um ciclo. Para executar um pacote específico, defina `AYLLU_TEST_BIN` com o caminho do executável.

## Correções encontradas durante a validação

- No primeiro teste nativo do Windows, o Git concluiu a leitura. A limpeza do perfil tentou excluir o arquivo de bloqueio antes do fechamento do Electron. O teste agora aguarda o processo sair com sucesso antes de excluir os dados.
- No Mac, abrir Equipes para um convite temporário sem sala salva provocou um pedido de acesso às Chaves. A consulta ao cofre nesses casos foi adiada até a opção de lembrar a sala. O cofre continua obrigatório para guardar e recuperar acessos. A proteção do banco no primeiro uso é separada e continua podendo solicitar acesso ao sistema.
- Na [repetição no Linux](https://github.com/bieuzl/ayllu/actions/runs/52924536019), uma sessão entregou 1.589.175 dos 1.602.267 bytes esperados antes do encerramento. Tentamos drenar o buffer no encerramento. A [repetição com o ajuste](https://github.com/bieuzl/ayllu/actions/runs/52924795399) ainda perdeu 2.866 bytes e o ajuste foi retirado. A saída truncada no processo de teste com Node 22.24.0 no Linux é uma limitação conhecida. O terminal é executado pelo Electron no aplicativo. A versão testada usa Node 24.23.0 com libuv 1.52.1.
- A [libuv do Node 22](https://github.com/nodejs/node/blob/v22.x/deps/uv/src/unix/stream.c) pode sinalizar fim de leitura após uma leitura parcial no fechamento de um descritor. O [código do Node 24](https://github.com/nodejs/node/blob/v24.x/deps/uv/src/unix/stream.c) trata especificamente os pseudoterminais Linux que ainda têm dados. Essa diferença é uma hipótese para a perda de bytes. A validação no Linux agora separa filas e conexões no Node 22 do teste de terminal no binário do Electron. O critério de comparação integral da saída permanece igual.

## Conferência da versão candidata

A [validação de acb42f7](https://github.com/bieuzl/ayllu/actions/runs/52925582091) passou nos três sistemas. Ela inclui o teste que adia o acesso às Chaves e as verificações abaixo.

| Ambiente | Regressão | Mil operações em 20 filas | Pico no cliente lento |
|---|---:|---:|---:|
| macOS | 421 passaram | 5,022 s | 550.029 bytes |
| Linux | 421 passaram | 1,508 s | 549.977 bytes |
| Windows | 401 passaram e 20 foram ignorados | 18,246 s | 550.029 bytes |

A suíte Linux executou o cenário de seis PTYs 13 vezes com o runtime do Electron, 78 sessões e 9.447.600 bytes por execução. Todas as comparações foram integrais. O Windows usa o teste próprio de ConPTY e ignora o cenário Unix. As três plataformas concluíram o clone HTTPS.

Localmente, os 21 testes de interface passaram nos 19 grupos do Electron. Os pacotes macOS ZIP e DMG da revisão 4ff758a passaram pela verificação de integridade local e abriram três instâncias simultâneas cada, em perfis de teste inicializados com o banco local. O convite em modo internet com dois perfis na mesma máquina concluiu o clone público de octocat/Hello-World e o terminal conferiu o commit 7fd1a60b01. Não houve um segundo usuário em outra casa nessa etapa.

O primeiro ensaio de 100 ciclos no pacote 4ff758a concluiu a leitura e a troca de projeto. A verificação do processo falhou ao tentar obter seu identificador depois que o Playwright já havia fechado a conexão. Corrigimos o teste para preservar a referência ao processo antes do encerramento. A repetição curta passou. A tentativa com 100 ciclos em seguida foi interrompida pelo repouso na bateria e encerrada manualmente ao voltar, enquanto esperava o marcador do ciclo 47. As revisões entre 4ff758a e acb42f7 diferem apenas nos testes, na configuração de CI e no comando que chama os testes.

A [avaliação de oito horas](01-recuperacao.md) segue sem aprovação. A versão é candidata para validação. Não foi publicada nem instalada sobre o aplicativo pessoal.

## Rastreabilidade

A branch de validação contém os ajustes do aplicativo e os ensaios. A revisão acb42f7 corrigiu a verificação do processo no encerramento. A revisão 733904d atualizou somente o ensaio longo, seu relatório e a CI. O [empacotamento de acb42f7](https://github.com/bieuzl/ayllu/actions/runs/52991232520) e a [CI com a prova de interrupção](https://github.com/bieuzl/ayllu/actions/runs/52991827555) têm resultados independentes. Nenhuma tag de versão foi criada.

O Prune registrou 82 comandos na coleta local até 12h35. Dos 561.378 bytes originais, exibiu 314.888, uma redução de 246.490 bytes (43,9%). Isso mede a saída dos comandos. Não mede os tokens cobrados pelos provedores. A rodada de carga não acionou modelos de IA.

A [etapa do Windows instalado](https://github.com/bieuzl/ayllu/actions/runs/52991232520/job/164074238832) passou na revisão acb42f7, incluindo carga, abertura simultânea de três instâncias e convite com clone público e terminal.
