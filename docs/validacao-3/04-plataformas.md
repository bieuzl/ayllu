# RC4 · Sistemas, interface e empacotamento

**30/12/2026 · macOS arm64, Windows x64 e Linux x64.**

## Problemas encontrados pelos executores nativos

- O cliente MCP usava uma espera sem referência ativa no encerramento de um processo. No Node 22 isso cancelou um teste e os quatro seguintes quando o loop ficou sem trabalho. A espera agora termina quando o canal fecha ou quando o prazo expira.
- O Git para Windows rejeitou o dispositivo nulo nativo do Node. Passei a usar a sintaxe do próprio Git nas operações de leitura, revisão, clonagem e nos testes relacionados. Dois casos de persistência agora fecham o SQLite antes de excluir a pasta.
- A auditoria da primeira execução detectou alertas em ws. Atualizei a dependência de produção para 8.23.4. Também ajustei semver, minimatch, tar e node-gyp nas ferramentas de desenvolvimento. A primeira atualização de tar afetou a compilação de node-pty no Linux. A combinação com node-gyp 13.2.0 passou na nova instalação. A auditoria local completa terminou sem alertas conhecidos.
- O compilador NSIS usado na compilação cruzada do Mac falhou no Windows. O empacotamento seleciona o pacote 1.2.1 em Apple Silicon e o padrão nativo no Windows.

## Evidências

A [primeira execução](https://github.com/bieuzl/ayllu/actions/runs/52857426175) identificou as falhas. Na [repetição com as correções](https://github.com/bieuzl/ayllu/actions/runs/52858288389), os 419 casos passaram em cada um dos executores macOS e Linux. No Windows passaram 398, com 21 ignorados e nenhuma falha. As exclusões incluíam links simbólicos, scripts de login e clonagem que usavam shell Unix, sockets Unix e um comando de terminal específico do Unix.

A suíte visual local rodou os 16 testes em sete grupos no Chrome. Todos passaram. A interface foi testada em processos reais. Parte da suíte de regressão usa cenários controlados para testar estados de erro. Os testes de inferência e de rede têm evidências próprias nos relatórios de RC2 e RC3.

## Execução no desktop

Os 21 testes do Electron passaram nos 19 grupos da regressão anterior à alteração de porta. A bateria local de regressão foi ampliada para 420 casos com a verificação da porta ocupada, todos aprovados. Os pacotes anteriores à correção não devem ser usados para distribuição.

A execução de um terminal Windows adicional revelou um travamento no comando de teste ao aguardar entrada. O executor foi encerrado por tempo excedido. Adicionei um prazo externo ao teste do console para não bloquear a suíte inteira e um caso com o interpretador nativo. O teste público de GitHub faz uma transferência HTTPS em pasta nova, recusa uma colisão e confere a origem, sem executar o conteúdo.

## Correções verificadas em 30/12

**Aberturas simultâneas.** Duas instâncias podiam encontrar a mesma porta livre antes da reserva. O servidor passa a tentar abrir a porta diretamente e tenta a próxima se houver colisão no perfil desktop local. O teste de regressão mantém três janelas reais abertas até confirmar HTTP 200, a porta na política de conteúdo e três origens diferentes. Verifica depois os códigos de saída, a integridade dos bancos e a ausência de projetos em cada perfil temporário. Isso evita um resultado enganoso quando o sistema serializa a abertura e uma janela fecha antes da próxima.

**Terminal no Windows.** O teste reproduziu o caso em que o interpretador encerrava com o código 7 esperado, mas o processo do teste ultrapassava 45 segundos. O node-pty 1.1 mantinha recursos auxiliares após a saída espontânea. O Ayllu agora fecha a entrada e libera o worker de saída no evento de término. O código usa propriedades internas opcionais dessa versão da biblioteca. A verificação nativa deve permanecer ao atualizar a dependência. A [execução corrigida](https://github.com/bieuzl/ayllu/actions/runs/52868743620) comprovou entrada pelo teclado, redimensionamento para 93 colunas por 36 linhas, código 7 e encerramento natural. O limite de 45 segundos continua sendo tratado como falha.

## Resultado da revisão d34cf6d

A [matriz nativa](https://github.com/bieuzl/ayllu/actions/runs/52869018773) concluiu a instalação limpa, a verificação de tipos e a regressão nos três ambientes. Os totais abaixo vêm dos logs de cada executor. A clonagem HTTPS foi executada em separado.

| Ambiente | Aprovados | Falhas | Cancelados | Ignorados | Clone público |
|---|---:|---:|---:|---:|---|
| macOS | 420 | 0 | 0 | 0 | Passou |
| Linux | 420 | 0 | 0 | 0 | Passou |
| Windows | 400 | 0 | 0 | 20 | Passou |

Os 20 casos ignorados no Windows envolvem três verificações de links, sete testes de transporte ou limpeza de clones com ferramentas Unix, sete de integração GitHub/IPC com scripts Unix e três de socket ou serviço Unix. O teste HTTPS confirmou a transferência, a origem e a recusa de sobrescrita nos três sistemas. Ele não cobre os outros fluxos ignorados. O terminal Windows respondeu em 1,22 s no teste dedicado e também passou dentro da suíte.

A execução final local do Mac passou em 420 de 420 testes em 21,07 s. A auditoria de pacotes não indicou vulnerabilidades conhecidas na data da execução. O npm ainda exibiu avisos de dependências obsoletas, incluindo glob 7. A validação automatizada não substitui uma auditoria independente.
