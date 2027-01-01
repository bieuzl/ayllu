# Ayllu 3.0.0 · Relatório da prévia local

A versão reúne as etapas em pacotes para Mac com Apple Silicon e Windows x64. O instalador público anterior continua disponível. Os testes de IA usaram respostas simuladas. A validação dos convites incluiu leituras reais do GitHub, com cópias temporárias e perfis separados. A publicação e a substituição do aplicativo instalado ficam separadas desta validação.

## Validação posterior da candidata

As medições abaixo registram a prévia inicial. A rodada seguinte inclui chamadas reais de IA, revisão de permissões, transferência Git e pacotes nos sistemas nativos. Consulte os relatórios por objetivo para os resultados mais recentes.

1. [Recuperação do banco, cofre e estabilidade](validacao-3/01-recuperacao.md)
2. [Medição com modelos e Prune](validacao-3/02-ia-prune.md)
3. [Convites, GitHub e retomada](validacao-3/03-colaboracao.md)
4. [Plataformas, terminal e interface](validacao-3/04-plataformas.md)
5. [Distribuição da candidata](validacao-3/05-distribuicao.md)

Consulte também os [resultados de carga do terminal, do mapa e das filas](validacao-3/uso-pesado.md).

## O que experimentar

1. Abra **Entregas → Nova ficha → Plano do Diretor**. Descreva uma tarefa. A sugestão local compara especialidade, disponibilidade, conta associada e saldo conhecido. Sem dados de cota, o painel indica que ela é desconhecida. A sugestão só passa a valer quando aplicada. A simulação não chama um modelo.
2. Marque a verificação automática se a configuração de segurança permitir. É possível autorizar uma única correção após uma falha com código de saída e uma nova verificação. O revisor é opcional. A execução e os pareceres podem consumir a cota. O aceite continua manual. Para validar comportamento, escolha testes do próprio projeto. O comando padrão de comparação Git só cobre problemas do diff.
3. Depois do aceite, **Preparar memória do projeto** abre um rascunho com o pedido e os critérios. Confira informações privadas antes de salvar. Cancelar descarta o rascunho. A configuração de injeção da memória controla seu uso nos próximos pedidos.
4. Em **Uso** ou **Prune**, abra **Histórico de consumo**. Escolha hoje, 7 ou 30 dias. Compare por projeto, agente ou conta. Em **Mais opções → Modo foco**, o terminal e os agentes ocupam a tela em janelas de pelo menos 860 px. A panorâmica continua acessível.
5. Em **Equipes**, convide cada participante com o papel apropriado. O observador acompanha o material compartilhado. O colaborador pode publicar atividade e participar das entregas autorizadas. A permissão do GitHub continua independente. O convite do Ayllu não concede acesso a repositórios privados.

## Segurança e continuidade

- Uma ficha interrompida pode exigir confirmação explícita da comparação atual. A recuperação verifica a assinatura exibida, protege o índice Git parcialmente preparado e mantém os conflitos de merge para revisão. Não repete comandos aprovados antes da queda.
- O plano mantém a mesma pasta isolada, limita as tentativas e revalida o agente e a cota antes da correção. A verificação automática de pedidos comuns passa a tratar a saída não zero como erro. Uma verificação isolada bem-sucedida é necessária para aceitar a ficha.
- A coordenação entre participantes normaliza caminhos e detecta conflitos entre pasta e arquivo descendente. Há testes de uso concorrente, troca de papel, expiração e revogação.
- O histórico local agrega contadores e identificadores por data. Não registra o conteúdo do pedido nessa tabela. Os últimos 30 dias são consultáveis. A limpeza de dias antigos ocorre na próxima gravação diária. Os registros do Prune são arquivos separados. A leitura limita as despesas a 512 arquivos de agentes, 1 MiB por arquivo e 8 MiB por consulta. A interface sinaliza resultados parciais.
- O Prune mede redução de saída. A conversão aproximada usa quatro bytes por token. Eventos sem vínculo conhecido aparecem sem atribuição. A economia não é subtraída dos tokens informados e não é atribuída a uma conta específica quando o agente pode ter trocado de IA. A projeção usa o saldo do orçamento local e a média dos dias com consumo, exige dois dias anteriores e exclui hoje. A renovação real depende dos dados fornecidos pela IA.

## Monitor opcional em Unix

Por padrão, o monitor fica desligado. Ele fornece apenas totais por projeto numerado, sem nomes, caminhos, comandos ou ações de controle. O servidor usa um socket Unix separado do socket de administração. Use uma pasta privada própria, diferente das pastas de dados e de controle. Para testar em um host Unix com o Ayllu compilado e SSH já configurado, execute como usuário comum.

```sh
umask 077
mkdir -p "$HOME/.ayllu-monitor"
chmod 700 "$HOME/.ayllu-monitor"
AYLLU_MONITOR_DIR="$HOME/.ayllu-monitor" node server.js
```

Se já usa o [serviço de segundo plano](segundo-plano.md), configure a variável na unidade do serviço com o caminho absoluto da pasta privada em vez de iniciar outro servidor. No cliente SSH do dispositivo confiável, use o caminho absoluto do socket remoto e mantenha o encaminhamento restrito ao endereço local.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:14761:/home/USUARIO/.ayllu-monitor/ayllu.sock USUARIO@SERVIDOR
```

Abra [o monitor local](http://127.0.0.1:14761) no dispositivo do túnel. A autenticação é a do SSH. Qualquer processo local com acesso ao encaminhamento consegue ler os totais enquanto ele estiver aberto. Encerre o túnel após o uso. Sem conexão, a tela limpa os dados na tentativa seguinte. A atualização automática ocorre a cada 15 segundos enquanto a página está visível. O monitor não mantém o computador ligado e não cria uma VPS.

## Evidências de validação

| Ensaio | Resultado observado |
|---|---|
| Compilação e testes do projeto | 417 aprovados, 0 falhas, 0 ignorados |
| Chrome em desktop | 15 testes em 6 grupos aprovados, incluindo auditoria da interface |
| Monitor no Chrome com largura de 360 px | 1 aprovado. O teste encaminhou requisições ao socket Unix, atualizou o estado e simulou a perda da conexão |
| Electron | 21 testes em 19 grupos aprovados. A suíte cobriu terminal, suspensão, seleção de IA, cotas, MCP, GitHub, reconexão, reservas e delegação em sala direta e servidor local |
| Revisão adicional no Electron | O teste de ajuste ultrapassou 5 s durante carga concorrente. A espera passou para até 15 s, preservando a conferência do código. A repetição validou o ajuste, o aceite, o cancelamento da memória e a distribuição das 30 barras |
| Colaboração | Três identidades em um servidor local. O observador recebeu os eventos, não publicou e perdeu o acesso após revogação. O colaborador continuou publicando |
| Carga curta | 500 tarefas concluídas em 5 rodadas, em 7,66 s. 20 projetos, pico de 100 agentes, 5 provedores simulados, um projeto com 100 mil linhas. Os 6 mil tokens simulados coincidiram com os contadores do histórico |
| GitHub no pacote do Mac | Convites para repositórios público e privado foram aceitos com a rede local permitida. O acesso anônimo ao privado foi recusado. Com a sessão autorizada do GitHub CLI, a clonagem funcionou e a origem foi confirmada. Verifiquei a ausência de credenciais na configuração Git e a remoção da cópia privada. Nenhum código do repositório foi executado |
| Conexão sem rede local | Os dois perfis do mesmo Mac não conseguiram estabelecer a conexão com a opção de rede local desligada. A tela apresentou a orientação para usar convite local no mesmo Wi-Fi. Não foi possível determinar se esse par conseguiria atravessar roteadores diferentes |
| Monitor por SSH | O cliente OpenSSH real encaminhou a conexão para o socket do Ayllu por um servidor de teste local ssh2 com chaves descartáveis. GET de estado passou, POST retornou 405 e a rota administrativa retornou 404. O servidor sshd de teste sem privilégios do macOS havia recusado o encaminhamento |
| macOS arm64 | Abertura do aplicativo empacotado. ZIP extraído e DMG montado em leitura. Assinaturas locais ad hoc verificadas e conteúdo do app.asar idêntico. Sem certificado Developer ID ou notarização Apple |
| Windows x64 | Instalador NSIS e versão portátil gerados com o pacote de ferramentas 1.2.1. A ferramenta Intel anterior falhou no Mac. Testei a integridade das duas camadas dos arquivos e comparei o executável, o app.asar e o módulo nativo do terminal com os originais. Binários sem assinatura. A execução em Windows está pendente |
| Integridade | SHA256SUMS.txt conferido nos quatro pacotes finais |

A suíte de interface foi executada por etapas. O Chrome instalado substituiu o Chromium ausente do Playwright. As telas de demonstração usam valores sintéticos. O ensaio curto mede o orquestrador local com respostas simuladas, sem latência de provedores externos.

### Medição do Prune durante o desenvolvimento

Em 31 registros concluídos das execuções desta etapa, incluindo repetições e os registros dos agentes, a saída passou de 175.425 para 101.647 bytes. A redução foi de 73.778 bytes, ou 42,1% sobre o volume de saída. Isso não representa uma medição de tokens faturados pelo modelo.

Na rodada de fechamento, outros 18 registros do Prune mediram 84.851 bytes antes e 50.814 bytes depois. A redução foi de 34.037 bytes, ou 40,1% de saída. Esse conjunto inclui tentativas que falharam.

### Como repetir a validação dos convites

O teste `tests/github-invite.playwright.mjs` usa dois perfis descartáveis do Electron no Mac. A opção `AYLLU_TEST_DESKTOP=1` habilita o teste, e `AYLLU_GITHUB_APP` pode indicar o executável empacotado. Sem rede externa solicitada, as operações GitHub são simuladas. Para o cenário público real, use `AYLLU_GITHUB_PUBLICO=1`. Para o privado, use em seu lugar `AYLLU_GITHUB_PRIVADO=usuario/repositorio` somente em um repositório de teste autorizado e com o GitHub CLI autenticado. O identificador nunca deve conter credenciais. A pasta temporária é removida ao fim. Use `AYLLU_GITHUB_INTERNET=1` para testar o modo Internet, que nesta rotina permite a rede local. Adicione `AYLLU_GITHUB_SEM_LAN=1` para desativá-la no teste. O aplicativo mantém essa opção desligada por padrão.

### Ensaio de oito horas em 30/12/2026

**Concluído com cobertura parcial.** O processo terminou após 28.800 segundos com código 0. O [avaliador](ensaio-de-carga.md) retornou código 1 porque foram registradas 441 das 480 rodadas previstas (91,9%). As 44.100 tarefas executadas passaram nas verificações, incluindo os contadores de 529.200 tokens simulados. As 39 rodadas ausentes correspondem a 3.900 tarefas que não chegaram a ser iniciadas.

Cada rodada reuniu 100 agentes simultâneos em 20 projetos com cinco provedores simulados. A mediana dos percentis 95 por rodada foi 826,97 ms, com máximo de 9.959,91 ms na segunda rodada. O pico de memória residente foi 106,01 MiB nas amostras de fim de rodada e 111,52 MiB no registro do sistema operacional.

O macOS registrou três suspensões que somaram 39 min 33 s. A maior durou 38 min 07 s, das 14h12min11s às 14h50min18s, por bateria baixa. O ensaio agenda uma rodada por minuto e encerra ao atingir oito horas, sem repor intervalos perdidos. As suspensões são compatíveis com a lacuna observada. O arquivo de métricas não contém horários individuais que permitam atribuir cada rodada perdida a uma suspensão.

Os arquivos `carga-8h.jsonl` e `Resultado-8h.md` ficam ao lado dos pacotes da versão.

### O que ainda exige validação externa ou prolongada

- Repetir o [ensaio de oito horas](ensaio-de-carga.md) em uma única execução com o computador ligado à energia, a tampa aberta e sem suspensão. Preservar o primeiro log e usar outro nome de arquivo. A aprovação exige 480 rodadas válidas e pelo menos 28.800 segundos.
- Para validar redes distintas, duas ou três pessoas devem executar a mesma versão em conexões independentes. Conferir entrada, reconexão, atividade, convite expirado, revogação e reserva simultânea. Repetir com repositório privado de teste, uma conta autorizada e outra sem acesso. As credenciais devem ficar nos próprios computadores.
- A autenticação privada usou uma sessão existente. O fluxo de login por dispositivo foi simulado. Faltam o teste com outra conta em outra rede, o celular físico por SSH, a execução prolongada em VPS e o teste nativo no Windows. Incluí na rotina de release um teste de abertura do aplicativo empacotado em perfil Windows isolado. O workflow foi conferido localmente e não foi disparado.

## Referências técnicas

O planejamento foi inspirado na [separação entre plano e execução do VS Code](https://code.visualstudio.com/docs/copilot/agents/planning). O isolamento segue o funcionamento das [worktrees do Git](https://git-scm.com/docs/git-worktree). A gravação dos contadores usa o [UPSERT do SQLite](https://www.sqlite.org/lang_upsert.html). O túnel usa [encaminhamento local do OpenSSH](https://man.openbsd.org/ssh.1).

Para o fluxo de convite consultei a [autenticação do GitHub CLI](https://cli.github.com/manual/gh_auth_status), o [clone do Git](https://git-scm.com/docs/git-clone) e o [transporte HyperDHT](https://github.com/holepunchto/hyperdht). A etapa de distribuição no Mac segue a distinção entre assinatura e [notarização pela Apple](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).
