# Carga local do Ayllu

Use o Node do projeto, com suporte a `node:sqlite`, e as dependências instaladas. A partir da raiz, compile os serviços e execute uma rodada.

```sh
npm run build:ts
node scripts/bench-carga.mjs
```

Para repetir em sequência ou observar a estabilidade durante oito horas, escolha um dos comandos abaixo. O segundo salva as métricas em JSON Lines. Use um nome de arquivo novo para cada ensaio.

```sh
node scripts/bench-carga.mjs --rodadas=22
node scripts/bench-carga.mjs --8h > carga-8h.jsonl
```

No modo prolongado, o processo agenda uma rodada por minuto, sem sobreposição. A última rodada pode concluir após o prazo. Mantenha o computador acordado. Ctrl+C encerra após a rodada atual, grava `concluido: false` e retorna 130. Uma falha de validação também resulta em saída diferente de zero. Só considere o ensaio completo com `concluido: true`, duração e número de rodadas compatíveis com o modo escolhido.

## O que se exercita

Cada execução cria diretórios e banco SQLite temporários e os remove ao terminar. O aviso do SecretVault sobre a chave local é esperado ao executar fora do Electron. O processo carrega 20 projetos e 100 agentes, com cinco agentes por projeto. O primeiro projeto contém 200 arquivos TypeScript de 500 linhas cada. Nos outros 19, o arquivo solicitado tem o mesmo caminho e uma origem diferente. Cada tarefa pede o módulo final e verifica a origem do contexto recebido. Essa busca seletiva exercita o limite de contexto de 32 KB.

O teste usa o runtime, o orquestrador, a leitura de contexto, os adaptadores, a auditoria e a contabilização diária do Ayllu. Dentro do processo, `fetch` é substituído por um simulador de OpenAI, Anthropic, Gemini, Ollama e DeepSeek. DeepSeek usa o formato compatível com OpenAI. Cada resposta espera 10 ms e informa 12 tokens fictícios. Nenhuma chave pessoal ou cota é necessária.

Em cada rodada o script exige 100 execuções simultâneas, 20 pedidos por provedor, correspondência entre pedidos e respostas, ausência de contaminação entre os projetos, liberação dos agentes e totais consistentes de delegações e consumo. A auditoria deve guardar os registros certos até o limite de 100 por projeto. A partir da 21ª rodada há descarte dos registros antigos.

## Como interpretar

- `ms` mede a rodada de delegações. `p50Ms`, `p95Ms` e `maxMs` medem do disparo do lote até cada resposta. `pico` conta execuções do orquestrador em andamento.
- `loopP95Ms` e `loopMaxMs` mostram atraso do loop de eventos com resolução de 10 ms. Compare a primeira rodada com as seguintes para separar a inicialização dos custos recorrentes.
- `rssMiB` mede a memória residente do processo ao final de cada rodada. `heapMiB` mede o heap usado na thread principal. `picoRssMiB` mostra o máximo do processo. Uma tendência de crescimento prolongada merece investigação.
- Compare execuções na mesma máquina e versão do Node. A vazão descreve o processamento local com respostas sintéticas. Latência de provedores externos, qualidade de modelos, interface Electron, CLIs e colaboração entre redes exigem testes separados.

Referências técnicas do Node.js para [atraso do loop de eventos](https://nodejs.org/api/perf_hooks.html#perf_hooksmonitoreventloopdelayoptions), [memória](https://nodejs.org/api/process.html#processmemoryusage) e [pico de memória residente](https://nodejs.org/api/process.html#processresourceusage).

## Conferência das oito horas

Use `node scripts/avaliar-carga.mjs carga-8h.jsonl` para ler o arquivo sem interferir na execução. Passe um segundo caminho, como `resultado.md`, para gerar um relatório em Markdown. Um terceiro argumento com o PID do processo Node ativa a atualização a cada 30 segundos. Use um arquivo de saída exclusivo para o acompanhamento.

O avaliador distingue as rodadas em andamento das concluídas. Confere a sequência, o cenário, o pico de 100 agentes e os totais de chamadas e tokens simulados a cada rodada. Para o selo de aprovação integral, adotei a meta de 480 rodadas, uma por minuto, e pelo menos 28.800 segundos registrados no resumo final. Caso a máquina seja suspensa ou ocorram atrasos, um ensaio terminado pode ter cobertura parcial. O pico de RSS no relatório é o maior valor amostrado ao fim das rodadas.

Uma leitura avulsa retorna 2 enquanto o registro final não existir, 1 para execução interrompida, inconsistente ou parcial, e 0 só para aprovação integral. Uma cópia sem a última linha não comprova conclusão. O avaliador não mantém a máquina acordada.
