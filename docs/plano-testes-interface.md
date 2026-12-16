# Plano de testes dos controles do Ayllu

Cada frente usa dados temporários. O teste deve verificar o efeito de cada ação, incluindo cancelamento ou recarga quando fizer sentido. Uma ação que depende de outra janela, conta real ou aplicativo externo precisa de validação separada.

| Responsável | Roteiro automatizado | Resultado esperado |
| --- | --- | --- |
| Agente de conversa | `tests/chat-controls.playwright.mjs` | Filtrar agentes, delegar, retirar o destino, enfileirar, interromper, copiar e limpar. Limpar a atividade mantém as mensagens. |
| Agente de configurações | `tests/ui-audit.playwright.mjs` | Navegar nas 13 seções, localizar controles em abas, trocar provedor, editar MCP, equipe e skills, salvar e reabrir. A chave de um provedor não passa para outro. |
| Agente de ferramentas | `tests/tools-controls.playwright.mjs` e `tests/server-regressions.test.js` | Abrir arquivos, comandos, terminal, navegador e notas. Trocar o projeto ativo nunca redireciona a gravação da nota. IDs inválidos são rejeitados. |
| Integração | `tests/ai-icons.test.js`, `tests/ui-audit.playwright.mjs` e `tests/updates.playwright.mjs` | Conferir os ícones do catálogo, modelo e provedor, cancelar e confirmar desconexão, verificar a persistência e validar a interface de atualização em português e inglês. |

## Reprodução

Depois de instalar as dependências do projeto, disponibilize o pacote `@playwright/test` para o Node e o Chrome. Na raiz de minkayni, execute:

```sh
npm run build:ts
node --test tests/*.test.js
AYLLU_PLAYWRIGHT_CHANNEL=chrome node --test --test-concurrency=2 tests/*.playwright.mjs
```

A suíte de interface cria bancos e diretórios descartáveis. Os cenários cobrem larguras de 1024, 1280 e 1440 px em combinações diferentes. Os contadores de ações são por roteiro e não devem ser somados como botões exclusivos.

## Validação complementar

- Em uma instalação de teste do Electron, verificar o seletor nativo de pasta, a abertura de editor, navegador e terminal externos e os alertas do sistema.
- Com credenciais de teste, validar inferência de cada provedor contratado e uma sessão MCP completa. O cadastro local e a detecção do executável não garantem essas operações.
- Testar instalação de CLIs, restauração de backup e instalação de atualizações em ambiente descartável. Não usar o banco principal para essas operações.
