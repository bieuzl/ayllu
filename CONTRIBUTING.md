# Contribuindo com o Ayllu

Obrigado pelo interesse em contribuir com o **Ayllu**! Este projeto prioriza código simples, rápido, seguro em ambiente local e compatível com **macOS** e **Windows**.

## Pré-requisitos

- Node.js 20+ (recomendado Node.js 22 LTS)
- npm 10+
- Git

## Rodando localmente

```bash
git clone https://github.com/bieuzl/ayllu.git
cd ayllu
npm install

# Modo servidor web (http://127.0.0.1:4760)
npm start

# Modo aplicativo desktop Electron
npm run electron:dev
```

## Testes de regressão

- `npm test` compila o app e verifica o núcleo, filas, uso de IA, inspeções e salas.
- `npm run test:ui` cobre o navegador, o teclado e a análise de acessibilidade com axe-core. Use `npx playwright install chromium` uma vez ou defina `AYLLU_PLAYWRIGHT_CHANNEL=chrome` para usar o Chrome instalado.
- `npm run test:electron` abre perfis temporários em série, inclusive para os pares de anfitrião e convidado. As combinações de código, inspeção, coordenação e delegação rodam em sala direta e com servidor local. Confira os casos pulados em cada plataforma. A bateria completa de desktop requer macOS.
- `npm run test:mcp-local` depende das CLIs Codex e Claude instaladas. As respostas vêm de servidores locais de teste.

Com Prune disponível, prefixe os comandos com `prune run --keep-failure-log --`. Para a suíte principal use `prune run --keep-failure-log -- npm --silent test`.

## Diretrizes de código e PRs

1. **Compatibilidade Windows & macOS:** use sempre `path.join` / `path.resolve`, `path.delimiter`, e os helpers `execFileSeguro` / `spawnSeguro` em `server.js` (nunca `shell: true`).
2. **Sem dados fictícios ou credenciais no repositório:** nunca versione chaves de API, tokens ou caminhos pessoais de máquina no `config.json`.
3. **Validação antes de abrir PR:**
   - Verifique sintaxe: `node --check server.js && node --check electron/main.js && node --check public/app.js && node --check public/world.js`.
   - Teste as mudanças visualmente no navegador ou via `npm run electron:dev` sem erros no console.
4. **Commits claros:** prefira prefixos objetivos (`feat:`, `fix:`, `chore:`, `docs:`).

## Reportando bugs

Abra uma Issue descrevendo:
- Sistema operacional (macOS Apple Silicon/Intel ou Windows) e versão do Ayllu.
- Passos para reproduzir o problema.
- Mensagem de erro do console ou terminal, se houver.
