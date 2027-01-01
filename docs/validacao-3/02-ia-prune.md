# RC2 · Inferência e consumo

**30/12/2026 · Inferência local, Codex e Antigravity verificados.** A comparação mede o uso reportado pelas CLIs. Não foi medido o faturamento.

## Alteração e medição

O diagnóstico em Configurações agora lê o manifesto, confere o identificador Git de cada um dos 13 arquivos instalados do Prune e compila em memória os módulos Python da lista. Removi a geração de 100 sucessos artificiais. O diagnóstico observou 1.390 bytes de entrada e 794 de saída, em arquivo temporário separado. O histórico continuou vazio após a operação.

O Prune integrado processou a saída real de nove testes. Os contadores de sucesso, falha, cancelamento e testes ignorados coincidiram antes e depois. O teste consultou também as estatísticas por agente. Usando o tokenizador de SystemLanguageModel do Mac, a primeira leitura passou de 961 para 695 tokens. Na repetição, os 2.891 bytes passaram a 2.422 e os 956 tokens a 694, redução de 27,4%. São medições da entrada da mesma execução. Tempos e tamanhos variam a cada rodada.

Na repetição, duas chamadas simultâneas pelo adaptador CLI do Ayllu usaram o modelo do aparelho. As respostas foram 9 aprovações e 0 falhas, ambas conferidas pelo programa. O executável Swift é exclusivo da validação. Não foi incluído como provedor do produto. Nenhum conteúdo do usuário foi enviado a um serviço de IA. A regressão do Prune passou nos nove casos adicionais, incluindo testes com entradas controladas.

## Reprodução e limites

Com o modelo do sistema disponível e o SDK compatível no Mac, compile o projeto e rode:

```sh
dir=$(mktemp -d)
swiftc tests/ia-local.swift -o "$dir/ia-local"
node tests/ia-real.mjs "$dir/ia-local"
```

A medição não inclui mensagens de sistema, respostas ou cache de provedores externos. O experimento local foi complementado pelas chamadas externas descritas abaixo. A interface deve manter separadas as reduções de saída e a contagem informada por cada IA.

## Adendo com sessões externas autorizadas

O teste confirmou as sessões e as janelas de cota antes de usar o adaptador CLI do Ayllu. Cada provedor recebeu três solicitações em diretório vazio. Na primeira ambos responderam 480 minutos para oito horas. Depois receberam a mesma pergunta sobre a saída TAP de sete testes públicos já presentes na revisão 15a9b79. Ambos identificaram sete aprovações antes e depois. As chamadas foram simultâneas entre provedores, com um par por vez.

| Provedor | Controle inicial | TAP original | TAP com Prune | Diferença observada |
|---|---:|---:|---:|---:|
| Codex | 9.508 | 9.963 | 9.637 | 326 tokens (3,27%) |
| Antigravity | 18.553 | 19.087 | 18.707 | 380 tokens (1,99%) |

A saída TAP foi de 1.511 para 417 bytes, redução de 72,4%. Os tokens acima são o total reportado pela CLI para cada turno. Instruções internas, cache e geração podem variar. Esta única comparação não mede custo faturado ou uma economia garantida. O Claude estava autenticado, mas a informação local não confirmou cota incluída. Não houve chamada ao Claude.

## Saída dos comandos de desenvolvimento

O registro do Prune nesta rodada contém 80 execuções, incluindo diagnósticos e repetições. A saída passou de 553.132 para 306.642 bytes, uma redução de 246.490 bytes (44.6%). Esta medição em bytes é separada dos testes de IA. Não deve ser somada ao consumo de tokens dos provedores.
