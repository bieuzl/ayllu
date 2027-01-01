# RC1 · Segurança, recuperação e estabilidade

**30/12/2026 · Validação local parcial no macOS arm64.** A atualização da base e a recuperação após queda passaram. O ensaio de oito horas não foi aprovado.

## O que mudou

Antes de atualizar o esquema do SQLite, o Ayllu cria uma pasta privada `recuperacao-vN-*` no perfil, copia o banco com [VACUUM INTO](https://sqlite.org/lang_vacuum.html#vacuuminto) e verifica a integridade e as chaves estrangeiras. Uma falha nessa cópia impede a migração. O arquivo contém dados privados e deve permanecer no perfil. O cofre local e o protegido por [safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) preservam uma chave existente quando não conseguem abri-la.

## Evidências

- O perfil instalado usava o esquema 7. Uma cópia aberta isoladamente migrou para o 8. O teste conferiu totais em projetos, agentes, histórico de tarefas, mensagens e configurações, além da integridade da cópia anterior. Havia três projetos e nenhuma tarefa gravada. Nenhuma pasta dos projetos foi executada.
- O encerramento forçado de um processo com transação SQLite aberta preservou uma tarefa confirmada e descartou sua exclusão pendente. A restauração preservou a versão anterior. Um destino ocupado e uma cópia corrompida foram recusados.
- O Electron local criou um cofre protegido no Mac, reabriu sem alterar a chave e recusou uma chave danificada com saída 1. Após a reposição da chave original no perfil de teste, abriu novamente com saída 0. A versão instalada foi preservada.
- O serviço Git do Ayllu consultou 100 objetos do repositório em paralelo. O histórico registrou as 100 leituras e passou pela reabertura do SQLite em 233 ms no total. O comando curto é `node scripts/estabilidade-local.mjs`. A opção `--8h` exige 480 rodadas com controle de intervalos. Mede Git e SQLite, sem inferência de IA.
- Regressão complementar com 419 testes aprovados, zero falhas e zero ignorados. A suíte inclui testes com dependências simuladas. Os nove testes dirigidos incluíram a verificação adicional com o perfil instalado.
- O ensaio anterior com provedores simulados cobriu 441 de 480 rodadas. A execução curta com Git não comprova oito horas. Continuam pendentes o ensaio prolongado sem suspensão e uma revisão independente de segurança.

## Recuperar na mesma máquina

Feche o Ayllu. Preserve a pasta de recuperação junto ao cofre no perfil original. Com a versão compilada no repositório, execute `node scripts/recuperar-perfil.mjs "/caminho/recuperacao-v7-XXXXXX" "/caminho/perfil-novo"` usando o nome real da pasta. O destino precisa ser novo e privado. O comando recupera banco e arquivos de chave locais, incluindo histórico armazenado no banco. Código-fonte, logs, configurações externas e chaves fornecidas por variável de ambiente ficam fora da cópia. A chave protegida exige o mesmo usuário do sistema. Para conferir sem substituir o perfil atual, abra a versão compatível apontando AYLLU_DATA_DIR para o novo diretório.

## Acompanhamento do teste longo

O primeiro ensaio com Git e SQLite começou às 20h01min19s de 30/12/2026. Houve 415,197 segundos entre as rodadas 97 e 98. O macOS registrou uma suspensão das 21h37min49s às 21h43min39s. A execução concluiu 48.000 leituras e passou pela verificação do banco reaberto, mas excedeu o limite de 90 segundos. O histórico está preservado na raiz de RC.

A repetição independente começou na tomada às 21h51min24s de 30/12/2026. O comando `caffeinate -is` manteve as solicitações para evitar a suspensão por inatividade e do sistema durante a execução ligada à energia. O arquivo `continuo/Estabilidade-8h.md` na pasta RC contém o resultado dessa execução. O script verifica a cadência, o resultado das operações Git e o histórico de 48.000 leituras no SQLite. Os objetos são lidos da revisão local de referência. O teste usa os serviços compilados do código atual, sem abrir a interface gráfica ou chamar provedores externos. Cada tentativa é independente.

Na segunda tentativa o sistema registrou fechamento da tampa às 23h32min44s e retorno às 23h33min42s. A rodada 103 começou 116,325 segundos após a anterior, superando o limite de 90 segundos. A rodada 104 veio logo depois. A recuperação das operações não reconstitui a janela contínua perdida.

A primeira medição encerrou às 04h01min20s de 31/12, com 480 rodadas, 48.000 leituras e saída 1. O banco passou na reabertura e na contagem. O limite de intervalo foi excedido duas vezes, com 415,197 s e 116,328 s. As rodadas executadas após a pausa não compensam a interrupção no critério de continuidade.

A terceira tentativa iniciou às 02h34min25s de 31/12, com término previsto às 10h34min25s. Os registros estão em `RC/na-tomada`. O resumo `RC/Resumo-8h.md` mantém uma linha por tentativa. As [medições de uso pesado](uso-pesado.md) com terminais, conexões e filas são independentes.

A verificação inicial do pacote encontrou uma disputa pela porta 4761 entre aplicativos abertos ao mesmo tempo. O servidor agora tenta a porta diretamente e só anuncia a origem efetiva depois da abertura. O teste com um socket ocupado validou a página e a política de conteúdo. Três perfis limpos iniciados em paralelo receberam portas 4760, 4761 e 4762. O perfil existente do usuário foi preservado.

## Resultado da segunda tentativa

**Encerrado com cobertura parcial.** Última rodada às 05h53min20s de 31/12/2026 no horário do Mac.

| Indicador | Resultado |
|---|---:|
| Rodadas | 431/480 |
| Leituras Git verificadas | 43.100 |
| Mediana por rodada | 276 ms |
| Percentil 95 por rodada | 667 ms |
| Rodada mais lenta | 1364 ms |
| Maior intervalo entre inícios | 3590.837 s |
| RSS máximo amostrado no processo Node | 58.88 MiB |

O processo registrou Término 2026-12-31 06:08:37 -0300 · código 1. Não houve aprovação integral da duração, cadência e reabertura do banco.

## Resultado da tentativa na tomada

**Encerrado com cobertura parcial.** Última rodada às 06h08min45s de 31/12/2026 no horário do Mac.

| Indicador | Resultado |
|---|---:|
| Rodadas | 182/480 |
| Leituras Git verificadas | 18.200 |
| Mediana por rodada | 258.5 ms |
| Percentil 95 por rodada | 494 ms |
| Rodada mais lenta | 916046 ms |
| Maior intervalo entre inícios | 3590.846 s |
| RSS máximo amostrado no processo Node | 78.94 MiB |

O processo registrou Término 2026-12-31 06:08:47 -0300 · código 1. Não houve aprovação integral da duração, cadência e reabertura do banco.

## Encerramento dos três ensaios de 30 e 31 de dezembro

| Início local | Rodadas completas | Leituras conferidas | Resultado |
|---|---:|---:|---|
| 30/12 20h01 | 480 | 48.000 | Integridade verificada após reabrir o banco. Intervalo máximo de 415,197 s |
| 30/12 21h51 | 431 | 43.100 | Uma chamada local de Git falhou durante a rodada seguinte. Intervalo máximo de 3.590,837 s |
| 31/12 02h34 | 182 | 18.200 | Uma resposta de Git veio vazia durante a rodada seguinte. Intervalo máximo de 3.590,846 s |

Os três processos retornaram código 1. Os dois últimos pararam antes da verificação final de integridade. O Mac registrou sucessivos períodos de repouso em bateria. A coincidência dos horários não determina a causa exata das falhas do Git. Nenhuma tentativa comprova oito horas contínuas. As contagens não se somam para aprovar um teste.

O ensaio atualizado interrompe a execução ao constatar um intervalo de 90 segundos ou mais antes de uma rodada. A execução incompleta é registrada e as rodadas vencidas não são iniciadas em sequência. Isso evita uma rajada de processos ao acordar e preserva os critérios originais. Para uma nova medição no Mac com energia e tampa aberta, a partir do repositório compilado, use `caffeinate -is node scripts/estabilidade-local.mjs --8h`. O ensaio não impede o repouso por fechamento da tampa.

Para verificar a interrupção, iniciamos o ensaio real, aguardamos as primeiras 100 leituras Git e suspendemos somente o processo do teste por 92 segundos. O intervalo medido foi de 92.259 ms. O ensaio registrou a interrupção, saiu com código 1 e não iniciou a segunda rodada. O teste de verificação passou. O caso está disponível em `node --test tests/estabilidade-pausa.mjs` no Mac e no Linux. Trata-se de uma validação da detecção de pausas. Não conta como teste de resistência de oito horas.

No Linux, a [execução automática](https://github.com/bieuzl/ayllu/actions/runs/52991827555/job/164076051853) repetiu a suspensão controlada e mediu 92.213 ms. Confirmou a rejeição da janela interrompida sem emitir a segunda rodada.
